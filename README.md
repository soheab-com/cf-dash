# cf-dash

A phone-first app for managing your Cloudflare domains. Edit DNS, purge the cache, see who your firewall blocked, and check Cloudflare's status, all from your phone. Install it on your home screen and it works like an app.

You host it yourself. Your Cloudflare tokens stay on your server, encrypted in your own database.

**[Try the demo](https://soheab.com/cf-dash/demo/)** with sample domains. It runs entirely in your browser: nothing is sent anywhere, and your changes stay on your device until you press Reset.

![cf-dash on three phones: the domain list, a domain's traffic overview, and a security event](docs/images/hero.png)

## What it does

**Everyday domain work**

- **DNS records.** Add, edit, duplicate and delete records, and turn the orange cloud on or off. Filter by type or proxy status, select several records to change at once, and import or export BIND zone files.
- **Caching.** Purge everything, or purge by URL, hostname, prefix or cache tag. Recent purges can be repeated with one tap. Development mode and the common speed settings are here too.
- **SSL/TLS.** Encryption mode, HTTPS options, certificates and when they expire, and DNSSEC with the DS record ready to copy.
- **Redirects.** Simple host and path redirects (Cloudflare single redirects).
- **Overview.** Requests, bandwidth, page views and threats for the last 24 hours, 7 days or 30 days, with charts you can drag to inspect.

**Security**

- Under Attack mode, security level, Browser Integrity Check and Bot Fight Mode.
- IP access rules: allow, block or challenge an IP, a range, a network (ASN) or a country.
- Custom WAF rules with a simple condition builder.
- Security events from the last 24 hours. Tap one to see the rule that fired, the visitor's IP, country, network, user agent and Ray ID, then block or challenge that IP right there.

**Across all your domains**

- **Several Cloudflare accounts at once**, each with its own API token or "Sign in with Cloudflare".
- **Search** finds domains and also DNS records in every domain you have.
- **Bulk tools** add records to many domains, find and replace record content with a preview first, and save DNS templates you can reuse.
- **Quick actions** on each domain: pin it to the top, purge, Under Attack mode, development mode, pause Cloudflare, domain info and its audit log.
- **Domain info** shows the registrar, registration and expiry dates (from public RDAP data), whether the name servers really point to Cloudflare, mail records (MX, SPF, DMARC) and the HTTPS settings in one place.
- **Tunnels.** See your Cloudflare Tunnels, their connectors and public hostnames (read only).
- **Cloudflare status.** A cloud icon in the header shows whether Cloudflare is having problems. Tap it for active incidents, planned maintenance, every data center's status and recent incidents.
- **Audit log.** Every change made through cf-dash is recorded: what changed, when, and whether it came from the app or the MCP server. Filter it, search it and export it as CSV.

**Make it yours**

- Three designs: Material 3, Liquid Glass and Classic.
- Light, dark or follow the system.
- Color palettes for Material 3, or pick any color you like.
- Text size from 75% to 175%, and wallpapers (including your own photo).
- Pinch zoom is off by default so it feels like an app. One switch turns it back on.

**Accessible.** Works with a keyboard and screen readers, respects reduced motion and high contrast settings, and is checked with axe in every design, light and dark.

**For AI assistants.** An optional MCP server lets assistants like Claude manage DNS and the cache through the same stored connections, with every change in the audit log.

<p>
  <img src="docs/images/dns.png" width="200" alt="DNS records in dark mode">
  <img src="docs/images/info.png" width="200" alt="Domain info sheet">
  <img src="docs/images/status.png" width="200" alt="Cloudflare status page">
  <img src="docs/images/settings.png" width="200" alt="Settings with palettes, text size and zoom">
</p>

## Before you start: there is no login

cf-dash has **no login screen of its own**. Anyone who can reach it can change your DNS. That's on purpose: you probably already have a way to protect your self-hosted apps, and a second login would just get in the way.

So never expose it directly to the internet. Put it behind something that asks who you are first:

- [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/applications/) (free for small teams, and fitting for a Cloudflare app)
- [Authelia](https://www.authelia.com/), [Authentik](https://goauthentik.io/) or another single sign-on proxy
- [Tailscale](https://tailscale.com/), so it's only reachable on your private network
- At the very least, Caddy's `basic_auth` or nginx's `auth_basic`

The Docker setup below only listens on `127.0.0.1` for this reason.

## Install with Docker (recommended)

You need Docker with Compose.

```sh
git clone https://github.com/soheab-com/cf-dash.git
cd cf-dash
cp .env.example .env
```

Open `.env` and fill in two values. Each one can be any long random string, for example from `openssl rand -base64 32`:

```sh
POSTGRES_PASSWORD=...
CF_DASH_SECRET_KEY=...
```

Then start it:

```sh
docker compose up -d
```

cf-dash is now running on `http://127.0.0.1:8806` with its own Postgres database. Put your reverse proxy in front of it (see below), open it on your phone, and connect your Cloudflare account.

> [!IMPORTANT]
> Back up `CF_DASH_SECRET_KEY`. It encrypts the Cloudflare credentials in the database. If you lose it or change it, saved connections can't be read and you'll have to add them again.

To update later:

```sh
git pull
docker compose up -d --build
```

The database updates itself on start. There are no migrations to run.

### Reverse proxy example

With [Caddy](https://caddyserver.com/) and basic auth:

```caddy
dash.example.com {
	basic_auth {
		# Make a hash with: caddy hash-password
		you $2a$14$...
	}
	reverse_proxy 127.0.0.1:8806
}
```

cf-dash also works under a path, such as `example.com/cf/`. Strip the prefix in your proxy (Caddy's `handle_path /cf/*`) and set `CF_DASH_ORIGIN=https://example.com/cf`.

To install it on your phone, open it in Safari or Chrome and choose "Add to Home Screen".

## Connect Cloudflare

The first screen asks for a connection. You can add more later under Settings → Connection.

### Option 1: an API token (easiest)

The connect screen has a link that opens Cloudflare's token page with most permissions filled in:

| Permission | Used for |
| --- | --- |
| Zone → Zone → Edit | listing domains, pausing |
| Zone → DNS → Edit | DNS records |
| Zone → Zone Settings → Edit | SSL, caching and security settings |
| Zone → Cache Purge → Purge | purging |
| Zone → Analytics → Read | overview charts and security events |
| Zone → SSL and Certificates → Read | certificates |
| Zone → Firewall Services → Edit | IP access rules |

Cloudflare's link can't pre-fill these, so add them by hand if you want the feature:

| Permission | Used for |
| --- | --- |
| Zone → Single Redirect → Edit | redirects |
| Zone → Zone WAF → Edit | custom WAF rules |
| Zone → Bot Management → Edit | Bot Fight Mode |
| Account → Cloudflare Tunnel → Read | tunnels |

Leave out anything you don't need. If a page needs a permission your token doesn't have, it says which one, and the rest of the app keeps working.

### Option 2: Sign in with Cloudflare (OAuth)

1. In the Cloudflare dashboard, go to Manage Account → OAuth clients and create a server-side app (authorization code flow, `client_secret_post`).
2. Set the redirect URL to `https://your-cf-dash-address/oauth/callback`.
3. Put the client ID, secret and scopes in `.env`, and make sure `CF_DASH_ORIGIN` is the address you open cf-dash at:

   ```sh
   CF_DASH_ORIGIN=https://dash.example.com
   CF_DASH_OAUTH_CLIENT_ID=...
   CF_DASH_OAUTH_CLIENT_SECRET=...
   CF_DASH_OAUTH_SCOPES=zone:read dns_records:edit ...
   ```

   You can list the available scope IDs with `GET https://api.cloudflare.com/client/v4/oauth/scopes`.
4. Run `docker compose up -d` again. A "Sign in with Cloudflare" button appears on the connect screen.

## Settings

Everything can be set with environment variables, a `config.toml` file, or both. Environment variables win.

| Environment variable | `config.toml` | Default | What it does |
| --- | --- | --- | --- |
| `CF_DASH_DSN` | `dsn` | (required) | Postgres address, e.g. `postgresql+asyncpg://user:pass@host/cf_dash` |
| `CF_DASH_SECRET_KEY` | `secret_key` | (required) | Encrypts stored credentials. Keep it safe. |
| `CF_DASH_ORIGIN` | `origin` | `http://localhost:8806` | The address you open cf-dash at, without a trailing slash. Needed for OAuth. |
| `CF_DASH_HOST` | `host` | `127.0.0.1` | Address to listen on |
| `CF_DASH_PORT` | `port` | `8806` | Port to listen on |
| `CF_DASH_OAUTH_CLIENT_ID` | `oauth.client_id` | | OAuth client ID |
| `CF_DASH_OAUTH_CLIENT_SECRET` | `oauth.client_secret` | | OAuth client secret |
| `CF_DASH_OAUTH_SCOPES` | `oauth.scopes` | | Scopes, separated by spaces or commas |
| `CF_DASH_MCP_ALLOW_DESTRUCTIVE` | `mcp.allow_destructive` | `false` | Let the MCP server delete records and purge whole zones |
| `CF_DASH_CONFIG` | | `~/.config/cf-dash/config.toml` | Where to look for the config file |

An example `config.toml`:

```toml
dsn = "postgresql+asyncpg://localhost/cf_dash"
secret_key = "a long random string"
origin = "https://dash.example.com"

[oauth]
client_id = ""
client_secret = ""
scopes = []

[mcp]
allow_destructive = false
```

## Install without Docker

You need Python 3.13, [uv](https://docs.astral.sh/uv/) and PostgreSQL.

```sh
git clone https://github.com/soheab-com/cf-dash.git
cd cf-dash
uv sync
createdb cf_dash
mkdir -p ~/.config/cf-dash
```

Write `~/.config/cf-dash/config.toml` with at least `dsn` and `secret_key` (see above), then run:

```sh
uv run cf-dash
```

To keep it running, a systemd user service works well (`~/.config/systemd/user/cf-dash.service`):

```ini
[Unit]
Description=cf-dash
After=network-online.target

[Service]
WorkingDirectory=%h/cf-dash
ExecStart=%h/cf-dash/.venv/bin/cf-dash
Restart=on-failure

[Install]
WantedBy=default.target
```

Then `systemctl --user enable --now cf-dash`. Run `loginctl enable-linger` once so it keeps running after you log out.

## MCP server for AI assistants

`cf-dash-mcp` is an [MCP](https://modelcontextprotocol.io/) server that runs over stdio. It uses the connections you already added in the web app, so connect Cloudflare there first. Every change it makes shows up in the audit log, marked as coming from MCP.

It can list domains and records, add and edit records, turn the proxy on or off, and purge specific URLs, hostnames, prefixes or tags. Deleting records and purging a whole domain are off unless you set `CF_DASH_MCP_ALLOW_DESTRUCTIVE=true`.

With Claude Code:

```sh
# Docker install
claude mcp add cf-dash -- docker compose -f /path/to/cf-dash/compose.yaml exec -T app cf-dash-mcp

# Install without Docker
claude mcp add cf-dash -- /path/to/cf-dash/.venv/bin/cf-dash-mcp
```

For other clients that take a JSON config:

```json
{
  "mcpServers": {
    "cf-dash": { "command": "/path/to/cf-dash/.venv/bin/cf-dash-mcp" }
  }
}
```

## Backups

Two things matter:

- **The database.** With Docker: `docker compose exec db pg_dump -U cf_dash cf_dash > cf-dash.sql`
- **`CF_DASH_SECRET_KEY`.** Without it, the saved connections in a backup can't be read.

Your appearance settings live in each browser, not on the server.

## How it works

- The backend is [Litestar](https://litestar.dev/) on Python 3.13, with PostgreSQL. Tables are created and updated automatically on start.
- Every call to Cloudflare goes through the server. The browser never sees your token.
- Calls are rate limited per connection (about 4 per second) and retried once if Cloudflare says to slow down.
- Every write is logged to the audit log and needs an `X-CF-Dash: 1` header, so other websites can't trigger changes from your browser.
- The frontend is plain JavaScript with no build step. A service worker caches it so it opens instantly.
- Cloudflare's status comes from the public [cloudflarestatus.com API](https://www.cloudflarestatus.com/api), and registration details from [RDAP](https://rdap.org/). Neither needs a token.

## Development

```sh
uv sync
createdb cf_dash_test
uv run pytest          # runs against a fake Cloudflare, nothing real is touched
uv run ruff check
uv run pyright
```

Tests use the `cf_dash_test` database by default. Point them somewhere else with `CF_DASH_TEST_DSN`.

After changing anything in `static/`, bump `CACHE` in `static/sw.js` so browsers pick up the new files.

### The demo

`demo/` builds a static copy of the app that needs no server. `demo/src/` fakes the API in the browser with sample data and keeps each visitor's changes in localStorage. It mirrors the routes in `src/cf_dash/routes`, so when you change a route, change it there too.

```sh
python demo/build.py           # writes demo/dist, serve it with any static file server
node demo/check.mjs            # opens every screen with Playwright and runs the main flows
```

## Plans

See [PLANS.md](PLANS.md) for what might come next.

## Credits

- Liquid Glass uses the [Liquid Glass Navbar](https://github.com/soheab-com/liquid-glass-navbar/tree/8151d736f801d3b3ea2880a54657630884ff76ef) build in `static/vendor/navbar`, under the MPL-2.0 license included there.
- [Roboto Flex](https://fonts.google.com/specimen/Roboto+Flex) is served locally under the SIL Open Font License.
- Wallpapers from Unsplash: [Lake](https://images.unsplash.com/photo-1470770841072-f978cf4d019e), [Summit](https://images.unsplash.com/photo-1464822759023-fed622ff2c3b) and [Mist](https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05).

## License

cf-dash is licensed under the [Mozilla Public License 2.0](LICENSE). You can use it, change it and build on it, including commercially. If you share changed versions of its files, those files stay under MPL-2.0 and their source must be available.

cf-dash is not affiliated with Cloudflare.
