"""Stored Cloudflare connections: add, rename, re-check, replace and remove, plus OAuth sign-in."""

from __future__ import annotations

import base64
import hashlib
import secrets
import time
from contextlib import suppress
from datetime import datetime
from typing import Annotated, Literal
from urllib.parse import quote, urlencode

import httpx
import msgspec
from litestar import Controller, delete, get, patch, post, put
from litestar.datastructures import State
from litestar.di import NamedDependency
from litestar.exceptions import HTTPException, NotFoundException
from litestar.params import FromQuery, JSONBody, PathParameter, QueryParameter
from litestar.response import Redirect

from .. import cloudflare as cfapi
from ..cloudflare import Cloudflare, CloudflareError, Zone
from ..config import Settings
from ..core import Workspace, expiry, plural
from ..models import Connection
from .deps import Ok

# Permissions for the pre-filled "create token" link. Keys from Cloudflare's token template docs.
# firewall_services covers IP Access Rules. Groups without a documented short key
# (Single Redirect, Zone WAF, Cloudflare Tunnel, Bot Management)
# have to be added by hand; the README and connect screen say so.
TOKEN_PERMISSIONS = [
    {"key": "zone", "type": "edit"},
    {"key": "dns", "type": "edit"},
    {"key": "zone_settings", "type": "edit"},
    {"key": "cache", "type": "purge"},
    {"key": "analytics", "type": "read"},
    {"key": "ssl_and_certificates", "type": "read"},
    {"key": "firewall_services", "type": "edit"},
]

ConnectionId = Annotated[int, PathParameter(ge=1, description="Stored connection id")]
Label = Annotated[str, msgspec.Meta(max_length=80)]


def token_url() -> str:
    keys = quote(msgspec.json.encode(TOKEN_PERMISSIONS).decode())
    return (
        "https://dash.cloudflare.com/profile/api-tokens"
        f"?permissionGroupKeys={keys}&accountId=*&zoneId=all&name={quote('Domains app')}"
    )


class TokenIn(msgspec.Struct, forbid_unknown_fields=True):
    token: Annotated[str, msgspec.Meta(min_length=20, max_length=200)]
    label: Label = ""


class ReplaceTokenIn(msgspec.Struct, forbid_unknown_fields=True):
    token: Annotated[str, msgspec.Meta(min_length=20, max_length=200)]


class RenameIn(msgspec.Struct, forbid_unknown_fields=True):
    label: Annotated[str, msgspec.Meta(min_length=1, max_length=80)]


class ConnectionOut(msgspec.Struct):
    id: int
    kind: Literal["token", "oauth"]
    label: str
    detail: str
    status: str
    error: str
    connected_at: datetime
    checked_at: datetime | None


class ConnectionsOut(msgspec.Struct):
    connected: bool
    connections: list[ConnectionOut]
    oauth_available: bool
    token_url: str


def describe(c: Connection) -> ConnectionOut:
    return ConnectionOut(
        id=c.id,
        kind=c.kind,
        label=c.label,
        detail=c.detail,
        status=c.status,
        error=c.error,
        connected_at=c.created_at,
        checked_at=c.checked_at,
    )


async def _verified(http: httpx.AsyncClient, token: str) -> list[Zone]:
    """Check a token with Cloudflare and return the zones it can see."""
    cf = Cloudflare(http, token)
    try:
        status = await cf.verify_token()
        zones = await cf.zones()
    except CloudflareError as exc:
        raise HTTPException(status_code=400, detail=f"Cloudflare didn't accept that token: {exc.message}") from exc
    if status.status != "active":
        raise HTTPException(status_code=400, detail=f"That token is {status.status}")
    return zones


async def _revoke(http: httpx.AsyncClient, settings: NamedDependency[Settings], conn: Connection) -> None:
    if conn.kind != "oauth":
        return
    # Best effort: the local copy goes either way.
    with suppress(httpx.HTTPError):
        await http.post(
            cfapi.OAUTH_REVOKE,
            data={
                "token": conn.refresh_token or conn.access_token,
                "client_id": settings.oauth.client_id,
                "client_secret": settings.oauth.client_secret,
            },
        )


class ConnectionController(Controller):
    path = "/api"
    tags = ["connection"]

    @get("/connection")
    async def show(self, workspace: NamedDependency[Workspace], settings: NamedDependency[Settings]) -> ConnectionsOut:
        conns = await workspace.connections()
        return ConnectionsOut(
            connected=bool(conns),
            connections=[describe(c) for c in conns],
            oauth_available=settings.oauth.enabled,
            token_url=token_url(),
        )

    @post("/connection/token")
    async def add_token(
        self, data: JSONBody[TokenIn], state: State, workspace: NamedDependency[Workspace]
    ) -> ConnectionOut:
        token = data.token.strip()
        zones = await _verified(state.http, token)
        existing = await workspace.connections()
        conn = Connection(
            kind="token",
            label=data.label.strip() or ("Cloudflare" if not existing else f"Cloudflare {len(existing) + 1}"),
            detail=f"API token, {plural(len(zones), 'domain')}",
            access_token=token,
        )
        workspace.session.add(conn)
        await workspace.session.flush()
        await workspace.remember(conn, zones)
        workspace.hub.zones.put(conn.id, zones)
        await workspace.log(
            "", "connection.add", f"Added {conn.label} ({conn.detail})", commit=False, connection=conn.label
        )
        await workspace.session.commit()
        return describe(conn)

    @delete("/connection", status_code=200)
    async def disconnect_all(
        self, state: State, settings: NamedDependency[Settings], workspace: NamedDependency[Workspace]
    ) -> Ok:
        for conn in await workspace.connections():
            await _revoke(state.http, settings, conn)
            await workspace.session.delete(conn)
            workspace.forget_connection(conn.id)
            await workspace.log("", "connection.remove", f"Removed {conn.label}", commit=False, connection=conn.label)
        await workspace.session.commit()
        workspace.hub.names.clear()
        return Ok()

    @patch("/connections/{connection_id:int}")
    async def rename(
        self, connection_id: ConnectionId, data: JSONBody[RenameIn], workspace: NamedDependency[Workspace]
    ) -> ConnectionOut:
        conn = await workspace.connection(connection_id)
        old, conn.label = conn.label, data.label.strip()
        if old != conn.label:
            await workspace.log("", "connection.rename", f"{old} → {conn.label}", commit=False, connection=conn.label)
        await workspace.session.commit()
        return describe(conn)

    @post("/connections/{connection_id:int}/check", status_code=200)
    async def recheck(self, connection_id: ConnectionId, workspace: NamedDependency[Workspace]) -> ConnectionOut:
        return describe(await workspace.check(await workspace.connection(connection_id)))

    @put("/connections/{connection_id:int}/token")
    async def replace_token(
        self,
        connection_id: ConnectionId,
        data: JSONBody[ReplaceTokenIn],
        state: State,
        workspace: NamedDependency[Workspace],
    ) -> ConnectionOut:
        conn = await workspace.connection(connection_id)
        token = data.token.strip()
        zones = await _verified(state.http, token)
        conn.kind = "token"
        conn.access_token = token
        conn.refresh_token = None
        conn.expires_at = None
        conn.status, conn.error = "ok", ""
        conn.detail = f"API token, {plural(len(zones), 'domain')}"
        workspace.forget_connection(conn.id)
        await workspace.log(
            "", "connection.token", f"New API token for {conn.label}", commit=False, connection=conn.label
        )
        await workspace.session.commit()
        return describe(conn)

    @delete("/connections/{connection_id:int}", status_code=200)
    async def remove(
        self,
        connection_id: ConnectionId,
        state: State,
        settings: NamedDependency[Settings],
        workspace: NamedDependency[Workspace],
    ) -> Ok:
        conn = await workspace.connection(connection_id)
        await _revoke(state.http, settings, conn)
        await workspace.session.delete(conn)
        await workspace.log("", "connection.remove", f"Removed {conn.label}", commit=False, connection=conn.label)
        await workspace.session.commit()
        workspace.forget_connection(connection_id)
        return Ok()


class OAuthController(Controller):
    path = "/oauth"
    include_in_schema = False

    @get("/start")
    async def start(
        self,
        state: State,
        settings: NamedDependency[Settings],
        label: Annotated[str, QueryParameter(max_length=80)] = "",
        replace: Annotated[int | None, QueryParameter(ge=1)] = None,
    ) -> Redirect:
        if not settings.oauth.enabled:
            raise NotFoundException("OAuth isn't set up")
        verifier = secrets.token_urlsafe(48)
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
        key = secrets.token_urlsafe(24)
        pending: dict[str, tuple[str, float, str, int | None]] = state.oauth_pending
        now = time.monotonic()
        for k in [k for k, entry in pending.items() if entry[1] < now]:
            del pending[k]
        pending[key] = (verifier, now + 600, label.strip(), replace)
        query = urlencode(
            {
                "response_type": "code",
                "client_id": settings.oauth.client_id,
                "redirect_uri": f"{settings.origin}/oauth/callback",
                "scope": " ".join(settings.oauth.scopes),
                "state": key,
                "code_challenge": challenge,
                "code_challenge_method": "S256",
            }
        )
        return Redirect(f"{cfapi.OAUTH_AUTHORIZE}?{query}")

    @get("/callback")
    async def callback(
        self,
        state: State,
        settings: NamedDependency[Settings],
        workspace: NamedDependency[Workspace],
        oauth_state: Annotated[str, QueryParameter(name="state")],
        code: FromQuery[str | None] = None,
        error: FromQuery[str | None] = None,
    ) -> Redirect:
        pending: dict[str, tuple[str, float, str, int | None]] = state.oauth_pending
        entry = pending.pop(oauth_state, None)
        if entry is None or entry[1] < time.monotonic():
            return Redirect(f"{settings.origin}/?error=expired")
        if error or not code:
            return Redirect(f"{settings.origin}/?error={quote(error or 'denied')}")
        verifier, _, label, replace = entry
        tokens = await cfapi.exchange_code(
            state.http,
            client_id=settings.oauth.client_id,
            client_secret=settings.oauth.client_secret,
            form={
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": f"{settings.origin}/oauth/callback",
                "code_verifier": verifier,
            },
        )
        conn = await workspace.session.get(Connection, replace) if replace else None
        action = "connection.token" if conn is not None else "connection.add"
        if conn is None:
            existing = await workspace.connections()
            conn = Connection(kind="oauth", label=label or ("Cloudflare" if not existing else "Cloudflare sign-in"))
            workspace.session.add(conn)
        conn.kind = "oauth"
        conn.detail = "Signed in with Cloudflare"
        conn.access_token = tokens.access_token
        conn.refresh_token = tokens.refresh_token
        conn.expires_at = expiry(tokens.expires_in)
        conn.status, conn.error = "ok", ""
        detail = f"Signed in with Cloudflare as {conn.label}"
        await workspace.log("", action, detail, commit=False, connection=conn.label)
        await workspace.session.commit()
        workspace.forget_connection(conn.id)
        return Redirect(f"{settings.origin}/")
