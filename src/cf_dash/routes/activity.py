"""The audit log: every change made through this app, from the web UI or the MCP server."""

from __future__ import annotations

import csv
import io
from datetime import UTC, datetime
from typing import Annotated, Literal

import msgspec
from litestar import Controller, Response, get
from litestar.di import NamedDependency, Provide
from litestar.params import FromQuery, QueryParameter
from sqlalchemy import ColumnElement, Select, and_, func, or_, select
from sqlalchemy.orm import InstrumentedAttribute

from ..core import Workspace
from ..models import Change

Source = Literal["web", "mcp"]
Category = Literal["dns", "settings", "cache", "security", "redirects", "domain", "connections", "templates"]

# Which actions belong to each category. A trailing "." matches every action starting with it.
CATEGORIES: dict[Category, tuple[str, tuple[str, ...]]] = {
    "dns": ("DNS", ("dns.",)),
    "settings": ("Settings", ("setting",)),
    "cache": ("Cache", ("purge",)),
    "security": ("Security", ("firewall", "access_rule")),
    "redirects": ("Redirects", ("redirect",)),
    "domain": ("Domain", ("zone",)),
    "connections": ("Connections", ("connection.",)),
    "templates": ("Templates", ("template.",)),
}
EXPORT_LIMIT = 20000


def category_of(action: str) -> str:
    for key, (_, patterns) in CATEGORIES.items():
        if any(action.startswith(p) if p.endswith(".") else action == p for p in patterns):
            return key
    return "other"


class ChangeOut(msgspec.Struct):
    at: datetime
    zone: str
    action: str
    detail: str
    source: str


class AuditEntry(msgspec.Struct):
    id: int
    at: datetime
    zone: str
    zone_id: str
    action: str
    category: str
    detail: str
    source: str
    connection: str


class AuditPage(msgspec.Struct):
    items: list[AuditEntry]
    # Pass as `before` to get the next (older) page; null when this is the last page.
    next_before: int | None


class Count(msgspec.Struct):
    key: str
    label: str
    count: int


class AuditFacets(msgspec.Struct):
    total: int
    oldest: datetime | None
    zones: list[Count]
    sources: list[Count]
    categories: list[Count]
    connections: list[Count]


class AuditFilter(msgspec.Struct):
    zone: str | None
    source: Source | None
    category: Category | None
    connection: str | None
    q: str | None
    since: datetime | None
    until: datetime | None

    def apply(self, query: Select[Change]) -> Select[Change]:
        conditions: list[ColumnElement[bool]] = []
        if self.zone is not None:
            conditions.append(Change.zone == ("" if self.zone == "-" else self.zone))
        if self.source:
            conditions.append(Change.source == self.source)
        if self.connection:
            conditions.append(Change.connection == self.connection)
        if self.category:
            _, patterns = CATEGORIES[self.category]
            conditions.append(
                or_(*(Change.action.startswith(p) if p.endswith(".") else Change.action == p for p in patterns))
            )
        if self.q:
            needle = f"%{escape_like(self.q)}%"
            conditions.append(
                or_(
                    Change.detail.ilike(needle, escape="\\"),
                    Change.zone.ilike(needle, escape="\\"),
                    Change.connection.ilike(needle, escape="\\"),
                )
            )
        if self.since:
            conditions.append(Change.created_at >= self.since)
        if self.until:
            conditions.append(Change.created_at < self.until)
        return query.where(and_(*conditions)) if conditions else query


def escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


async def provide_filter(
    zone: Annotated[str | None, QueryParameter(max_length=255, description='Zone name, or "-" for app-wide')] = None,
    source: FromQuery[Source | None] = None,
    category: FromQuery[Category | None] = None,
    connection: Annotated[str | None, QueryParameter(max_length=100)] = None,
    q: Annotated[str | None, QueryParameter(max_length=200)] = None,
    since: FromQuery[datetime | None] = None,
    until: FromQuery[datetime | None] = None,
) -> AuditFilter:
    return AuditFilter(zone or None, source, category, connection or None, (q or "").strip() or None, since, until)


def entry(r: Change) -> AuditEntry:
    return AuditEntry(
        r.id, r.created_at, r.zone, r.zone_id, r.action, category_of(r.action), r.detail, r.source, r.connection
    )


def safe_cell(value: str) -> str:
    """Stop spreadsheet apps from running a cell as a formula."""
    return f"'{value}" if value[:1] in ("=", "+", "-", "@", "\t", "\r") else value


class ActivityController(Controller):
    path = "/api/activity"
    tags = ["activity"]

    @get()
    async def list_activity(
        self,
        workspace: NamedDependency[Workspace],
        zone: FromQuery[str | None] = None,
        limit: Annotated[int, QueryParameter(ge=1, le=500)] = 100,
    ) -> list[ChangeOut]:
        """Latest changes, optionally for one zone. Used by a zone's Overview."""
        query = select(Change).order_by(Change.id.desc()).limit(limit)
        if zone:
            query = query.where(Change.zone == zone)
        rows = await workspace.session.scalars(query)
        return [
            ChangeOut(at=r.created_at, zone=r.zone, action=r.action, detail=r.detail, source=r.source) for r in rows
        ]


class AuditController(Controller):
    path = "/api/audit"
    tags = ["activity"]
    dependencies = {"filters": Provide(provide_filter)}

    @get()
    async def page(
        self,
        workspace: NamedDependency[Workspace],
        filters: NamedDependency[AuditFilter],
        before: Annotated[int | None, QueryParameter(ge=1, description="Only entries older than this id")] = None,
        limit: Annotated[int, QueryParameter(ge=1, le=200)] = 50,
    ) -> AuditPage:
        """One page of the audit log, newest first, with filters."""
        query = filters.apply(select(Change)).order_by(Change.id.desc()).limit(limit + 1)
        if before is not None:
            query = query.where(Change.id < before)
        rows = list(await workspace.session.scalars(query))
        more = len(rows) > limit
        rows = rows[:limit]
        return AuditPage([entry(r) for r in rows], rows[-1].id if more and rows else None)

    @get("/facets")
    async def facets(self, workspace: NamedDependency[Workspace]) -> AuditFacets:
        """What there is to filter by, with counts."""
        session = workspace.session
        total, oldest = (await session.execute(select(func.count(Change.id), func.min(Change.created_at)))).one()

        async def counts(column: InstrumentedAttribute[str]) -> list[tuple[str, int]]:
            rows = await session.execute(select(column, func.count()).group_by(column).order_by(func.count().desc()))
            return [(key, n) for key, n in rows]

        zones = [Count(z or "-", z or "App-wide", n) for z, n in await counts(Change.zone)]
        sources = [Count(s, "MCP" if s == "mcp" else s.capitalize(), n) for s, n in await counts(Change.source)]
        connections = [Count(c, c, n) for c, n in await counts(Change.connection) if c]
        by_category: dict[str, int] = {}
        for action, n in await counts(Change.action):
            key = category_of(action)
            by_category[key] = by_category.get(key, 0) + n
        labels: dict[str, str] = {k: label for k, (label, _) in CATEGORIES.items()} | {"other": "Other"}
        categories = [Count(k, labels[k], n) for k, n in sorted(by_category.items(), key=lambda kv: -kv[1])]
        return AuditFacets(total, oldest, zones, sources, categories, connections)

    @get("/export", media_type="text/csv")
    async def export(
        self, workspace: NamedDependency[Workspace], filters: NamedDependency[AuditFilter]
    ) -> Response[str]:
        """The filtered log as CSV, newest first, up to 20,000 rows."""
        query = filters.apply(select(Change)).order_by(Change.id.desc()).limit(EXPORT_LIMIT)
        out = io.StringIO()
        writer = csv.writer(out)
        writer.writerow(["time (UTC)", "zone", "action", "detail", "source", "connection"])
        for r in await workspace.session.scalars(query):
            at = r.created_at.astimezone(UTC).strftime("%Y-%m-%d %H:%M:%S")
            writer.writerow([at, *(safe_cell(v) for v in (r.zone, r.action, r.detail, r.source, r.connection))])
        stamp = datetime.now(UTC).strftime("%Y%m%d")
        return Response(
            out.getvalue(),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="cf-dash-audit-{stamp}.csv"'},
        )
