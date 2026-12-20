"""API tests against a fake Cloudflare and the cf_dash_test database."""

import json

import httpx
import pytest
from litestar.testing import AsyncTestClient

from cf_dash.app import create_app
from cf_dash.config import get_settings

ZONE = "a" * 32
REC = "1" * 32
RULE = "f" * 32
H = {"X-CF-Dash": "1"}


def ok(result, **extra):
    return httpx.Response(200, json={"success": True, "errors": [], "result": result, **extra})


ZONE_JSON = {"id": ZONE, "name": "example.com", "status": "active", "plan": {"name": "Free"},
             "account": {"id": "b" * 32, "name": "Me"}, "name_servers": ["a.ns.cloudflare.com"]}
RECORD = {"id": REC, "type": "A", "name": "example.com", "content": "192.0.2.1", "ttl": 1, "proxied": True, "proxiable": True}


class FakeCloudflare:
    def __init__(self):
        self.calls = []
        self.rules = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path.removeprefix("/client/v4")
        body = json.loads(request.content) if request.content and request.headers.get("content-type") == "application/json" else None
        self.calls.append((request.method, path, body))
        if request.headers.get("authorization") != "Bearer good-token-good-token-1234":
            return httpx.Response(401, json={"success": False, "errors": [{"code": 1000, "message": "Invalid API Token"}]})
        match request.method, path:
            case "POST", "/graphql":
                hourly = "httpRequests1hGroups" in body["query"]
                assert hourly == ("until" in body["variables"])
                group = {"dimensions": {"date": body["variables"]["since"]}, "sum": {"requests": 12}, "uniq": {}}
                return httpx.Response(200, json={"data": {"viewer": {"zones": [{"groups": [group]}]}}})
            case "GET", "/user/tokens/verify":
                return ok({"id": "t", "status": "active"})
            case "GET", "/zones":
                return ok([ZONE_JSON], result_info={"page": 1, "total_pages": 1})
            case "GET", p if p == f"/zones/{ZONE}":
                return ok(ZONE_JSON)
            case "PATCH", p if p == f"/zones/{ZONE}":
                return ok({**ZONE_JSON, "paused": body["paused"]})
            case "GET", p if p == f"/zones/{ZONE}/dns_records":
                return ok([RECORD], result_info={"page": 1, "total_pages": 1})
            case "PATCH", p if p == f"/zones/{ZONE}/dns_records/{REC}":
                return ok({**RECORD, **body})
            case "POST", p if p == f"/zones/{ZONE}/rulesets":
                assert body["phase"] == "http_request_firewall_custom"
                self.rules = [{**body["rules"][0], "id": RULE}]
                return ok({"id": "r" * 32, "rules": self.rules})
            case "PATCH", p if p.endswith(f"/rules/{RULE}"):
                self.rules[0].update(body)
                return ok({"id": "r" * 32, "rules": self.rules})
            case "GET", p if p.endswith("/entrypoint"):
                if not self.rules:
                    return httpx.Response(404, json={"success": False, "errors": [{"message": "not found"}]})
                return ok({"id": "r" * 32, "rules": self.rules})
            case "PUT", p if p.endswith("/entrypoint"):
                self.rules = [{**r, "id": r.get("id") or RULE} for r in body["rules"]]
                return ok({"id": "r" * 32, "rules": self.rules})
            case "PATCH", p if p.startswith(f"/zones/{ZONE}/settings/"):
                return ok({"id": p.split("/")[-1], "value": body["value"]})
            case "GET", p if p == f"/zones/{ZONE}/settings":
                return ok([{"id": "ssl", "value": "full"}, {"id": "not_shown", "value": "x"}])
        return httpx.Response(404, json={"success": False, "errors": [{"message": f"unmocked {path}"}]})


@pytest.fixture
async def client():
    fake = FakeCloudflare()
    app = create_app(get_settings(), httpx.MockTransport(fake))
    async with AsyncTestClient(app) as c:
        c.fake = fake
        await c.delete("/api/connection", headers=H)
        yield c


async def connect(c):
    r = await c.post("/api/connection/token", json={"token": "good-token-good-token-1234"}, headers=H)
    assert r.status_code == 201, r.text


async def test_not_connected(client):
    r = await client.get("/api/connection")
    assert r.json()["connected"] is False
    assert "permissionGroupKeys" in r.json()["token_url"]
    r = await client.get("/api/zones")
    assert r.status_code == 409 and r.json()["code"] == "not_connected"


async def test_writes_need_header(client):
    r = await client.post("/api/connection/token", json={"token": "good-token-good-token-1234"})
    assert r.status_code == 403


async def test_bad_token_is_rejected(client):
    r = await client.post("/api/connection/token", json={"token": "bad-token-bad-token-bad"}, headers=H)
    assert r.status_code == 400
    assert "Invalid API Token" in r.json()["detail"]


async def test_token_is_encrypted_at_rest(client):
    await connect(client)
    import asyncpg
    conn = await asyncpg.connect(host="/var/run/postgresql", database="cf_dash_test")
    stored = await conn.fetchval("select access_token from connection")
    await conn.close()
    assert stored and "good-token" not in stored


async def test_zones_dns_and_activity(client):
    await connect(client)
    zones = (await client.get("/api/zones")).json()
    assert zones[0]["name"] == "example.com"
    recs = (await client.get(f"/api/zones/{ZONE}/dns")).json()
    assert recs[0]["content"] == "192.0.2.1"
    r = await client.patch(f"/api/zones/{ZONE}/dns/{REC}", json={"proxied": False}, headers=H)
    assert r.status_code == 200 and r.json()["proxied"] is False
    assert client.fake.calls[-1][2] == {"proxied": False} or any(c[2] == {"proxied": False} for c in client.fake.calls)
    log = (await client.get("/api/activity", params={"zone": "example.com"})).json()
    assert log[0]["action"] == "dns.update"


async def test_dns_validation(client):
    await connect(client)
    r = await client.post(f"/api/zones/{ZONE}/dns", json={"type": "a", "name": "", "content": "x"}, headers=H)
    assert r.status_code == 400
    r = await client.get("/api/zones/not-a-zone/dns")
    assert r.status_code in (400, 404)


@pytest.mark.parametrize("key", ["browser_check", "email_obfuscation", "hotlink_protection"])
async def test_security_toggle(client, key):
    await connect(client)
    for value in ("on", "off"):
        r = await client.patch(f"/api/zones/{ZONE}/settings/{key}", json={"value": value}, headers=H)
        assert r.json()["value"] == value


async def test_settings_are_filtered(client):
    await connect(client)
    s = (await client.get(f"/api/zones/{ZONE}/settings")).json()
    assert set(s) == {"ssl"}
    r = await client.patch(f"/api/zones/{ZONE}/settings/not_shown", json={"value": "on"}, headers=H)
    assert r.status_code == 404


async def test_redirects_crud(client):
    await connect(client)
    assert (await client.get(f"/api/zones/{ZONE}/redirects")).json() == []
    r = await client.post(f"/api/zones/{ZONE}/redirects", json={"host": "old.example.com", "target": "https://example.com/"}, headers=H)
    assert r.status_code == 201, r.text
    assert r.json()[0]["simple"]["host"] == "old.example.com"
    r = await client.patch(f"/api/zones/{ZONE}/redirects/{RULE}", json={"host": "old.example.com", "path": "/x", "target": "https://example.com/y", "status_code": 302}, headers=H)
    assert r.json()[0]["status_code"] == 302 and r.json()[0]["simple"]["path"] == "/x"
    r = await client.delete(f"/api/zones/{ZONE}/redirects/{RULE}", headers=H)
    assert r.json() == []


async def test_pause(client):
    await connect(client)
    r = await client.patch(f"/api/zones/{ZONE}/pause", json={"paused": True}, headers=H)
    assert r.json()["paused"] is True


async def test_custom_rule(client):
    await connect(client)
    path = f"/api/zones/{ZONE}/firewall"
    rule = {"description": "Admin", "expression": 'http.request.uri.path matches r"^/admin(/|$)"',
            "action": "managed_challenge", "enabled": False}
    assert (await client.post(path, headers=H, json=rule)).status_code == 201
    assert (await client.get(path)).json() == [{**rule, "id": RULE}]
    rule.update(id=RULE, enabled=True)
    assert (await client.post(path, headers=H, json=rule)).status_code == 201
    assert (await client.get(path)).json() == [rule]


@pytest.mark.parametrize("days", [1, 7, 30])
async def test_traffic_resolution(client, days):
    await connect(client)
    result = await client.get(f"/api/zones/{ZONE}/analytics?days={days}")
    row = result.json()[0]
    assert row["sum"]["requests"] == 12
    assert ("T" in row["dimensions"]["date"]) == (days == 1)
