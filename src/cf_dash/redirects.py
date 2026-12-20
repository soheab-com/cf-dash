"""Turn simple redirects into Cloudflare rule expressions and back.

Rules made in this app use one of two shapes, which the dashboard also produces:
    (http.host eq "a.example.com")
    (http.host eq "a.example.com" and http.request.uri.path eq "/old")
Anything else is shown as-is and left alone.
"""

from __future__ import annotations

import re
from typing import Annotated

import msgspec

from .cloudflare import FromValue, RedirectParams, Rule, TargetUrl

_HOST = r'http\.host eq "(?P<host>[^"\\]+)"'
_PATH = r'http\.request\.uri\.path eq "(?P<path>[^"\\]+)"'
_SIMPLE = re.compile(rf"^\(?{_HOST}(?: and {_PATH})?\)?$")

HostName = Annotated[str, msgspec.Meta(pattern=r"^[A-Za-z0-9*.-]{1,253}$")]
PathStr = Annotated[str, msgspec.Meta(pattern=r'^/[^"\\\s]{0,1000}$')]


class SimpleRedirect(msgspec.Struct, forbid_unknown_fields=True):
    host: HostName
    target: Annotated[str, msgspec.Meta(pattern=r"^https?://\S+$", max_length=2000)]
    path: PathStr | None = None
    status_code: Annotated[int, msgspec.Meta(ge=301, le=308)] = 301
    preserve_query: bool = True
    description: Annotated[str, msgspec.Meta(max_length=500)] = ""
    enabled: bool = True


class RedirectOut(msgspec.Struct):
    id: str | None
    description: str
    enabled: bool
    expression: str
    simple: SimpleRedirect | None
    target: str | None
    status_code: int | None


def to_expression(r: SimpleRedirect) -> str:
    parts = [f'http.host eq "{r.host}"']
    if r.path:
        parts.append(f'http.request.uri.path eq "{r.path}"')
    return "(" + " and ".join(parts) + ")"


def to_rule(r: SimpleRedirect, rule_id: str | None = None) -> Rule:
    return Rule(
        id=rule_id,
        expression=to_expression(r),
        action="redirect",
        description=r.description or f"{r.host}{r.path or ''} → {r.target}",
        enabled=r.enabled,
        action_parameters=RedirectParams(
            from_value=FromValue(
                target_url=TargetUrl(value=r.target),
                status_code=r.status_code,
                preserve_query_string=r.preserve_query,
            )
        ),
    )


def describe(rule: Rule) -> RedirectOut:
    fv = rule.action_parameters.from_value if rule.action_parameters else None
    target = fv.target_url.value if fv else None
    simple = None
    m = _SIMPLE.match(rule.expression.strip())
    if m and fv and target:
        simple = SimpleRedirect(
            host=m["host"],
            path=m["path"],
            target=target,
            status_code=fv.status_code,
            preserve_query=fv.preserve_query_string,
            description=rule.description,
            enabled=rule.enabled,
        )
    return RedirectOut(
        id=rule.id,
        description=rule.description,
        enabled=rule.enabled,
        expression=rule.expression,
        simple=simple,
        target=target or (fv.target_url.expression if fv else None),
        status_code=fv.status_code if fv else None,
    )
