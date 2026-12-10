"""Cloudflare domain manager.

Runs on 127.0.0.1 behind Caddy, which strips /private/cf and only lets the owner
through (soheab.com's /private/nav check). Cloudflare credentials stay on the server,
encrypted in Postgres.
"""

from __future__ import annotations

import base64
import hashlib
import secrets
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Annotated, Any, Literal
from urllib.parse import quote, urlencode

import httpx
import msgspec
from advanced_alchemy.extensions.litestar import (
    AsyncSessionConfig,
    EngineConfig,
    SQLAlchemyAsyncConfig,
    SQLAlchemyPlugin,
    providers,
)
from litestar import Controller, Litestar, MediaType, Request, Response, delete, get, patch, post
from litestar.datastructures import State
from litestar.di import Provide
from litestar.exceptions import HTTPException, NotFoundException, PermissionDeniedException
from litestar.middleware import ASGIMiddleware
from litestar.params import Parameter
from litestar.response import Redirect
from litestar.static_files import create_static_files_router
from litestar.types import ASGIApp, Receive, Scope, Send

from . import cloudflare as cfapi
from .cloudflare import Cloudflare, CloudflareError, DayGroup, DnsRecord, NotConnected, Zone, ZoneSetting
from .config import Settings, get_settings
from .models import Change, ChangeService, Connection, ConnectionService

STATIC = Path(__file__).resolve().parents[2] / "static"

SETTINGS = frozenset({
    "ssl", "always_use_https", "min_tls_version", "automatic_https_rewrites", "tls_1_3",
    "security_level", "development_mode", "cache_level", "browser_cache_ttl", "ipv6",
    "brotli", "early_hints", "http3", "0rtt", "always_online",
})

# Permissions for the pre-filled "create token" link. Keys from Cloudflare's token template docs.
TOKEN_PERMISSIONS = [
    {"key": "zone", "type": "read"},
    {"key": "dns", "type": "edit"},
    {"key": "zone_settings", "type": "edit"},
    {"key": "cache", "type": "purge"},
    {"key": "analytics", "type": "read"},
]

ZoneId = Annotated[str, Parameter(pattern=r"^[0-9a-f]{32}$", description="Cloudflare zone id")]
RecordId = Annotated[str, Parameter(pattern=r"^[0-9a-f]{32}$", description="DNS record id")]


# ---------- request and response bodies ----------


class DnsRecordIn(msgspec.Struct, forbid_unknown_fields=True, omit_defaults=True):
    type: Annotated[str, msgspec.Meta(pattern=r"^[A-Z]{1,10}$")]
    name: Annotated[str, msgspec.Meta(min_length=1, max_length=255)]
    content: Annotated[str, msgspec.Meta(min_length=1, max_length=4096)]
    ttl: Annotated[int, msgspec.Meta(ge=1, le=86400)] = 1
    proxied: bool | None = None
    priority: Annotated[int, msgspec.Meta(ge=0, le=65535)] | None = None
    comment: Annotated[str, msgspec.Meta(max_length=500)] | None = None


class DnsRecordPatch(msgspec.Struct, forbid_unknown_fields=True, omit_defaults=True):
    type: Annotated[str, msgspec.Meta(pattern=r"^[A-Z]{1,10}$")] | None = None
    name: Annotated[str, msgspec.Meta(min_length=1, max_length=255)] | None = None
    content: Annotated[str, msgspec.Meta(min_length=1, max_length=4096)] | None = None
    ttl: Annotated[int, msgspec.Meta(ge=1, le=86400)] | None = None
    proxied: bool | None = None
    priority: Annotated[int, msgspec.Meta(ge=0, le=65535)] | None = None
    comment: Annotated[str, msgspec.Meta(max_length=500)] | None = None


class SettingIn(msgspec.Struct, forbid_unknown_fields=True):
    value: str | int | bool


class PurgeIn(msgspec.Struct, forbid_unknown_fields=True):
    everything: bool = False
    files: Annotated[list[str], msgspec.Meta(max_length=30)] = []


class TokenIn(msgspec.Struct, forbid_unknown_fields=True):
    token: Annotated[str, msgspec.Meta(min_length=20, max_length=200)]


class ConnectionOut(msgspec.Struct):
    connected: bool
    kind: Literal["token", "oauth"] | None
    label: str | None
    connected_at: datetime | None
    oauth_available: bool
    token_url: str


class ChangeOut(msgspec.Struct):
    at: datetime
    zone: str
    action: str
    detail: str


class Ok(msgspec.Struct):
    ok: bool = True


# ---------- dependencies ----------


async def provide_connection(connection_service: ConnectionService) -> Connection | None:
    return await connection_service.get_one_or_none()


async def provide_cf(
    state: State,
    connection: Connection | None,
    connection_service: ConnectionService,
    settings: Settings,
) -> Cloudflare:
    if connection is None:
        raise NotConnected
    expiring = connection.expires_at and connection.expires_at < datetime.now(UTC) + timedelta(minutes=2)
    if connection.kind == "oauth" and expiring and connection.refresh_token:
        tokens = await cfapi.exchange_code(
            state.http,
            client_id=settings.oauth.client_id,
            client_secret=settings.oauth.client_secret,
            form={"grant_type": "refresh_token", "refresh_token": connection.refresh_token},
        )
        connection.access_token = tokens.access_token
        connection.refresh_token = tokens.refresh_token or connection.refresh_token
        connection.expires_at = _expiry(tokens.expires_in)
        await connection_service.update(connection, auto_commit=True)
    return Cloudflare(state.http, connection.access_token)


def _expiry(seconds: int | None) -> datetime | None:
    return datetime.now(UTC) + timedelta(seconds=seconds) if seconds else None


class ZoneNames:
    """Remembers zone names so the activity log can say which domain changed."""

    def __init__(self) -> None:
        self.names: dict[str, str] = {}

    async def get(self, cf: Cloudflare, zone_id: str) -> str:
        if zone_id not in self.names:
            self.names[zone_id] = (await cf.zone(zone_id)).name
        return self.names[zone_id]


async def log_change(changes: ChangeService, zone: str, action: str, detail: str) -> None:
    await changes.create(Change(zone=zone, action=action, detail=detail[:2000]))


# ---------- controllers ----------


class ConnectionController(Controller):
    path = "/api/connection"
    tags = ["connection"]

    @get()
    async def show(self, connection: Connection | None, settings: Settings) -> ConnectionOut:
        keys = quote(msgspec.json.encode(TOKEN_PERMISSIONS).decode())
        token_url = (
            "https://dash.cloudflare.com/profile/api-tokens"
            f"?permissionGroupKeys={keys}&accountId=*&zoneId=all&name={quote('Domains app')}"
        )
        return ConnectionOut(
            connected=connection is not None,
            kind=connection.kind if connection else None,
            label=connection.label if connection else None,
            connected_at=connection.created_at if connection else None,
            oauth_available=settings.oauth.enabled,
            token_url=token_url,
        )

    @post("/token")
    async def save_token(self, data: TokenIn, state: State, connection_service: ConnectionService) -> Ok:
        cf = Cloudflare(state.http, data.token.strip())
        try:
            status = await cf.verify_token()
            zones = await cf.zones()
        except CloudflareError as exc:
            raise HTTPException(status_code=400, detail=f"Cloudflare didn't accept that token: {exc.message}") from exc
        if status.status != "active":
            raise HTTPException(status_code=400, detail=f"That token is {status.status}")
        await connection_service.delete_where()
        label = f"API token, {len(zones)} domain{'s' if len(zones) != 1 else ''}"
        await connection_service.create(Connection(kind="token", label=label, access_token=data.token.strip()))
        return Ok()

    @delete(status_code=200)
    async def disconnect(self, state: State, connection: Connection | None, connection_service: ConnectionService) -> Ok:
        if connection and connection.kind == "oauth":
            settings = get_settings()
            # Best effort: the local copy goes either way.
            try:
                await state.http.post(cfapi.OAUTH_REVOKE, data={
                    "token": connection.refresh_token or connection.access_token,
                    "client_id": settings.oauth.client_id,
                    "client_secret": settings.oauth.client_secret,
                })
            except httpx.HTTPError:
                pass
        await connection_service.delete_where()
        return Ok()


class OAuthController(Controller):
    path = "/oauth"
    include_in_schema = False

    @get("/start")
    async def start(self, state: State, settings: Settings) -> Redirect:
        if not settings.oauth.enabled:
            raise NotFoundException("OAuth isn't set up")
        verifier = secrets.token_urlsafe(48)
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
        key = secrets.token_urlsafe(24)
        pending: dict[str, tuple[str, float]] = state.oauth_pending
        now = time.monotonic()
        for k in [k for k, (_, t) in pending.items() if t < now]:
            del pending[k]
        pending[key] = (verifier, now + 600)
        query = urlencode({
            "response_type": "code",
            "client_id": settings.oauth.client_id,
            "redirect_uri": f"{settings.origin}/oauth/callback",
            "scope": " ".join(settings.oauth.scopes),
            "state": key,
            "code_challenge": challenge,
            "code_challenge_method": "S256",
        })
        return Redirect(f"{cfapi.OAUTH_AUTHORIZE}?{query}")

    @get("/callback")
    async def callback(
        self,
        state: State,
        settings: Settings,
        connection_service: ConnectionService,
        oauth_state: Annotated[str, Parameter(query="state")],
        code: str | None = None,
        error: str | None = None,
    ) -> Redirect:
        entry = state.oauth_pending.pop(oauth_state, None)
        if entry is None or entry[1] < time.monotonic():
            return Redirect(f"{settings.origin}/?error=expired")
        if error or not code:
            return Redirect(f"{settings.origin}/?error={quote(error or 'denied')}")
        tokens = await cfapi.exchange_code(
            state.http,
            client_id=settings.oauth.client_id,
            client_secret=settings.oauth.client_secret,
            form={
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": f"{settings.origin}/oauth/callback",
                "code_verifier": entry[0],
            },
        )
        await connection_service.delete_where()
        await connection_service.create(Connection(
            kind="oauth",
            label="Signed in with Cloudflare",
            access_token=tokens.access_token,
            refresh_token=tokens.refresh_token,
            expires_at=_expiry(tokens.expires_in),
        ))
        return Redirect(f"{settings.origin}/")


class ZoneController(Controller):
    path = "/api/zones"
    tags = ["zones"]
    dependencies = {"cf": Provide(provide_cf)}

    @get()
    async def list_zones(self, cf: Cloudflare) -> list[Zone]:
        return await cf.zones()

    @get("/{zone_id:str}")
    async def get_zone(self, cf: Cloudflare, zone_id: ZoneId) -> Zone:
        return await cf.zone(zone_id)

    # dns

    @get("/{zone_id:str}/dns")
    async def list_dns(self, cf: Cloudflare, zone_id: ZoneId) -> list[DnsRecord]:
        return await cf.dns_records(zone_id)

    @post("/{zone_id:str}/dns")
    async def create_dns(
        self, cf: Cloudflare, zone_id: ZoneId, data: DnsRecordIn, zone_names: ZoneNames, change_service: ChangeService
    ) -> DnsRecord:
        rec = await cf.create_dns(zone_id, msgspec.to_builtins(data))
        await log_change(change_service, await zone_names.get(cf, zone_id), "dns.create", f"{rec.type} {rec.name} → {rec.content}")
        return rec

    @patch("/{zone_id:str}/dns/{record_id:str}")
    async def update_dns(
        self, cf: Cloudflare, zone_id: ZoneId, record_id: RecordId, data: DnsRecordPatch,
        zone_names: ZoneNames, change_service: ChangeService,
    ) -> DnsRecord:
        body = msgspec.to_builtins(data)
        if not body:
            raise HTTPException(status_code=400, detail="Nothing to change")
        rec = await cf.update_dns(zone_id, record_id, body)
        detail = ", ".join(f"{k} {v}" for k, v in body.items())
        await log_change(change_service, await zone_names.get(cf, zone_id), "dns.update", f"{rec.type} {rec.name}: {detail}")
        return rec

    @delete("/{zone_id:str}/dns/{record_id:str}", status_code=200)
    async def delete_dns(
        self, cf: Cloudflare, zone_id: ZoneId, record_id: RecordId, zone_names: ZoneNames, change_service: ChangeService
    ) -> Ok:
        old = await cf.dns_record(zone_id, record_id)
        await cf.delete_dns(zone_id, record_id)
        await log_change(change_service, await zone_names.get(cf, zone_id), "dns.delete", f"{old.type} {old.name} → {old.content}")
        return Ok()

    @get("/{zone_id:str}/export", media_type=MediaType.TEXT)
    async def export_dns(self, cf: Cloudflare, zone_id: ZoneId, zone_names: ZoneNames) -> Response[str]:
        text = await cf.export_dns(zone_id)
        name = await zone_names.get(cf, zone_id)
        return Response(text, media_type=MediaType.TEXT, headers={"Content-Disposition": f'attachment; filename="{name}.zone.txt"'})

    # settings

    @get("/{zone_id:str}/settings")
    async def list_settings(self, cf: Cloudflare, zone_id: ZoneId) -> dict[str, ZoneSetting]:
        return {s.id: s for s in await cf.settings(zone_id) if s.id in SETTINGS}

    @patch("/{zone_id:str}/settings/{setting:str}")
    async def update_setting(
        self, cf: Cloudflare, zone_id: ZoneId, setting: str, data: SettingIn,
        zone_names: ZoneNames, change_service: ChangeService,
    ) -> ZoneSetting:
        if setting not in SETTINGS:
            raise NotFoundException("Unknown setting")
        result = await cf.update_setting(zone_id, setting, data.value)
        await log_change(change_service, await zone_names.get(cf, zone_id), "setting", f"{setting} → {data.value}")
        return result

    # cache

    @post("/{zone_id:str}/purge", status_code=200)
    async def purge(
        self, cf: Cloudflare, zone_id: ZoneId, data: PurgeIn, zone_names: ZoneNames, change_service: ChangeService
    ) -> Ok:
        if data.everything:
            await cf.purge(zone_id, {"purge_everything": True})
            detail = "everything"
        elif data.files:
            await cf.purge(zone_id, {"files": data.files})
            detail = ", ".join(data.files)
        else:
            raise HTTPException(status_code=400, detail="Nothing to purge")
        await log_change(change_service, await zone_names.get(cf, zone_id), "purge", detail)
        return Ok()

    # analytics

    @get("/{zone_id:str}/analytics", cache=300)
    async def analytics(
        self, cf: Cloudflare, zone_id: ZoneId, days: Annotated[int, Parameter(ge=1, le=30)] = 7
    ) -> list[DayGroup]:
        since = (datetime.now(UTC) - timedelta(days=days - 1)).date().isoformat()
        return await cf.analytics(zone_id, since)


class ActivityController(Controller):
    path = "/api/activity"
    tags = ["activity"]

    @get()
    async def list_activity(
        self,
        change_service: ChangeService,
        zone: str | None = None,
        limit: Annotated[int, Parameter(ge=1, le=500)] = 100,
    ) -> list[ChangeOut]:
        from advanced_alchemy.filters import LimitOffset, OrderBy

        filters: list[Any] = [OrderBy("created_at", "desc"), LimitOffset(limit, 0)]
        kwargs = {"zone": zone} if zone else {}
        rows = await change_service.list(*filters, **kwargs)
        return [ChangeOut(at=r.created_at, zone=r.zone, action=r.action, detail=r.detail) for r in rows]


# ---------- app shell ----------


@get("/", include_in_schema=False, media_type=MediaType.HTML)
async def index() -> Response[bytes]:
    return Response((STATIC / "index.html").read_bytes(), media_type=MediaType.HTML, headers={"Cache-Control": "no-cache"})


@get("/sw.js", include_in_schema=False)
async def service_worker() -> Response[bytes]:
    return Response((STATIC / "sw.js").read_bytes(), media_type="text/javascript", headers={"Cache-Control": "no-cache"})


class SameOriginWrites(ASGIMiddleware):
    """Writes must carry X-CF-Dash: 1, which a cross-site form or image can't send."""

    scopes = ("http",)  # type: ignore[assignment]

    async def handle(self, scope: Scope, receive: Receive, send: Send, next_app: ASGIApp) -> None:
        if scope["method"] not in {"GET", "HEAD", "OPTIONS"} and (b"x-cf-dash", b"1") not in scope["headers"]:
            raise PermissionDeniedException("Missing X-CF-Dash header")
        await next_app(scope, receive, send)


def not_connected_handler(_: Request[Any, Any, Any], __: NotConnected) -> Response[dict[str, str]]:
    return Response({"detail": "Not connected to Cloudflare", "code": "not_connected"}, status_code=409)


def cloudflare_error_handler(_: Request[Any, Any, Any], exc: CloudflareError) -> Response[dict[str, str]]:
    # Cloudflare's 401/403 would look like our own auth failing; report it as a bad gateway answer instead.
    status = 502 if exc.status in (401, 403) or exc.status >= 500 else exc.status
    code = "forbidden" if exc.status == 403 else "cloudflare"
    return Response({"detail": exc.message, "code": code}, status_code=status)


def create_app() -> Litestar:
    settings = get_settings()

    alchemy = SQLAlchemyAsyncConfig(
        connection_string=settings.dsn,
        engine_config=EngineConfig(pool_size=2, max_overflow=3, pool_pre_ping=True),
        session_config=AsyncSessionConfig(expire_on_commit=False),
        before_send_handler="autocommit_include_redirects",
        create_all=True,
    )

    @asynccontextmanager
    async def http_client(app: Litestar) -> AsyncIterator[None]:
        async with httpx.AsyncClient(timeout=20, headers={"User-Agent": "cf-dash"}) as client:
            app.state.http = client
            yield

    zone_names = ZoneNames()

    return Litestar(
        route_handlers=[
            ConnectionController, OAuthController, ZoneController, ActivityController, index, service_worker,
            create_static_files_router(path="/static", directories=[STATIC], include_in_schema=False),
        ],
        dependencies={
            "settings": Provide(get_settings, sync_to_thread=False),
            "zone_names": Provide(lambda: zone_names, sync_to_thread=False),
            "connection": Provide(provide_connection),
            **providers.create_service_dependencies(ConnectionService, "connection_service"),
            **providers.create_service_dependencies(ChangeService, "change_service"),
        },
        plugins=[SQLAlchemyPlugin(config=alchemy)],
        lifespan=[http_client],
        middleware=[SameOriginWrites()],
        exception_handlers={NotConnected: not_connected_handler, CloudflareError: cloudflare_error_handler},
        state=State({"oauth_pending": {}}),
    )


def main() -> None:
    import uvicorn

    settings = get_settings()
    uvicorn.run("cf_dash.app:create_app", factory=True, host=settings.host, port=settings.port, proxy_headers=True)
