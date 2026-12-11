import os
from pathlib import Path

_CONFIG = Path(__file__).parent / "test-config.toml"
_CONFIG.write_text(
    'dsn = "postgresql+asyncpg://soheab@/cf_dash_test?host=/var/run/postgresql"\n'
    'secret_key = "dGVzdC1rZXktdGVzdC1rZXktdGVzdC1rZXktdGVzdA=="\n'
)
os.environ["CF_DASH_CONFIG"] = str(_CONFIG)
