import json
import os
import re
from pathlib import Path

_CONFIG = Path(__file__).parent / "test-config.toml"
# Tests need a Postgres database. Override with CF_DASH_TEST_DSN; the default is a local
# socket connection as the current user to a database called cf_dash_test.
_DSN = os.environ.get("CF_DASH_TEST_DSN", "postgresql+asyncpg:///cf_dash_test?host=/var/run/postgresql")
_CONFIG.write_text(f'dsn = {json.dumps(_DSN)}\nsecret_key = "dGVzdC1rZXktdGVzdC1rZXktdGVzdC1rZXktdGVzdA=="\n')
os.environ["CF_DASH_CONFIG"] = str(_CONFIG)

import httpx  # noqa: E402
import pytest  # noqa: E402
from litestar.testing import AsyncTestClient  # noqa: E402

from cf_dash.app import create_app  # noqa: E402
from cf_dash.config import get_settings  # noqa: E402

ZONE = "a" * 32
ZONE2 = "c" * 32
REC = "1" * 32
RULE = "f" * 32
ACCOUNT = "b" * 32
ACCOUNT2 = "d" * 32
TOKEN = "good-token-good-token-1234"
TOKEN2 = "second-token-second-1234"
H = {"X-CF-Dash": "1"}


def ok(result, **extra):
    return httpx.Response(200, json={"success": True, "errors": [], "result": result, **extra})


def fail(status, message):
    return httpx.Response(status, json={"success": False, "errors": [{"code": 1000, "message": message}]})


def zone_json(zone_id, name, account, account_name, plan="Free"):
    return {
        "id": zone_id,
        "name": name,
        "status": "active",
        "plan": {"name": plan, "legacy_id": plan.lower()},
        "account": {"id": account, "name": account_name},
        "name_servers": ["a.ns.cloudflare.com"],
    }


ZONE_JSON = zone_json(ZONE, "example.com", ACCOUNT, "Me")
ZONE2_JSON = zone_json(ZONE2, "other.org", ACCOUNT2, "Work", plan="Pro")
RECORD = {
    "id": REC,
    "type": "A",
    "name": "example.com",
    "content": "192.0.2.1",
    "ttl": 1,
    "proxied": True,
    "proxiable": True,
}

_ZONE_PATH = re.compile(r"^/zones/(?P<zone>[0-9a-f]{32})(?P<rest>/.*)?$")
_ACCOUNT_PATH = re.compile(r"^/accounts/(?P<account>[0-9a-f]{32})(?P<rest>/.*)?$")
TUNNEL = "7e57" * 8


class FakeCloudflare:
    """A small stateful stand-in for the Cloudflare API.

    Two tokens see different accounts: TOKEN sees example.com, TOKEN2 sees other.org.
    Tests can switch off permissions per token with `deny`, or make a call fail with `broken`.
    """

    def __init__(self):
        self.calls = []
        self.rules = []
        self.reject_event_fields: set[str] = set()  # pretend Cloudflare's schema lacks these
        self.event_queries: list[str] = []
        self.tokens = {TOKEN: [ZONE], TOKEN2: [ZONE2]}
        self.zones = {ZONE: dict(ZONE_JSON), ZONE2: dict(ZONE2_JSON)}
        self.records = {ZONE: [dict(RECORD)], ZONE2: []}
        self.deny: dict[str, set[str]] = {}
        self.broken: set[tuple[str, str]] = set()
        self.counter = 0
        self.tunnels = {
            ACCOUNT: [
                {
                    "id": TUNNEL,
                    "name": "home-lab",
                    "status": "degraded",
                    "remote_config": True,
                    "connections": [
                        {
                            "colo_name": "ams01",
                            "client_id": "c1",
                            "client_version": "2026.9.0",
                            "origin_ip": "198.51.100.2",
                        },
                        {
                            "colo_name": "fra02",
                            "client_id": "c1",
                            "client_version": "2026.9.0",
                            "origin_ip": "198.51.100.2",
                        },
                    ],
                }
            ],
            ACCOUNT2: [],
        }
        self.access_rules = {ZONE: [], ZONE2: []}
        self.status_calls = 0
        self.status: dict | None = {
            "page": {"id": "p", "name": "Cloudflare", "updated_at": "2026-12-20T10:00:00Z"},
            "status": {"indicator": "minor", "description": "Minor Service Outage"},
            "components": [
                {"id": "g1", "name": "Europe", "status": "partial_outage", "group": True, "position": 2},
                {
                    "id": "c1",
                    "name": "Amsterdam, Netherlands - (AMS)",
                    "status": "partial_outage",
                    "group_id": "g1",
                    "position": 1,
                },
                {
                    "id": "c2",
                    "name": "Berlin, Germany - (TXL)",
                    "status": "operational",
                    "group_id": "g1",
                    "position": 2,
                },
                {"id": "c3", "name": "API", "status": "operational", "position": 1, "description": "The v4 API"},
                {"id": "g2", "name": "Empty group", "status": "operational", "group": True, "position": 3},
            ],
            "incidents": [
                {
                    "id": "i1",
                    "name": "Delays in Amsterdam",
                    "status": "investigating",
                    "impact": "minor",
                    "shortlink": "https://stspg.io/x",
                    "created_at": "2026-12-20T09:00:00Z",
                    "incident_updates": [
                        {"status": "investigating", "body": "Looking into it.", "created_at": "2026-12-20T09:00:00Z"}
                    ],
                    "components": [{"name": "Amsterdam, Netherlands - (AMS)"}],
                },
                {"name": "Old thing", "status": "resolved", "impact": "none", "shortlink": ""},
            ],
            "scheduled_maintenances": [
                {
                    "id": "m1",
                    "name": "LHR maintenance",
                    "status": "scheduled",
                    "impact": "maintenance",
                    "scheduled_for": "2026-12-22T02:00:00Z",
                    "scheduled_until": "2026-12-22T06:00:00Z",
                },
                {"id": "m0", "name": "Done work", "status": "completed", "impact": "maintenance"},
            ],
        }
        self.status_history: dict | None = {
            "page": {"id": "p"},
            "incidents": [
                {"id": "i1", "name": "Delays in Amsterdam", "status": "investigating", "impact": "minor"},
                {
                    "id": "i0",
                    "name": "Slow dashboard",
                    "status": "resolved",
                    "impact": "minor",
                    "resolved_at": "2026-12-18T12:00:00Z",
                    "incident_updates": [
                        {"status": "resolved", "body": "Fixed.", "created_at": "2026-12-18T12:00:00Z"}
                    ],
                },
            ],
        }
        self.fight_mode = {ZONE: False, ZONE2: False}
        self.rdap_calls = 0
        self.rdap = {
            "example.com": {
                "objectClassName": "domain",
                "ldhName": "EXAMPLE.COM",
                "status": ["client transfer prohibited", "server delete prohibited"],
                "events": [
                    {"eventAction": "registration", "eventDate": "1995-08-14T04:00:00Z"},
                    {"eventAction": "expiration", "eventDate": "2027-08-13T04:00:00Z"},
                    {"eventAction": "last changed", "eventDate": "2026-08-14T07:01:39Z"},
                ],
                "entities": [
                    {
                        "objectClassName": "entity",
                        "roles": ["registrar"],
                        "vcardArray": [
                            "vcard",
                            [["version", {}, "text", "4.0"], ["fn", {}, "text", "Example Registrar, Inc."]],
                        ],
                        "links": [{"href": "https://registrar.test", "rel": "about"}],
                    }
                ],
                "nameservers": [{"ldhName": "ADA.NS.CLOUDFLARE.COM."}, {"ldhName": "BOB.NS.CLOUDFLARE.COM"}],
                "secureDNS": {"delegationSigned": False},
            }
        }
        self.tunnel_config = {
            "ingress": [
                {"hostname": "app.example.com", "service": "http://localhost:8080"},
                {"service": "http_status:404"},
            ]
        }

    def new_id(self):
        self.counter += 1
        return f"{self.counter:032x}"

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if request.url.host == "rdap.org":
            self.rdap_calls += 1
            name = request.url.path.removeprefix("/domain/")
            if name not in self.rdap:
                return httpx.Response(404, json={"errorCode": 404})
            return httpx.Response(302, headers={"location": f"https://rdap.registry.test/domain/{name}"})
        if request.url.host == "rdap.registry.test":
            return httpx.Response(200, json=self.rdap[request.url.path.removeprefix("/domain/")])
        if request.url.host == "www.cloudflarestatus.com":
            self.status_calls += 1
            if request.url.path.endswith("/incidents.json"):
                if self.status_history is None:
                    return httpx.Response(503, text="down")
                return httpx.Response(200, json=self.status_history)
            if self.status is None:
                return httpx.Response(503, text="down")
            return httpx.Response(200, json=self.status)
        path = request.url.path.removeprefix("/client/v4")
        body = (
            json.loads(request.content)
            if request.content and request.headers.get("content-type") == "application/json"
            else None
        )
        self.calls.append((request.method, path, body))
        token = request.headers.get("authorization", "").removeprefix("Bearer ")
        if token not in self.tokens:
            return fail(401, "Invalid API Token")
        if (request.method, path) in self.broken:
            return fail(400, "Simulated failure")
        return self.route(token, request, path, body)

    def denied(self, token, permission):
        return permission in self.deny.get(token, set())

    def route(self, token, request, path, body):
        method = request.method
        if (method, path) == ("POST", "/graphql"):
            return self.graphql(body)
        if (method, path) == ("GET", "/user/tokens/verify"):
            return ok({"id": "t", "status": "active"})
        if (method, path) == ("GET", "/zones"):
            visible = [self.zones[z] for z in self.tokens[token]]
            return ok(visible, result_info={"page": 1, "total_pages": 1})
        m = _ACCOUNT_PATH.match(path)
        if m:
            account, rest = m["account"], m["rest"] or ""
            mine = {self.zones[z]["account"]["id"] for z in self.tokens[token]}
            if account not in mine or self.denied(token, "tunnel"):
                return fail(403, "Authentication error")
            if (method, rest) == ("GET", "/cfd_tunnel"):
                return ok(self.tunnels[account], result_info={"page": 1, "total_pages": 1})
            if method == "GET" and rest.endswith("/configurations"):
                return ok({"tunnel_id": TUNNEL, "config": self.tunnel_config, "source": "cloudflare"})
        m = _ZONE_PATH.match(path)
        if m:
            zone_id, rest = m["zone"], m["rest"] or ""
            if zone_id not in self.tokens[token]:
                return fail(403, "Not allowed")
            return self.zone_route(token, method, zone_id, rest, body, request)
        return fail(404, f"unmocked {path}")

    def graphql(self, body):
        if "firewallEventsAdaptive" in body["query"]:
            assert "datetime_geq" in body["variables"]["filter"]
            self.event_queries.append(body["query"])
            for field in sorted(self.reject_event_fields):
                if field in body["query"].split():
                    msg = f'Cannot query field "{field}" on type "FirewallEventsAdaptive".'
                    return httpx.Response(200, json={"data": None, "errors": [{"message": msg}]})
            event = {
                "action": "block",
                "source": "firewallCustom",
                "ruleId": RULE,
                "clientCountryName": "NL",
                "clientIP": "203.0.113.7",
                "clientRequestHTTPHost": "example.com",
                "clientRequestPath": "/wp-login.php",
                "clientRequestHTTPMethodName": "POST",
                "datetime": "2026-12-20T10:00:00Z",
                "rayName": "8f0e1d2c3b4a5968",
                "userAgent": "curl/8.5.0",
                "clientAsn": "13335",
                "clientASNDescription": "CLOUDFLARENET",
                "clientRequestQuery": "?a=1",
                "edgeResponseStatus": 403,
            }
            return httpx.Response(200, json={"data": {"viewer": {"zones": [{"events": [event]}]}}})
        hourly = "httpRequests1hGroups" in body["query"]
        assert hourly == ("until" in body["variables"])
        group = {"dimensions": {"date": body["variables"]["since"]}, "sum": {"requests": 12}, "uniq": {}}
        return httpx.Response(200, json={"data": {"viewer": {"zones": [{"groups": [group]}]}}})

    def zone_route(self, token, method, zone_id, rest, body, request):
        zone = self.zones[zone_id]
        records = self.records[zone_id]
        match method, rest:
            case "GET", "":
                return ok(zone)
            case "PATCH", "":
                zone["paused"] = body["paused"]
                return ok(zone)
            case "GET", "/dns_records":
                return ok(records, result_info={"page": 1, "total_pages": 1})
            case "POST", "/dns_records":
                rec = {"id": self.new_id(), "ttl": 1, "proxied": False, "proxiable": True, **body}
                records.append(rec)
                return ok(rec)
            case (("GET" | "PATCH" | "DELETE"), r) if r.startswith("/dns_records/"):
                rec_id = r.rsplit("/", 1)[1]
                rec = next((x for x in records if x["id"] == rec_id), None)
                if rec is None:
                    return fail(404, "Record not found")
                if method == "PATCH":
                    rec.update(body)
                elif method == "DELETE":
                    records.remove(rec)
                    return ok({"id": rec_id})
                return ok(rec)
            case "POST", "/rulesets":
                assert body["phase"] == "http_request_firewall_custom"
                self.rules = [{**body["rules"][0], "id": RULE}]
                return ok({"id": "r" * 32, "rules": self.rules})
            case "PATCH", r if r.endswith(f"/rules/{RULE}"):
                self.rules[0].update(body)
                return ok({"id": "r" * 32, "rules": self.rules})
            case "GET", r if r.endswith("/entrypoint"):
                if not self.rules:
                    return fail(404, "not found")
                return ok({"id": "r" * 32, "rules": self.rules})
            case "PUT", r if r.endswith("/entrypoint"):
                self.rules = [{**r, "id": r.get("id") or RULE} for r in body["rules"]]
                return ok({"id": "r" * 32, "rules": self.rules})
            case "PATCH", r if r.startswith("/settings/"):
                return ok({"id": r.split("/")[-1], "value": body["value"]})
            case "GET", "/settings":
                return ok(
                    [
                        {"id": "ssl", "value": "full", "editable": True},
                        {"id": "security_level", "value": "medium", "editable": True},
                        {"id": "development_mode", "value": "off", "editable": True},
                        {"id": "not_shown", "value": "x"},
                    ]
                )
            case "POST", "/purge_cache":
                return ok({"id": zone_id})
            case _, r if r.startswith("/firewall/access_rules/rules") and self.denied(token, "access_rules"):
                return fail(403, "Authentication error")
            case "GET", "/firewall/access_rules/rules":
                return ok(self.access_rules[zone_id], result_info={"page": 1, "total_pages": 1})
            case "POST", "/firewall/access_rules/rules":
                rule = {"id": self.new_id(), "scope": {"type": "zone"}, **body}
                self.access_rules[zone_id].append(rule)
                return ok(rule)
            case (("PATCH" | "DELETE"), r) if r.startswith("/firewall/access_rules/rules/"):
                rule = next((x for x in self.access_rules[zone_id] if x["id"] == r.rsplit("/", 1)[1]), None)
                if rule is None:
                    return fail(404, "not found")
                if method == "DELETE":
                    self.access_rules[zone_id].remove(rule)
                    return ok({"id": rule["id"]})
                rule.update(body)
                return ok(rule)
            case "GET", "/bot_management":
                return ok({"fight_mode": self.fight_mode[zone_id]})
            case "PUT", "/bot_management":
                self.fight_mode[zone_id] = body["fight_mode"]
                return ok({"fight_mode": body["fight_mode"]})
        return fail(404, f"unmocked {method} {rest}")


@pytest.fixture
async def client():
    fake = FakeCloudflare()
    app = create_app(get_settings(), httpx.MockTransport(fake))
    async with AsyncTestClient(app) as c:
        c.fake = fake
        await c.delete("/api/connection", headers=H)
        yield c


async def connect(c, token=TOKEN, label=""):
    r = await c.post("/api/connection/token", json={"token": token, "label": label}, headers=H)
    assert r.status_code == 201, r.text
    return r.json()
