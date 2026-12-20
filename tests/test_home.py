"""Pinned zones, quick actions and the Cloudflare status indicator."""

from .conftest import TOKEN2, ZONE, ZONE2, H, connect


async def test_pinned_zones_come_first(client):
    await connect(client, label="Personal")
    await connect(client, token=TOKEN2, label="Work")
    names = [z["name"] for z in (await client.get("/api/zones")).json()["zones"]]
    assert names == ["example.com", "other.org"]

    r = await client.put(f"/api/zones/{ZONE2}/pin", json={"pinned": True}, headers=H)
    assert r.status_code == 200, r.text
    zones = (await client.get("/api/zones?refresh=true")).json()["zones"]
    assert [(z["name"], z["pinned"]) for z in zones] == [("other.org", True), ("example.com", False)]
    assert (await client.get(f"/api/zones/{ZONE2}")).json()["pinned"] is True

    await client.put(f"/api/zones/{ZONE2}/pin", json={"pinned": False}, headers=H)
    zones = (await client.get("/api/zones")).json()["zones"]
    assert [z["name"] for z in zones] == ["example.com", "other.org"]


async def test_pin_needs_header_and_known_zone(client):
    await connect(client)
    assert (await client.put(f"/api/zones/{ZONE}/pin", json={"pinned": True})).status_code == 403
    r = await client.put(f"/api/zones/{'f' * 32}/pin", json={"pinned": True}, headers=H)
    assert r.status_code == 404
    assert r.json()["code"] == "unknown_zone"


async def test_pinning_writes_nothing_to_cloudflare(client):
    await connect(client)
    before = len(client.fake.calls)
    await client.put(f"/api/zones/{ZONE}/pin", json={"pinned": True}, headers=H)
    assert [c for c in client.fake.calls[before:] if c[0] != "GET"] == []


async def test_quick_actions_are_logged(client):
    await connect(client)
    await client.post(f"/api/zones/{ZONE}/purge", json={"everything": True}, headers=H)
    await client.patch(f"/api/zones/{ZONE}/settings/development_mode", json={"value": "on"}, headers=H)
    await client.patch(f"/api/zones/{ZONE}/settings/security_level", json={"value": "under_attack"}, headers=H)
    r = await client.patch(f"/api/zones/{ZONE}/pause", json={"paused": True}, headers=H)
    assert r.status_code == 200, r.text
    log = (await client.get("/api/activity?zone=example.com")).json()
    assert [e["action"] for e in log[:4]] == ["zone", "setting", "setting", "purge"]


async def test_cloudflare_status_is_cached_and_hides_resolved(client):
    r = await client.get("/api/cloudflare-status")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["indicator"] == "minor"
    assert [i["name"] for i in body["incidents"]] == ["Delays in Amsterdam"]
    assert body["url"] == "https://www.cloudflarestatus.com"
    await client.get("/api/cloudflare-status")
    assert client.fake.status_calls == 1


async def test_cloudflare_status_unreachable(client):
    client.fake.status = None
    body = (await client.get("/api/cloudflare-status")).json()
    assert body["indicator"] == "unknown"
    assert body["incidents"] == []


async def test_cloudflare_status_details(client):
    body = (await client.get("/api/cloudflare-status/details")).json()
    assert body["updated_at"] == "2026-12-20T10:00:00Z"
    assert [i["name"] for i in body["incidents"]] == ["Delays in Amsterdam"]
    assert body["incidents"][0]["incident_updates"][0]["body"] == "Looking into it."
    assert body["incidents"][0]["components"] == [{"name": "Amsterdam, Netherlands - (AMS)"}]
    assert [m["name"] for m in body["maintenances"]] == ["LHR maintenance"]
    assert [(g["name"], g["status"]) for g in body["groups"]] == [
        ("Services", "operational"),
        ("Europe", "partial_outage"),
    ]
    assert [c["name"] for c in body["groups"][1]["components"]] == [
        "Amsterdam, Netherlands - (AMS)",
        "Berlin, Germany - (TXL)",
    ]
    assert body["groups"][0]["components"][0]["description"] == "The v4 API"
    assert [i["name"] for i in body["history"]] == ["Slow dashboard"]
    assert body["history_available"] is True
    await client.get("/api/cloudflare-status/details")
    assert client.fake.status_calls == 2


async def test_cloudflare_status_details_without_history(client):
    client.fake.status_history = None
    body = (await client.get("/api/cloudflare-status/details")).json()
    assert body["history"] == [] and body["history_available"] is False
    assert body["incidents"]


async def test_cloudflare_status_details_unreachable(client):
    client.fake.status = None
    body = (await client.get("/api/cloudflare-status/details")).json()
    assert body["indicator"] == "unknown"
    assert body["groups"] == [] and body["history_available"] is False
