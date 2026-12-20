"""Shared logic for the web app and the MCP server.

`Hub` lives for the whole process: the HTTP client, settings, rate limiters and short
caches. `Workspace` wraps one database session and knows how to turn a zone id into a
Cloudflare client for the connection that owns that zone, and how to log changes.
"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncGenerator, Awaitable, Callable, Hashable, Iterable
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Literal

import httpx
import msgspec
from async_utils.lru import TTLLRU
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine, AsyncSession

from . import cloudflare as cfapi
from .cloudflare import (
    EVENT_EXTRAS,
    Cloudflare,
    CloudflareError,
    DnsRecord,
    NotConnected,
    RateLimiter,
    StatusHistory,
    StatusSummary,
    Zone,
)
from .config import Settings
from .models import Change, Connection, ZoneLink, orm_registry
from .rdap import Registration

Source = Literal["web", "mcp"]


class UnknownZone(Exception):
    """No stored connection can see this zone."""


class UnknownConnection(Exception):
    pass


class MissingPermission(Exception):
    """The token lacks a permission a feature needs. Shown as a clear state, not a raw error."""

    def __init__(self, permission: str) -> None:
        super().__init__(permission)
        self.permission = permission


@asynccontextmanager
async def needs(permission: str) -> AsyncGenerator[None]:
    """Turn Cloudflare's 401/403 inside the block into MissingPermission(permission)."""
    try:
        yield
    except CloudflareError as exc:
        if exc.status in (401, 403):
            raise MissingPermission(permission) from exc
        raise


class Cached[K: Hashable, V]:
    """A short-lived cache (async-utils' TTLLRU) that also shares in-flight loads.

    Two requests asking for the same key while it loads wait for one Cloudflare call.
    """

    def __init__(self, ttl: float, maxsize: int = 512) -> None:
        self.ttl = ttl
        self.maxsize = maxsize
        self.store: TTLLRU[K, V] = TTLLRU(maxsize, ttl)
        self.loading: dict[K, asyncio.Task[V]] = {}
        self.generation = 0

    def peek(self, key: K) -> V | None:
        return self.store.get(key, None)

    def put(self, key: K, value: V) -> V:
        self.store[key] = value
        return value

    async def get(self, key: K, load: Callable[[], Awaitable[V]], *, fresh: bool = False) -> V:
        if not fresh and (hit := self.store.get(key, None)) is not None:
            return hit
        task = None if fresh else self.loading.get(key)
        if task is None:
            generation = self.generation

            async def run() -> V:
                try:
                    value = await load()
                    if generation == self.generation:
                        self.store[key] = value
                    return value
                finally:
                    if self.loading.get(key) is task:
                        del self.loading[key]

            task = asyncio.create_task(run())
            self.loading[key] = task
        return await asyncio.shield(task)

    def drop(self, key: K) -> None:
        self.store.remove(key)
        self.loading.pop(key, None)

    def clear(self) -> None:
        self.generation += 1
        self.store = TTLLRU(self.maxsize, self.ttl)
        self.loading.clear()


class ZoneEntry(Zone, kw_only=True):
    """A zone plus which stored connection it came from."""

    connection_id: int
    connection_label: str
    pinned: bool = False


class ConnectionProblem(msgspec.Struct):
    connection_id: int
    label: str
    message: str


class ZoneList(msgspec.Struct):
    zones: list[ZoneEntry]
    errors: list[ConnectionProblem] = []


class RecordHit(msgspec.Struct):
    zone_id: str
    zone_name: str
    connection_label: str
    record: DnsRecord


class SearchResult(msgspec.Struct):
    query: str
    zones: list[ZoneEntry]
    records: list[RecordHit]
    total_records: int
    unavailable: list[str]


@dataclass
class Hub:
    http: httpx.AsyncClient
    settings: Settings
    limiters: dict[int, RateLimiter] = field(default_factory=dict[int, RateLimiter])
    zones: Cached[int, list[Zone]] = field(default_factory=lambda: Cached[int, list[Zone]](60))
    dns: Cached[str, list[DnsRecord]] = field(default_factory=lambda: Cached[str, list[DnsRecord]](60))
    # Typing "exam", "examp", "exampl" repeats work; each answer is kept for a few seconds.
    searches: Cached[str, SearchResult] = field(default_factory=lambda: Cached[str, SearchResult](15, 256))
    names: dict[str, str] = field(default_factory=dict[str, str])
    status: Cached[str, StatusSummary] = field(default_factory=lambda: Cached[str, StatusSummary](120, 4))
    status_history: Cached[str, StatusHistory] = field(default_factory=lambda: Cached[str, StatusHistory](300, 4))
    # Registry facts barely change; six hours keeps RDAP servers happy.
    registrations: Cached[str, Registration] = field(default_factory=lambda: Cached[str, Registration](6 * 3600, 256))
    # Extra security event fields Cloudflare accepted last time, so later queries skip the probing.
    event_fields: tuple[str, ...] = EVENT_EXTRAS

    def limiter(self, connection_id: int) -> RateLimiter:
        return self.limiters.setdefault(connection_id, RateLimiter())

    def forget_dns(self, zone_id: str) -> None:
        self.dns.drop(zone_id)
        self.searches.clear()


def expiry(seconds: int | None) -> datetime | None:
    return datetime.now(UTC) + timedelta(seconds=seconds) if seconds else None


def plural(n: int, word: str) -> str:
    return f"{n} {word}{'' if n == 1 else 's'}"


async def gather_limited[T](jobs: Iterable[Callable[[], Awaitable[T]]], limit: int = 8) -> list[T]:
    """Run jobs concurrently, at most `limit` at a time, keeping their order."""
    gate = asyncio.Semaphore(limit)

    async def run(job: Callable[[], Awaitable[T]]) -> T:
        async with gate:
            return await job()

    return await asyncio.gather(*(run(job) for job in jobs))


class Workspace:
    def __init__(self, hub: Hub, session: AsyncSession, source: Source = "web") -> None:
        self.hub = hub
        self.session = session
        self.source: Source = source
        self._owners: dict[str, tuple[str, str]] = {}

    # ----- connections -----

    async def connections(self) -> list[Connection]:
        rows = await self.session.scalars(select(Connection).order_by(Connection.id))
        return list(rows)

    async def connection(self, connection_id: int) -> Connection:
        conn = await self.session.get(Connection, connection_id)
        if conn is None:
            raise UnknownConnection
        return conn

    async def client(self, conn: Connection) -> Cloudflare:
        """A client for one connection. OAuth tokens are refreshed shortly before they expire."""
        expiring = conn.expires_at and conn.expires_at < datetime.now(UTC) + timedelta(minutes=2)
        if conn.kind == "oauth" and expiring and conn.refresh_token:
            oauth = self.hub.settings.oauth
            tokens = await cfapi.exchange_code(
                self.hub.http,
                client_id=oauth.client_id,
                client_secret=oauth.client_secret,
                form={"grant_type": "refresh_token", "refresh_token": conn.refresh_token},
            )
            conn.access_token = tokens.access_token
            conn.refresh_token = tokens.refresh_token or conn.refresh_token
            conn.expires_at = expiry(tokens.expires_in)
            await self.session.commit()
        return Cloudflare(self.hub.http, conn.access_token, self.hub.limiter(conn.id))

    def forget_connection(self, connection_id: int) -> None:
        self.hub.zones.drop(connection_id)
        self.hub.limiters.pop(connection_id, None)

    async def check(self, conn: Connection) -> Connection:
        """Ask Cloudflare whether the credential still works and how many zones it sees."""
        try:
            cf = await self.client(conn)
            if conn.kind == "token":
                status = await cf.verify_token()
                if status.status != "active":
                    raise CloudflareError(400, f"Token is {status.status}")
            zones = await cf.zones()
        except (CloudflareError, httpx.HTTPError) as exc:
            conn.status = "error"
            conn.error = (exc.message if isinstance(exc, CloudflareError) else str(exc))[:500]
        else:
            self.hub.zones.put(conn.id, zones)
            await self.remember(conn, zones)
            conn.status = "ok"
            conn.error = ""
            method = "API token" if conn.kind == "token" else "Cloudflare sign-in"
            conn.detail = f"{method}, {plural(len(zones), 'domain')}"
        conn.checked_at = datetime.now(UTC)
        await self.session.commit()
        return conn

    # ----- zones -----

    async def _zones_for(self, conn: Connection, refresh: bool) -> list[Zone]:
        async def load() -> list[Zone]:
            return await (await self.client(conn)).zones()

        return await self.hub.zones.get(conn.id, load, fresh=refresh)

    async def remember(self, conn: Connection, zones: list[Zone]) -> None:
        """Store which connection each zone belongs to. The first connection to see a zone keeps it."""
        ids = [z.id for z in zones]
        if not ids:
            return
        existing = {
            link.zone_id: link for link in await self.session.scalars(select(ZoneLink).where(ZoneLink.zone_id.in_(ids)))
        }
        owners = {c.id for c in await self.connections()}
        for z in zones:
            self.hub.names[z.id] = z.name
            link = existing.get(z.id)
            if link is None:
                self.session.add(
                    ZoneLink(
                        zone_id=z.id,
                        name=z.name,
                        account_id=z.account.id,
                        account_name=z.account.name,
                        connection_id=conn.id,
                    )
                )
            elif link.connection_id not in owners or link.connection_id == conn.id:
                link.connection_id = conn.id
                link.name = z.name
                link.account_id = z.account.id
                link.account_name = z.account.name
        await self.session.flush()

    async def zone_list(self, refresh: bool = False) -> ZoneList:
        """Zones from every connection. A connection that fails is reported, the rest still show."""
        conns = await self.connections()
        if not conns:
            raise NotConnected

        async def load(conn: Connection) -> list[Zone] | str:
            try:
                return await self._zones_for(conn, refresh)
            except CloudflareError as exc:
                return exc.message
            except httpx.HTTPError as exc:
                return str(exc) or "Network error"

        results = await asyncio.gather(*(load(c) for c in conns))
        out: list[ZoneEntry] = []
        errors: list[ConnectionProblem] = []
        for conn, result in zip(conns, results, strict=True):
            if isinstance(result, str):
                errors.append(ConnectionProblem(conn.id, conn.label, result))
            else:
                await self.remember(conn, result)
        links = {link.zone_id: link for link in await self.session.scalars(select(ZoneLink))}
        labels = {c.id: c.label for c in conns}
        seen: set[str] = set()
        for conn, result in zip(conns, results, strict=True):
            if isinstance(result, str):
                continue
            for z in result:
                link = links.get(z.id)
                if z.id in seen or (link and link.connection_id != conn.id):
                    continue
                seen.add(z.id)
                fields = msgspec.structs.asdict(z)
                out.append(
                    ZoneEntry(
                        **fields,
                        connection_id=conn.id,
                        connection_label=labels[conn.id],
                        pinned=bool(link and link.pinned),
                    )
                )
        await self.session.commit()
        out.sort(key=lambda e: not e.pinned)  # stable: pinned first, otherwise Cloudflare's order
        return ZoneList(zones=out, errors=errors)

    async def link(self, zone_id: str) -> ZoneLink:
        link = await self.session.scalar(select(ZoneLink).where(ZoneLink.zone_id == zone_id))
        if link is None:
            # Maybe a zone was added on Cloudflare since the last look.
            await self.zone_list(refresh=True)
            link = await self.session.scalar(select(ZoneLink).where(ZoneLink.zone_id == zone_id))
        if link is None:
            raise UnknownZone
        return link

    async def client_for_zone(self, zone_id: str) -> Cloudflare:
        link = await self.link(zone_id)
        conn = await self.session.get(Connection, link.connection_id)
        if conn is None:
            raise UnknownZone
        return await self.client(conn)

    async def clients_for(self, zone_ids: Iterable[str]) -> dict[str, Cloudflare]:
        """Clients for many zones at once. DB work happens here, so callers can fan out to Cloudflare freely."""
        wanted = set(zone_ids)
        links = list(await self.session.scalars(select(ZoneLink).where(ZoneLink.zone_id.in_(wanted))))
        missing = wanted - {link.zone_id for link in links}
        if missing:
            await self.zone_list(refresh=True)
            links = list(await self.session.scalars(select(ZoneLink).where(ZoneLink.zone_id.in_(wanted))))
        by_conn: dict[int, Cloudflare] = {}
        out: dict[str, Cloudflare] = {}
        for link in links:
            if link.connection_id not in by_conn:
                conn = await self.session.get(Connection, link.connection_id)
                if conn is None:
                    continue
                by_conn[link.connection_id] = await self.client(conn)
            out[link.zone_id] = by_conn[link.connection_id]
        if len(out) < len(wanted):
            raise UnknownZone
        return out

    async def zone_name(self, zone_id: str) -> str:
        if zone_id not in self.hub.names:
            self.hub.names[zone_id] = (await self.link(zone_id)).name
        return self.hub.names[zone_id]

    async def records(self, zone_id: str, cf: Cloudflare | None = None, fresh: bool = False) -> list[DnsRecord]:
        """DNS records of a zone, cached for a minute so search and previews don't refetch."""

        async def load() -> list[DnsRecord]:
            client = cf or await self.client_for_zone(zone_id)
            return await client.dns_records(zone_id)

        return await self.hub.dns.get(zone_id, load, fresh=fresh)

    async def records_many(
        self, clients: dict[str, Cloudflare], fresh: bool = False
    ) -> dict[str, list[DnsRecord] | None]:
        """Records for many zones, six at a time. A zone that can't be read maps to None."""

        def loader(zone_id: str, cf: Cloudflare) -> Callable[[], Awaitable[list[DnsRecord] | None]]:
            async def load() -> list[DnsRecord] | None:
                try:
                    return await self.records(zone_id, cf, fresh=fresh)
                except (CloudflareError, httpx.HTTPError):
                    return None

            return load

        ids = list(clients)
        lists = await gather_limited([loader(z, clients[z]) for z in ids], limit=6)
        return dict(zip(ids, lists, strict=True))

    # ----- search -----

    async def search(self, query: str, max_zones: int = 20, max_records: int = 60) -> SearchResult:
        """Zones by name and DNS records by name, content or comment, across every connection."""
        needle = query.strip().lower()

        async def run() -> SearchResult:
            listing = await self.zone_list()
            zones = listing.zones
            clients = await self.clients_for(z.id for z in zones)

            by_zone = await self.records_many(clients)
            record_lists = [by_zone[z.id] for z in zones]
            hits: list[RecordHit] = []
            unavailable = [e.label for e in listing.errors]
            for zone, records in zip(zones, record_lists, strict=True):
                if records is None:
                    unavailable.append(zone.name)
                    continue
                hits.extend(
                    RecordHit(zone.id, zone.name, zone.connection_label, rec)
                    for rec in records
                    if needle in rec.name.lower()
                    or needle in rec.content.lower()
                    or needle in (rec.comment or "").lower()
                )
            hits.sort(
                key=lambda h: (not h.record.name.lower().startswith(needle), h.zone_name, h.record.name, h.record.type)
            )
            return SearchResult(
                query=query,
                zones=[z for z in zones if needle in z.name.lower()][:max_zones],
                records=hits[:max_records],
                total_records=len(hits),
                unavailable=unavailable,
            )

        return await self.hub.searches.get(needle, run)

    # ----- activity -----

    async def log(
        self, zone: str, action: str, detail: str, *, commit: bool = True, connection: str | None = None
    ) -> None:
        """Add a row to the audit log. `zone` is a zone name, or "" for app-level changes."""
        zone_id, label = await self._whose(zone) if zone else ("", "")
        self.session.add(
            Change(
                zone=zone,
                action=action,
                detail=detail[:2000],
                source=self.source,
                zone_id=zone_id,
                connection=(connection if connection is not None else label)[:100],
            )
        )
        if commit:
            await self.session.commit()

    async def _whose(self, zone: str) -> tuple[str, str]:
        """(zone id, connection label) for a zone name, remembered for this request."""
        if zone not in self._owners:
            row = (
                await self.session.execute(
                    select(ZoneLink.zone_id, Connection.label)
                    .join(Connection, Connection.id == ZoneLink.connection_id)
                    .where(ZoneLink.name == zone)
                )
            ).first()
            self._owners[zone] = (row[0], row[1]) if row else ("", "")
        return self._owners[zone]


# ---------- schema ----------

# Columns added after the first release. create_all doesn't alter existing tables, so add them here.
_COLUMNS: list[tuple[str, str, str, str | None]] = [
    ("connection", "detail", "varchar(200) NOT NULL DEFAULT ''", "UPDATE connection SET detail = label"),
    ("connection", "status", "varchar(10) NOT NULL DEFAULT 'ok'", None),
    ("connection", "error", "varchar(500) NOT NULL DEFAULT ''", None),
    ("connection", "checked_at", "timestamp with time zone", None),
    ("change", "source", "varchar(10) NOT NULL DEFAULT 'web'", None),
    (
        "change",
        "zone_id",
        "varchar(32) NOT NULL DEFAULT ''",
        "UPDATE change c SET zone_id = l.zone_id FROM zone_link l WHERE c.zone = l.name",
    ),
    (
        "change",
        "connection",
        "varchar(100) NOT NULL DEFAULT ''",
        "UPDATE change c SET connection = n.label FROM zone_link l JOIN connection n ON n.id = l.connection_id"
        " WHERE c.zone_id = l.zone_id AND c.zone_id <> ''",
    ),
]
# Indexes on columns that existed before the model declared them.
_INDEXES = ["CREATE INDEX IF NOT EXISTS ix_change_action ON change (action)"]


async def _migrate(conn: AsyncConnection) -> None:
    await conn.run_sync(orm_registry.metadata.create_all)
    for table, column, ddl, backfill in _COLUMNS:
        exists = await conn.scalar(
            text("SELECT 1 FROM information_schema.columns WHERE table_name = :t AND column_name = :c"),
            {"t": table, "c": column},
        )
        if not exists:
            await conn.execute(text(f'ALTER TABLE "{table}" ADD COLUMN "{column}" {ddl}'))
            if backfill:
                await conn.execute(text(backfill))
    for ddl in _INDEXES:
        await conn.execute(text(ddl))


async def prepare_database(engine: AsyncEngine) -> None:
    """Create tables and add newer columns. Safe to run on every start."""
    async with engine.begin() as conn:
        # Two processes (web and MCP) may start together; serialize the schema work.
        await conn.execute(text("SELECT pg_advisory_xact_lock(81906)"))
        await _migrate(conn)
