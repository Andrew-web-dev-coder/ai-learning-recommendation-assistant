# API testing and contract verification

## What each check establishes

| Layer | Tool and command | Evidence |
| --- | --- | --- |
| Specification | `npx --yes @apidevtools/swagger-cli@4.0.4 validate docs/api/openapi.json` | OpenAPI structure and resolvable references. Swagger Editor can inspect the same document interactively. |
| Unit | `npm run test` | Vitest checks classifications, attempt orchestration, decision outcomes and the legacy learning module. |
| Business logic coverage | `npm run test:coverage` | V8 unit coverage enforces at least 70% line coverage in each scoped module. |
| HTTP contract | `npm run test:contract` | Node's test runner sends real requests to Express and checks actual status, media type and body against the corresponding OpenAPI operation. |
| Persistence | Same HTTP contract command | PostgreSQL assertions verify committed rows, exact decision state, and rollback. A separate fixture database is created per invocation. |
| Build and static analysis | `npm run lint` and `npm run build` | Existing project checks and Vite build. |

The [contract suite](../../tests/api.contract.mjs) selects the declared response for the observed HTTP method, path, status and media type, then uses the OpenAPI-aware `openapi-response-validator` to resolve component schemas and validate the body. Required fields, identifier types, enums, `oneOf` branches and nullability are checked. Scenario assertions check precise messages, recommendation contents, seeded values and side effects. Published response examples are also passed through the same schema validator. Published write examples are replayed against Express with IDs resolved from the isolated database. Invalid requests exercise the actual implementation's validation.

## Reproduce business logic coverage

Run `npm ci` and `npm run test:coverage` with Node 24. The command writes a terminal summary, JSON counts to `coverage/business/coverage-summary.json`, and an HTML report at `coverage/business/index.html`. The [coverage configuration](../../vitest.business.config.ts) lists the classifier, the diagnostic attempt service, the catalog service and the decision service. It runs their unit tests and enforces a 70% line threshold for each source file, including files with no executed lines. Update the scope when adding business logic modules.

The service tests use the real classifier and a fake transaction. They verify the use of the latest assessment rule and preferred recommendation returned by persistence. SQL rule ordering, writes, transaction atomicity and concurrent decisions are verified independently against live PostgreSQL. HTTP handlers, authentication, deployment and database adapters are outside the unit coverage gate. The [assessment evidence matrix](../BACKEND_ASSESSMENT_AUDIT.md#december-8-diagnostic-attempt-service-follow-up) records the baseline and current counts.

## Reproduce locally

Prerequisites are Node.js 24, npm and Docker. The commands below use only a disposable PostgreSQL service on loopback. If port 55432 is occupied, choose a different loopback port and update the URL. The example login is a synthetic fixture credential.

```bash
npm ci
docker run --rm -d --name api-contract-postgres -p 127.0.0.1:55432:5432 -e POSTGRES_USER=contract -e POSTGRES_PASSWORD=local_contract_only postgres:17
docker exec api-contract-postgres pg_isready -h 127.0.0.1 -U contract -d postgres
CONTRACT_DB_URL=postgresql://contract:local_contract_only@127.0.0.1:55432/postgres npm run test:contract
docker stop api-contract-postgres
```

Repeat the readiness command until it reports `accepting connections`. In PowerShell, set `$env:CONTRACT_DB_URL = 'postgresql://contract:local_contract_only@127.0.0.1:55432/postgres'` before `npm run test:contract`, then remove it with `Remove-Item Env:CONTRACT_DB_URL`. Use a dedicated local or CI service with permission to create and drop its own databases and roles. The [test harness](../../tests/contract-environment.mjs) requires an explicit loopback URL to the service maintenance database. It creates a uniquely named database from `template0`, loads the schema, indexes, identity migration and reference seed, provisions synthetic mappings and the deployment runtime grants, starts a loopback OIDC provider and Express, and verifies readiness and database identity. Only the database created by the current invocation receives fixture mutations or cleanup. Run the full suite because later scenarios use fixture IDs discovered earlier. The test process terminates its backend and drops its database on normal exit, including test assertion failures. The disposable container removes any leftover databases if execution is interrupted.

The contract command also checks the real Express entry point on a free port and on an occupied port. An occupied port must produce a sanitized bind error, omit the success message, and exit with code 1. Browser fixtures reserve the application loopback port until immediately before spawning the backend. The handoff to the child process or Docker still leaves a short window before the application binds. Startup diagnostics report the child exit status, the last readiness probe result, and captured backend output.

Fresh contract and browser fixtures bootstrap through the owner-only versioned SQL runner and start the application with the restricted runtime role. The contract command also checks fresh SQL integrity, adoption from each supported seeded legacy prefix, unchanged attempts, recommendations and sequence position, safe repeat execution, and rejection of schema drift and a mismatched ledger. A live API case verifies Drizzle-generated IDs above the JavaScript safe integer limit round-trip as decimal strings. The [database guide](../../database/README.md) documents how to reproduce operator adoption.

## Scenario coverage

- Health and all three catalog reads validate JSON, collection contents and BIGINT strings.
- Competing rule fixtures verify latest assessment version, active recommendation filtering, priority and rule ID tie-breaking against PostgreSQL.
- Correct and incorrect outcomes for both diagnostics validate schema variants, null values, rule explanations and committed rows.
- Acceptance, rejection, repeats and competing decisions validate 200/409, matching database state and the pending-only update.
- Input and reference checks exercise ID boundaries, unsafe numeric input, empty and whitespace text, UTF-16 size limits, missing course, learner, exercise or recommendation, inactive exercises and invalid decisions.
- Uncertainty and absent assessment, category or recommendation rules validate distinct 422 payloads and unchanged row counts. A fixture constraint forces a recommendation insert failure to verify the 500 rollback path.
- Middleware checks validate sanitized JSON 400, 413 and 415 responses. The request-event regression captures backend stdout and stderr, matches response IDs to the exact success and failure event fields, and checks server-generated IDs, route templates, duration and sensitive-data exclusion. It forces both an unexpected access-layer failure and a PostgreSQL exception whose diagnostic detail contains the submitted answer.
- Access cases verify OIDC state validation, unmapped and revoked identities, anonymous writes, CSRF, cross-learner decisions, logout invalidation, both request quotas and sanitized 503 readiness failures.
- Run `npx playwright install chromium` and `npm run test:e2e` with the same `CONTRACT_DB_URL` for browser checks. The browser suite uses the same local OIDC and live PostgreSQL harness and includes browser sign-in and logout.

## AND-17 conformance and identity checks

- `npm test -- server/` verifies transactional outcomes, catalog missing versus empty behavior, decision outcomes and dependency failures using application ports.
- With the disposable database configured as above, `node --test tests/migration.check.mjs` applies migration 004 to fresh databases, seeded legacy prefixes and a ledger-managed 003 database. It verifies repeat seeding, preserved history and rollback on ambiguous or unmappable legacy identities. A diagnostic whose prompt was edited before migration must still persist a classified attempt on its original ID. It invokes the production catalog, attempt and decision adapters through the same services with shifted exercise IDs and a legacy-encoded prompt. The wider `npm run test:contract` also covers restricted runtime grants, BIGINT, concurrent decisions and HTTP/security behavior.
- For the local image smoke and browser checks, run `docker build --platform linux/amd64 --tag assessment:and17 .` and `APP_SERVICE_TEST_IMAGE=assessment:and17 npx playwright test` with the disposable PostgreSQL URL configured. The [container workflow](../../.github/workflows/azure-release.yml) specifies its image assertions and fail-closed startup check.
- For the release ZIP, run `bash scripts/package-app-service.sh /tmp/and17-app-service.zip`, extract it to a new directory and run `APP_SERVICE_RELEASE_DIR=/path/to/extracted-release npx playwright test` against the same disposable service.

## CI and interpreting output

The [workflow](../../.github/workflows/ci.yml) retains its independent OpenAPI, unit, lint and build job. The HTTP job waits for PostgreSQL health, installs the lockfile, then invokes the fixture runner. Node reports named tests with pass, fail, skipped and cancelled totals. A failed status or schema includes the operation and validation details. A successful run ends with zero failures, skips or cancellations. CI retires its service on job exit. Use the PR's check run for the result of a specific commit.

## Troubleshooting and coverage boundaries

- **Connection refused:** wait for `pg_isready`, check the mapped port and confirm that the synthetic URL uses the explicit loopback address. A database permission error requires a dedicated service with database creation privileges.
- **API readiness failure:** inspect the emitted child process output and confirm Node.js 24, dependencies and seed SQL. Retry the whole suite if an unrelated process claimed the temporary API port.
- **Wrong HTTP status or media:** check the request, parser behavior and applicable handler. Compare the returned response with OpenAPI before modifying assertions.
- **Unexpected uncertain result:** use a fresh reference seed. Verify migration 004 and the stable codes on the two built-in exercise rows. An unregistered code yields uncertainty. See the [identity strategy](ARCHITECTURE.md#stable-exercise-identity).

The suites exercise a real provider, Express and disposable PostgreSQL over loopback. Production TLS, proxy behavior, external provider configuration, load and arbitrary network disconnections at commit time remain outside this verification.
