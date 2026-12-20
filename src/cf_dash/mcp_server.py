"""cf-dash as an MCP server (stdio), for AI assistants on this machine.

It uses the same database and stored Cloudflare connections as the web app. Every write is
logged in the `change` table with source "mcp". Tools that delete or wipe things
(delete_record, purge_cache with everything=true) only exist when `[mcp] allow_destructive = true`
is set in config.toml.

Run it with `cf-dash-mcp`; see the README for client setup.
"""

from __future__ import annotations

import re
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import Annotated, Literal

import httpx
import msgspec
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import ToolAnnotations
from pydantic import Field
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine

from .cloudflare import CloudflareError, DnsRecord, NotConnected
from .config import Settings, get_settings
from .core import Hub, MissingPermission, UnknownZone, Workspace, prepare_database
from .purge import LABELS, PurgeKind, prepare
from .routes.zones import DnsRecordIn, DnsRecordPatch, record_summary

_HEX32 = re.compile(r"^[0-9a-f]{32}$")

INSTRUCTIONS = """\
Manage Cloudflare DNS and cache for the domains connected in cf-dash.
Start with list_zones. A zone can be given by name (example.com) or id.
Record names can be full (www.example.com), relative (www) or @ for the zone apex.
Changes go straight to Cloudflare and are logged in cf-dash's change log."""


class ZoneOut(msgspec.Struct):
    id: str
    name: str
    status: str
    plan: str
    paused: bool
    connection: str
    pinned: bool


class RecordOut(msgspec.Struct, omit_defaults=True):
    id: str
    type: str
    name: str
    content: str
    ttl: int
    proxied: bool = False
    priority: int | None = None
    comment: str | None = None


def record_out(rec: DnsRecord) -> RecordOut:
    return RecordOut(rec.id, rec.type, rec.name, rec.content, rec.ttl, rec.proxied, rec.priority, rec.comment or None)


def qualify(name: str, zone: str) -> str:
    name = name.strip().rstrip(".").lower()
    if name in ("", "@"):
        return zone
    return name if name == zone or name.endswith("." + zone) else f"{name}.{zone}"


class Tools:
    """What the MCP tools do, separate from the MCP plumbing so it can be tested directly."""

    def __init__(self, hub: Hub, sessions: async_sessionmaker[AsyncSession], allow_destructive: bool) -> None:
        self.hub = hub
        self.sessions = sessions
        self.allow_destructive = allow_destructive

    @asynccontextmanager
    async def workspace(self) -> AsyncGenerator[Workspace]:
        async with self.sessions() as session:
            try:
                yield Workspace(self.hub, session, source="mcp")
            except NotConnected:
                raise ToolError("cf-dash has no Cloudflare connection yet. Add one in the web app first.") from None
            except UnknownZone:
                raise ToolError("None of the connections can see that zone. Use list_zones.") from None
            except MissingPermission as exc:
                raise ToolError(f"Missing permission on the API token: {exc.permission}") from None
            except CloudflareError as exc:
                raise ToolError(f"Cloudflare said: {exc.message}") from None
            except httpx.HTTPError as exc:
                raise ToolError(f"Couldn't reach Cloudflare: {exc}") from None

    @staticmethod
    async def zone(ws: Workspace, zone: str) -> tuple[str, str]:
        """Resolve a zone name or id to (id, name)."""
        key = zone.strip().lower().rstrip(".")
        if _HEX32.match(key):
            return key, await ws.zone_name(key)
        for z in (await ws.zone_list()).zones:
            if z.name == key:
                return z.id, z.name
        raise ToolError(f"No connected zone called {zone!r}. Use list_zones to see them.")

    async def list_zones(self) -> list[ZoneOut]:
        async with self.workspace() as ws:
            zl = await ws.zone_list()
            if not zl.zones and zl.errors:
                raise ToolError("; ".join(f"{e.label}: {e.message}" for e in zl.errors))
            return [
                ZoneOut(z.id, z.name, z.status, z.plan.name, z.paused, z.connection_label, z.pinned) for z in zl.zones
            ]

    async def list_records(self, zone: str, type: str | None = None, name: str | None = None) -> list[RecordOut]:
        async with self.workspace() as ws:
            zone_id, zone_name = await self.zone(ws, zone)
            records = await ws.records(zone_id, fresh=True)
            want_type = type.upper() if type else None
            want_name = qualify(name, zone_name) if name else None
            return [
                record_out(r)
                for r in records
                if (want_type is None or r.type == want_type) and (want_name is None or r.name == want_name)
            ]

    async def add_record(
        self,
        zone: str,
        type: str,
        name: str,
        content: str,
        ttl: int = 1,
        proxied: bool | None = None,
        priority: int | None = None,
        comment: str | None = None,
    ) -> RecordOut:
        async with self.workspace() as ws:
            zone_id, zone_name = await self.zone(ws, zone)
            raw = {"type": type.upper(), "name": qualify(name, zone_name), "content": content, "ttl": ttl}
            raw |= {
                k: v for k, v in (("proxied", proxied), ("priority", priority), ("comment", comment)) if v is not None
            }
            try:
                data = msgspec.convert(raw, DnsRecordIn)
            except msgspec.ValidationError as exc:
                raise ToolError(f"Invalid record: {exc}") from None
            cf = await ws.client_for_zone(zone_id)
            rec = await cf.create_dns(zone_id, data.body())
            self.hub.forget_dns(zone_id)
            await ws.log(zone_name, "dns.create", record_summary(rec))
            return record_out(rec)

    async def edit_record(
        self,
        zone: str,
        record_id: str,
        name: str | None = None,
        content: str | None = None,
        ttl: int | None = None,
        proxied: bool | None = None,
        priority: int | None = None,
        comment: str | None = None,
    ) -> RecordOut:
        async with self.workspace() as ws:
            zone_id, zone_name = await self.zone(ws, zone)
            raw = {
                k: v
                for k, v in (
                    ("name", qualify(name, zone_name) if name else None),
                    ("content", content),
                    ("ttl", ttl),
                    ("proxied", proxied),
                    ("priority", priority),
                    ("comment", comment),
                )
                if v is not None
            }
            if not raw:
                raise ToolError("Nothing to change")
            try:
                body = msgspec.convert(raw, DnsRecordPatch).body()
            except msgspec.ValidationError as exc:
                raise ToolError(f"Invalid change: {exc}") from None
            cf = await ws.client_for_zone(zone_id)
            rec = await cf.update_dns(zone_id, self._record_id(record_id), body)
            self.hub.forget_dns(zone_id)
            detail = ", ".join(f"{k} {v}" for k, v in body.items())
            await ws.log(zone_name, "dns.update", f"{rec.type} {rec.name}: {detail}")
            return record_out(rec)

    async def set_proxy(self, zone: str, record_id: str, proxied: bool) -> RecordOut:
        async with self.workspace() as ws:
            zone_id, zone_name = await self.zone(ws, zone)
            cf = await ws.client_for_zone(zone_id)
            rid = self._record_id(record_id)
            old = await cf.dns_record(zone_id, rid)
            if proxied and not old.proxiable:
                raise ToolError(f"{old.type} {old.name} can't be proxied")
            rec = await cf.update_dns(zone_id, rid, {"proxied": proxied})
            self.hub.forget_dns(zone_id)
            await ws.log(zone_name, "dns.update", f"{rec.type} {rec.name}: proxied {proxied}")
            return record_out(rec)

    async def delete_record(self, zone: str, record_id: str) -> str:
        if not self.allow_destructive:
            raise ToolError("Deleting records is turned off. Set [mcp] allow_destructive = true in config.toml.")
        async with self.workspace() as ws:
            zone_id, zone_name = await self.zone(ws, zone)
            cf = await ws.client_for_zone(zone_id)
            rid = self._record_id(record_id)
            old = await cf.dns_record(zone_id, rid)
            await cf.delete_dns(zone_id, rid)
            self.hub.forget_dns(zone_id)
            summary = record_summary(old)
            await ws.log(zone_name, "dns.delete", summary)
            return f"Deleted {summary}"

    async def purge_cache(
        self,
        zone: str,
        everything: bool = False,
        files: list[str] | None = None,
        hosts: list[str] | None = None,
        prefixes: list[str] | None = None,
        tags: list[str] | None = None,
    ) -> str:
        choices: list[tuple[PurgeKind, list[str] | None]] = [
            ("files", files),
            ("hosts", hosts),
            ("prefixes", prefixes),
            ("tags", tags),
        ]
        given: list[tuple[PurgeKind, list[str]]] = [(k, v) for k, v in choices if v]
        if everything:
            if given:
                raise ToolError("Use either everything=true or a list, not both")
            if not self.allow_destructive:
                raise ToolError(
                    "Purging everything is turned off. Purge specific files, hosts, prefixes or tags, "
                    "or set [mcp] allow_destructive = true in config.toml."
                )
        elif len(given) != 1:
            raise ToolError("Give exactly one of files, hosts, prefixes or tags (or everything=true)")
        async with self.workspace() as ws:
            zone_id, zone_name = await self.zone(ws, zone)
            cf = await ws.client_for_zone(zone_id)
            if everything:
                await cf.purge(zone_id, {"purge_everything": True})
                await ws.log(zone_name, "purge", "everything")
                return f"Purged everything cached for {zone_name}"
            kind, raw = given[0]
            try:
                values, body = prepare(kind, raw)
            except ValueError as exc:
                raise ToolError(str(exc)) from None
            await cf.purge(zone_id, body)
            await ws.log(zone_name, "purge", f"{LABELS[kind]}: {', '.join(values)}")
            return f"Purged {len(values)} {LABELS[kind].lower()} on {zone_name}"

    @staticmethod
    def _record_id(record_id: str) -> str:
        rid = record_id.strip().lower()
        if not _HEX32.match(rid):
            raise ToolError("record_id is the 32 character id from list_records")
        return rid


def _json(value: object) -> str:
    return msgspec.json.encode(value).decode()


ZoneArg = Annotated[str, Field(description="Zone name (example.com) or zone id")]
RecordIdArg = Annotated[str, Field(description="Record id from list_records")]
NameArg = Annotated[str, Field(description="Record name: full (www.example.com), relative (www) or @ for the apex")]
RecordTypeArg = Annotated[
    Literal["A", "AAAA", "CNAME", "MX", "TXT", "SRV", "CAA", "NS", "PTR", "HTTPS", "SVCB", "TLSA", "SSHFP", "URI"],
    Field(description="Record type"),
]
TtlArg = Annotated[int, Field(ge=1, le=86400, description="TTL in seconds; 1 means automatic")]
ProxiedArg = Annotated[bool | None, Field(description="Send traffic through Cloudflare (orange cloud)")]
PriorityArg = Annotated[int | None, Field(ge=0, le=65535, description="Priority, for MX and SRV")]
CommentArg = Annotated[str | None, Field(max_length=500, description="Note shown on Cloudflare")]
ListArg = Annotated[list[str] | None, Field(max_length=30)]

READ = ToolAnnotations(read_only_hint=True, open_world_hint=True)
WRITE = ToolAnnotations(read_only_hint=False, destructive_hint=False, open_world_hint=True)
DESTRUCTIVE = ToolAnnotations(read_only_hint=False, destructive_hint=True, open_world_hint=True)


def build_server(tools: Tools, engine: AsyncEngine | None = None) -> MCPServer:
    """The MCP server with the cf-dash tools. Destructive tools only when allowed."""

    @asynccontextmanager
    async def lifespan(_: MCPServer) -> AsyncGenerator[None]:
        if engine is not None:
            await prepare_database(engine)
        try:
            yield
        finally:
            await tools.hub.http.aclose()
            if engine is not None:
                await engine.dispose()

    server = MCPServer("cf-dash", instructions=INSTRUCTIONS, lifespan=lifespan)

    @server.tool(annotations=READ, structured_output=False)
    async def list_zones() -> str:
        """List every zone (domain) across the connected Cloudflare accounts, as JSON."""
        return _json(await tools.list_zones())

    @server.tool(annotations=READ, structured_output=False)
    async def list_records(
        zone: ZoneArg,
        type: Annotated[str | None, Field(description="Only this record type, like A or MX")] = None,
        name: Annotated[str | None, Field(description="Only this name (www, @ or a full name)")] = None,
    ) -> str:
        """List the DNS records of a zone, as JSON. Each record has an id for edit_record and set_proxy."""
        return _json(await tools.list_records(zone, type, name))

    @server.tool(annotations=WRITE, structured_output=False)
    async def add_record(
        zone: ZoneArg,
        type: RecordTypeArg,
        name: NameArg,
        content: Annotated[str, Field(min_length=1, max_length=4096, description="Address, hostname or text")],
        ttl: TtlArg = 1,
        proxied: ProxiedArg = None,
        priority: PriorityArg = None,
        comment: CommentArg = None,
    ) -> str:
        """Add a DNS record to a zone. Returns the new record as JSON."""
        return _json(await tools.add_record(zone, type, name, content, ttl, proxied, priority, comment))

    @server.tool(annotations=WRITE, structured_output=False)
    async def edit_record(
        zone: ZoneArg,
        record_id: RecordIdArg,
        name: Annotated[str | None, Field(description="New name (www, @ or a full name)")] = None,
        content: Annotated[str | None, Field(max_length=4096, description="New content")] = None,
        ttl: Annotated[int | None, Field(ge=1, le=86400, description="New TTL; 1 means automatic")] = None,
        proxied: ProxiedArg = None,
        priority: PriorityArg = None,
        comment: CommentArg = None,
    ) -> str:
        """Change fields of a DNS record. Only the fields you pass change. Returns the record as JSON."""
        return _json(await tools.edit_record(zone, record_id, name, content, ttl, proxied, priority, comment))

    @server.tool(annotations=WRITE, structured_output=False)
    async def set_proxy(
        zone: ZoneArg,
        record_id: RecordIdArg,
        proxied: Annotated[bool, Field(description="true for proxied (orange cloud), false for DNS only")],
    ) -> str:
        """Turn Cloudflare's proxy on or off for an A, AAAA or CNAME record."""
        return _json(await tools.set_proxy(zone, record_id, proxied))

    purge_doc = (
        "Purge Cloudflare's cache for a zone. Give one of files (full URLs), hosts, prefixes "
        "(host/path without scheme) or tags, up to 30 values."
    )
    if tools.allow_destructive:
        purge_doc += " everything=true purges the whole zone."

        @server.tool(annotations=DESTRUCTIVE, structured_output=False)
        async def delete_record(zone: ZoneArg, record_id: RecordIdArg) -> str:
            """Delete a DNS record. This can't be undone; check the id with list_records first."""
            return await tools.delete_record(zone, record_id)

    @server.tool(
        annotations=DESTRUCTIVE if tools.allow_destructive else WRITE, description=purge_doc, structured_output=False
    )
    async def purge_cache(
        zone: ZoneArg,
        everything: Annotated[bool, Field(description="Purge the whole zone (only when allowed in config)")] = False,
        files: ListArg = None,
        hosts: ListArg = None,
        prefixes: ListArg = None,
        tags: ListArg = None,
    ) -> str:
        return await tools.purge_cache(zone, everything, files, hosts, prefixes, tags)

    return server


def create(settings: Settings, transport: httpx.AsyncBaseTransport | None = None) -> MCPServer:
    engine = create_async_engine(settings.dsn, pool_size=2, max_overflow=2, pool_pre_ping=True)
    http = httpx.AsyncClient(timeout=20, headers={"User-Agent": "cf-dash-mcp"}, transport=transport)
    tools = Tools(
        Hub(http, settings), async_sessionmaker(engine, expire_on_commit=False), settings.mcp.allow_destructive
    )
    return build_server(tools, engine)


def main() -> None:
    create(get_settings()).run("stdio")


if __name__ == "__main__":
    main()
