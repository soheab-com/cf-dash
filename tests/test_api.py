"""API tests against a fake Cloudflare and the cf_dash_test database."""

import pytest

from .conftest import REC, RULE, ZONE, H, connect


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
    zones = (await client.get("/api/zones")).json()["zones"]
    assert zones[0]["name"] == "example.com"
    assert zones[0]["connection_label"] == "Cloudflare"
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
    r = await client.post(
        f"/api/zones/{ZONE}/redirects", json={"host": "old.example.com", "target": "https://example.com/"}, headers=H
    )
    assert r.status_code == 201, r.text
    assert r.json()[0]["simple"]["host"] == "old.example.com"
    r = await client.patch(
        f"/api/zones/{ZONE}/redirects/{RULE}",
        json={"host": "old.example.com", "path": "/x", "target": "https://example.com/y", "status_code": 302},
        headers=H,
    )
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
    rule = {
        "description": "Admin",
        "expression": 'http.request.uri.path matches r"^/admin(/|$)"',
        "action": "managed_challenge",
        "enabled": False,
    }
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


async def test_static_files_have_types_and_stay_inside(client):
    r = await client.get("/static/app.js")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/javascript")
    assert (await client.get("/static/manifest.webmanifest")).headers["content-type"] == "application/manifest+json"
    assert (await client.get("/static/../pyproject.toml")).status_code == 404
    assert (await client.get("/static/%2e%2e/pyproject.toml")).status_code == 404
