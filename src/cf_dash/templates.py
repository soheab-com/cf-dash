"""DNS templates: render placeholders, compare with a zone's records, and plan what to add."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Annotated, Literal

import msgspec

from .bulk import fill, qualify
from .cloudflare import DnsRecord, DnsRecordBody

RecordType = Annotated[str, msgspec.Meta(pattern=r"^[A-Z]{1,10}$")]
# One label or a dotted name; placeholders allowed. '@' means the zone itself.
TemplateName = Annotated[str, msgspec.Meta(min_length=1, max_length=255, pattern=r"^[A-Za-z0-9_*@.{}-]+$")]


class TemplateRecord(msgspec.Struct, forbid_unknown_fields=True, omit_defaults=True):
    type: RecordType
    name: TemplateName
    content: Annotated[str, msgspec.Meta(min_length=1, max_length=4096)]
    ttl: Annotated[int, msgspec.Meta(ge=1, le=86400)] = 1
    proxied: bool | None = None
    priority: Annotated[int, msgspec.Meta(ge=0, le=65535)] | None = None
    comment: Annotated[str, msgspec.Meta(max_length=500)] | None = None

    def uses_sub(self) -> bool:
        return "{sub}" in self.name or "{sub}" in self.content

    def render(self, zone: str, sub: str) -> DnsRecordBody:
        body: DnsRecordBody = {
            "type": self.type,
            "name": qualify(fill(self.name, zone, sub), zone),
            "content": fill(self.content, zone, sub),
            "ttl": self.ttl,
        }
        if self.proxied is not None and self.type in ("A", "AAAA", "CNAME"):
            body["proxied"] = self.proxied
        if self.priority is not None:
            body["priority"] = self.priority
        if self.comment:
            body["comment"] = fill(self.comment, zone, sub)
        return body


class TemplateIn(msgspec.Struct, forbid_unknown_fields=True):
    name: Annotated[str, msgspec.Meta(min_length=1, max_length=100)]
    records: Annotated[list[TemplateRecord], msgspec.Meta(min_length=1, max_length=50)]
    description: Annotated[str, msgspec.Meta(max_length=500)] = ""


class TemplateFile(msgspec.Struct, forbid_unknown_fields=True):
    """The import/export format."""

    templates: Annotated[list[TemplateIn], msgspec.Meta(max_length=200)]
    format: Literal["cf-dash.templates"] = "cf-dash.templates"
    version: Literal[1] = 1


Status = Literal["new", "exists", "conflict"]


class PlanItem(msgspec.Struct):
    index: int
    record: DnsRecordBody
    status: Status
    conflicts: list[DnsRecord]


class ZonePlan(msgspec.Struct):
    zone_id: str
    zone_name: str
    items: list[PlanItem]
    error: str | None = None


def _norm_content(rtype: str, content: str) -> str:
    content = content.strip()
    if rtype == "TXT" and len(content) >= 2 and content[0] == content[-1] == '"':
        content = content[1:-1]
    return content.rstrip(".").lower() if rtype in ("CNAME", "MX", "NS", "PTR") else content


def classify(body: DnsRecordBody, existing: Sequence[DnsRecord]) -> tuple[Status, list[DnsRecord]]:
    """'exists' if an identical record is there, 'conflict' if the name already has a record that
    clashes (same name and type, or a CNAME on either side), otherwise 'new'."""
    name = body["name"].lower()
    same_name = [r for r in existing if r.name.lower() == name]
    for r in same_name:
        if r.type == body["type"] and _norm_content(r.type, r.content) == _norm_content(body["type"], body["content"]):
            return "exists", [r]
    clashes = [r for r in same_name if r.type == body["type"] or "CNAME" in (r.type, body["type"])]
    return ("conflict", clashes) if clashes else ("new", [])


def plan(records: Sequence[TemplateRecord], zone: str, sub: str, existing: Sequence[DnsRecord]) -> list[PlanItem]:
    items: list[PlanItem] = []
    for index, rec in enumerate(records):
        body = rec.render(zone, sub)
        status, conflicts = classify(body, existing)
        items.append(PlanItem(index, body, status, conflicts))
    return items
