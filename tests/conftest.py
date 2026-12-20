import json
import os
from pathlib import Path

_CONFIG = Path(__file__).parent / "test-config.toml"
_CONFIG.write_text(
    'dsn = "postgresql+asyncpg://soheab@/cf_dash_test?host=/var/run/postgresql"\n'
    'secret_key = "dGVzdC1rZXktdGVzdC1rZXktdGVzdC1rZXktdGVzdA=="\n'
)
os.environ["CF_DASH_CONFIG"] = str(_CONFIG)

import httpx  # noqa: E402
import pytest  # noqa: E402
from litestar.testing import AsyncTestClient  # noqa: E402

from cf_dash.app import create_app  # noqa: E402
from cf_dash.config import get_settings  # noqa: E402

ZONE = "a" * 32
REC = "1" * 32
RULE = "f" * 32
H = {"X-CF-Dash": "1"}


def ok(result, **extra):
    return httpx.Response(200, json={"success": True, "errors": [], "result": result, **extra})


ZONE_JSON = {
    "id": ZONE,
    "name": "example.com",
    "status": "active",
    "plan": {"name": "Free"},
    "account": {"id": "b" * 32, "name": "Me"},
    "name_servers": ["a.ns.cloudflare.com"],
}
RECORD = {
    "id": REC,
    "type": "A",
    "name": "example.com",
    "content": "192.0.2.1",
    "ttl": 1,
    "proxied": True,
    "proxiable": True,
}


class FakeCloudflare:
    def __init__(self):
        self.calls = []
        self.rules = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path.removeprefix("/client/v4")
        body = (
            json.loads(request.content)
            if request.content and request.headers.get("content-type") == "application/json"
            else None
        )
        self.calls.append((request.method, path, body))
        if request.headers.get("authorization") != "Bearer good-token-good-token-1234":
            return httpx.Response(
                401, json={"success": False, "errors": [{"code": 1000, "message": "Invalid API Token"}]}
            )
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
