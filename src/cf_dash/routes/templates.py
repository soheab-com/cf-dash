"""Saved DNS templates: create, edit, import/export, preview against zones and apply."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated

import msgspec
from litestar import Controller, MediaType, Response, delete, get, post, put
from litestar.di import NamedDependency
from litestar.exceptions import HTTPException, NotFoundException
from litestar.params import JSONBody, PathParameter
from sqlalchemy import select

from ..bulk import BulkResult, Job, body_summary, create_job, run, skipped_job, zone_names
from ..core import Workspace, plural
from ..models import DnsTemplate
from ..templates import TemplateFile, TemplateIn, TemplateRecord, ZonePlan, plan
from .deps import HEX32, Ok

TemplateId = Annotated[int, PathParameter(ge=1, description="Template id")]
Hex = Annotated[str, msgspec.Meta(pattern=HEX32)]
Sub = Annotated[str, msgspec.Meta(max_length=63, pattern=r"^[A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)*$")]


class TemplateOut(msgspec.Struct):
    id: int
    name: str
    description: str
    records: list[TemplateRecord]
    uses_sub: bool
    updated_at: datetime


class ImportOut(msgspec.Struct):
    created: int
    updated: int


class TargetIn(msgspec.Struct, forbid_unknown_fields=True):
    zone_ids: Annotated[list[Hex], msgspec.Meta(min_length=1, max_length=200)]
    sub: Sub = ""


class Pick(msgspec.Struct, forbid_unknown_fields=True):
    zone_id: Hex
    index: Annotated[int, msgspec.Meta(ge=0, lt=50)]


class ApplyIn(msgspec.Struct, forbid_unknown_fields=True):
    picks: Annotated[list[Pick], msgspec.Meta(min_length=1, max_length=2000)]
    sub: Sub = ""


def records_of(t: DnsTemplate) -> list[TemplateRecord]:
    return msgspec.convert(t.records, list[TemplateRecord])


def describe(t: DnsTemplate) -> TemplateOut:
    records = records_of(t)
    return TemplateOut(t.id, t.name, t.description, records, any(r.uses_sub() for r in records), t.updated_at)


def check_sub(records: list[TemplateRecord], sub: str) -> None:
    if any(r.uses_sub() for r in records) and not sub:
        raise HTTPException(status_code=400, detail="This template uses {sub}. Fill in the subdomain.")


async def _template(workspace: Workspace, template_id: int) -> DnsTemplate:
    t = await workspace.session.get(DnsTemplate, template_id)
    if t is None:
        raise NotFoundException("No such template")
    return t


async def _name_free(workspace: Workspace, name: str, own_id: int | None = None) -> None:
    other = await workspace.session.scalar(select(DnsTemplate).where(DnsTemplate.name == name))
    if other is not None and other.id != own_id:
        raise HTTPException(status_code=409, detail=f"A template called {name} already exists")


class TemplateController(Controller):
    path = "/api/templates"
    tags = ["templates"]

    @get()
    async def list_templates(self, workspace: NamedDependency[Workspace]) -> list[TemplateOut]:
        rows = await workspace.session.scalars(select(DnsTemplate).order_by(DnsTemplate.name))
        return [describe(t) for t in rows]

    @post()
    async def create(self, data: JSONBody[TemplateIn], workspace: NamedDependency[Workspace]) -> TemplateOut:
        name = data.name.strip()
        await _name_free(workspace, name)
        t = DnsTemplate(name=name, description=data.description.strip(), records=msgspec.to_builtins(data.records))
        workspace.session.add(t)
        await workspace.log(
            "", "template.save", f"Created template {name} ({plural(len(data.records), 'record')})", commit=False
        )
        await workspace.session.commit()
        return describe(t)

    @put("/{template_id:int}")
    async def update(
        self, template_id: TemplateId, data: JSONBody[TemplateIn], workspace: NamedDependency[Workspace]
    ) -> TemplateOut:
        t = await _template(workspace, template_id)
        name = data.name.strip()
        await _name_free(workspace, name, t.id)
        old = t.name
        t.name, t.description, t.records = name, data.description.strip(), msgspec.to_builtins(data.records)
        renamed = f" (was {old})" if old != name else ""
        await workspace.log("", "template.save", f"Edited template {name}{renamed}", commit=False)
        await workspace.session.commit()
        return describe(t)

    @delete("/{template_id:int}", status_code=200)
    async def remove(self, template_id: TemplateId, workspace: NamedDependency[Workspace]) -> Ok:
        t = await _template(workspace, template_id)
        await workspace.session.delete(t)
        await workspace.log("", "template.delete", f"Deleted template {t.name}", commit=False)
        await workspace.session.commit()
        return Ok()

    @get("/export", media_type=MediaType.JSON)
    async def export(self, workspace: NamedDependency[Workspace]) -> Response[bytes]:
        rows = await workspace.session.scalars(select(DnsTemplate).order_by(DnsTemplate.name))
        out = TemplateFile([TemplateIn(t.name, records_of(t), t.description) for t in rows])
        return Response(
            msgspec.json.format(msgspec.json.encode(out)),
            media_type=MediaType.JSON,
            headers={"Content-Disposition": 'attachment; filename="dns-templates.json"'},
        )

    @post("/import", status_code=200)
    async def import_templates(self, data: JSONBody[TemplateFile], workspace: NamedDependency[Workspace]) -> ImportOut:
        """Add templates from an export. A template with the same name is replaced."""
        created = updated = 0
        for item in data.templates:
            name = item.name.strip()
            t = await workspace.session.scalar(select(DnsTemplate).where(DnsTemplate.name == name))
            records = msgspec.to_builtins(item.records)
            if t is None:
                workspace.session.add(DnsTemplate(name=name, description=item.description, records=records))
                created += 1
            else:
                t.description, t.records = item.description, records
                updated += 1
        await workspace.log(
            "", "template.import", f"Imported templates: {created} new, {updated} replaced", commit=False
        )
        await workspace.session.commit()
        return ImportOut(created, updated)

    @post("/{template_id:int}/preview", status_code=200)
    async def preview(
        self, template_id: TemplateId, data: JSONBody[TargetIn], workspace: NamedDependency[Workspace]
    ) -> list[ZonePlan]:
        """What applying the template would add to each zone, and what's already there or clashes."""
        records = records_of(await _template(workspace, template_id))
        check_sub(records, data.sub)
        zone_ids = list(dict.fromkeys(data.zone_ids))
        clients = await workspace.clients_for(zone_ids)
        names = await zone_names(workspace, zone_ids)
        existing = await workspace.records_many(clients, fresh=True)
        out: list[ZonePlan] = []
        for zone_id in zone_ids:
            found = existing[zone_id]
            if found is None:
                out.append(ZonePlan(zone_id, names[zone_id], [], "Couldn't read this domain's records"))
            else:
                out.append(ZonePlan(zone_id, names[zone_id], plan(records, names[zone_id], data.sub, found)))
        return out

    @post("/{template_id:int}/apply", status_code=200)
    async def apply(
        self, template_id: TemplateId, data: JSONBody[ApplyIn], workspace: NamedDependency[Workspace]
    ) -> BulkResult:
        """Add the picked records. Records that already exist identically are skipped."""
        t = await _template(workspace, template_id)
        records = records_of(t)
        check_sub(records, data.sub)
        zone_ids = list(dict.fromkeys(p.zone_id for p in data.picks))
        clients = await workspace.clients_for(zone_ids)
        names = await zone_names(workspace, zone_ids)
        existing = await workspace.records_many(clients, fresh=True)
        jobs: list[Job] = []
        for pick in dict.fromkeys((p.zone_id, p.index) for p in data.picks):
            zone_id, index = pick
            if index >= len(records):
                raise HTTPException(status_code=400, detail="The template changed. Preview it again.")
            zone = names[zone_id]
            (item,) = plan([records[index]], zone, data.sub, existing[zone_id] or [])
            if item.status == "exists":
                jobs.append(skipped_job(zone_id, zone, body_summary(item.record), "Already there, skipped"))
            else:
                jobs.append(create_job(clients[zone_id], zone_id, zone, item.record, f"Template {t.name}: "))
        return await run(workspace, jobs, set(zone_ids))
