"""Bulk DNS work: many records, possibly in many zones, each item on its own.

One failure never stops the rest. Every success is logged as its own change. Shared by
the web routes, templates and the MCP server.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable, Sequence
from typing import Literal

import httpx
import msgspec

from .cloudflare import Cloudflare, CloudflareError, DnsRecord, DnsRecordBody, DnsRecordChange
from .core import Workspace, gather_limited

MatchMode = Literal["exact", "contains"]


class ItemResult(msgspec.Struct, omit_defaults=True):
    zone_id: str
    zone_name: str
    label: str
    ok: bool
    error: str = ""
    record_id: str | None = None
    record: DnsRecord | None = None
    skipped: bool = False


class BulkResult(msgspec.Struct):
    results: list[ItemResult]
    succeeded: int
    failed: int
    skipped: int = 0


class Logged(msgspec.Struct):
    action: str
    detail: str


def qualify(name: str, zone: str) -> str:
    """Turn '@', 'www' or 'www.example.com' into a full name inside `zone`."""
    name = name.strip().rstrip(".")
    if name in ("", "@"):
        return zone
    if name == zone or name.endswith("." + zone):
        return name
    return f"{name}.{zone}"


def fill(text: str, zone: str, sub: str = "") -> str:
    """Replace {domain} and {sub} placeholders."""
    return text.replace("{domain}", zone).replace("{sub}", sub)


def summary(rec: DnsRecord) -> str:
    return f"{rec.type} {rec.name} → {rec.content}"


def body_summary(body: DnsRecordBody) -> str:
    return f"{body['type']} {body['name']} → {body['content']}"


def replaced(content: str, find: str, replace: str, mode: MatchMode) -> str:
    return replace if mode == "exact" else content.replace(find, replace)


def matches(rec: DnsRecord, find: str, mode: MatchMode, rtype: str | None) -> bool:
    if rtype and rec.type != rtype:
        return False
    return rec.content == find if mode == "exact" else find.lower() in rec.content.lower()


type Job = Callable[[], Awaitable[tuple[ItemResult, Logged | None]]]


def failure(zone_id: str, zone_name: str, label: str, exc: Exception, record_id: str | None = None) -> ItemResult:
    message = exc.message if isinstance(exc, CloudflareError) else (str(exc) or "Network error")
    return ItemResult(zone_id, zone_name, label, ok=False, error=message, record_id=record_id)


async def run(workspace: Workspace, jobs: Sequence[Job], touched: set[str]) -> BulkResult:
    """Run jobs a few at a time, then log every success as its own change."""
    outcomes = await gather_limited(jobs, limit=6)
    for zone_id in touched:
        workspace.hub.forget_dns(zone_id)
    for result, change in outcomes:
        if change is not None:
            await workspace.log(result.zone_name, change.action, change.detail, commit=False)
    await workspace.session.commit()
    results = [r for r, _ in outcomes]
    skipped = sum(r.skipped for r in results)
    ok = sum(r.ok for r in results) - skipped
    return BulkResult(results=results, succeeded=ok, failed=len(results) - ok - skipped, skipped=skipped)


def skipped_job(zone_id: str, zone_name: str, label: str, reason: str) -> Job:
    """A no-op that still shows up in the results, e.g. a record that's already there."""

    async def job() -> tuple[ItemResult, Logged | None]:
        return ItemResult(zone_id, zone_name, label, ok=True, error=reason, skipped=True), None

    return job


def create_job(cf: Cloudflare, zone_id: str, zone_name: str, body: DnsRecordBody, note: str) -> Job:
    async def job() -> tuple[ItemResult, Logged | None]:
        label = body_summary(body)
        try:
            rec = await cf.create_dns(zone_id, body)
        except (CloudflareError, httpx.HTTPError) as exc:
            return failure(zone_id, zone_name, label, exc), None
        return (
            ItemResult(zone_id, zone_name, summary(rec), ok=True, record_id=rec.id, record=rec),
            Logged("dns.create", f"{note}{summary(rec)}"),
        )

    return job


def update_job(
    cf: Cloudflare,
    zone_id: str,
    zone_name: str,
    record_id: str,
    change: DnsRecordChange,
    note: str,
    expected: str | None = None,
) -> Job:
    """Patch one record. With `expected`, the record must still have that content (it was previewed)."""

    async def job() -> tuple[ItemResult, Logged | None]:
        label = record_id
        try:
            if expected is not None:
                current = await cf.dns_record(zone_id, record_id)
                label = summary(current)
                if current.content != expected:
                    return ItemResult(
                        zone_id,
                        zone_name,
                        label,
                        ok=False,
                        error="Changed since the preview, skipped",
                        record_id=record_id,
                    ), None
            rec = await cf.update_dns(zone_id, record_id, change)
        except (CloudflareError, httpx.HTTPError) as exc:
            return failure(zone_id, zone_name, label, exc, record_id), None
        detail = ", ".join(f"{k} {v}" for k, v in change.items())
        return (
            ItemResult(zone_id, zone_name, summary(rec), ok=True, record_id=rec.id, record=rec),
            Logged("dns.update", f"{note}{rec.type} {rec.name}: {detail}"),
        )

    return job


def delete_job(
    cf: Cloudflare, zone_id: str, zone_name: str, record_id: str, note: str, expected: str | None = None
) -> Job:
    async def job() -> tuple[ItemResult, Logged | None]:
        label = record_id
        try:
            current = await cf.dns_record(zone_id, record_id)
            label = summary(current)
            if expected is not None and current.content != expected:
                return ItemResult(
                    zone_id, zone_name, label, ok=False, error="Changed since the preview, skipped", record_id=record_id
                ), None
            await cf.delete_dns(zone_id, record_id)
        except (CloudflareError, httpx.HTTPError) as exc:
            return failure(zone_id, zone_name, label, exc, record_id), None
        return (
            ItemResult(zone_id, zone_name, label, ok=True, record_id=record_id),
            Logged("dns.delete", f"{note}{label}"),
        )

    return job


async def zone_names(workspace: Workspace, zone_ids: Sequence[str]) -> dict[str, str]:
    return {zone_id: await workspace.zone_name(zone_id) for zone_id in zone_ids}
