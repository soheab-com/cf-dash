"""One search box for zones and DNS records across every connection."""

from __future__ import annotations

from typing import Annotated

from litestar import Controller, get
from litestar.di import NamedDependency
from litestar.params import QueryParameter

from ..core import SearchResult, Workspace


class SearchController(Controller):
    path = "/api/search"
    tags = ["search"]

    @get()
    async def search(
        self, workspace: NamedDependency[Workspace], q: Annotated[str, QueryParameter(min_length=2, max_length=200)]
    ) -> SearchResult:
        """Zones by name and DNS records by name, content or comment, across every connection.

        Record lists are cached for a minute per zone and answers for 15 seconds per query,
        so typing doesn't send a request per zone per keystroke. Writes through this app clear both.
        """
        return await workspace.search(q)
