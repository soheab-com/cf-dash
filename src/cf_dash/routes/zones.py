"""Per-zone routes: DNS, settings, cache, SSL, redirects, WAF rules and analytics."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

import msgspec
from litestar import Controller, MediaType, Response, delete, get, patch, post
from litestar.datastructures import UploadFile
from litestar.di import NamedDependency, Provide
from litestar.exceptions import HTTPException, NotFoundException
from litestar.params import FromPath, FromQuery, JSONBody, MultipartBody, QueryParameter
from sqlalchemy import select

from ..cloudflare import (
    CertificatePack,
    Cloudflare,
    DayGroup,
    DnsRecord,
    DnsRecordBody,
    DnsRecordChange,
    Dnssec,
    FirewallRule,
    ImportResult,
    Rule,
    Zone,
    ZoneSetting,
)
from ..core import Workspace, ZoneEntry, ZoneList, needs
from ..models import RecentPurge
from ..purge import LABELS, PER_REQUEST, RECENT_KEEP, PurgeKind, PurgeOption, options, prepare
from ..rdap import Registration, lookup
from ..redirects import RedirectOut, SimpleRedirect, describe, to_rule
from .deps import HEX32, Ok, RecordId, RuleId, ZoneId, provide_cf

WAF_PERMISSION = "Zone → Zone WAF → Edit"
REDIRECT_PERMISSION = "Zone → Single Redirect → Edit"

SETTINGS = frozenset(
    {
        "ssl",
        "always_use_https",
        "min_tls_version",
        "automatic_https_rewrites",
        "tls_1_3",
        "security_level",
        "development_mode",
        "cache_level",
        "browser_cache_ttl",
        "ipv6",
        "browser_check",
        "email_obfuscation",
        "hotlink_protection",
        "brotli",
        "early_hints",
        "http3",
        "0rtt",
        "always_online",
    }
)

RecordType = Annotated[str, msgspec.Meta(pattern=r"^[A-Z]{1,10}$")]
RecordName = Annotated[str, msgspec.Meta(min_length=1, max_length=255)]
RecordContent = Annotated[str, msgspec.Meta(min_length=1, max_length=4096)]
Ttl = Annotated[int, msgspec.Meta(ge=1, le=86400)]
Priority = Annotated[int, msgspec.Meta(ge=0, le=65535)]
Comment = Annotated[str, msgspec.Meta(max_length=500)]


class DnsRecordIn(msgspec.Struct, forbid_unknown_fields=True, omit_defaults=True):
    type: RecordType
    name: RecordName
    content: RecordContent
    ttl: Ttl = 1
    proxied: bool | None = None
    priority: Priority | None = None
    comment: Comment | None = None

    def body(self, name: str | None = None) -> DnsRecordBody:
        body: DnsRecordBody = {"type": self.type, "name": name or self.name, "content": self.content, "ttl": self.ttl}
        if self.proxied is not None:
            body["proxied"] = self.proxied
        if self.priority is not None:
            body["priority"] = self.priority
        if self.comment is not None:
            body["comment"] = self.comment
        return body


class DnsRecordPatch(msgspec.Struct, forbid_unknown_fields=True, omit_defaults=True):
    type: RecordType | None = None
    name: RecordName | None = None
    content: RecordContent | None = None
    ttl: Ttl | None = None
    proxied: bool | None = None
    priority: Priority | None = None
    comment: Comment | None = None

    def body(self) -> DnsRecordChange:
        return msgspec.convert(msgspec.to_builtins(self), DnsRecordChange)


class FirewallIn(msgspec.Struct, forbid_unknown_fields=True):
    description: Annotated[str, msgspec.Meta(min_length=1)]
    expression: Annotated[str, msgspec.Meta(min_length=1, max_length=4096)]
    action: Literal["managed_challenge", "block"]
    enabled: bool
    id: Annotated[str, msgspec.Meta(pattern=HEX32)] | None = None


class SettingIn(msgspec.Struct, forbid_unknown_fields=True):
    value: str | int | bool


class PurgeIn(msgspec.Struct, forbid_unknown_fields=True):
    everything: bool = False
    files: Annotated[list[str], msgspec.Meta(max_length=PER_REQUEST)] = []
    hosts: Annotated[list[str], msgspec.Meta(max_length=PER_REQUEST)] = []
    prefixes: Annotated[list[str], msgspec.Meta(max_length=PER_REQUEST)] = []
    tags: Annotated[list[str], msgspec.Meta(max_length=PER_REQUEST)] = []


class RecentOut(msgspec.Struct):
    id: int
    kind: PurgeKind
    values: list[str]
    at: datetime


class PurgeOptionsOut(msgspec.Struct):
    plan: str
    options: list[PurgeOption]
    recent: list[RecentOut]


class PauseIn(msgspec.Struct, forbid_unknown_fields=True):
    paused: bool


class DnssecIn(msgspec.Struct, forbid_unknown_fields=True):
    enabled: bool


@dataclass
class ImportForm:
    file: UploadFile
    proxied: bool = False


async def _redirect_rules(cf: Cloudflare, zone_id: str) -> list[Rule]:
    async with needs(REDIRECT_PERMISSION):
        return await cf.redirect_rules(zone_id)


async def _put_redirect_rules(cf: Cloudflare, zone_id: str, rules: list[Rule]) -> list[Rule]:
    async with needs(REDIRECT_PERMISSION):
        return await cf.put_redirect_rules(zone_id, rules)


def record_summary(rec: DnsRecord) -> str:
    return f"{rec.type} {rec.name} → {rec.content}"


class ZoneListController(Controller):
    path = "/api/zones"
    tags = ["zones"]

    @get()
    async def list_zones(self, workspace: NamedDependency[Workspace], refresh: FromQuery[bool] = False) -> ZoneList:
        """Zones from every connection. Connections that fail are listed under `errors`."""
        return await workspace.zone_list(refresh)


class ZoneController(Controller):
    path = "/api/zones/{zone_id:str}"
    tags = ["zones"]
    dependencies = {"cf": Provide(provide_cf)}

    @get()
    async def get_zone(
        self, cf: NamedDependency[Cloudflare], zone_id: ZoneId, workspace: NamedDependency[Workspace]
    ) -> ZoneEntry:
        z = await cf.zone(zone_id)
        link = await workspace.link(zone_id)
        conn = await workspace.connection(link.connection_id)
        return ZoneEntry(
            **msgspec.structs.asdict(z), connection_id=conn.id, connection_label=conn.label, pinned=link.pinned
        )

    @get("/registration")
    async def registration(
        self, cf: NamedDependency[Cloudflare], zone_id: ZoneId, workspace: NamedDependency[Workspace]
    ) -> Registration:
        """Registrar, dates and registry status from public RDAP. Failed lookups aren't kept."""
        name = (await cf.zone(zone_id)).name
        cache = workspace.hub.registrations
        info = await cache.get(name, lambda: lookup(workspace.hub.http, name))
        if not info.found:
            cache.drop(name)
        return info

    # dns

    @get("/dns")
    async def list_dns(
        self, cf: NamedDependency[Cloudflare], zone_id: ZoneId, workspace: NamedDependency[Workspace]
    ) -> list[DnsRecord]:
        return await workspace.records(zone_id, cf, fresh=True)

    @post("/dns")
    async def create_dns(
        self,
        cf: NamedDependency[Cloudflare],
        zone_id: ZoneId,
        data: JSONBody[DnsRecordIn],
        workspace: NamedDependency[Workspace],
    ) -> DnsRecord:
        rec = await cf.create_dns(zone_id, data.body())
        workspace.hub.forget_dns(zone_id)
        await workspace.log(await workspace.zone_name(zone_id), "dns.create", record_summary(rec))
        return rec

    @patch("/dns/{record_id:str}")
    async def update_dns(
        self,
        cf: NamedDependency[Cloudflare],
        zone_id: ZoneId,
        record_id: RecordId,
        data: JSONBody[DnsRecordPatch],
        workspace: NamedDependency[Workspace],
    ) -> DnsRecord:
        body = data.body()
        if not body:
            raise HTTPException(status_code=400, detail="Nothing to change")
        rec = await cf.update_dns(zone_id, record_id, body)
        workspace.hub.forget_dns(zone_id)
        detail = ", ".join(f"{k} {v}" for k, v in body.items())
        await workspace.log(await workspace.zone_name(zone_id), "dns.update", f"{rec.type} {rec.name}: {detail}")
        return rec

    @delete("/dns/{record_id:str}", status_code=200)
    async def delete_dns(
        self,
        cf: NamedDependency[Cloudflare],
        zone_id: ZoneId,
        record_id: RecordId,
        workspace: NamedDependency[Workspace],
    ) -> Ok:
        old = await cf.dns_record(zone_id, record_id)
        await cf.delete_dns(zone_id, record_id)
        workspace.hub.forget_dns(zone_id)
        await workspace.log(await workspace.zone_name(zone_id), "dns.delete", record_summary(old))
        return Ok()

    @get("/export", media_type=MediaType.TEXT)
    async def export_dns(
        self, cf: NamedDependency[Cloudflare], zone_id: ZoneId, workspace: NamedDependency[Workspace]
    ) -> Response[str]:
        text = await cf.export_dns(zone_id)
        name = await workspace.zone_name(zone_id)
        return Response(
            text,
            media_type=MediaType.TEXT,
            headers={"Content-Disposition": f'attachment; filename="{name}.zone.txt"'},
        )

    @post("/import", status_code=200)
    async def import_dns(
        self,
        cf: NamedDependency[Cloudflare],
        zone_id: ZoneId,
        data: MultipartBody[ImportForm],
        workspace: NamedDependency[Workspace],
    ) -> ImportResult:
        content = await data.file.read()
        if len(content) > 1_000_000:
            raise HTTPException(status_code=413, detail="That file is over 1 MB")
        result = await cf.import_dns(zone_id, data.file.filename or "zone.txt", content, data.proxied)
        workspace.hub.forget_dns(zone_id)
        await workspace.log(
            await workspace.zone_name(zone_id),
            "dns.import",
            f"{result.recs_added} of {result.total_records_parsed} records added",
        )
        return result

    # settings

    @get("/settings")
    async def list_settings(self, cf: NamedDependency[Cloudflare], zone_id: ZoneId) -> dict[str, ZoneSetting]:
        return {s.id: s for s in await cf.settings(zone_id) if s.id in SETTINGS}

    @patch("/settings/{setting:str}")
    async def update_setting(
        self,
        cf: NamedDependency[Cloudflare],
        zone_id: ZoneId,
        setting: FromPath[str],
        data: JSONBody[SettingIn],
        workspace: NamedDependency[Workspace],
    ) -> ZoneSetting:
        if setting not in SETTINGS:
            raise NotFoundException("Unknown setting")
        result = await cf.update_setting(zone_id, setting, data.value)
        await workspace.log(await workspace.zone_name(zone_id), "setting", f"{setting} → {data.value}")
        return result

    # cache

    @get("/purge")
    async def purge_options(
        self, cf: NamedDependency[Cloudflare], zone_id: ZoneId, workspace: NamedDependency[Workspace]
    ) -> PurgeOptionsOut:
        """Purge methods the plan allows, and recent inputs to repeat."""
        z = await cf.zone(zone_id)
        rows = await workspace.session.scalars(
            select(RecentPurge)
            .where(RecentPurge.zone_id == zone_id)
            .order_by(RecentPurge.updated_at.desc(), RecentPurge.id.desc())
            .limit(RECENT_KEEP)
        )
        recent = [RecentOut(r.id, msgspec.convert(r.kind, PurgeKind), r.values, r.updated_at) for r in rows]
        return PurgeOptionsOut(z.plan.name, options(z.plan.legacy_id, z.plan.name), recent)

    @post("/purge", status_code=200)
    async def purge(
        self,
        cf: NamedDependency[Cloudflare],
        zone_id: ZoneId,
        data: JSONBody[PurgeIn],
        workspace: NamedDependency[Workspace],
    ) -> Ok:
        if data.everything:
            await cf.purge(zone_id, {"purge_everything": True})
            await workspace.log(await workspace.zone_name(zone_id), "purge", "everything")
            return Ok()
        choices: list[tuple[PurgeKind, list[str]]] = [
            ("files", data.files),
            ("hosts", data.hosts),
            ("prefixes", data.prefixes),
            ("tags", data.tags),
        ]
        given: list[tuple[PurgeKind, list[str]]] = [(k, v) for k, v in choices if v]
        if len(given) != 1:
            raise HTTPException(status_code=400, detail="Purge one kind of thing at a time")
        kind, raw = given[0]
        try:
            values, body = prepare(kind, raw)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from None
        z = await cf.zone(zone_id)
        allowed = {o.kind: o for o in options(z.plan.legacy_id, z.plan.name)}
        if not allowed[kind].allowed:
            raise HTTPException(status_code=400, detail=allowed[kind].reason)
        await cf.purge(zone_id, body)
        await self._remember(workspace, zone_id, kind, values)
        await workspace.log(z.name, "purge", f"{LABELS[kind]}: {', '.join(values)}")
        return Ok()

    @staticmethod
    async def _remember(workspace: Workspace, zone_id: str, kind: PurgeKind, values: list[str]) -> None:
        rows = list(
            await workspace.session.scalars(
                select(RecentPurge).where(RecentPurge.zone_id == zone_id).order_by(RecentPurge.updated_at.desc())
            )
        )
        same = next((r for r in rows if r.kind == kind and r.values == values), None)
        if same is not None:
            same.updated_at = datetime.now(UTC)
        else:
            workspace.session.add(RecentPurge(zone_id=zone_id, kind=kind, values=values))
            for old in rows[RECENT_KEEP - 1 :]:
                await workspace.session.delete(old)

    @patch("/pause")
    async def pause(
        self,
        cf: NamedDependency[Cloudflare],
        zone_id: ZoneId,
        data: JSONBody[PauseIn],
        workspace: NamedDependency[Workspace],
    ) -> Zone:
        z = await cf.set_paused(zone_id, data.paused)
        await workspace.log(z.name, "zone", "Cloudflare paused" if data.paused else "Cloudflare resumed")
        return z

    # ssl

    @get("/certificates")
    async def certificates(self, cf: NamedDependency[Cloudflare], zone_id: ZoneId) -> list[CertificatePack]:
        return await cf.certificate_packs(zone_id)

    @get("/dnssec")
    async def get_dnssec(self, cf: NamedDependency[Cloudflare], zone_id: ZoneId) -> Dnssec:
        return await cf.dnssec(zone_id)

    @patch("/dnssec")
    async def set_dnssec(
        self,
        cf: NamedDependency[Cloudflare],
        zone_id: ZoneId,
        data: JSONBody[DnssecIn],
        workspace: NamedDependency[Workspace],
    ) -> Dnssec:
        result = await cf.set_dnssec(zone_id, data.enabled)
        await workspace.log(
            await workspace.zone_name(zone_id), "setting", f"dnssec → {'on' if data.enabled else 'off'}"
        )
        return result

    # custom WAF rules

    @get("/firewall")
    async def firewall(self, cf: NamedDependency[Cloudflare], zone_id: ZoneId) -> list[FirewallRule]:
        async with needs(WAF_PERMISSION):
            ruleset = await cf.firewall_ruleset(zone_id)
        return ruleset.rules if ruleset else []

    @post("/firewall")
    async def save_firewall(
        self,
        cf: NamedDependency[Cloudflare],
        zone_id: ZoneId,
        data: JSONBody[FirewallIn],
        workspace: NamedDependency[Workspace],
    ) -> Ok:
        async with needs(WAF_PERMISSION):
            await cf.save_firewall_rule(
                zone_id,
                data.id,
                {
                    "description": data.description,
                    "expression": data.expression,
                    "action": data.action,
                    "enabled": data.enabled,
                },
            )
        await workspace.log(
            await workspace.zone_name(zone_id),
            "firewall",
            f"{data.description} · {data.action} · enabled={data.enabled}",
        )
        return Ok()

    # redirects

    @get("/redirects")
    async def list_redirects(self, cf: NamedDependency[Cloudflare], zone_id: ZoneId) -> list[RedirectOut]:
        return [describe(r) for r in await _redirect_rules(cf, zone_id)]

    @post("/redirects")
    async def create_redirect(
        self,
        cf: NamedDependency[Cloudflare],
        zone_id: ZoneId,
        data: JSONBody[SimpleRedirect],
        workspace: NamedDependency[Workspace],
    ) -> list[RedirectOut]:
        rules = await _redirect_rules(cf, zone_id)
        saved = await _put_redirect_rules(cf, zone_id, [*rules, to_rule(data)])
        await workspace.log(
            await workspace.zone_name(zone_id), "redirect", f"Added {data.host}{data.path or ''} → {data.target}"
        )
        return [describe(r) for r in saved]

    @patch("/redirects/{rule_id:str}")
    async def update_redirect(
        self,
        cf: NamedDependency[Cloudflare],
        zone_id: ZoneId,
        rule_id: RuleId,
        data: JSONBody[SimpleRedirect],
        workspace: NamedDependency[Workspace],
    ) -> list[RedirectOut]:
        rules = await _redirect_rules(cf, zone_id)
        if not any(r.id == rule_id for r in rules):
            raise NotFoundException("No such redirect")
        saved = await _put_redirect_rules(
            cf, zone_id, [to_rule(data, rule_id) if r.id == rule_id else r for r in rules]
        )
        await workspace.log(
            await workspace.zone_name(zone_id), "redirect", f"Edited {data.host}{data.path or ''} → {data.target}"
        )
        return [describe(r) for r in saved]

    @delete("/redirects/{rule_id:str}", status_code=200)
    async def delete_redirect(
        self, cf: NamedDependency[Cloudflare], zone_id: ZoneId, rule_id: RuleId, workspace: NamedDependency[Workspace]
    ) -> list[RedirectOut]:
        rules = await _redirect_rules(cf, zone_id)
        gone = next((r for r in rules if r.id == rule_id), None)
        if gone is None:
            raise NotFoundException("No such redirect")
        saved = await _put_redirect_rules(cf, zone_id, [r for r in rules if r.id != rule_id])
        await workspace.log(
            await workspace.zone_name(zone_id), "redirect", f"Deleted {gone.description or gone.expression}"
        )
        return [describe(r) for r in saved]

    # analytics

    @get("/analytics", cache=300)
    async def analytics(
        self, cf: NamedDependency[Cloudflare], zone_id: ZoneId, days: Annotated[int, QueryParameter(ge=1, le=30)] = 7
    ) -> list[DayGroup]:
        now = datetime.now(UTC)
        if days == 1:
            end = now.replace(minute=0, second=0, microsecond=0)
            start = end - timedelta(hours=24)
            return await cf.analytics(zone_id, start.strftime("%Y-%m-%dT%H:%M:%SZ"), end.strftime("%Y-%m-%dT%H:%M:%SZ"))
        since = (now - timedelta(days=days - 1)).date().isoformat()
        return await cf.analytics(zone_id, since)
