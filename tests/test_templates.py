"""DNS templates: CRUD, import/export, preview with conflicts, apply."""

import pytest

from .conftest import TOKEN2, ZONE, ZONE2, H, connect

FASTMAIL = {
    "name": "Fastmail",
    "description": "MX, SPF and DKIM",
    "records": [
        {"type": "MX", "name": "@", "content": "in1-smtp.messagingengine.com", "priority": 10},
        {"type": "TXT", "name": "@", "content": "v=spf1 include:spf.messagingengine.com ?all"},
        {"type": "CNAME", "name": "fm1._domainkey", "content": "fm1.{domain}.dkim.fmhosted.com"},
    ],
}
APP = {"name": "App", "records": [{"type": "CNAME", "name": "{sub}", "content": "{sub}.apps.example.net"}]}


@pytest.fixture
async def two(client):
    await connect(client, label="Personal")
    await connect(client, TOKEN2, label="Work")
    for t in (await client.get("/api/templates")).json():
        await client.delete(f"/api/templates/{t['id']}", headers=H)
    return client


async def test_crud_and_validation(two):
    r = await two.post("/api/templates", json=FASTMAIL, headers=H)
    assert r.status_code == 201, r.text
    tid = r.json()["id"]
    assert r.json()["uses_sub"] is False
    assert (await two.post("/api/templates", json=FASTMAIL, headers=H)).status_code == 409
    r = await two.put(f"/api/templates/{tid}", json={**FASTMAIL, "description": "Mail"}, headers=H)
    assert r.json()["description"] == "Mail"
    bad = {"name": "Bad", "records": [{"type": "A", "name": 'x" or', "content": "1.2.3.4"}]}
    assert (await two.post("/api/templates", json=bad, headers=H)).status_code == 400
    assert (await two.delete(f"/api/templates/{tid}", headers=H)).status_code == 200
    assert (await two.get("/api/templates")).json() == []


async def test_export_then_import(two):
    await two.post("/api/templates", json=FASTMAIL, headers=H)
    r = await two.get("/api/templates/export")
    assert "attachment" in r.headers["content-disposition"]
    exported = r.json()
    assert exported["format"] == "cf-dash.templates" and exported["templates"][0]["name"] == "Fastmail"
    exported["templates"].append(APP)
    r = await two.post("/api/templates/import", json=exported, headers=H)
    assert r.json() == {"created": 1, "updated": 1}
    assert [t["name"] for t in (await two.get("/api/templates")).json()] == ["App", "Fastmail"]
    assert (await two.post("/api/templates/import", json={"templates": [{"name": "x"}]}, headers=H)).status_code == 400


async def test_preview_detects_conflicts_and_apply_skips_existing(two):
    tid = (await two.post("/api/templates", json=FASTMAIL, headers=H)).json()["id"]
    two.fake.records[ZONE] += [
        {
            "id": "7" * 32,
            "type": "TXT",
            "name": "example.com",
            "content": '"v=spf1 include:spf.messagingengine.com ?all"',
            "ttl": 1,
        },
        {"id": "8" * 32, "type": "A", "name": "fm1._domainkey.example.com", "content": "192.0.2.3", "ttl": 1},
    ]
    r = await two.post(f"/api/templates/{tid}/preview", json={"zone_ids": [ZONE, ZONE2]}, headers=H)
    plans = {p["zone_name"]: p for p in r.json()}
    statuses = [i["status"] for i in plans["example.com"]["items"]]
    assert statuses == ["new", "exists", "conflict"], "quoted TXT matches; CNAME clashes with the A record"
    assert plans["example.com"]["items"][2]["conflicts"][0]["id"] == "8" * 32
    assert [i["status"] for i in plans["other.org"]["items"]] == ["new", "new", "new"]
    assert plans["other.org"]["items"][2]["record"]["content"] == "fm1.other.org.dkim.fmhosted.com"

    picks = [{"zone_id": ZONE, "index": i} for i in (0, 1)] + [{"zone_id": ZONE2, "index": i} for i in (0, 1, 2)]
    r = await two.post(f"/api/templates/{tid}/apply", json={"picks": picks}, headers=H)
    body = r.json()
    assert (body["succeeded"], body["skipped"], body["failed"]) == (4, 1, 0)
    assert any(x["name"] == "fm1._domainkey.other.org" for x in two.fake.records[ZONE2])
    log = (await two.get("/api/activity", params={"zone": "other.org"})).json()
    assert all(e["detail"].startswith("Template Fastmail: ") for e in log[:3])


async def test_sub_placeholder_is_required(two):
    tid = (await two.post("/api/templates", json=APP, headers=H)).json()["id"]
    r = await two.post(f"/api/templates/{tid}/preview", json={"zone_ids": [ZONE]}, headers=H)
    assert r.status_code == 400 and "{sub}" in r.json()["detail"]
    r = await two.post(f"/api/templates/{tid}/preview", json={"zone_ids": [ZONE], "sub": "shop"}, headers=H)
    item = r.json()[0]["items"][0]
    assert item["record"]["name"] == "shop.example.com" and item["record"]["content"] == "shop.apps.example.net"
    bad = await two.post(f"/api/templates/{tid}/preview", json={"zone_ids": [ZONE], "sub": "a b"}, headers=H)
    assert bad.status_code == 400
