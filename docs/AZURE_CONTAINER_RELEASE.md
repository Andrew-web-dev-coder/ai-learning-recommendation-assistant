# Azure container release

> **Existing North Europe Foundation** — Start with the [private bootstrap runbook](NORTH_EUROPE_BOOTSTRAP.md). Skip Foundation creation in steps 1–2. The Sweden Central parameter file is an example only.

[AND-13 / BE-03](https://linear.app/andrei-yeudakimau/issue/AND-13/be-03-production-deployment-and-external-backend-accessibility) remains In Progress. The North Europe design targets one Linux App Service B1 worker, private PostgreSQL Flexible Server B1ms (PostgreSQL 17, 32 GiB), Key Vault Standard, ACR Basic and Azure Monitor Logs. The image serves the React frontend and Express API on the same origin. The [ZIP runbook](AZURE_DEPLOYMENT.md) is the PR #28 baseline. Use this guide for the container architecture.

```mermaid
flowchart LR
  reviewer[Assessor browser] -->|HTTPS| app[App Service Linux B1]
  reviewer --> issuer[Approved OIDC issuer]
  app --> issuer
  app -->|VNet and verified TLS| db[Private PostgreSQL Flexible Server]
  app -->|Managed identity and subnet ACL| vault[Key Vault Standard]
  app -->|Managed identity pull| registry[ACR Basic]
  app -->|Sanitized console logs| logs[Azure Monitor Logs]
  actions[GitHub Actions] -->|Federated release identity| registry
  actions -->|ARM image configuration| app
```

ACR Basic provides authenticated private images through a public service endpoint. Key Vault uses deny-by-default network ACLs with an App Service subnet service endpoint and approved bootstrap operator CIDRs. The app subnet and the PostgreSQL delegated subnet use distinct address ranges. The linked Private DNS zone provides the provider hostname from the VNet. PostgreSQL has no public access. The Web App defaults to denying unmatched inbound traffic and denies SCM ingress, FTP and SCM basic authentication. Only an explicit, reviewed parameter change opens the main site. App OIDC always controls protected APIs.

## Readiness and owner actions

1. **Billing owner.** In Azure Portal under **Subscriptions / Free services**, verify the actual offer, remaining B1ms compute, storage and backup allowance and expiry. In **Quotas** and the resource creation screens verify authorized allocation in North Europe. Approve an evaluation window, the €45/month planning limit including estimated VAT, and any separate account conversion before charges can begin. Budget alerts do not cap spend. The displayed trial credit and free-service expiration dates belong to distinct meters and offers.
2. **Infrastructure owner.** Approve the resource group, globally unique names, dedicated address space, restricted operator CIDRs and a private admin route for PostgreSQL, such as an existing approved operator host inside the VNet. Confirm Key Vault firewall and supported App Service subnet routing/configuration, ACR Basic authenticated image access, and Azure provider registrations. Agree on a private destination and cost for a restore rehearsal. The template creates neither an admin VM nor a public database rule.
3. **GitHub repository owner.** Follow the [solo production approval policy](#solo-production-approval). Keep release enablement false until the separately authorized window.
4. **Database and identity owners.** Approve the dedicated synthetic database, independent migration and runtime roles, PostgreSQL TLS chain and hostname, and any remote SQL activity. Confirm an approved confidential HTTPS issuer/client with PKCE S256 and signed ID tokens. Provision individual synthetic mappings and register the exact final callback. Confirm credential rotation and revocation ownership.

## Solo production approval

The repository has one owner and developer. The earlier workflow required two distinct people by expecting **Prevent self-review** to be on and rejecting approvals recorded under the dispatcher's account. The official Cloud rubric requires reliable automated CI/CD and least-privilege IAM (p. 2, maximum criteria 1 and 5). It does not prescribe an independent approver. The solo model explicitly accepts a second action by the same named owner. It reduces accidental releases and leaves a run-specific approval record. A compromised owner account can perform both actions and can change repository policy. Preserve branch protections, use strong account authentication, review the exact SHA and operation, and leave the release flag disabled outside an approved window.

In **Settings → Environments → production**, configure:

| Setting | Required value |
| --- | --- |
| Required reviewers | Enabled, with the repository owner as the sole reviewer |
| Prevent self-review | Off, so the owner can approve their own dispatch |
| Allow administrators to bypass configured protection rules | Off |
| Deployment branches and tags | Selected branches and tags, with one **Branch** rule named `main` and no tag rules |
| Environment variable `AZURE_PRODUCTION_APPROVAL_MODE` | `owner-self-approval`, set only after owner acceptance of this policy |
| Environment variable `AZURE_PRODUCTION_RELEASE_ENABLED` | `false` until a separate, explicitly authorized production window |

Keep `main` protected in repository settings. Define these Actions variables only on the `production` environment. Do not define matching repository or organization variables because GitHub can fall back to those scopes. Treat merge approval, production variable changes and financial authorization as distinct decisions. During an authorized release the owner confirms the operation and current main SHA, verifies successful post-merge CI, enables the release flag, dispatches **Azure container** from `main` with `authorize_production` checked, and uses **Review deployments → production → Approve and deploy**. The workflow verifies the owner as dispatcher and approver, current protected main HEAD, exact environment restrictions, and the latest successful push CI for the same SHA before Azure login. A normal dispatch defaults to validation only. The workflow rechecks protected main before publishing the image and updating the Web App. A failed or stale run needs a fresh dispatch and a new approval. Disable the release flag after the window. Keep the GitHub run, CI result, approval record and digest as assessment evidence.

### Azure target variables

In **Settings → Environments → production → Environment variables**, add the following non-secret values only after the Azure target has been separately approved and established. Use the actual identifiers from that target.

| Variable | Value |
| --- | --- |
| `AZURE_CLIENT_ID` | Application (client) ID of the Azure release identity, not its object ID |
| `AZURE_TENANT_ID` | Microsoft Entra tenant ID for that identity and subscription |
| `AZURE_SUBSCRIPTION_ID` | Approved subscription ID |
| `AZURE_RESOURCE_GROUP` | Exact name of the resource group containing the target registry and Web App |
| `AZURE_ACR_NAME` | Registry resource name without a login-server suffix |
| `AZURE_WEBAPP_NAME` | Existing Web App resource name without a hostname suffix. Required for `release`. |

`authorize_production` is a workflow dispatch input. It defaults to unchecked and is not an Actions variable. No Azure client secret or publishing profile is required for this workflow.

## Offline preparation

From a clean checkout, install Node.js 24 and use Docker with Linux x64 build support. Run the normal checks and compile Bicep without signing into Azure.

```bash
npm ci
npm run lint
npm run build
npm test
docker build --platform linux/amd64 --tag assessment:local .
az bicep build --file infra/main.bicep --stdout > /dev/null
AND13_POSTGRES_ADMIN_PASSWORD=offline-compilation-only az bicep build-params --file infra/production.bicepparam --stdout > /dev/null
```

The [container workflow](../.github/workflows/azure-release.yml) exercises the image against disposable PostgreSQL 17 and a loopback-only synthetic OIDC provider. On Linux, run the same browser checks with `APP_SERVICE_TEST_IMAGE=assessment:local` and the test-only loopback `CONTRACT_DB_URL` documented in [API tests](api/TESTING.md). The container runs unprivileged. Its entry point is the command behind `npm start`. Review and update the pinned Node base digest for security releases. A local builder that requires a trusted registry proxy CA can provide it using BuildKit `--secret id=build_ca,src=<approved-ca-file>`. TLS verification stays enabled. These checks validate packaging and workflows. Restricted cloud testing is still required for native Azure ingress, managed identities, certificate trust and live recovery.

## Authorized bootstrap and deployment

1. **Prepare the production inputs.** Copy the `infra/` tree to a private operator workspace, then create an operator parameter file alongside `main.bicep` so its relative `using` path resolves. Keep that file out of Git. Use new names for the B1 app and plan so the existing F1 app is outside this rollout. Keep `allowPublicApp=false`. Approve the global names and exact subnet ranges before deployment. Supply the PostgreSQL administrative password from an approved operator secret store through the secure parameter binding. The example uses the process variable `AND13_POSTGRES_ADMIN_PASSWORD`. Never write its value to Git, a JSON parameter file, deployment output or a shell command argument. Compile example parameters offline only. Sending the compiled parameter document to stdout with a real environment value would expose it.
2. **Deploy the foundation after approval.** With `imageDigest` empty, run resource-group deployment `what-if` and review all proposed costs, RBAC and network changes before applying the same Bicep and parameters in incremental mode. In **Virtual networks**, verify App Service and PostgreSQL subnet delegations, the Key Vault service endpoint, and the empty non-delegated `database-operators` subnet. In **Private DNS zones**, verify the VNet link. In **PostgreSQL Flexible Server → Networking / Compute + storage**, verify private-only access, the provider FQDN, version 17, B1ms, 32 GiB, baseline IOPS and seven days of local backup retention. Perform future IaC reconciliations with the current approved image digest and the correct database administrator credential, since the template includes both settings. A foundation-only deployment is for initial bootstrap. Downloaded ARM deployment parameters are not an evidence artifact.
3. **Set up credentials and data.** In **Key Vault → Access control (IAM) / Networking**, verify RBAC, purge protection, denied unmatched access, and the approved bootstrap operator path. Temporarily grant the authorized operator the necessary secret-write role. Store the OIDC client secret, session secret and database runtime password as `oidc-client-secret`, `session-secret` and `db-password`. Use at least 32 cryptographically random session-secret bytes encoded as base64url. Verify the app identity only has vault secret read access. Follow the [private database operator procedure](#private-database-operator-procedure) and use PostgreSQL `verify-full` TLS to prepare the dedicated UTF-8 database and run the [ordered SQL and role setup](AZURE_DEPLOYMENT.md#manual-release-plan-for-owner-approval). Use separate synthetic mappings and verify both languages. Azure or app startup does not execute this SQL. Remove temporary operator write permissions and remove temporary network exceptions through IaC once approved.
4. **Publish the first tested image.** In **Container registries → Access keys**, verify Basic and admin disabled. Review the release identity's ACR push/read permissions and the runtime identity's pull permission. When the Web App is created, the release identity gets only App Service configuration read/write at that app's scope via a custom Azure role. It has no Web App create/delete or publishing-credential permissions. The bootstrap operator needs permission to define and assign this role. Set the production environment variables `AZURE_CLIENT_ID` (the release identity client ID), `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `AZURE_RESOURCE_GROUP`, `AZURE_ACR_NAME` and `AZURE_WEBAPP_NAME`. These identifiers are configuration. The identity's federation subject is `repo:Andrew-web-dev-coder/ai-learning-recommendation-assistant:environment:production`. During the approved window, enable releases and dispatch **Azure container → publish** on `main` with `authorize_production` checked. The owner reviews the origin, operation and commit, then approves the production job in GitHub. The gate verifies that the current protected main commit passed regular post-merge CI. It uploads the tested image to ACR and records the digest without applying a Web App change.
5. **Create and verify the restricted Web App.** Set `imageDigest` to the published SHA-256 digest and provide the approved `oidcIssuer`, `oidcClientId`, database name/user and operator CIDRs. Review another `what-if` and apply after approval. In **App Service → Networking / Identity / Environment variables**, confirm VNet integration, operator-only site access, SCM denial, enabled runtime identity and resolved vault references. In **Configuration**, confirm target port and `PORT` are 8080, Always On and HTTPS Only are on, minimum site and SCM TLS are 1.2 or higher, and App Service Authentication is disabled. Read the actual default hostname and register `https://<actual-host>/api/auth/callback` with the issuer. In **Health check**, verify native probes and a generic public readiness payload. Route all Linux app traffic through the integration subnet for the vault ACL. Check HTTPS outbound access to the issuer and private DNS for the database.
6. **Verify and open only after approval.** Over restricted ingress confirm native Azure forwarded-header handling, worker isolation, PostgreSQL verify-full behavior, login, revocation and both learning workflows. Use **Diagnostic settings / Logs** to confirm sanitized console data. Keep HTTP access logs, detailed error logging, request tracing and callback query capture off. Record external verification only after the owner has approved the explicit `allowPublicApp=true` change. Run `node scripts/check-external-deployment.mjs "https://<actual-host>"` from outside Azure. Publish only the redacted [assessment evidence](CLOUD_ASSESSMENT_CHECKLIST.md).
7. **Deliver subsequent releases.** Dispatch **Azure container → release** on protected `main` with `authorize_production` checked in an approved window. It tests, publishes, resolves the immutable digest from ACR and updates only the existing app's image configuration. No workflow provisions infrastructure, opens public access or applies migrations. The job summary records the previous and proposed digests. The operator verifies the live app from an allowed source, rolls back if necessary, and keeps the approved IaC deployment parameters aligned with the actual digest. Disable production release enablement after the window.

## Private database operator procedure

1. Confirm a named operator and a host that can resolve the provider FQDN through the linked Azure Private DNS zone and reach PostgreSQL on TCP 5432 over the VNet. An existing approved connected admin host is preferred. The App Service integration and database subnets are delegated. SCM is closed, and the GitHub-hosted CI runner cannot administer the private database.
2. If there is no such host, obtain separate approval for a **temporary Linux operator VM** in the empty `database-operators` subnet. This subnet adds no standing VM or IP cost. Use the approved SSH-source CIDR and key-only authentication, with all other inbound traffic denied. If the owner selects direct access using a temporary Standard public IP, attach it only to that VM. The explicit IP can also provide package and Azure agent egress. The subnet has no default outbound access. Disable SSH forwarding, and never allow external access to port 5432. Review and approve the VM, disk, IP, duration, and expected charges before creation. Remove those temporary resources after verification. An existing private operator route can avoid the temporary public IP.
3. On the operator host, resolve the Flexible Server FQDN and confirm the result is in the delegated database subnet. Use `PGSSLMODE=verify-full` and the approved root CA with `PGSSLROOTCERT`. Connect using the provider hostname from the server configuration. Confirm the session with `psql -X -c '\conninfo'` and query `pg_stat_ssl` for the current backend. Stop if DNS, network, certificate-chain or hostname verification fails. Keep DB administration credentials in an operator secret store and out of persistent settings, production App Service, CI and release evidence.
4. Initialize the dedicated synthetic database, apply the runtime grants and verify role denials under separate SQL authorization. Use the same access path for approved restore drills. Never relax the database's private networking to recover operator access.

## Recovery, observability and cost

- Keep one active app instance. No deployment slot, second replica or database HA is configured. Sessions and rate counters are process-local. In a restricted rehearsal, demonstrate automatic recovery from an app process exit, then reauthenticate and show persisted synthetic writes. A manual restart is a separate check. Record the observed outage. Verify an isolated unavailable database yields a generic readiness failure and does not expose internals. Check dependency failure and recovery before enabling Health Check for assessment.
- For a failed release, restrict assessor access and writes. Redeploy the previous approved digest with an authorized Azure operator or approved IaC update, after checking schema compatibility. Keep backup and synthetic data intact. For a first release without a known-good digest, keep assessor ingress closed while fixing the failure. Flexible Server point-in-time restore creates a separate server. Rehearse on an approved private target with a time and cost limit. Verify schema, TLS, grants and synthetic data before switching endpoints. Record observed recovery time and any lost writes.
- Track App Service response, Health Check and 5xx metrics, PostgreSQL CPU/storage/backup usage and sanitized console failures. The template sends only App Service console logs to the workspace with 30-day retention and a 0.1 GB daily cap. A cap can drop evidence and is not a spending ceiling. Keep debug and request-URL instrumentation off. Add chargeable alert rules or telemetry only if separately approved.
- Historical Sweden Central planning baseline at 730 hours and 30 registry days is €17.01 before tax with the PostgreSQL allowance and €34.22 after it. This models B1 €11.97, ACR €4.56, Private DNS €0.46, Key Vault €0.03 and PostgreSQL €17.21 after allowances, with backup, transfer and logs inside applicable limits. With 21% Lithuanian VAT where applicable, the modeled totals are €20.58 and €41.40. Check actual billing currency, terms, meter usage and VAT. No autoscaler, dedicated monitoring capacity, NAT Gateway, Bastion, private endpoint for ACR, or purchased domain is required. Review restore-server runtime, backup growth, registry storage, monitoring ingestion and transfer. Obtain approval for teardown or retention after evaluation, including separately billed resources that remain after an app is stopped.
