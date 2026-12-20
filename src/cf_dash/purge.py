"""Which cache purge methods a zone's plan allows, and how to validate the inputs."""

from __future__ import annotations

import re
from typing import Literal

import msgspec

from .cloudflare import PurgeBody

PurgeKind = Literal["files", "hosts", "prefixes", "tags"]
KINDS: tuple[PurgeKind, ...] = ("files", "hosts", "prefixes", "tags")
LABELS: dict[PurgeKind, str] = {"files": "URLs", "hosts": "Hostnames", "prefixes": "Prefixes", "tags": "Cache tags"}

# Since April 2025 Cloudflare offers purge by URL, hostname, tag and prefix on every plan
# (changelog 2025-04-01 "purge for all"). Before that, hostname/tag/prefix were Enterprise only.
# Plans are listed so a future change only needs this table; unknown plans are allowed and
# Cloudflare has the final say.
PLAN_SUPPORT: dict[str, frozenset[PurgeKind]] = {
    "free": frozenset(KINDS),
    "pro": frozenset(KINDS),
    "business": frozenset(KINDS),
    "enterprise": frozenset(KINDS),
}
# Values per request. Cloudflare's own cap is higher on some plans; 30 is safe on all of them.
PER_REQUEST = 30
RECENT_KEEP = 8

_HOST = re.compile(r"^(?=.{1,253}$)([A-Za-z0-9_*]([A-Za-z0-9_-]{0,61}[A-Za-z0-9_])?\.)+[A-Za-z0-9-]{2,63}$")
_PREFIX = re.compile(r"^[A-Za-z0-9.-]+\.[A-Za-z0-9-]{2,63}(/[^\s]*)?$")
_URL = re.compile(r"^https?://\S+$")
_TAG = re.compile(r"^[^\s,]{1,1024}$")


class PurgeOption(msgspec.Struct):
    kind: PurgeKind
    label: str
    allowed: bool
    reason: str
    limit: int


def options(plan: str, plan_name: str) -> list[PurgeOption]:
    allowed = PLAN_SUPPORT.get(plan, frozenset(KINDS))
    return [
        PurgeOption(
            kind,
            LABELS[kind],
            kind in allowed,
            "" if kind in allowed else f"{LABELS[kind]} purge isn't part of the {plan_name} plan",
            PER_REQUEST,
        )
        for kind in KINDS
    ]


def invalid(kind: PurgeKind, value: str) -> bool:
    match kind:
        case "files":
            return not _URL.match(value)
        case "hosts":
            return not _HOST.match(value)
        case "prefixes":
            return value.startswith(("http://", "https://")) or not _PREFIX.match(value)
        case "tags":
            return not _TAG.match(value)


def prepare(kind: PurgeKind, raw: list[str]) -> tuple[list[str], PurgeBody]:
    """Clean and check the values for one kind of purge. Raises ValueError with a readable message."""
    values = list(dict.fromkeys(v.strip() for v in raw if v.strip()))
    if not values:
        raise ValueError(f"Give at least one of: {LABELS[kind].lower()}")
    if len(values) > PER_REQUEST:
        raise ValueError(f"Cloudflare takes up to {PER_REQUEST} {LABELS[kind].lower()} per purge")
    bad = [v for v in values if invalid(kind, v)]
    if bad:
        raise ValueError(f"Not valid {LABELS[kind].lower()}: {', '.join(bad[:3])}")
    body: PurgeBody
    match kind:
        case "files":
            body = {"files": values}
        case "hosts":
            body = {"hosts": values}
        case "prefixes":
            body = {"prefixes": values}
        case "tags":
            body = {"tags": values}
    return values, body
