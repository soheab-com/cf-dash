import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def load_build():
    spec = importlib.util.spec_from_file_location("demo_build", ROOT / "demo" / "build.py")
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.build


def test_build_injects_demo_and_keeps_app(tmp_path):
    load_build()(tmp_path)
    html = (tmp_path / "index.html").read_text()
    assert html.index("static/demo/boot.js") < html.index("static/app.js")
    assert html.index("static/demo/demo.css") < html.index("</head>")
    assert (tmp_path / "static/app.js").read_bytes() == (ROOT / "static/app.js").read_bytes()
    assert (tmp_path / "static/demo/boot.js").is_file()
    assert (tmp_path / "static/demo/api.js").is_file()
    sw = (tmp_path / "sw.js").read_text()
    assert "cf-dash-demo-v" in sw
    assert "demo/boot.js" in sw
    # The demo shares an origin with the real app: it must never delete the real app's caches.
    assert 'startsWith("cf-dash-v")' not in sw


def test_build_replaces_old_output(tmp_path):
    (tmp_path / "stale.txt").write_text("old")
    load_build()(tmp_path)
    assert not (tmp_path / "stale.txt").exists()
