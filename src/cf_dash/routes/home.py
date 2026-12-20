"""Home screen extras: pinned zones and Cloudflare's own status."""

from __future__ import annotations

import httpx
import msgspec
from litestar import Controller, get, put
from litestar.di import NamedDependency
from litestar.params import JSONBody

from ..cloudflare import (
    STATUS_PAGE,
    CloudflareError,
    StatusComponent,
    StatusIncident,
    cloudflare_status,
    cloudflare_status_history,
)
from ..core import Workspace
from .deps import Ok, ZoneId


class PinIn(msgspec.Struct, forbid_unknown_fields=True):
    pinned: bool


class StatusOut(msgspec.Struct):
    # none | minor | major | critical | maintenance, or unknown when the status page can't be reached.
    indicator: str
    description: str
    incidents: list[StatusIncident]
    url: str = STATUS_PAGE


class ComponentOut(msgspec.Struct):
    name: str
    status: str
    description: str | None = None


class GroupOut(msgspec.Struct):
    name: str
    # The worst status of its components.
    status: str
    components: list[ComponentOut]


class StatusDetails(msgspec.Struct, kw_only=True):
    indicator: str
    description: str
    updated_at: str | None = None
    incidents: list[StatusIncident]
    maintenances: list[StatusIncident]
    groups: list[GroupOut]
    history: list[StatusIncident]
    history_available: bool = True
    url: str = STATUS_PAGE


SEVERITY = {"operational": 0, "under_maintenance": 1, "degraded_performance": 2, "partial_outage": 3, "major_outage": 4}
HISTORY_KEEP = 25
DONE = ("resolved", "postmortem", "completed")


def worst(statuses: list[str]) -> str:
    return max(statuses, key=lambda s: SEVERITY.get(s, 0), default="operational")


def group_components(components: list[StatusComponent]) -> list[GroupOut]:
    """Statuspage lists groups and their members flat; nest them, keeping the page's order."""
    ordered = sorted(components, key=lambda c: c.position)
    members: dict[str, list[ComponentOut]] = {c.id: [] for c in ordered if c.group}
    loose: list[ComponentOut] = []
    for c in ordered:
        if c.group:
            continue
        out = ComponentOut(c.name, c.status, c.description or None)
        if c.group_id in members:
            members[c.group_id].append(out)
        else:
            loose.append(out)
    groups = [GroupOut("Services", worst([c.status for c in loose]), loose)] if loose else []
    for c in ordered:
        if c.group and members[c.id]:
            groups.append(GroupOut(c.name, worst([m.status for m in members[c.id]]), members[c.id]))
    return groups


class PinController(Controller):
    path = "/api/zones/{zone_id:str}/pin"
    tags = ["zones"]

    @put()
    async def pin(self, zone_id: ZoneId, data: JSONBody[PinIn], workspace: NamedDependency[Workspace]) -> Ok:
        """Pin a zone to the top of the list. Stored here, nothing changes on Cloudflare."""
        link = await workspace.link(zone_id)
        link.pinned = data.pinned
        await workspace.session.commit()
        return Ok()


class StatusController(Controller):
    path = "/api/cloudflare-status"
    tags = ["status"]

    @get()
    async def status(self, workspace: NamedDependency[Workspace]) -> StatusOut:
        """Cloudflare's status from cloudflarestatus.com, cached for two minutes for everyone."""
        hub = workspace.hub
        try:
            summary = await hub.status.get("summary", lambda: cloudflare_status(hub.http))
        except (CloudflareError, httpx.HTTPError, msgspec.DecodeError):
            return StatusOut("unknown", "Couldn't reach cloudflarestatus.com", [])
        open_incidents = [i for i in summary.incidents if i.status not in DONE]
        return StatusOut(summary.status.indicator, summary.status.description, open_incidents)

    @get("/details")
    async def details(self, workspace: NamedDependency[Workspace]) -> StatusDetails:
        """Everything on cloudflarestatus.com: incidents, maintenance, components and recent history."""
        hub = workspace.hub
        try:
            summary = await hub.status.get("summary", lambda: cloudflare_status(hub.http))
        except (CloudflareError, httpx.HTTPError, msgspec.DecodeError):
            return StatusDetails(
                indicator="unknown",
                description="Couldn't reach cloudflarestatus.com",
                incidents=[],
                maintenances=[],
                groups=[],
                history=[],
                history_available=False,
            )
        open_incidents = [i for i in summary.incidents if i.status not in DONE]
        try:
            past = (await hub.status_history.get("history", lambda: cloudflare_status_history(hub.http))).incidents
            history = [i for i in past if i.status in DONE][:HISTORY_KEEP]
            available = True
        except (CloudflareError, httpx.HTTPError, msgspec.DecodeError):
            history, available = [], False
        return StatusDetails(
            indicator=summary.status.indicator,
            description=summary.status.description,
            updated_at=summary.page.updated_at,
            incidents=open_incidents,
            maintenances=[m for m in summary.scheduled_maintenances if m.status not in DONE],
            groups=group_components(summary.components),
            history=history,
            history_available=available,
        )
