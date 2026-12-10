"""A small async client for the parts of the Cloudflare API this app uses."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Literal

import httpx
import msgspec

API = "https://api.cloudflare.com/client/v4"
OAUTH_AUTHORIZE = "https://dash.cloudflare.com/oauth2/auth"
OAUTH_TOKEN = "https://dash.cloudflare.com/oauth2/token"
OAUTH_REVOKE = "https://dash.cloudflare.com/oauth2/revoke"


class CloudflareError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message


class NotConnected(Exception):
    pass


# ---------- response shapes ----------


class ApiMessage(msgspec.Struct):
    message: str
    code: int | None = None


class ResultInfo(msgspec.Struct):
    page: int = 1
    total_pages: int = 1


class Envelope[T](msgspec.Struct):
    success: bool
    result: T
    errors: list[ApiMessage] = []
    result_info: ResultInfo | None = None


class ErrorEnvelope(msgspec.Struct):
    success: bool = False
    errors: list[ApiMessage] = []


class Plan(msgspec.Struct):
    name: str


class Account(msgspec.Struct):
    id: str
    name: str


class Zone(msgspec.Struct, kw_only=True):
    id: str
    name: str
    status: str
    paused: bool = False
    type: str = "full"
    plan: Plan
    account: Account
    name_servers: list[str] = []
    original_name_servers: list[str] | None = None
    modified_on: str | None = None
    activated_on: str | None = None


class DnsRecord(msgspec.Struct, kw_only=True):
    id: str
    type: str
    name: str
    content: str
    ttl: int
    proxied: bool = False
    proxiable: bool = False
    priority: int | None = None
    comment: str | None = None
    modified_on: str | None = None


class ZoneSetting(msgspec.Struct, kw_only=True):
    id: str
    value: Any
    editable: bool = True
    time_remaining: int | None = None


class TokenStatus(msgspec.Struct):
    id: str
    status: str


class OAuthTokens(msgspec.Struct):
    access_token: str
    token_type: str = "bearer"
    expires_in: int | None = None
    refresh_token: str | None = None
    scope: str | None = None


# ---------- analytics ----------


class DaySum(msgspec.Struct):
    requests: int = 0
    cachedRequests: int = 0
    bytes: int = 0
    cachedBytes: int = 0
    threats: int = 0
    pageViews: int = 0


class DayUniq(msgspec.Struct):
    uniques: int = 0


class DayDims(msgspec.Struct):
    date: str


class DayGroup(msgspec.Struct):
    dimensions: DayDims
    sum: DaySum
    uniq: DayUniq


class _AZone(msgspec.Struct):
    httpRequests1dGroups: list[DayGroup]


class _AViewer(msgspec.Struct):
    zones: list[_AZone]


class _AData(msgspec.Struct):
    viewer: _AViewer


class GraphQLResponse(msgspec.Struct):
    data: _AData | None = None
    errors: list[ApiMessage] | None = None


ANALYTICS_QUERY = """
query($zone: String!, $since: Date!) {
  viewer { zones(filter: {zoneTag: $zone}) {
    httpRequests1dGroups(limit: 31, filter: {date_geq: $since}, orderBy: [date_ASC]) {
      dimensions { date }
      sum { requests cachedRequests bytes cachedBytes threats pageViews }
      uniq { uniques }
    }
  } }
}
"""


# ---------- client ----------


class Cloudflare:
    def __init__(self, http: httpx.AsyncClient, token: str) -> None:
        self.http = http
        self.headers = {"Authorization": f"Bearer {token}"}

    async def _send(self, method: str, path: str, *, json: Any = None, params: Mapping[str, Any] | None = None) -> httpx.Response:
        content = msgspec.json.encode(json) if json is not None else None
        headers = {**self.headers, "Content-Type": "application/json"} if content else self.headers
        resp = await self.http.request(method, API + path, content=content, params=params, headers=headers)
        if resp.is_error:
            try:
                errors = msgspec.json.decode(resp.content, type=ErrorEnvelope).errors
                message = "; ".join(e.message for e in errors) or resp.reason_phrase
            except msgspec.DecodeError:
                message = resp.reason_phrase
            raise CloudflareError(resp.status_code, message)
        return resp

    async def call[T](self, method: str, path: str, type_: type[T], *, json: Any = None, params: Mapping[str, Any] | None = None) -> T:
        resp = await self._send(method, path, json=json, params=params)
        env = msgspec.json.decode(resp.content, type=Envelope[type_])  # type: ignore[valid-type]
        if not env.success:
            raise CloudflareError(400, "; ".join(e.message for e in env.errors) or "Cloudflare said no")
        return env.result

    async def paged[T](self, path: str, type_: type[T], params: Mapping[str, Any] | None = None) -> list[T]:
        out: list[T] = []
        page = 1
        while True:
            resp = await self._send("GET", path, params={**(params or {}), "page": page, "per_page": 100})
            env = msgspec.json.decode(resp.content, type=Envelope[list[type_]])  # type: ignore[valid-type]
            out.extend(env.result)
            if env.result_info is None or page >= env.result_info.total_pages:
                return out
            page += 1

    # zones
    async def zones(self) -> list[Zone]:
        return await self.paged("/zones", Zone)

    async def zone(self, zone_id: str) -> Zone:
        return await self.call("GET", f"/zones/{zone_id}", Zone)

    # dns
    async def dns_records(self, zone_id: str) -> list[DnsRecord]:
        return await self.paged(f"/zones/{zone_id}/dns_records", DnsRecord)

    async def dns_record(self, zone_id: str, record_id: str) -> DnsRecord:
        return await self.call("GET", f"/zones/{zone_id}/dns_records/{record_id}", DnsRecord)

    async def create_dns(self, zone_id: str, body: dict[str, Any]) -> DnsRecord:
        return await self.call("POST", f"/zones/{zone_id}/dns_records", DnsRecord, json=body)

    async def update_dns(self, zone_id: str, record_id: str, body: dict[str, Any]) -> DnsRecord:
        return await self.call("PATCH", f"/zones/{zone_id}/dns_records/{record_id}", DnsRecord, json=body)

    async def delete_dns(self, zone_id: str, record_id: str) -> None:
        await self._send("DELETE", f"/zones/{zone_id}/dns_records/{record_id}")

    async def export_dns(self, zone_id: str) -> str:
        return (await self._send("GET", f"/zones/{zone_id}/dns_records/export")).text

    # settings
    async def settings(self, zone_id: str) -> list[ZoneSetting]:
        return await self.call("GET", f"/zones/{zone_id}/settings", list[ZoneSetting])

    async def update_setting(self, zone_id: str, setting: str, value: Any) -> ZoneSetting:
        return await self.call("PATCH", f"/zones/{zone_id}/settings/{setting}", ZoneSetting, json={"value": value})

    # cache
    async def purge(self, zone_id: str, body: dict[str, Any]) -> None:
        await self._send("POST", f"/zones/{zone_id}/purge_cache", json=body)

    # analytics
    async def analytics(self, zone_id: str, since: str) -> list[DayGroup]:
        resp = await self._send("POST", "/graphql", json={"query": ANALYTICS_QUERY, "variables": {"zone": zone_id, "since": since}})
        body = msgspec.json.decode(resp.content, type=GraphQLResponse)
        if body.errors:
            raise CloudflareError(400, body.errors[0].message)
        if body.data is None or not body.data.viewer.zones:
            return []
        return body.data.viewer.zones[0].httpRequests1dGroups

    # tokens
    async def verify_token(self) -> TokenStatus:
        return await self.call("GET", "/user/tokens/verify", TokenStatus)


async def exchange_code(http: httpx.AsyncClient, *, client_id: str, client_secret: str, form: dict[str, str]) -> OAuthTokens:
    resp = await http.post(OAUTH_TOKEN, data={**form, "client_id": client_id, "client_secret": client_secret})
    if resp.is_error:
        raise CloudflareError(resp.status_code, f"OAuth token request failed: {resp.text[:200]}")
    return msgspec.json.decode(resp.content, type=OAuthTokens)


TokenKind = Literal["token", "oauth"]
