# AND-13 • North Europe private bootstrap

Proposal for owner review. No Azure execution or external accessibility evidence. For
`rg-and13-assessment-neu` skip Foundation deployment entirely. Keep releases disabled
and assessor ingress closed. Ordinary Cloud Shell and hosted CI lack the private route.

## Choice and spend

Prefer an existing trusted VNet host if available (€0 additional compute). Otherwise
use a separate built-in Linux site **before** the production workload starts.
[Regional integration](https://learn.microsoft.com/azure/app-service/overview-vnet-integration)
provides outbound private DNS and TCP access on Basic. Use the same plan and
app-integration subnet as production. Sites have separate files, configuration and
identities but share CPU, memory and network reach. Limit the window to one hour.

| Path | Feasibility and incremental estimate |
| --- | --- |
| Temporary site | €0 extra worker cost on the [planned B1](https://learn.microsoft.com/azure/app-service/overview-hosting-plans). Creating it early starts plan billing (~€0.016/hour pre-tax at the historical €11.97/730h estimate). No new identity, NAT, ACR image or public DB rule. |
| Temporary VM | B1s, B1ms and B2s unavailable for this subscription. Only reconsider after confirming another SKU, quota and allocation. Illustrative one hour at €0.10/h compute + €0.01 IP + €0.01 prorated disk = €0.12 before tax. Require separate approval for key-only /32 SSH, NSG, explicit egress and deletion of VM, disk, NIC, IP and NSG. |
| [ACI](https://learn.microsoft.com/azure/container-instances/container-instances-vnet) | Provider unregistered. database-operators (10.73.2.0/27) lacks delegation and outbound access. Requires approved dedicated delegation, NAT gateway with public IP for supported outbound, separate operator image and secure credential path. Illustrative €0.06 container + €0.05 NAT/IP for one hour plus data. Leaving that NAT/IP alone at this rate adds €36.50/month. |

Estimates are scenarios, not quotes. Billing owner must price North Europe in the
[calculator](https://azure.microsoft.com/pricing/calculator/) including tax, storage,
logs, egress, backup and allowance expiry. Historical post-allowance model €41.40
including VAT leaves €3.60 against €45. Stop if revised monthly total exceeds €45
or plan capacity, SSH or package access cannot be confirmed. No automatic fallback.

## Infrastructure owner approval

Approve subscription, protected main SHA, dedicated site name from what-if, fixed
operator IPv4, time limit, temporary permissions and cleanup. Check North Europe
Linux B1 availability, NODE|24-lts support and free addresses on the existing
Microsoft.Web/serverFarms integration subnet. Confirm linked DNS, PostgreSQL
17 Ready, public access Disabled, private route to 10.73.1.0/26 and approved HTTPS
package access. Verify the plan is empty or schedule downtime. Use modern Azure CLI
with Entra authentication. Do not grant the release principal operator access.

```bash
set -euo pipefail
rg=rg-and13-assessment-neu
plan="${APP:?approved future production site name}-plan"
az account show --query '{tenant:tenantId,subscription:id}'
az appservice plan list -g "$rg" -o table
```


Only if absent and separately approved, run this once. Otherwise verify Linux B1 x1 in northeurope.

```bash
az appservice plan create -g "$rg" -n "$plan" -l northeurope --is-linux --sku B1 --number-of-workers 1 -o none
```

Use the exact plan name expected by modules/web.bicep. Never resize another plan.
Run the following sections separately after review.

```bash
args=(-g "$rg" --mode Incremental --template-file infra/operator.bicep
      --parameters productionAppName="$APP" operatorIPv4="${IP:?trusted IPv4 without mask}")
az deployment group what-if "${args[@]}"
# STOP unless only a NEW and13-db-* site and its two child policies are added.
# After explicit approval
op=$(az deployment group create "${args[@]}" --query properties.outputs.operatorName.value -o tsv)
[[ "$op" == and13-db-????????????? && "$op" != "$APP" ]]
echo "$op"
```

Record the exact site ID for cleanup even on partial failure. Check main site
denies everyone, only operator SCM permits the approved /32, both basic policies
are off, no managed identity or secret settings exist and production SCM remains
denied. Restrict publish/SSH access to the named trusted operator. Anyone with
site write or shell access could capture credentials. Do not proceed with other
writers, terminal recording or tracing enabled.

## Stage a reviewed operator ZIP

From a clean checkout of the approved SHA, use Linux Node 24, zip and npm.
The minimal listener answers platform warmup without serving files.

```bash
stage=$(mktemp -d)
mkdir "$stage/job"
git archive HEAD package.json package-lock.json database/migrate.mjs database/migrations \
  database/seeds/001_reference_data.sql database/deployment | tar -x -C "$stage/job"
(
  cd "$stage/job"
  npm ci --omit=dev --ignore-scripts --no-audit --no-fund
  cd ..
  echo 'require("node:http").createServer((req,res)=>res.end("ok")).listen(process.env.PORT || 8080)' >server.js
  zip -qr operator.zip server.js job
)
az webapp deploy -g "$rg" -n "$op" --type zip --src-path "$stage/operator.zip" -o none
```

Use the temporary site's [SSH console](https://learn.microsoft.com/azure/app-service/configure-linux-open-ssh-session)
in the portal from that /32. Use the running app container, not the Kudu worker.
Verify the site and files. If psql is missing, only with approval on a root
Debian image with trusted repositories run `apt-get update && apt-get install -y --no-install-recommends postgresql-client ca-certificates`.
Stop if unsupported. Never enable basic auth to recover access.

## Database owner approval

Confirm a restore point, write freeze, empty dedicated database and actual owner.
Approve SQL and transient use of owner credentials inside this isolated shell.
Use a fresh Bash session, no logging. Confirm CA bundle contains approved Azure
roots. Compare **all** DNS answers with the database subnet before authentication.

```bash
set +x
set -euo pipefail
unset HISTFILE PGPASSWORD PGHOSTADDR PGSERVICE
cd /home/site/wwwroot/job
node -v  # require 24
psql --version
export PGHOST=and13-assessment-neu-pg.postgres.database.azure.com PGPORT=5432
export PGDATABASE=assessment PGSSLMODE=verify-full PGCONNECT_TIMEOUT=10
export PGSSLROOTCERT=/etc/ssl/certs/ca-certificates.crt PGCLIENTENCODING=UTF8
getent ahostsv4 "$PGHOST"
# Compare provider FQDN and owner with the approved inventory
read -rp 'Database owner login: ' PGUSER
export PGUSER
sql() { psql -X -W -v ON_ERROR_STOP=1 "$@"; }
sql -c '\conninfo' -c "SELECT current_database(),current_user,inet_server_addr(),
  pg_get_userbyid(datdba),pg_encoding_to_char(encoding),ssl,version
  FROM pg_database CROSS JOIN pg_stat_ssl WHERE datname=current_database() AND pid=pg_backend_pid()" \
  -c "SELECT schemaname,tablename FROM pg_tables WHERE schemaname IN ('public','assessment_migrations')" \
  -c "SELECT rolname FROM pg_roles WHERE rolname='assessment_runtime'"
```

Require assessment, expected owner, UTF8, private IP and SSL true. Stop on existing
tables or login and follow [adoption and recovery](../database/README.md) with a
separate review. Verify permission to create roles or have the authorized DBA
perform that step. Generate a distinct high-entropy runtime password and store
only that DB password as db-password in and13-assessment-neu-kv via the approved
secret writer. The runtime identity has vault-wide read. Keep owner credentials
in a separate operator store, never in this vault, app settings, ZIP or CI.

```bash
(
  read -rsp 'Owner password: ' PGPASSWORD
  export PGPASSWORD
  node database/migrate.mjs
)
sql -c 'SELECT version FROM assessment_migrations.applied ORDER BY version'
# Require 001 through 004. Only seed reference data.
sql -f database/seeds/001_reference_data.sql
sql -c 'CREATE ROLE assessment_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS'
sql -c '\password assessment_runtime'
sql -v runtime_role=assessment_runtime -f database/deployment/runtime-grants.sql
sql -c 'ALTER ROLE assessment_runtime LOGIN'
PGUSER=assessment_runtime sql -c '\conninfo' -f database/deployment/verify-runtime.sql
```

Use the runtime password at the two new-password prompts and final login.
The probe checks both diagnostic codes, representative allowed writes and
forbidden privileges. Review effective grants independently. Provision approved
synthetic mappings with bound parameters per [identity setup](AZURE_DEPLOYMENT.md#manual-release-plan-for-owner-approval).
Never publish identifiers or query results.

## Exit, rollback and handoff

On any failure halt writes. Each migration batch, seed and grants transaction
commits separately. Inspect ledger and role state before retrying. With DBA
approval disable a newly created login via `ALTER ROLE assessment_runtime NOLOGIN`,
terminate its existing sessions and rotate exposed credentials. Do not drop data
or edit ledger rows. For incompatible changes approve a separately priced private
point-in-time restore, verify it and authorize endpoint cutover or forward repair.

On success **or failure**, exit SSH, revoke temporary permissions, remove local
staging files and have the authorized owner verify the recorded temporary ID then run
`az webapp delete -g "$rg" -n "$op" --keep-empty-plan`. Confirm site removal,
plan retention, production restrictions and cost meters. If rollout stalls, seek
separate approval to remove only a newly created empty plan. Stopping a site
does not stop plan billing. Never delete the group or Foundation.

Resume [container release](AZURE_CONTAINER_RELEASE.md#authorized-bootstrap-and-deployment)
at step 3 for remaining secrets, skipping completed SQL. Preserve production gates.
For step 5 use the owner's actual North Europe parameters (location northeurope,
prefix and13-assessment-neu, registry and13assessmentneuacr, existing vault and
server names, original admin, network ACLs and identities). Reject any Foundation
drift or replacement in what-if. Keep allowPublicApp false until approved.
Record sanitized timestamps, SHA, versions, TLS and privilege outcomes, cleanup,
then separately verify external HTTPS health, unauthenticated rejection, OIDC,
both learning paths and persistence before claiming deployment.
