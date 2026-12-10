# Domains

A phone-first manager for Cloudflare domains: DNS records, SSL/TLS, caching, security level and analytics. Installable as a PWA.

Live at https://soheab.com/private/cf/, owner only (Caddy `forward_auth` to soheab.com's `/private/nav`).

## How it runs

- Litestar app on 127.0.0.1:8806, user service `cf-dash.service`. Caddy route: `~/.config/caddy/sites/soheab.com/private/cf.caddy`.
- Settings: `~/.config/cf-dash/config.toml` (database DSN, encryption key, optional OAuth client).
- Postgres database `cf_dash`. Tables are created on start. `connection` holds the Cloudflare credentials, encrypted with `secret_key`. `change` logs every change made through the app.
- The frontend is plain JS in `static/`, no build step. After a frontend change, bump `CACHE` in `static/sw.js`.

## Connecting Cloudflare

Either:

1. **API token.** The connect screen links to Cloudflare's token page with these permissions filled in: zone read, DNS edit, zone settings edit, cache purge, analytics read. Paste the token and it's checked before it's saved.
2. **Sign in with Cloudflare (OAuth).** Create a client under Manage Account → OAuth clients, as a server-side app (authorization code, `client_secret_post`) with redirect URL `https://soheab.com/private/cf/oauth/callback`. Put `client_id`, `client_secret` and `scopes` in the `[oauth]` table of the config. Scope ids come from `GET /client/v4/oauth/scopes`. Then restart: `systemctl --user restart cf-dash`.

Writes need the `X-CF-Dash: 1` header, so other sites can't post forms to the API.
