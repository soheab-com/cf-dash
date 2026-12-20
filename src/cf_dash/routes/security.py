"""Security tab extras: IP Access Rules, Bot Fight Mode and recent security events."""

from __future__ import annotations

import ipaddress
import re
from datetime import UTC, datetime, timedelta
from typing import Annotated

import httpx
import msgspec
from litestar import Controller, delete, get, patch, post, put
from litestar.di import NamedDependency, Provide
from litestar.exceptions import HTTPException
from litestar.params import JSONBody

from ..cloudflare import AccessMode, AccessRule, AccessTarget, BotManagement, Cloudflare, CloudflareError, SecurityEvent
from ..core import Workspace, needs
from .deps import Ok, RuleId, ZoneId, provide_cf

ACCESS_PERMISSION = "Zone → Firewall Services → Edit"
BOT_PERMISSION = "Zone → Bot Management → Edit"
EVENTS_PERMISSION = "Zone → Analytics → Read"

MODE_NAMES: dict[str, str] = {
    "whitelist": "Allow",
    "block": "Block",
    "challenge": "Interactive challenge",
    "js_challenge": "JS challenge",
    "managed_challenge": "Managed challenge",
}
_ASN = re.compile(r"^(?:AS)?(\d{1,10})$", re.IGNORECASE)
_COUNTRY = re.compile(r"^[A-Z]{2}$")
Notes = Annotated[str, msgspec.Meta(max_length=500)]


class AccessRuleIn(msgspec.Struct, forbid_unknown_fields=True):
    mode: AccessMode
    value: Annotated[str, msgspec.Meta(min_length=1, max_length=100)]
    target: AccessTarget | None = None
    notes: Notes = ""


class AccessRuleEdit(msgspec.Struct, forbid_unknown_fields=True):
    mode: AccessMode
    notes: Notes = ""


class FightModeIn(msgspec.Struct, forbid_unknown_fields=True):
    enabled: bool


class BotsOut(msgspec.Struct):
    plan: str
    # 'fight_mode' on Free; 'super' (Super Bot Fight Mode) on Pro and Business; 'enterprise' otherwise.
    kind: str
    enabled: bool | None
    note: str


def normalise(target: AccessTarget | None, raw: str) -> tuple[AccessTarget, str]:
    """Work out (and check) what kind of value this is: IP, range, ASN or country."""
    value = raw.strip()
    if target in (None, "ip", "ip6") and "/" not in value:
        try:
            addr = ipaddress.ip_address(value)
        except ValueError:
            if target in ("ip", "ip6"):
                raise HTTPException(status_code=400, detail=f"{value} isn't an IP address") from None
        else:
            return ("ip" if addr.version == 4 else "ip6"), str(addr)
    if target in (None, "ip_range") and "/" in value:
        try:
            net = ipaddress.ip_network(value, strict=False)
        except ValueError:
            raise HTTPException(status_code=400, detail=f"{value} isn't an IP range") from None
        allowed = (16, 24) if net.version == 4 else (32, 48, 64)
        if net.prefixlen not in allowed:
            sizes = " or ".join(f"/{n}" for n in allowed)
            raise HTTPException(status_code=400, detail=f"Cloudflare accepts IPv{net.version} ranges of {sizes}")
        return "ip_range", str(net)
    if target in (None, "asn") and (m := _ASN.match(value)):
        return "asn", f"AS{m[1]}"
    if target in (None, "country") and _COUNTRY.match(value.upper()):
        return "country", value.upper()
    raise HTTPException(
        status_code=400,
        detail=f"Use an IP, a range like 192.0.2.0/24, an ASN like AS13335 or a country code like NL, not {value}",
    )


def rule_summary(rule: AccessRule) -> str:
    return f"{MODE_NAMES.get(rule.mode, rule.mode)} {rule.configuration.value}"


class SecurityController(Controller):
    path = "/api/zones/{zone_id:str}"
    tags = ["security"]
    dependencies = {"cf": Provide(provide_cf)}

    # IP access rules

    @get("/access-rules")
    async def access_rules(self, cf: NamedDependency[Cloudflare], zone_id: ZoneId) -> list[AccessRule]:
        """Zone-level IP Access Rules, plus inherited account rules (read-only here)."""
        async with needs(ACCESS_PERMISSION):
            return await cf.access_rules(zone_id)

    @post("/access-rules")
    async def create_access_rule(
        self,
        cf: NamedDependency[Cloudflare],
        zone_id: ZoneId,
        data: JSONBody[AccessRuleIn],
        workspace: NamedDependency[Workspace],
    ) -> AccessRule:
        target, value = normalise(data.target, data.value)
        async with needs(ACCESS_PERMISSION):
            rule = await cf.create_access_rule(
                zone_id, {"mode": data.mode, "configuration": {"target": target, "value": value}, "notes": data.notes}
            )
        await workspace.log(await workspace.zone_name(zone_id), "access_rule", f"Added {rule_summary(rule)}")
        return rule

    @patch("/access-rules/{rule_id:str}")
    async def update_access_rule(
        self,
        cf: NamedDependency[Cloudflare],
        zone_id: ZoneId,
        rule_id: RuleId,
        data: JSONBody[AccessRuleEdit],
        workspace: NamedDependency[Workspace],
    ) -> AccessRule:
        async with needs(ACCESS_PERMISSION):
            rule = await cf.update_access_rule(zone_id, rule_id, {"mode": data.mode, "notes": data.notes})
        await workspace.log(await workspace.zone_name(zone_id), "access_rule", f"Edited {rule_summary(rule)}")
        return rule

    @delete("/access-rules/{rule_id:str}", status_code=200)
    async def delete_access_rule(
        self, cf: NamedDependency[Cloudflare], zone_id: ZoneId, rule_id: RuleId, workspace: NamedDependency[Workspace]
    ) -> Ok:
        async with needs(ACCESS_PERMISSION):
            gone = next((r for r in await cf.access_rules(zone_id) if r.id == rule_id), None)
            if gone is None:
                raise HTTPException(status_code=404, detail="No such rule")
            if gone.scope.type != "zone":
                raise HTTPException(status_code=400, detail="This rule belongs to the account. Change it there.")
            await cf.delete_access_rule(zone_id, rule_id)
        await workspace.log(await workspace.zone_name(zone_id), "access_rule", f"Deleted {rule_summary(gone)}")
        return Ok()

    # bots

    @get("/bots")
    async def bots(self, cf: NamedDependency[Cloudflare], zone_id: ZoneId) -> BotsOut:
        z = await cf.zone(zone_id)
        plan = z.plan.legacy_id
        if plan in ("pro", "business"):
            return BotsOut(z.plan.name, "super", None, "Super Bot Fight Mode replaces Bot Fight Mode on this plan.")
        if plan == "enterprise":
            return BotsOut(z.plan.name, "enterprise", None, "Bot Management is configured on Cloudflare.")
        async with needs(BOT_PERMISSION):
            state: BotManagement = await cf.bot_management(zone_id)
        return BotsOut(z.plan.name, "fight_mode", bool(state.fight_mode), "")

    @put("/bots")
    async def set_fight_mode(
        self,
        cf: NamedDependency[Cloudflare],
        zone_id: ZoneId,
        data: JSONBody[FightModeIn],
        workspace: NamedDependency[Workspace],
    ) -> BotsOut:
        z = await cf.zone(zone_id)
        if z.plan.legacy_id not in ("free", ""):
            raise HTTPException(status_code=400, detail=f"Bot Fight Mode isn't available on the {z.plan.name} plan")
        async with needs(BOT_PERMISSION):
            state = await cf.set_fight_mode(zone_id, data.enabled)
        await workspace.log(z.name, "setting", f"bot fight mode → {'on' if data.enabled else 'off'}")
        return BotsOut(z.plan.name, "fight_mode", bool(state.fight_mode), "")

    # events

    @get("/security-events", cache=60)
    async def security_events(
        self, cf: NamedDependency[Cloudflare], zone_id: ZoneId, workspace: NamedDependency[Workspace]
    ) -> list[SecurityEvent]:
        """Up to 100 security events from the past 24 hours, newest first.

        Events from custom WAF rules get the rule's name when the token can read the rules.
        """
        since = (datetime.now(UTC) - timedelta(hours=24)).strftime("%Y-%m-%dT%H:%M:%SZ")
        hub = workspace.hub
        async with needs(EVENTS_PERMISSION):
            events, accepted = await cf.security_events(zone_id, since, hub.event_fields)
        hub.event_fields = tuple(accepted)
        names = await rule_names(cf, zone_id) if any(e.source == "firewallCustom" for e in events) else {}
        return [msgspec.structs.replace(e, rule_name=names.get(e.ruleId, "")) for e in events]


async def rule_names(cf: Cloudflare, zone_id: str) -> dict[str, str]:
    """Custom WAF rule id to name. Empty when the token can't read the rules."""
    try:
        ruleset = await cf.firewall_ruleset(zone_id)
    except (CloudflareError, httpx.HTTPError):
        return {}
    return {r.id: r.description for r in ruleset.rules if r.description} if ruleset else {}
