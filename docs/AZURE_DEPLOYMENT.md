# Azure App Service deployment

The approved Sweden Central container target is documented in the [Azure container release guide](AZURE_CONTAINER_RELEASE.md) and [Cloud assessment checklist](CLOUD_ASSESSMENT_CHECKLIST.md). This document records the PR #28 ZIP deployment baseline and the shared database bootstrap and verification procedure.

[AND-13 / BE-03](https://linear.app/andrei-yeudakimau/issue/AND-13/be-03-production-deployment-and-external-backend-accessibility) starts from main at merge commit `47a3633` (PR #27). The [Stage 3 audit](BACKEND_ASSESSMENT_AUDIT.md) and [AND-11 criteria](https://linear.app/andrei-yeudakimau/issue/AND-11/be-01-audit-backend-implementation-against-assessment-criteria) identify external deployment separately from ORM, layering and unit coverage. The [Stage 4 knowledge base](https://fictional-parakeet-5v5zgoe.pages.github.io/04-technical-requirements/) redirected to GitHub sign-in. The Linear project lists a Stage 4 Cloud milestone with no criteria or attached resources. The Cloud evidence below follows the deployment dependencies identified in the audit. Confirm the full rubric when access is available.

## Hosting and cost preflight

The baseline has GitHub verification CI and no tracked Azure deployment workflow or infrastructure template. GitHub returned no environments or deployments. Azure subscription access, resource names and a public origin were unavailable for read-only inspection. The existing App Service configuration and costs are unverified.

F1 can host a single shared instance with the built-in HTTPS hostname, subject to quota and cold starts. Microsoft lists 60 CPU minutes per day and 1 GB of storage. F1 lacks Always On, deployment slots and regional VNet integration. The plan does not supply PostgreSQL or an OIDC provider. Treat F1 as a time-limited synthetic assessor demo. The complete deployment has **no verified zero-additional-cost path** until an existing compatible database route and OIDC registration are confirmed. If PostgreSQL requires App Service VNet integration, F1 cannot use that route. Keep the existing private database boundary and stop if there is no approved, already-funded route. [App Service limits](https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/azure-subscription-service-limits#app-service-limits) · [Plan tiers](https://learn.microsoft.com/en-us/azure/app-service/overview-hosting-plans) · [VNet integration requirements](https://learn.microsoft.com/en-us/azure/app-service/overview-vnet-integration)

With read-only access, record the Web App's default hostname, deployment source, OS, region, plan SKU, inbound HTTPS settings and available Node runtimes. Confirm built-in Linux code hosting and Node 24, sufficient CPU/storage headroom, one instance, no direct worker access, and an operator path to a separate synthetic PostgreSQL database. Confirm network reachability, certificate trust, a backup/restore path, and an approved HTTPS OIDC issuer that supports confidential clients, S256 PKCE, signed ID tokens and individual invitations. Confirm existing resource billing and quotas with the owner. Example safe projections for an authenticated operator:

```bash
az webapp show -g "$RESOURCE_GROUP" -n "$WEB_APP" \
  --query '{host:defaultHostName,plan:serverFarmId,state:state,httpsOnly:httpsOnly,kind:kind}'
az appservice plan show --ids "$PLAN_ID" \
  --query '{sku:sku.name,tier:sku.tier,region:location,linux:reserved}'
az webapp config show -g "$RESOURCE_GROUP" -n "$WEB_APP" \
  --query '{runtime:linuxFxVersion,alwaysOn:alwaysOn,minTls:minTlsVersion}'
az webapp list-runtimes --os linux
```

### PostgreSQL routes under the F1 cost constraint

| Route | Review result |
| --- | --- |
| Existing private PostgreSQL through Azure VNet integration or App Service Hybrid Connections | F1 supports neither. A private endpoint on the database alone provides no route from F1. NAT Gateway for App Service also depends on VNet integration. |
| Existing owner-managed private relay or gateway | Candidate only if already funded and reachable from the worker over an authenticated transport, the database remains private, and end-to-end PostgreSQL hostname verification is preserved. No such service or compatible client configuration has been identified. |
| Existing PostgreSQL public endpoint with narrow firewall rules | Technically plausible with verified TLS, a dedicated role, an isolated database and approved stable outbound IPs. App Service outbound IPs are shared and can change, so the IP rules do not identify this app or replace DB authentication. This route fails the current private-network requirement and needs separate approval of the design. Avoid a rule admitting all Azure services. |
| A new free-tier or promotion-backed PostgreSQL service | Requires separate service approval, entitlement and billing verification. Free allowances can expire or be exceeded, and a public-only offering does not meet the private-network requirement. No provider or promotion has been assumed. |
| PostgreSQL running alongside the App Service process | F1 application hosting and its storage quota do not establish durable, backed-up database hosting. This release requires an independently operated PostgreSQL endpoint. |

See the Azure references for [VNet integration](https://learn.microsoft.com/en-us/azure/app-service/overview-vnet-integration), [Hybrid Connections](https://learn.microsoft.com/en-us/azure/app-service/app-service-hybrid-connections), [outbound IP behavior](https://learn.microsoft.com/en-us/azure/app-service/overview-inbound-outbound-ips), and [PostgreSQL public networking](https://learn.microsoft.com/en-us/azure/postgresql/network/concepts-networking-public). Azure publishes [Node 24 App Service Linux images](https://mcr.microsoft.com/v2/appsvc/node/tags/list). Availability on the existing app and its plan still requires read-only verification.


## Manual release plan for owner approval

The project owner approved this runbook and read-only inspection. Obtain separate explicit approval for the confirmed app, database, issuer and deployment window before changing live resources, applying remote SQL or creating services. Keep the app restricted to approved operator IPs during first deployment and verification. Use an existing supported target only. No Azure write runs in CI.

1. Choose a reviewed commit with green checks. Download its App Service ZIP from the CI run for that commit or build from a clean Linux checkout with Node 24, npm and zip.

   ```bash
   npm ci
   bash scripts/package-app-service.sh /tmp/app-service.zip
   sha256sum /tmp/app-service.zip
   ```

   The package includes the Vite build, server source and lockfile-installed runtime dependencies. Node 24 runs the server's erasable TypeScript directly. The archive excludes local settings, tests and database files. Keep the checksum, Git SHA, CI run link and prior approved ZIP in the release record. PR runs can package GitHub's test merge commit. Match the deployed artifact to its recorded SHA.

The [versioned database runner](../database/README.md) is the default for new assessment database setup or adoption. The direct SQL steps below document the legacy ordering and an operator reference. For a database initialized with the runner, seed only as documented there and keep grant and identity setup separate.

2. Prepare the dedicated UTF-8 assessment database. Take or verify a restorable backup first, record the baseline, and schedule a write freeze for an existing deployment. Use a single authorized migration operator with a verified TLS connection (`PGSSLMODE=verify-full` and the trusted CA) and inject credentials through the operator's secret store. For an empty database, run the files below once in order. Each file commits independently. Record each successful file and stop on failure. After interruption verify which transactions committed before resuming.

   ```bash
   set -e
   # Set PGHOST, PGSSLMODE=verify-full and PGSSLROOTCERT for the approved host.
   # Compare the host, database, owner, encoding and TLS result with the approved target.
   psql -X -v ON_ERROR_STOP=1 --dbname="${ASSESSMENT_DB:?Set the approved database name}" \
     -c '\conninfo' \
     -c "SELECT current_database(), current_user, pg_encoding_to_char(encoding)
         FROM pg_database WHERE datname = current_database()"
   # Run the following separately after reviewing the read-only output.
   for file in \
     database/migrations/001_initial_schema.sql \
     database/migrations/002_indexes.sql \
     database/migrations/003_assessor_identities.sql \
     database/migrations/004_stable_exercise_identity.sql \
     database/seeds/001_reference_data.sql
   do
     PGCLIENTENCODING=UTF8 psql -X -v ON_ERROR_STOP=1 --dbname="${ASSESSMENT_DB:?}" -f "$file"
   done
   ```

   On an existing assessment database, compare the live schema with the migration baseline and apply only pending migrations. Apply 003 to a confirmed pre-AND-12 schema. Preserve existing rows and verify Python and Lithuanian exercise IDs are 1 and 2 as expected by the classifier. Check the Lithuanian text and review the [targeted repair](../database/repairs/bug-02-lithuanian-explanation.sql) separately if the affected legacy encoding is confirmed. Fresh production releases use the reference seed only.

3. Provision a dedicated non-owner PostgreSQL login with no elevated attributes or inherited privileges. Apply the checked-in grants on the dedicated database as owner. The grants remove default PUBLIC database and schema rights, so explicitly grant any approved operator roles the required access. Keep migration and mapping credentials out of App Service.

   ```bash
   psql -X -v ON_ERROR_STOP=1 --dbname="${ASSESSMENT_DB:?}" -v runtime_role="${RUNTIME_ROLE:?}" \
     -f database/deployment/runtime-grants.sql
   ```

4. In the approved OIDC client, register exactly `https://<app-host>/api/auth/callback`. Provision one unique synthetic learner per invited assessor, obtaining the verified client-specific subject and exact issuer from the provider. Insert mappings with bound parameters into `assessor_identities (issuer, subject, learner_id)`. Test an unmapped account and mapping revocation before opening assessor access. Follow the [AND-12 access and privacy controls](api/SECURITY.md).

5. Configure the Web App for HTTPS Only, minimum TLS 1.2 or higher on app and SCM, built-in Node 24, and startup command `npm start`. Keep application access control in Express and avoid adding a platform sign-in redirect in front of public readiness. Keep the worker private behind native App Service ingress. Restrict SCM to release operators with approved Azure authentication. Store secret settings using existing approved secret storage or protected App Service settings. Keep request logging and tracing that captures query strings disabled, including callback queries, and leave dependency debug logging off.

   | App Service setting | Production value |
   | --- | --- |
   | `NODE_ENV`, `APP_SERVICE_INGRESS` | `production`, `1` |
   | `APP_ORIGIN` | Exact public HTTPS origin |
   | `OIDC_ISSUER`, `OIDC_CLIENT_ID` | Approved HTTPS issuer and confidential client ID |
   | `OIDC_CLIENT_SECRET`, `SESSION_SECRET` | Secret settings. Generate the session secret from at least 32 cryptographically random bytes encoded as base64url. |
   | `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` | Certificate-matching DB hostname, port (default 5432), synthetic DB name, least-privilege login |
   | `DB_PASSWORD`, `DB_TLS` | Secret password, `require` with certificate verification |
   | `NODE_EXTRA_CA_CERTS` | Path to an approved PEM CA bundle if the provider uses a CA outside Node's trust store |
   | `PORT`, `WEBSITE_INSTANCE_ID` | Supplied by App Service |
   | `TRUSTED_PROXY_IP` | Unset in App Service mode |
   | `API_IP_LIMIT`, `API_WRITE_LIMIT` | Optional. Retain the defaults of 120 per IP and 30 writes per assessor per minute. |
   | `SCM_DO_BUILD_DURING_DEPLOYMENT` | `false` for prebuilt ZIP deploy. Use ZIP extraction mode and confirm `WEBSITE_RUN_FROM_PACKAGE` is unset. |

6. Upload the reviewed ZIP to the existing Web App using Azure RBAC and inspect the deployment status. Disable any competing auto-deploy source through the approved change plan. Startup never applies migrations. App Service starts the built-in runtime on its supplied port.

   ```bash
   az webapp deploy -g "$RESOURCE_GROUP" -n "$WEB_APP" --src-path "$RELEASE_ZIP" --type zip
   ```

## Verification and release evidence

Verify ingress through the actual App Service hostname while access restrictions are still active. The worker expects native ingress to provide exactly `X-Forwarded-Proto: https` and the nearest `X-Forwarded-For` entry to be the real client IP, with an optional IPv4 or bracketed IPv6 source port. Confirm normal and client-supplied forwarding headers cannot turn HTTP into HTTPS or alter the per-IP limiter key. Verify from a controlled IP with a temporary low limit and different spoofed prefixes, then restore the default and verify a second real client's independent quota. Stop if ingress does not satisfy this contract or if there is any direct route to the worker. Confirm the main and SCM endpoints do not record authorization codes or state.

Allow external access only after restricted verification. Run the read-only external check from an independent network with standard certificate validation:

```bash
node scripts/check-external-deployment.mjs "https://<app-host>"
```

Verify HTTP redirects to HTTPS, login cookies are host-only, Secure, HttpOnly and SameSite=Lax, and sign-in issues a fresh authenticated session. Sign in as an invited assessor. Complete Python and Lithuanian diagnostic exercises with synthetic answers and accept/reject the resulting recommendations. Confirm catalog and writes require an active mapping, that foreign decisions are denied, and that logout and mapping revocation block subsequent protected requests. Confirm the runtime role cannot write identity mappings or catalog rows, delete attempts, change recommendation explanations, or create schema objects. Confirm its actual database connection uses TLS and inspect persisted synthetic attempt and decision state through approved operator access. Check that failed/repeated decisions leave state consistent. The destructive rollback injection test belongs on disposable PostgreSQL. Record dated non-sensitive results, the release SHA and artifact checksum, TLS and authentication outcomes, approved SKU/cost evidence and redacted application events. Omit cookies, identities, callback URLs with queries, database metadata and answer text from public evidence.

**Implementation:** build artifact, Node startup, same-origin UI/API, runtime grants and external probe are tracked. CI checks the app with disposable PostgreSQL and loopback OIDC. **External evidence:** pending live-change approval, resource and cost preflight, ingress validation and production assessor verification. No URL, cloud deployment, remote migration or live test result was established in this change.

## Rollback

Restrict traffic and pause assessor writes. Restore the prior reviewed ZIP and approved settings only after checking schema compatibility and verifying that it enforces AND-12. For a first release with no compatible prior artifact, keep the application restricted and restore its previous hosting configuration. If no compatible release exists, keep traffic restricted and restore the verified backup through the approved database recovery process. Reconcile synthetic writes since the backup before restoring service. Migration 003 is additive. Preserve mappings and assessment rows during application rollback. This release's baseline includes AND-12. Verify health, protected access, both workflows and the migration baseline before reopening. Restarts clear in-memory sessions and rate counters.

## Stage 3 Back-end review

| Criterion | Evidence and remaining work |
| --- | --- |
| Modern backend framework | Express 5 and Node 24 type stripping work locally and in CI. Confirm the selected App Service runtime separately. |
| Database and ORM | PostgreSQL integration and transactional behavior are covered by SQL and HTTP tests. The ORM requirement remains open. |
| Layering and SOLID | Access, hosting and assessment policy are separated. Workflow orchestration and much of persistence remain coupled in route handlers. |
| API documentation | OpenAPI validation and HTTP response contract tests pass. |
| Error handling and logging | Existing centralized HTTP error handling and generic runtime events are preserved. The audit’s broader logging and correlation work remains open. |
| External deployment | Packaging and startup are verified locally and in CI. Public HTTPS and production OIDC evidence require an authorized deployment. |
| At least 70% business logic unit coverage | The audit establishes coverage for the classifier. Full backend business logic coverage remains unverified. |

See the [Stage 3 Back-end audit](BACKEND_ASSESSMENT_AUDIT.md) and current [assessor security controls](api/SECURITY.md).
