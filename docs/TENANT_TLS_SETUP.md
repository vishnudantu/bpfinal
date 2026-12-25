# Tenant Subdomains

How `{tenant}.behindplay.com` gets a certificate.

## The approach: one site block per tenant

`deploy/render-tenant-sites.sh` reads the active tenant slugs from the database and writes
`/etc/caddy/sites-enabled/tenants.caddy` — one Caddy site block per tenant — then validates and
reloads.

The file is a derived artifact. Never hand-edit it; re-run the script instead. Re-running is also
the correct step after onboarding, suspending or deleting a tenant.

```bash
sudo bash /tmp/render-tenant-sites.sh
```

## Why not a wildcard

The obvious config is `*.behindplay.com { tls { on_demand } }`. It does not work here, and the
reason is worth recording because it cost a full outage to find.

A Caddy wildcard site address matches **every** single-label subdomain — including the platform's
own `app`, `www`, `status` and `staging`. There is no directive that subtracts names from a
wildcard. With the wildcard installed, those four stopped answering TLS completely:

```
app.behindplay.com      000   no certificate presented
www.behindplay.com      000   no certificate presented
status.behindplay.com   000   no certificate presented
staging.behindplay.com  000   no certificate presented
behindplay.com          200   certificate loaded since December
```

The apex kept working only because it already had a certificate in memory. Caddy logged **no
error** about any of it — nothing at INFO, nothing at WARN. Removing the wildcard restored all
four immediately, which is what identified it.

Exact site addresses cannot collide with one another, and Caddy refuses to load a config containing
two blocks for the same address. So the failure mode moved from silent loss of certificate to a
loud refusal at `caddy validate`.

## What the script guards

- **Slug validation.** A slug is interpolated into a Caddy config file, so it is matched against
  `^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$` before use. Anything else is skipped with a warning —
  this is the boundary that stops a malformed row from injecting directives.
- **Platform collisions.** Slugs equal to `app`, `www`, `status`, `staging`, `admin`, `api` or
  `mail` are skipped. Onboarding refuses these too, so this is defence in depth for hand-edited
  rows.
- **Empty result.** If the query returns nothing, the script stops rather than writing an empty
  file, which would silently withdraw every tenant's certificate and route.
- **Validation before reload.** `caddy validate` runs on the whole config with the new file in
  place. On failure the file is removed and the running config is untouched.

## The ask endpoint

`src/app/api/platform/tls-ask` exists and is tested, but the per-tenant approach does not use it —
explicit blocks issue certificates through Caddy's normal automatic HTTPS, with no on-demand
permission step. It is left in place because it is harmless and correct should on-demand TLS ever
be wanted; nothing references it.

Two things about Caddy's on-demand contract, recorded because both caused failures:

- The `ask` URL is a fixed path with **no placeholders**. Caddy runs it through its replacer and
  rejects unknown placeholders, which fails the *entire* Caddyfile. `{domain}` is not a
  placeholder. Caddy appends `?domain=<name>` itself and issues a GET.
- Since **Caddy 2.11** the permission module is required: `on_demand_tls { permission http <url> }`.
  The older bare `ask <url>` form no longer supplies one, and a config without it fails to
  provision while Caddy keeps serving its previous config — silent from the outside.

## Operations

| Task | Command |
| --- | --- |
| Render tenant sites | `sudo bash render-tenant-sites.sh` |
| Which tenants are active | `docker exec behindplay-production-postgres-1 sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "SELECT slug, \"isActive\" FROM \"Tenant\";"'` |
| Watch issuance | `sudo journalctl -u caddy -f` |

Set `PLATFORM_DOMAIN`, `APP_PORT`, `DB_CONTAINER` or `PLATFORM_LABELS` in the environment to
override the defaults.

The first request to a given host takes a few seconds while ACME runs; later requests are
immediate.