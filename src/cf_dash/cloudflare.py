"""A small async client for the parts of the Cloudflare API this app uses."""

from __future__ import annotations

import asyncio
import re
import time
from collections.abc import Mapping, Sequence
from typing import Any, Literal, NotRequired, TypedDict

import httpx
import msgspec

API = "https://api.cloudflare.com/client/v4"
REDIRECT_PHASE = "http_request_dynamic_redirect"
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


class RateLimiter:
    """Keeps one credential under Cloudflare's limit of 1200 requests per 5 minutes.

    A token bucket refills at 4 requests a second with a burst of 40, and a semaphore
    caps how many requests run at once, so fan-out over many zones stays polite.
    """

    def __init__(self, rate: float = 4.0, burst: int = 40, concurrency: int = 6) -> None:
        self.rate = rate
        self.burst = burst
        self.tokens = float(burst)
        self.updated = time.monotonic()
        self.lock = asyncio.Lock()
        self.slots = asyncio.Semaphore(concurrency)

    async def acquire(self) -> None:
        async with self.lock:
            while True:
                now = time.monotonic()
                self.tokens = min(self.burst, self.tokens + (now - self.updated) * self.rate)
                self.updated = now
                if self.tokens >= 1:
                    self.tokens -= 1
                    return
                await asyncio.sleep((1 - self.tokens) / self.rate)

    def pause(self, seconds: float) -> None:
        """Cloudflare said slow down: empty the bucket so the next calls wait."""
        self.tokens = -seconds * self.rate


# ---------- request bodies ----------


class DnsRecordBody(TypedDict):
    type: str
    name: str
    content: str
    ttl: NotRequired[int]
    proxied: NotRequired[bool]
    priority: NotRequired[int]
    comment: NotRequired[str]


class DnsRecordChange(TypedDict, total=False):
    type: str
    name: str
    content: str
    ttl: int
    proxied: bool
    priority: int
    comment: str


class PurgeBody(TypedDict, total=False):
    purge_everything: bool
    files: list[str]
    hosts: list[str]
    prefixes: list[str]
    tags: list[str]


class FirewallRuleBody(TypedDict):
    description: str
    expression: str
    action: str
    enabled: bool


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
    legacy_id: str = ""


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


class CertInfo(msgspec.Struct, kw_only=True):
    id: str = ""
    issuer: str = ""
    expires_on: str | None = None
    status: str = ""


class CertificatePack(msgspec.Struct, kw_only=True):
    id: str
    type: str
    status: str
    hosts: list[str] = []
    certificate_authority: str | None = None
    validity_days: int | None = None
    certificates: list[CertInfo] = []


class Dnssec(msgspec.Struct, kw_only=True):
    status: str
    ds: str | None = None
    digest: str | None = None
    digest_type: str | None = None
    algorithm: str | None = None
    key_tag: int | None = None
    public_key: str | None = None
    flags: int | None = None


class ImportResult(msgspec.Struct):
    recs_added: int = 0
    total_records_parsed: int = 0


class TargetUrl(msgspec.Struct, omit_defaults=True):
    value: str | None = None
    expression: str | None = None


class FromValue(msgspec.Struct, omit_defaults=True):
    target_url: TargetUrl
    status_code: int = 301
    preserve_query_string: bool = False


class RedirectParams(msgspec.Struct, omit_defaults=True):
    from_value: FromValue | None = None


class Rule(msgspec.Struct, kw_only=True, omit_defaults=True):
    id: str | None = None
    expression: str
    action: str
    description: str = ""
    enabled: bool = True
    action_parameters: RedirectParams | None = None


class FirewallRule(msgspec.Struct, kw_only=True):
    id: str
    expression: str
    action: str
    description: str = ""
    enabled: bool = True
    action_parameters: dict[str, Any] | msgspec.UnsetType = msgspec.UNSET


class FirewallRuleset(msgspec.Struct, kw_only=True):
    id: str
    rules: list[FirewallRule] = []


class Ruleset(msgspec.Struct, kw_only=True):
    id: str
    rules: list[Rule] = []


class TokenStatus(msgspec.Struct):
    id: str
    status: str


class OAuthTokens(msgspec.Struct):
    access_token: str
    token_type: str = "bearer"
    expires_in: int | None = None
    refresh_token: str | None = None
    scope: str | None = None


# ---------- tunnels ----------


class TunnelConnection(msgspec.Struct, kw_only=True):
    colo_name: str = ""
    client_id: str = ""
    client_version: str = ""
    opened_at: str | None = None
    origin_ip: str = ""
    is_pending_reconnect: bool = False


class Tunnel(msgspec.Struct, kw_only=True):
    id: str
    name: str
    status: str = "inactive"
    created_at: str | None = None
    conns_active_at: str | None = None
    remote_config: bool = False
    connections: list[TunnelConnection] = []


class IngressRule(msgspec.Struct, kw_only=True):
    service: str = ""
    hostname: str | None = None
    path: str | None = None


class TunnelConfigBody(msgspec.Struct, kw_only=True):
    ingress: list[IngressRule] = []


class TunnelConfig(msgspec.Struct, kw_only=True):
    config: TunnelConfigBody | None = None
    source: str = ""


# ---------- security ----------

AccessMode = Literal["block", "challenge", "js_challenge", "managed_challenge", "whitelist"]
AccessTarget = Literal["ip", "ip6", "ip_range", "asn", "country"]


class AccessConfig(msgspec.Struct):
    target: str
    value: str


class AccessScope(msgspec.Struct, kw_only=True):
    type: str = "zone"


class AccessRule(msgspec.Struct, kw_only=True):
    id: str
    mode: str
    configuration: AccessConfig
    notes: str = ""
    created_on: str | None = None
    scope: AccessScope = msgspec.field(default_factory=AccessScope)


class AccessRuleBody(TypedDict):
    mode: AccessMode
    configuration: dict[str, str]
    notes: str


class AccessRuleChange(TypedDict):
    mode: AccessMode
    notes: str


class BotManagement(msgspec.Struct, kw_only=True):
    fight_mode: bool | None = None
    sbfm_definitely_automated: str | None = None
    using_latest_model: bool | None = None


class SecurityEvent(msgspec.Struct, kw_only=True):
    action: str = ""
    source: str = ""
    ruleId: str = ""
    clientCountryName: str = ""
    clientIP: str = ""
    clientRequestHTTPHost: str = ""
    clientRequestPath: str = ""
    clientRequestHTTPMethodName: str = ""
    datetime: str = ""
    # Extra detail, requested when Cloudflare's schema has it (see EVENT_EXTRAS).
    rayName: str = ""
    userAgent: str = ""
    clientAsn: str | int = ""
    clientASNDescription: str = ""
    clientRequestQuery: str = ""
    clientRequestScheme: str = ""
    clientRequestHTTPProtocol: str = ""
    clientRefererHost: str = ""
    clientRefererPath: str = ""
    clientIPClass: str = ""
    edgeColoName: str = ""
    edgeResponseStatus: int = 0
    originResponseStatus: int = 0
    description: str = ""
    rulesetId: str = ""
    kind: str = ""
    # Not from Cloudflare: the custom rule's name, filled in by the route when it's known.
    rule_name: str = ""


class _EZone(msgspec.Struct):
    events: list[SecurityEvent] = []


class _EViewer(msgspec.Struct):
    zones: list[_EZone]


class _EData(msgspec.Struct):
    viewer: _EViewer


class EventsResponse(msgspec.Struct):
    data: _EData | None = None
    errors: list[ApiMessage] | None = None


EVENT_FIELDS = (
    "action source ruleId clientCountryName clientIP clientRequestHTTPHost clientRequestPath "
    "clientRequestHTTPMethodName datetime"
)
# Asked for as well, for the detail view. Cloudflare's docs don't list the dataset's full schema
# and one unknown field fails the whole query, so any field it rejects is dropped and remembered.
EVENT_EXTRAS = (
    "rayName",
    "userAgent",
    "clientAsn",
    "clientASNDescription",
    "clientRequestQuery",
    "clientRequestScheme",
    "clientRequestHTTPProtocol",
    "clientRefererHost",
    "clientRefererPath",
    "clientIPClass",
    "edgeColoName",
    "edgeResponseStatus",
    "originResponseStatus",
    "description",
    "rulesetId",
    "kind",
)
EVENTS_LIMIT = 100


def events_query(extras: Sequence[str]) -> str:
    fields = " ".join([EVENT_FIELDS, *extras])
    return f"""
query($zone: String!, $filter: FirewallEventsAdaptiveFilter_InputObject) {{
  viewer {{ zones(filter: {{zoneTag: $zone}}) {{
    events: firewallEventsAdaptive(limit: {EVENTS_LIMIT}, filter: $filter, orderBy: [datetime_DESC]) {{
      {fields}
    }}
  }} }}
}}
"""


def rejected_fields(message: str, asked: Sequence[str]) -> list[str]:
    """Which of the extra fields a GraphQL error message names."""
    return [f for f in asked if re.search(rf"\b{re.escape(f)}\b", message)]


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
    groups: list[DayGroup] = []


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
    groups: httpRequests1dGroups(limit: 31, filter: {date_geq: $since}, orderBy: [date_ASC]) {
      dimensions { date }
      sum { requests cachedRequests bytes cachedBytes threats pageViews }
      uniq { uniques }
    }
  } }
}
"""


HOURLY_QUERY = """
query($zone: String!, $since: DateTime!, $until: DateTime!) {
  viewer { zones(filter: {zoneTag: $zone}) {
    groups: httpRequests1hGroups(limit: 24, filter: {datetime_geq: $since, datetime_lt: $until}, orderBy: [datetime_ASC]) {
      dimensions { date: datetime }
      sum { requests cachedRequests bytes cachedBytes threats pageViews }
      uniq { uniques }
    }
  } }
}
"""


# ---------- client ----------


class Cloudflare:
    def __init__(self, http: httpx.AsyncClient, token: str, limiter: RateLimiter | None = None) -> None:
        self.http = http
        self.headers = {"Authorization": f"Bearer {token}"}
        self.limiter = limiter or RateLimiter()

    async def _request(self, method: str, url: str, **kwargs: Any) -> httpx.Response:
        """Send one request under the rate limit. A 429 waits for Retry-After (up to 10s) once."""
        for attempt in range(2):
            await self.limiter.acquire()
            async with self.limiter.slots:
                resp = await self.http.request(method, url, **kwargs)
            if resp.status_code != 429 or attempt:
                return resp
            try:
                wait = min(10.0, float(resp.headers.get("retry-after", "2")))
            except ValueError:
                wait = 2.0
            self.limiter.pause(wait)
        raise AssertionError("unreachable")

    async def _send(
        self, method: str, path: str, *, json: Any = None, params: Mapping[str, Any] | None = None
    ) -> httpx.Response:
        content = msgspec.json.encode(json) if json is not None else None
        headers = {**self.headers, "Content-Type": "application/json"} if content else self.headers
        resp = await self._request(method, API + path, content=content, params=params, headers=headers)
        if resp.is_error:
            try:
                errors = msgspec.json.decode(resp.content, type=ErrorEnvelope).errors
                message = "; ".join(e.message for e in errors) or resp.reason_phrase
            except msgspec.DecodeError:
                message = resp.reason_phrase
            raise CloudflareError(resp.status_code, message)
        return resp

    async def call[T](
        self, method: str, path: str, type_: type[T], *, json: Any = None, params: Mapping[str, Any] | None = None
    ) -> T:
        resp = await self._send(method, path, json=json, params=params)
        env = msgspec.json.decode(resp.content, type=Envelope[msgspec.Raw])
        if not env.success:
            raise CloudflareError(400, "; ".join(e.message for e in env.errors) or "Cloudflare said no")
        return msgspec.json.decode(env.result, type=type_)

    async def paged[T](self, path: str, type_: type[T], params: Mapping[str, Any] | None = None) -> list[T]:
        out: list[T] = []
        page = 1
        while True:
            resp = await self._send("GET", path, params={**(params or {}), "page": page, "per_page": 100})
            env = msgspec.json.decode(resp.content, type=Envelope[list[msgspec.Raw]])
            out.extend(msgspec.json.decode(item, type=type_) for item in env.result)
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

    async def create_dns(self, zone_id: str, body: DnsRecordBody) -> DnsRecord:
        return await self.call("POST", f"/zones/{zone_id}/dns_records", DnsRecord, json=body)

    async def update_dns(self, zone_id: str, record_id: str, body: DnsRecordChange) -> DnsRecord:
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
    async def purge(self, zone_id: str, body: PurgeBody) -> None:
        await self._send("POST", f"/zones/{zone_id}/purge_cache", json=body)

    # analytics
    async def analytics(self, zone_id: str, since: str, until: str | None = None) -> list[DayGroup]:
        variables = {"zone": zone_id, "since": since}
        if until:
            variables["until"] = until
        resp = await self._send(
            "POST",
            "/graphql",
            json={
                "query": HOURLY_QUERY if until else ANALYTICS_QUERY,
                "variables": variables,
            },
        )
        body = msgspec.json.decode(resp.content, type=GraphQLResponse)
        if body.errors:
            raise CloudflareError(400, body.errors[0].message)
        if body.data is None or not body.data.viewer.zones:
            return []
        return body.data.viewer.zones[0].groups

    async def set_paused(self, zone_id: str, paused: bool) -> Zone:
        return await self.call("PATCH", f"/zones/{zone_id}", Zone, json={"paused": paused})

    # ssl
    async def certificate_packs(self, zone_id: str) -> list[CertificatePack]:
        return await self.call(
            "GET", f"/zones/{zone_id}/ssl/certificate_packs", list[CertificatePack], params={"status": "all"}
        )

    async def dnssec(self, zone_id: str) -> Dnssec:
        return await self.call("GET", f"/zones/{zone_id}/dnssec", Dnssec)

    async def set_dnssec(self, zone_id: str, on: bool) -> Dnssec:
        return await self.call(
            "PATCH", f"/zones/{zone_id}/dnssec", Dnssec, json={"status": "active" if on else "disabled"}
        )

    async def import_dns(self, zone_id: str, filename: str, data: bytes, proxied: bool) -> ImportResult:
        resp = await self._request(
            "POST",
            f"{API}/zones/{zone_id}/dns_records/import",
            headers=self.headers,
            files={"file": (filename, data, "text/plain")},
            data={"proxied": "true" if proxied else "false"},
        )
        if resp.is_error:
            try:
                errors = msgspec.json.decode(resp.content, type=ErrorEnvelope).errors
                message = "; ".join(e.message for e in errors) or resp.reason_phrase
            except msgspec.DecodeError:
                message = resp.reason_phrase
            raise CloudflareError(resp.status_code, message)
        return msgspec.json.decode(resp.content, type=Envelope[ImportResult]).result

    async def firewall_ruleset(self, zone_id: str) -> FirewallRuleset | None:
        try:
            return await self.call(
                "GET", f"/zones/{zone_id}/rulesets/phases/http_request_firewall_custom/entrypoint", FirewallRuleset
            )
        except CloudflareError as exc:
            if exc.status == 404:
                return None
            raise

    async def save_firewall_rule(self, zone_id: str, rule_id: str | None, rule: FirewallRuleBody) -> None:
        current = await self.firewall_ruleset(zone_id)
        path = f"/zones/{zone_id}/rulesets"
        if rule_id:
            if current is None or not any(r.id == rule_id for r in current.rules):
                raise CloudflareError(404, "Rule no longer exists")
            await self.call("PATCH", f"{path}/{current.id}/rules/{rule_id}", FirewallRuleset, json=rule)
        elif current:
            await self.call("POST", f"{path}/{current.id}/rules", FirewallRuleset, json=rule)
        else:
            body = {"name": "Custom rules", "kind": "zone", "phase": "http_request_firewall_custom", "rules": [rule]}
            await self.call("POST", path, FirewallRuleset, json=body)

    # redirect rules (single redirects live in the zone's dynamic redirect entry point ruleset)
    async def redirect_rules(self, zone_id: str) -> list[Rule]:
        try:
            return (
                await self.call("GET", f"/zones/{zone_id}/rulesets/phases/{REDIRECT_PHASE}/entrypoint", Ruleset)
            ).rules
        except CloudflareError as exc:
            if exc.status == 404:
                return []
            raise

    async def put_redirect_rules(self, zone_id: str, rules: list[Rule]) -> list[Rule]:
        body = {"rules": [msgspec.to_builtins(r) for r in rules]}
        return (
            await self.call("PUT", f"/zones/{zone_id}/rulesets/phases/{REDIRECT_PHASE}/entrypoint", Ruleset, json=body)
        ).rules

    # ip access rules (zone level)
    async def access_rules(self, zone_id: str) -> list[AccessRule]:
        return await self.paged(f"/zones/{zone_id}/firewall/access_rules/rules", AccessRule)

    async def create_access_rule(self, zone_id: str, body: AccessRuleBody) -> AccessRule:
        return await self.call("POST", f"/zones/{zone_id}/firewall/access_rules/rules", AccessRule, json=body)

    async def update_access_rule(self, zone_id: str, rule_id: str, body: AccessRuleChange) -> AccessRule:
        path = f"/zones/{zone_id}/firewall/access_rules/rules/{rule_id}"
        return await self.call("PATCH", path, AccessRule, json=body)

    async def delete_access_rule(self, zone_id: str, rule_id: str) -> None:
        await self._send("DELETE", f"/zones/{zone_id}/firewall/access_rules/rules/{rule_id}")

    # bots
    async def bot_management(self, zone_id: str) -> BotManagement:
        return await self.call("GET", f"/zones/{zone_id}/bot_management", BotManagement)

    async def set_fight_mode(self, zone_id: str, on: bool) -> BotManagement:
        return await self.call("PUT", f"/zones/{zone_id}/bot_management", BotManagement, json={"fight_mode": on})

    # security events
    async def security_events(
        self, zone_id: str, since: str, extras: Sequence[str] = EVENT_EXTRAS
    ) -> tuple[list[SecurityEvent], list[str]]:
        """Recent security events, and the extra fields that Cloudflare accepted."""
        variables = {"zone": zone_id, "filter": {"datetime_geq": since}}
        asked = list(extras)
        for _ in range(6):
            resp = await self._send("POST", "/graphql", json={"query": events_query(asked), "variables": variables})
            body = msgspec.json.decode(resp.content, type=EventsResponse)
            if not body.errors:
                events = body.data.viewer.zones[0].events if body.data and body.data.viewer.zones else []
                return events, asked
            message = body.errors[0].message
            unknown = rejected_fields(message, asked)
            if not unknown:
                raise CloudflareError(403 if "not authorized" in message.lower() else 400, message)
            asked = [f for f in asked if f not in unknown]
        raise CloudflareError(400, "Cloudflare kept rejecting the security events query")

    # tunnels (account level)
    async def tunnels(self, account_id: str) -> list[Tunnel]:
        return await self.paged(f"/accounts/{account_id}/cfd_tunnel", Tunnel, {"is_deleted": "false"})

    async def tunnel_config(self, account_id: str, tunnel_id: str) -> TunnelConfig:
        return await self.call("GET", f"/accounts/{account_id}/cfd_tunnel/{tunnel_id}/configurations", TunnelConfig)

    # tokens
    async def verify_token(self) -> TokenStatus:
        return await self.call("GET", "/user/tokens/verify", TokenStatus)


async def exchange_code(
    http: httpx.AsyncClient, *, client_id: str, client_secret: str, form: dict[str, str]
) -> OAuthTokens:
    resp = await http.post(OAUTH_TOKEN, data={**form, "client_id": client_id, "client_secret": client_secret})
    if resp.is_error:
        raise CloudflareError(resp.status_code, f"OAuth token request failed: {resp.text[:200]}")
    return msgspec.json.decode(resp.content, type=OAuthTokens)


# Cloudflare's own status page (Atlassian Statuspage). Public, no token.
STATUS_PAGE = "https://www.cloudflarestatus.com"
STATUS_URL = f"{STATUS_PAGE}/api/v2/summary.json"
STATUS_HISTORY_URL = f"{STATUS_PAGE}/api/v2/incidents.json"


class StatusIndicator(msgspec.Struct):
    indicator: str  # none | minor | major | critical | maintenance
    description: str


class StatusUpdate(msgspec.Struct, kw_only=True):
    status: str
    body: str = ""
    created_at: str | None = None


class StatusAffected(msgspec.Struct, kw_only=True):
    name: str


class StatusIncident(msgspec.Struct, kw_only=True):
    id: str = ""
    name: str
    status: str
    impact: str = "none"
    shortlink: str = ""
    created_at: str | None = None
    updated_at: str | None = None
    resolved_at: str | None = None
    scheduled_for: str | None = None
    scheduled_until: str | None = None
    incident_updates: list[StatusUpdate] = msgspec.field(default_factory=list[StatusUpdate])
    components: list[StatusAffected] = msgspec.field(default_factory=list[StatusAffected])


class StatusComponent(msgspec.Struct, kw_only=True):
    id: str
    name: str
    # operational | degraded_performance | partial_outage | major_outage | under_maintenance
    status: str
    group: bool = False
    group_id: str | None = None
    position: int = 0
    description: str | None = None


class StatusPageInfo(msgspec.Struct, kw_only=True):
    updated_at: str | None = None


class StatusSummary(msgspec.Struct, kw_only=True):
    status: StatusIndicator
    page: StatusPageInfo = msgspec.field(default_factory=StatusPageInfo)
    incidents: list[StatusIncident] = msgspec.field(default_factory=list[StatusIncident])
    components: list[StatusComponent] = msgspec.field(default_factory=list[StatusComponent])
    scheduled_maintenances: list[StatusIncident] = msgspec.field(default_factory=list[StatusIncident])


class StatusHistory(msgspec.Struct, kw_only=True):
    incidents: list[StatusIncident] = msgspec.field(default_factory=list[StatusIncident])


async def cloudflare_status(http: httpx.AsyncClient) -> StatusSummary:
    """Fetch Cloudflare's status summary from cloudflarestatus.com."""
    resp = await http.get(STATUS_URL, timeout=10)
    if resp.is_error:
        raise CloudflareError(resp.status_code, f"cloudflarestatus.com answered {resp.status_code}")
    return msgspec.json.decode(resp.content, type=StatusSummary)


async def cloudflare_status_history(http: httpx.AsyncClient) -> StatusHistory:
    """The last 50 incidents, resolved ones included."""
    resp = await http.get(STATUS_HISTORY_URL, timeout=10)
    if resp.is_error:
        raise CloudflareError(resp.status_code, f"cloudflarestatus.com answered {resp.status_code}")
    return msgspec.json.decode(resp.content, type=StatusHistory)


TokenKind = Literal["token", "oauth"]
