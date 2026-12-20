"""IP Access Rules, Bot Fight Mode and security events."""

import pytest

from .conftest import RULE, TOKEN, TOKEN2, ZONE, ZONE2, H, connect


@pytest.mark.parametrize(
    ("value", "target", "stored"),
    [
        ("203.0.113.7", "ip", "203.0.113.7"),
        ("2001:db8::1", "ip6", "2001:db8::1"),
        ("192.0.2.0/24", "ip_range", "192.0.2.0/24"),
        ("as13335", "asn", "AS13335"),
        ("nl", "country", "NL"),
    ],
)
async def test_access_rule_targets(client, value, target, stored):
    await connect(client)
    r = await client.post(f"/api/zones/{ZONE}/access-rules", json={"mode": "block", "value": value}, headers=H)
    assert r.status_code == 201, r.text
    assert r.json()["configuration"] == {"target": target, "value": stored}


async def test_access_rule_crud(client):
    await connect(client)
    path = f"/api/zones/{ZONE}/access-rules"
    rule = (
        await client.post(path, json={"mode": "challenge", "value": "198.51.100.4", "notes": "bot"}, headers=H)
    ).json()
    r = await client.patch(f"{path}/{rule['id']}", json={"mode": "whitelist", "notes": "office"}, headers=H)
    assert r.json()["mode"] == "whitelist"
    assert (await client.get(path)).json()[0]["notes"] == "office"
    assert (await client.delete(f"{path}/{rule['id']}", headers=H)).status_code == 200
    assert (await client.get(path)).json() == []
    log = (await client.get("/api/activity", params={"zone": "example.com"})).json()
    assert [e["detail"] for e in log[:3]] == [
        "Deleted Allow 198.51.100.4",
        "Edited Allow 198.51.100.4",
        "Added Interactive challenge 198.51.100.4",
    ]


@pytest.mark.parametrize("value", ["10.0.0.0/8", "not an ip", "AS-1", "Netherlands"])
async def test_access_rule_rejects_bad_values(client, value):
    await connect(client)
    r = await client.post(f"/api/zones/{ZONE}/access-rules", json={"mode": "block", "value": value}, headers=H)
    assert r.status_code == 400


async def test_account_rules_are_read_only(client):
    await connect(client)
    client.fake.access_rules[ZONE].append(
        {
            "id": "9" * 32,
            "mode": "block",
            "configuration": {"target": "country", "value": "XX"},
            "scope": {"type": "account"},
        }
    )
    r = await client.delete(f"/api/zones/{ZONE}/access-rules/{'9' * 32}", headers=H)
    assert r.status_code == 400 and "account" in r.json()["detail"]


async def test_missing_permission_is_named(client):
    await connect(client)
    client.fake.deny[TOKEN] = {"access_rules"}
    r = await client.get(f"/api/zones/{ZONE}/access-rules")
    assert r.status_code == 403
    assert r.json() == {
        "detail": "Missing permission: Zone → Firewall Services → Edit",
        "code": "missing_permission",
        "permission": "Zone → Firewall Services → Edit",
    }


async def test_waf_and_redirect_permission_errors(client):
    await connect(client)
    client.fake.broken.clear()
    client.fake.rules = []
    # The fake answers 404 for an empty ruleset; simulate a token without Zone WAF instead.
    client.fake.route = lambda token, request, path, body: __import__("httpx").Response(
        403, json={"success": False, "errors": [{"message": "Authentication error"}]}
    )
    r = await client.get(f"/api/zones/{ZONE}/firewall")
    assert r.status_code == 403, r.text
    assert r.json()["permission"] == "Zone → Zone WAF → Edit"
    r = await client.get(f"/api/zones/{ZONE}/redirects")
    assert r.json()["permission"] == "Zone → Single Redirect → Edit"


async def test_bot_fight_mode(client):
    await connect(client)
    await connect(client, TOKEN2)
    bots = (await client.get(f"/api/zones/{ZONE}/bots")).json()
    assert bots == {"plan": "Free", "kind": "fight_mode", "enabled": False, "note": ""}
    r = await client.put(f"/api/zones/{ZONE}/bots", json={"enabled": True}, headers=H)
    assert r.json()["enabled"] is True and client.fake.fight_mode[ZONE] is True
    pro = (await client.get(f"/api/zones/{ZONE2}/bots")).json()
    assert pro["kind"] == "super" and pro["enabled"] is None
    assert (await client.put(f"/api/zones/{ZONE2}/bots", json={"enabled": True}, headers=H)).status_code == 400


async def test_security_events(client):
    await connect(client)
    (event,) = (await client.get(f"/api/zones/{ZONE}/security-events")).json()
    assert event["action"] == "block" and event["clientCountryName"] == "NL" and event["ruleId"] == RULE


async def test_security_event_details_and_rule_names(client):
    await connect(client)
    client.fake.rules = [{"id": RULE, "description": "Block scanners", "expression": "true", "action": "block"}]
    (event,) = (await client.get(f"/api/zones/{ZONE}/security-events")).json()
    assert event["rule_name"] == "Block scanners"
    assert (event["rayName"], event["userAgent"], event["clientAsn"], event["edgeResponseStatus"]) == (
        "8f0e1d2c3b4a5968",
        "curl/8.5.0",
        "13335",
        403,
    )


async def test_security_events_drop_fields_cloudflare_rejects(client):
    await connect(client)
    client.fake.reject_event_fields = {"clientIPClass", "kind"}
    (event,) = (await client.get(f"/api/zones/{ZONE}/security-events")).json()
    assert event["rayName"] == "8f0e1d2c3b4a5968"
    first = len(client.fake.event_queries)
    assert first >= 2  # retried without the rejected fields
    last = client.fake.event_queries[-1].split()
    assert "clientIPClass" not in last and "kind" not in last and "rayName" in last
    # Remembered: another zone's query goes straight to the accepted fields.
    await connect(client, token=TOKEN2)
    await client.get(f"/api/zones/{ZONE2}/security-events")
    assert len(client.fake.event_queries) == first + 1
