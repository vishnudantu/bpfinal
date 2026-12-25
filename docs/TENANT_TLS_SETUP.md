# Tenant Wildcard TLS

Automatic HTTPS for `{tenant}.behindplay.com`.

## The contract Caddy actually implements

Everything below follows from `modules/caddytls/ondemand.go` in the Caddy source:

```go
askEndpoint, err := p.replacer.ReplaceOrErr(p.Endpoint, true, true)   // unknown placeholder -> error
askURL, _ := url.Parse(askEndpoint)
qs := askURL.Query()
qs.Set("domain", name)                                                // name arrives as ?domain=
askURL.RawQuery = qs.Encode()
resp, err := onDemandAskClient.Get(askURLString)                      // GET, 2xx means "issue"
```

Four consequences, each of which has already cost an outage once:

1. **The ask URL is a fixed path with no placeholders.** Caddy runs it through its replacer, and
   an unknown placeholder is a hard error that fails the *entire Caddyfile* — not just the tenant
   site. `{domain}` is not a Caddy placeholder. Using it took `behindplay.com` and
   `app.behindplay.com` down along with the tenant subdomain.
2. **The name arrives in `?domain=`, never in the path.** An endpoint that reads a `{host}` or
   `{domain}` path parameter can never be reached by Caddy.
3. **`ask` is a global option.** It belongs in the `{ }` block at the top of the Caddyfile;
   inside `tls { }` it is a parse error (`unknown subdirective: ask`).
4. **Only the failing name is cancelled.** A non-2xx response errors that one TLS handshake. The
   site keeps serving, which is why the endpoint is written to fail closed.

## The endpoint

`src/app/api/platform/tls-ask/route.ts` — `GET /api/platform/tls-ask?domain=<name>`

Refuses (non-2xx) unless all of these hold:

| Check | Refusal |
| --- | --- |
| `domain` query param present and well-formed | `missing_domain` 400 |
| name is under the platform domain | `not_tenant_label` 403 |
| label is a single valid DNS label | `invalid_label` 403 |
| label is not a platform-reserved name (`www`, `app`, `api`, …) | `reserved_label` 403 |
| a tenant with that slug exists and `isActive` | `tenant_not_active` 404 |
| the lookup itself succeeded | `lookup_failed` 503 |

The tenant lookup is the rate limit: only real, active tenant slugs can ever be granted, so
on-demand TLS cannot be driven into minting certificates for arbitrary names. The endpoint is
unauthenticated by design — Caddy sends no credentials — so it is reachable only from loopback in
practice and discloses nothing beyond "this slug is a live tenant".

Set `PLATFORM_DOMAIN` to override `behindplay.com`.

## Files

| Path | Role |
| --- | --- |
| `src/app/api/platform/tls-ask/route.ts` | the ask endpoint |
| `deploy/tenant-on-demand.caddy` | the `*.behindplay.com` site block |
| `enable-tenant-tls.sh` | installs and validates the Caddy side on the VPS |

## Deploying

The endpoint has to be in the running image *before* Caddy is told to call it.

```bash
# 1. Build and ship the image (existing release process)
docker buildx build --platform linux/amd64 \
  -t behindplay-app:<tag> --target runner --load .

# 2. Point both Compose files at it and recreate, then confirm
curl -s 'http://127.0.0.1:3002/api/platform/tls-ask?domain=zzz-not-a-tenant.behindplay.com'
# -> {"ok":false,"reason":"tenant_not_active"}   proves the handler is reachable

# 3. Enable the Caddy side
sudo ./enable-tenant-tls.sh
```

`enable-tenant-tls.sh` will not touch Caddy until step 2's probe succeeds. It discovers the
loopback port from the live Caddy config rather than assuming one, backs up the Caddyfile,
rewrites the `on_demand_tls` block in place (re-running cannot stack duplicates, and it repairs an
existing `{domain}` URL), installs the site block, and runs `caddy validate` before reloading —
restoring the backup if validation fails.

## Verifying

```bash
curl -s 'http://127.0.0.1:3002/api/platform/tls-ask?domain=<slug>.behindplay.com'  # {"ok":true}
curl -sI https://<slug>.behindplay.com                                              # first hit issues
journalctl -u caddy -f
```

The first request for a given subdomain takes a few seconds while ACME runs; later requests are
immediate.

## Rollback

```bash
cp -a /etc/caddy/Caddyfile.bak.<stamp> /etc/caddy/Caddyfile
rm -f /etc/caddy/sites-enabled/tenant-on-demand.caddy
systemctl reload caddy
```