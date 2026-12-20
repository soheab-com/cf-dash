"""Bulk DNS routes: act on many records in one zone, or across several zones."""

from __future__ import annotations

from typing import Annotated, Literal

import msgspec
from litestar import Controller, post
from litestar.di import NamedDependency, Provide
from litestar.exceptions import HTTPException
from litestar.params import JSONBody

from ..bulk import (
    BulkResult,
    Job,
    MatchMode,
    create_job,
    delete_job,
    fill,
    matches,
    qualify,
    replaced,
    run,
    update_job,
    zone_names,
)
from ..cloudflare import Cloudflare, DnsRecord, DnsRecordChange
from ..core import Workspace
from .deps import HEX32, ZoneId, provide_cf
from .zones import DnsRecordIn, RecordContent, RecordType, Ttl

Hex = Annotated[str, msgspec.Meta(pattern=HEX32)]
ZoneIds = Annotated[list[Hex], msgspec.Meta(min_length=1, max_length=200)]


class RecordsBulkIn(msgspec.Struct, forbid_unknown_fields=True):
    ids: Annotated[list[Hex], msgspec.Meta(min_length=1, max_length=500)]
    action: Literal["delete", "proxy", "ttl"]
    proxied: bool | None = None
    ttl: Ttl | None = None


class BulkAddIn(msgspec.Struct, forbid_unknown_fields=True):
    zone_ids: ZoneIds
    records: Annotated[list[DnsRecordIn], msgspec.Meta(min_length=1, max_length=50)]


class FindIn(msgspec.Struct, forbid_unknown_fields=True):
    find: RecordContent
    mode: MatchMode = "exact"
    type: RecordType | None = None
    replace: Annotated[str, msgspec.Meta(max_length=4096)] | None = None
    zone_ids: ZoneIds | None = None


class Match(msgspec.Struct):
    zone_id: str
    zone_name: str
    connection_label: str
    record: DnsRecord
    new_content: str | None


class FindOut(msgspec.Struct):
    matches: list[Match]
    zones_searched: int
    unavailable: list[str]


class ApplyItem(msgspec.Struct, forbid_unknown_fields=True):
    zone_id: Hex
    record_id: Hex
    content: Annotated[str, msgspec.Meta(max_length=4096)]


class ApplyIn(msgspec.Struct, forbid_unknown_fields=True):
    action: Literal["replace", "delete"]
    find: RecordContent
    items: Annotated[list[ApplyItem], msgspec.Meta(min_length=1, max_length=500)]
    mode: MatchMode = "exact"
    replace: Annotated[str, msgspec.Meta(min_length=1, max_length=4096)] | None = None


class ZoneBulkController(Controller):
    path = "/api/zones/{zone_id:str}/dns/bulk"
    tags = ["bulk"]
    dependencies = {"cf": Provide(provide_cf)}

    @post(status_code=200)
    async def records(
        self,
        cf: NamedDependency[Cloudflare],
        zone_id: ZoneId,
        data: JSONBody[RecordsBulkIn],
        workspace: NamedDependency[Workspace],
    ) -> BulkResult:
        """Delete, proxy or re-TTL many records of one zone. Each record succeeds or fails on its own."""
        name = await workspace.zone_name(zone_id)
        ids = list(dict.fromkeys(data.ids))
        jobs: list[Job]
        if data.action == "delete":
            jobs = [delete_job(cf, zone_id, name, rid, "Bulk: ") for rid in ids]
        else:
            change: DnsRecordChange
            if data.action == "proxy":
                if data.proxied is None:
                    raise HTTPException(status_code=400, detail="Say whether to proxy")
                change = {"proxied": data.proxied}
            else:
                if data.ttl is None:
                    raise HTTPException(status_code=400, detail="Pick a TTL")
                change = {"ttl": data.ttl}
            jobs = [update_job(cf, zone_id, name, rid, change, "Bulk: ") for rid in ids]
        return await run(workspace, jobs, {zone_id})


class CrossZoneController(Controller):
    path = "/api/dns"
    tags = ["bulk"]

    @post("/bulk-add", status_code=200)
    async def bulk_add(self, data: JSONBody[BulkAddIn], workspace: NamedDependency[Workspace]) -> BulkResult:
        """Add the same records to several zones. Names are relative to each zone ('@', 'www');
        `{domain}` in a name or content becomes the zone's name."""
        zone_ids = list(dict.fromkeys(data.zone_ids))
        clients = await workspace.clients_for(zone_ids)
        names = await zone_names(workspace, zone_ids)
        jobs: list[Job] = []
        for zone_id in zone_ids:
            zone = names[zone_id]
            for rec in data.records:
                body = rec.body(qualify(fill(rec.name, zone), zone))
                body["content"] = fill(rec.content, zone)
                jobs.append(create_job(clients[zone_id], zone_id, zone, body, "Bulk add: "))
        return await run(workspace, jobs, set(zone_ids))

    @post("/find", status_code=200)
    async def find(self, data: JSONBody[FindIn], workspace: NamedDependency[Workspace]) -> FindOut:
        """Preview: every record whose content matches, with what it would become. Nothing changes."""
        listing = await workspace.zone_list()
        zones = [z for z in listing.zones if data.zone_ids is None or z.id in data.zone_ids]
        clients = await workspace.clients_for(z.id for z in zones)
        found: list[Match] = []
        unavailable = [e.label for e in listing.errors]
        lists = await workspace.records_many({z.id: clients[z.id] for z in zones}, fresh=True)
        for z in zones:
            records = lists[z.id]
            if records is None:
                unavailable.append(z.name)
                continue
            found.extend(
                Match(
                    z.id,
                    z.name,
                    z.connection_label,
                    rec,
                    None if data.replace is None else replaced(rec.content, data.find, data.replace, data.mode),
                )
                for rec in records
                if matches(rec, data.find, data.mode, data.type)
            )
        found.sort(key=lambda m: (m.zone_name, m.record.name, m.record.type))
        return FindOut(matches=found, zones_searched=len(zones), unavailable=unavailable)

    @post("/apply", status_code=200)
    async def apply(self, data: JSONBody[ApplyIn], workspace: NamedDependency[Workspace]) -> BulkResult:
        """Apply a previewed find-and-replace or delete. Records changed since the preview are skipped."""
        if data.action == "replace" and data.replace is None:
            raise HTTPException(status_code=400, detail="Say what to replace it with")
        zone_ids = list(dict.fromkeys(i.zone_id for i in data.items))
        clients = await workspace.clients_for(zone_ids)
        names = await zone_names(workspace, zone_ids)
        jobs: list[Job] = []
        for item in data.items:
            cf, name = clients[item.zone_id], names[item.zone_id]
            if data.action == "delete":
                jobs.append(delete_job(cf, item.zone_id, name, item.record_id, "Find & delete: ", item.content))
            else:
                new = replaced(item.content, data.find, data.replace or "", data.mode)
                jobs.append(
                    update_job(
                        cf, item.zone_id, name, item.record_id, {"content": new}, "Find & replace: ", item.content
                    )
                )
        return await run(workspace, jobs, set(zone_ids))
