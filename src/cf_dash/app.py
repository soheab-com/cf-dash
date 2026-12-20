"""Cloudflare domain manager.

Runs on 127.0.0.1 behind Caddy, which strips /private/cf and only lets the owner
through (soheab.com's /private/nav check). Cloudflare credentials stay on the server,
encrypted in Postgres.
"""

from __future__ import annotations

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import anyio
import httpx
from advanced_alchemy.extensions.litestar import (
    AsyncSessionConfig,
    EngineConfig,
    SQLAlchemyAsyncConfig,
    SQLAlchemyPlugin,
)
from litestar import Litestar, MediaType, Request, Response, get
from litestar.datastructures import State
from litestar.di import Provide
from litestar.exceptions import NotFoundException, PermissionDeniedException
from litestar.middleware import ASGIMiddleware
from litestar.params import FromPath
from litestar.response import File
from litestar.types import ASGIApp, Receive, Scope, Send

from .cloudflare import CloudflareError, NotConnected
from .config import Settings, get_settings
from .core import Hub, MissingPermission, UnknownConnection, UnknownZone, prepare_database
from .routes.activity import ActivityController, AuditController
from .routes.bulk import CrossZoneController, ZoneBulkController
from .routes.connections import ConnectionController, OAuthController
from .routes.deps import provide_workspace
from .routes.home import PinController, StatusController
from .routes.search import SearchController
from .routes.security import SecurityController
from .routes.templates import TemplateController
from .routes.tunnels import TunnelController
from .routes.zones import ZoneController, ZoneListController

STATIC = Path(__file__).resolve().parents[2] / "static"
MEDIA_TYPES = {
    ".js": "text/javascript",
    ".css": "text/css",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".webp": "image/webp",
    ".woff2": "font/woff2",
    ".webmanifest": "application/manifest+json",
    ".txt": "text/plain; charset=utf-8",
}


@get("/", include_in_schema=False, media_type=MediaType.HTML)
async def index() -> Response[bytes]:
    html = await anyio.Path(STATIC / "index.html").read_bytes()
    return Response(html, media_type=MediaType.HTML, headers={"Cache-Control": "no-cache"})


@get("/sw.js", include_in_schema=False)
async def service_worker() -> Response[bytes]:
    script = await anyio.Path(STATIC / "sw.js").read_bytes()
    return Response(script, media_type="text/javascript", headers={"Cache-Control": "no-cache"})


@get("/static/{path:path}", include_in_schema=False)
async def static_file(path: FromPath[Path]) -> File:
    """Serve a file from static/, never anything outside it."""
    target = await anyio.Path(STATIC / str(path).lstrip("/")).resolve()
    if not target.is_relative_to(STATIC) or not await target.is_file():
        raise NotFoundException()
    return File(
        Path(target),
        content_disposition_type="inline",
        media_type=MEDIA_TYPES.get(target.suffix, "application/octet-stream"),
        headers={"Cache-Control": "no-cache"},
    )


class SameOriginWrites(ASGIMiddleware):
    """Writes must carry X-CF-Dash: 1, which a cross-site form or image can't send."""

    scopes = ("http",)  # type: ignore[assignment]

    async def handle(self, scope: Scope, receive: Receive, send: Send, next_app: ASGIApp) -> None:
        if (
            scope["type"] == "http"
            and scope["method"] not in {"GET", "HEAD", "OPTIONS"}
            and (b"x-cf-dash", b"1") not in scope["headers"]
        ):
            raise PermissionDeniedException("Missing X-CF-Dash header")
        await next_app(scope, receive, send)


def not_connected_handler(_: Request[Any, Any, Any], __: NotConnected) -> Response[dict[str, str]]:
    return Response({"detail": "Not connected to Cloudflare", "code": "not_connected"}, status_code=409)


def unknown_zone_handler(_: Request[Any, Any, Any], __: UnknownZone) -> Response[dict[str, str]]:
    return Response({"detail": "None of your connections can see that domain", "code": "unknown_zone"}, status_code=404)


def unknown_connection_handler(_: Request[Any, Any, Any], __: UnknownConnection) -> Response[dict[str, str]]:
    return Response({"detail": "No such connection", "code": "unknown_connection"}, status_code=404)


def missing_permission_handler(_: Request[Any, Any, Any], exc: MissingPermission) -> Response[dict[str, str]]:
    return Response(
        {"detail": f"Missing permission: {exc.permission}", "code": "missing_permission", "permission": exc.permission},
        status_code=403,
    )


def cloudflare_error_handler(_: Request[Any, Any, Any], exc: CloudflareError) -> Response[dict[str, str]]:
    # Cloudflare's 401/403 would look like our own auth failing; report it as a bad gateway answer instead.
    status = 502 if exc.status in (401, 403) or exc.status >= 500 else exc.status
    code = "forbidden" if exc.status == 403 else "rate_limited" if exc.status == 429 else "cloudflare"
    return Response({"detail": exc.message, "code": code}, status_code=status)


def create_app(settings: Settings | None = None, transport: httpx.AsyncBaseTransport | None = None) -> Litestar:
    """Build the app. Tests pass their own settings and a fake Cloudflare transport."""
    conf = settings or get_settings()

    alchemy = SQLAlchemyAsyncConfig(
        connection_string=conf.dsn,
        engine_config=EngineConfig(pool_size=2, max_overflow=3, pool_pre_ping=True),
        session_config=AsyncSessionConfig(expire_on_commit=False),
        before_send_handler="autocommit_include_redirects",
        create_all=False,
    )

    @asynccontextmanager
    async def lifespan(app: Litestar) -> AsyncGenerator[None]:
        await prepare_database(alchemy.get_engine())
        async with httpx.AsyncClient(timeout=20, headers={"User-Agent": "cf-dash"}, transport=transport) as client:
            app.state.http = client
            app.state.hub = Hub(client, conf)
            yield

    return Litestar(
        route_handlers=[
            ConnectionController,
            OAuthController,
            ZoneListController,
            ZoneController,
            ActivityController,
            AuditController,
            SearchController,
            ZoneBulkController,
            CrossZoneController,
            TemplateController,
            TunnelController,
            PinController,
            StatusController,
            SecurityController,
            index,
            service_worker,
            static_file,
        ],
        dependencies={
            "settings": Provide(lambda: conf, sync_to_thread=False),
            "workspace": Provide(provide_workspace),
        },
        plugins=[SQLAlchemyPlugin(config=alchemy)],
        lifespan=[lifespan],
        middleware=[SameOriginWrites()],
        exception_handlers={
            NotConnected: not_connected_handler,
            UnknownZone: unknown_zone_handler,
            UnknownConnection: unknown_connection_handler,
            MissingPermission: missing_permission_handler,
            CloudflareError: cloudflare_error_handler,
        },
        state=State({"oauth_pending": {}}),
    )


def main() -> None:
    import uvicorn

    settings = get_settings()
    uvicorn.run("cf_dash.app:create_app", factory=True, host=settings.host, port=settings.port, proxy_headers=True)
