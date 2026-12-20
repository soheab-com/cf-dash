# Domains

A phone-first manager for Cloudflare domains. Installable as a PWA.

Use the palette button to open Settings. Design switches between Material 3 (default), Liquid Glass and Classic. All follow the system light or dark setting. Background remembers an image and blur amount for each design. Custom images are resized to a maximum of 1800 pixels and stored as one shared JPEG in browser local storage. Connection manages the Cloudflare credentials.

Liquid Glass uses the [Liquid Glass Navbar 1.1.0 source](https://github.com/soheab-com/liquid-glass-navbar/tree/8151d736f801d3b3ea2880a54657630884ff76ef) under MPL-2.0. The browser loads the JavaScript when this design is used in a zone. The files under `static/vendor/navbar` are the minified ES module and CSS from that revision's build, with its license. Roboto Flex is served locally under the SIL Open Font License.

Landscape wallpapers from Unsplash include [Lake](https://images.unsplash.com/photo-1470770841072-f978cf4d019e), [Summit](https://images.unsplash.com/photo-1464822759023-fed622ff2c3b) and [Mist](https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05).

- DNS records: filter by proxy status, copy values, duplicate, add, edit, delete, proxy toggle, import and export a BIND zone file
- SSL/TLS: encryption mode, HTTPS options, certificates with expiry, DNSSEC with the DS record to copy
- Caching: purge everything or by URL, development mode, cache and speed settings
- Redirects: simple host or path redirects (Cloudflare single redirects); other rules are shown read-only
- Security: Under Attack mode, security level, Browser Integrity Check, email address obfuscation, and hotlink protection
- Custom WAF rules under Security require Zone → Zone WAF → Edit. Create or edit simple Block and Managed Challenge rules with Cloudflare expressions or the condition builder. Regex requires Business or Enterprise.
- Overview: interactive hourly (last 24 complete hours) and daily (7 or 30 days including today) UTC charts for requests, bandwidth, page views and threats, cache performance, nameservers, pausing Cloudflare, and the changes made through this app

Live at https://soheab.com/private/cf/, owner only (Caddy `forward_auth` to soheab.com's `/private/nav`).

## How it runs

- Litestar app on 127.0.0.1:8806, user service `cf-dash.service`. Caddy route: `~/.config/caddy/sites/soheab.com/private/cf.caddy`.
- Settings: `~/.config/cf-dash/config.toml` (database DSN, encryption key, optional OAuth client).
- Postgres database `cf_dash`. Tables are created on start. `connection` holds the Cloudflare credentials, encrypted with `secret_key`. `change` logs every change made through the app.
- The frontend is plain JS in `static/`, no build step. After a frontend change, bump `CACHE` in `static/sw.js`.

## Connecting Cloudflare

Either:

1. **API token.** The connect screen links to Cloudflare's token page with these permissions filled in: zone read, DNS edit, zone settings edit, cache purge, analytics read. Redirects also need Zone → Single Redirect → Edit, which the link can't pre-fill, so add it by hand. Paste the token and it's checked before it's saved.
2. **Sign in with Cloudflare (OAuth).** Create a client under Manage Account → OAuth clients, as a server-side app (authorization code, `client_secret_post`) with redirect URL `https://soheab.com/private/cf/oauth/callback`. Put `client_id`, `client_secret` and `scopes` in the `[oauth]` table of the config. Scope ids come from `GET /client/v4/oauth/scopes`. Then restart: `systemctl --user restart cf-dash`.

Writes need the `X-CF-Dash: 1` header, so other sites can't post forms to the API.

## MCP server

`cf-dash-mcp` is an MCP server over stdio, so AI assistants on this machine can manage DNS and cache. It reads the same `config.toml`, database and stored connections as the web app, so connect Cloudflare in the web app first. Every write it makes is logged in `change` with source `mcp` and shows up in the app's activity.

Tools:

- `list_zones`: every zone across the connections
- `list_records`: a zone's DNS records, optionally filtered by type or name
- `add_record`, `edit_record`: add or change a record (names can be `www`, `@` or the full name)
- `set_proxy`: turn the orange cloud on or off
- `purge_cache`: purge up to 30 URLs, hostnames, prefixes or cache tags
- `delete_record` and `purge_cache` with `everything: true`: only when destructive tools are allowed

Destructive tools are off by default. To allow them, add this to `config.toml`:

```toml
[mcp]
allow_destructive = true
```

Zones can be given by name (`example.com`) or id. The server keeps its own short caches, so the web app may show a change made through MCP up to a minute late. Refresh to see it at once.

Setup for Claude Code (from any directory):

```sh
claude mcp add cf-dash -- /path/to/cf-dash/.venv/bin/cf-dash-mcp
```

Other clients that take a JSON config:

```json
{
  "mcpServers": {
    "cf-dash": { "command": "/path/to/cf-dash/.venv/bin/cf-dash-mcp" }
  }
}
```

Run `uv sync` in the project first so the `cf-dash-mcp` script exists. Set `CF_DASH_CONFIG` in the server's environment to use a config file other than `~/.config/cf-dash/config.toml`.

## Tests

`uv run pytest` runs against a fake Cloudflare and the `cf_dash_test` database (`createdb cf_dash_test` once).
