"""Build the static demo: the real frontend plus a fake backend that runs in the browser.

    python demo/build.py [output directory, default demo/dist]

Serve the output with any static file server. Nothing in it talks to a server.
"""

from __future__ import annotations

import re
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
STATIC = ROOT / "static"
SRC = HERE / "src"


def _sub(pattern: str, replacement: str, text: str) -> str:
    out, n = re.subn(pattern, replacement, text, count=1)
    if n != 1:
        raise SystemExit(f"demo build: couldn't find {pattern!r}; the app's files changed shape")
    return out


def _index() -> str:
    html = (STATIC / "index.html").read_text()
    html = _sub(r"</head>", '<link rel="stylesheet" href="static/demo/demo.css">\n</head>', html)
    return _sub(
        r'<script type="module" src="static/app\.js"></script>',
        '<script type="module" src="static/demo/boot.js"></script>\n'
        '<script type="module" src="static/app.js"></script>',
        html,
    )


def _service_worker(demo_files: list[str]) -> str:
    sw = (STATIC / "sw.js").read_text()
    # Same origin as the real app, so a different cache name, and only its own old caches are cleared.
    sw = _sub(r'const CACHE = "cf-dash-v', 'const CACHE = "cf-dash-demo-v', sw)
    sw = _sub(r'k\.startsWith\("cf-dash-v"\)', 'k.startsWith("cf-dash-demo-v")', sw)
    listed = "".join(f'"demo/{name}", ' for name in demo_files)
    return _sub(r'"icon\.svg", ', f'"icon.svg", {listed}', sw)


def build(out: Path) -> None:
    out = out.resolve()
    if out in (ROOT, HERE, STATIC) or (out / ".git").exists():
        raise SystemExit(f"demo build: refusing to empty {out}")
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(STATIC, out / "static")
    shutil.copytree(SRC, out / "static" / "demo")
    demo_files = sorted(p.name for p in SRC.iterdir() if p.suffix in (".js", ".css"))
    (out / "index.html").write_text(_index())
    (out / "sw.js").write_text(_service_worker(demo_files))


if __name__ == "__main__":
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "dist"
    build(target)
    print(f"Demo built in {target}")
