"""The log of changes made through this app."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated

import msgspec
from litestar import Controller, get
from litestar.di import NamedDependency
from litestar.params import FromQuery, QueryParameter
from sqlalchemy import select

from ..core import Workspace
from ..models import Change


class ChangeOut(msgspec.Struct):
    at: datetime
    zone: str
    action: str
    detail: str
    source: str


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
        query = select(Change).order_by(Change.created_at.desc(), Change.id.desc()).limit(limit)
        if zone:
            query = query.where(Change.zone == zone)
        rows = await workspace.session.scalars(query)
        return [
            ChangeOut(at=r.created_at, zone=r.zone, action=r.action, detail=r.detail, source=r.source) for r in rows
        ]
