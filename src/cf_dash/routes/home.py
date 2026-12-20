"""Home screen extras: pinned zones and Cloudflare's own status."""

from __future__ import annotations

import httpx
import msgspec
from litestar import Controller, get, put
from litestar.di import NamedDependency
from litestar.params import JSONBody

from ..cloudflare import STATUS_PAGE, CloudflareError, StatusIncident, cloudflare_status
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
        open_incidents = [i for i in summary.incidents if i.status not in ("resolved", "postmortem")]
        return StatusOut(summary.status.indicator, summary.status.description, open_incidents)
