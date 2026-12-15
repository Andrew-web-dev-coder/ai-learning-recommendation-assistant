# Render production deployment

Use one Docker Web Service in the existing Frankfurt database's workspace and private network. The root Dockerfile builds the Vite frontend and runs Node 24 as a non-root user. Express serves browser routes, assets and /api on the same origin. Sessions and rate limits are process-local. Keep one instance, expect sign-in after restarts, and plan shared storage before scaling.

## Before releasing

Confirm two properties with Render for this service. Neither can be established from a local Docker build.

1. Obtain the **immediate ingress peer IPs** seen on the container socket and confirm they are exclusive to trusted ingress. Outbound service IPs and public DNS records do not establish this. Confirm ingress overwrites the scheme and puts the actual client last in X-Forwarded-For. An extra CDN hop can group users into one rate limit. If these conditions cannot be guaranteed or the peers rotate unpredictably, hold the release until the boundary is resolved. Never trust every private address.
2. Verify the internal PostgreSQL endpoint and certificate as described below. Keep public access disabled. The existing PostgreSQL 17 database already has the four migrations and reference catalog. No bootstrap, grant, migration or seed command belongs in this service.

## Runtime settings

Set values in the Render dashboard. Keep secrets in protected runtime settings, out of source, build arguments, screenshots and VITE_* variables.

| Setting | Value |
| --- | --- |
| RENDER_INGRESS | 1 to select this mode. Leave APP_SERVICE_INGRESS and TRUSTED_PROXY_IP unset. |
| RENDER | Render supplies true automatically. |
| NODE_ENV | production (image default) |
| PORT | Use the platform port, usually 10000. The image defaults to 8080. The listener binds 0.0.0.0 on the supplied port. |
| RENDER_PROXY_IPS | Comma-separated literal IPv4 or IPv6 ingress peers confirmed above. Update before a peer rotation. |
| APP_ORIGIN | Canonical HTTPS origin, for example https://learning.example.org |
| OIDC_ISSUER | Exact HTTPS issuer from the provider |
| OIDC_CLIENT_ID, OIDC_CLIENT_SECRET | Confidential web client ID and secret |
| SESSION_SECRET | Stable base64url secret from at least 32 random bytes. Generate privately with Node crypto.randomBytes(32).toString('base64url'). |
| DB_HOST, DB_PORT | Private hostname from Internal Database URL, port 5432 by default |
| DB_NAME, DB_USER, DB_PASSWORD | Existing database name, assessment_runtime and that role's password. Avoid the owner credentials from generated URLs. |
| DB_TLS | require (certificate and hostname verification enabled) |
| RENDER_DB_TLS_NAME | Optional matching Frankfurt DNS identity, only as verified below |
| API_IP_LIMIT, API_WRITE_LIMIT | Optional per-minute limits, default 120 per IP and 30 writes per authenticated subject |

Register the exact redirect URI **https://learning.example.org/api/auth/callback** with the real APP_ORIGIN hostname. Use authorization code flow with PKCE S256 and openid scope. Confirm the intended assessor has an active issuer and subject mapping. OIDC discovery must succeed before the server listens.

## Verify private PostgreSQL TLS

From an authorized shell on the same private network with OpenSSL, first test the internal hostname. No database password is needed.

```sh
name="$DB_HOST"
openssl s_client -starttls postgres -connect "$DB_HOST:${DB_PORT:-5432}" \
  -servername "$name" -verify_hostname "$name" -verify_return_error </dev/null
```

If verification succeeds, omit RENDER_DB_TLS_NAME. A short internal name may be absent from the certificate's subject alternative names. For a hostname mismatch, check the **same database's** full hostname in Render's external connection details. If it equals the internal dpg-… name followed by .frankfurt-postgres.render.com, repeat the command with name set to that full hostname. Keep -connect unchanged. Only set RENDER_DB_TLS_NAME to that name if verification succeeds. The driver uses it for SNI and identity checks while each TCP socket still resolves DB_HOST privately.

If TLS is unavailable, the chain is untrusted, or neither name verifies, stop and confirm endpoint and CA support with Render. Never turn off verification or substitute the public connection URL. Confirm the Node trust store and credentials with the application readiness check below.

## Release and smoke tests

1. After review, select the approved commit, Docker runtime and root Dockerfile. Keep the image command. Set the health check path to /healthz. This returns an empty 204 without proxy headers, cookies or database access. It only confirms liveness.
2. Deploy manually when authorized. Verify HTTPS at the canonical origin and confirm plain HTTP redirects at the edge. GET /api/health over HTTPS must return 200 and only a status of ok after SELECT 1. Treat a failed check as a release blocker even if /healthz passes.
3. Reload /courses directly, check assets and verify unauthenticated GET /api/courses returns 401. Sign in, check the __Host-assessor cookie for Secure, HttpOnly, SameSite=Lax and Path=/, verify authorized catalog access, then sign out and confirm 401 again.
4. In staging confirm untrusted private requests with forwarded headers get 400. Confirm changing a caller-supplied forwarding prefix cannot evade 429 and separate real clients have separate quotas. Only the nearest forwarded address counts. Missing or ambiguous HTTPS headers are rejected.
5. On failure roll back the Web Service to the last verified image and matching settings, or hold traffic on the existing host. Leave Azure and the database unchanged.

For local verification run npm ci, npm run lint, npm run build, npm test and docker build -t learning-render . from the repository root. See [API testing](api/TESTING.md) for disposable database tests. Leave both ingress flags unset for loopback development.
