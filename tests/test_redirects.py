import msgspec
import pytest

from cf_dash.cloudflare import FromValue, RedirectParams, Rule, TargetUrl
from cf_dash.redirects import SimpleRedirect, describe, to_expression, to_rule


def test_host_only_round_trip():
    r = SimpleRedirect(host="old.example.com", target="https://example.com/", status_code=308)
    out = describe(to_rule(r, "a" * 32))
    assert out.simple is not None
    assert out.simple.host == "old.example.com"
    assert out.simple.path is None
    assert out.simple.status_code == 308
    assert out.target == "https://example.com/"


def test_host_and_path_round_trip():
    r = SimpleRedirect(host="example.com", path="/blog", target="https://blog.example.com/", preserve_query=False)
    assert to_expression(r) == '(http.host eq "example.com" and http.request.uri.path eq "/blog")'
    out = describe(to_rule(r))
    assert out.simple is not None and out.simple.path == "/blog" and out.simple.preserve_query is False


def test_custom_rule_is_not_simple():
    rule = Rule(
        expression='(ip.src.country eq "GB")',
        action="redirect",
        action_parameters=RedirectParams(
            from_value=FromValue(target_url=TargetUrl(expression='concat("https://", http.host)'))
        ),
    )
    out = describe(rule)
    assert out.simple is None
    assert out.target == 'concat("https://", http.host)'


@pytest.mark.parametrize(
    "bad",
    [
        {"host": 'x" or true or "', "target": "https://a.b"},
        {"host": "a.com", "target": "javascript:alert(1)"},
        {"host": "a.com", "target": "https://a.b", "path": "no-slash"},
        {"host": "a.com", "target": "https://a.b", "path": '/x" or "1'},
        {"host": "a.com", "target": "https://a.b", "status_code": 200},
    ],
)
def test_rejects_unsafe_input(bad):
    with pytest.raises(msgspec.ValidationError):
        msgspec.convert(bad, SimpleRedirect)
