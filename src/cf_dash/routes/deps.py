"""Dependencies and small shapes shared by the route modules."""

from __future__ import annotations

from typing import Annotated

import msgspec
from litestar.datastructures import State
from litestar.di import NamedDependency
from litestar.params import PathParameter
from sqlalchemy.ext.asyncio import AsyncSession

from ..cloudflare import Cloudflare
from ..core import Workspace

HEX32 = r"^[0-9a-f]{32}$"
ZoneId = Annotated[str, PathParameter(pattern=HEX32, description="Cloudflare zone id")]
RuleId = Annotated[str, PathParameter(pattern=HEX32, description="Rule id")]
RecordId = Annotated[str, PathParameter(pattern=HEX32, description="DNS record id")]


class Ok(msgspec.Struct):
    ok: bool = True


async def provide_workspace(state: State, db_session: NamedDependency[AsyncSession]) -> Workspace:
    return Workspace(state.hub, db_session)


async def provide_cf(workspace: NamedDependency[Workspace], zone_id: ZoneId) -> Cloudflare:
    """The client for whichever stored connection owns this zone."""
    return await workspace.client_for_zone(zone_id)
