# Stage 3 back-end assessment audit

**Baseline** [main at 4804cde9332f49d18bd4c9de826fc07237cc2806](https://github.com/Andrew-web-dev-coder/ai-learning-recommendation-assistant/commit/4804cde9332f49d18bd4c9de826fc07237cc2806) · 4 December 2026 · [AND-11 / BE-01](https://linear.app/andrei-yeudakimau/issue/AND-11/be-01-audit-backend-implementation-against-assessment-criteria)

The seven criteria below come from AND-11 and the audit brief. The linked diploma knowledge base redirected an anonymous request to GitHub sign-in, so its live wording and the precise coverage convention could not be independently checked. The statuses are engineering findings. The November MVP summary and current API documents describe the backend. The October prototype appendix and practice architecture describe an earlier browser-only system. [Repository guidance](../AGENTS.md) · [README](../README.md) · [API documentation](api/README.md) · [Diploma knowledge base](https://fictional-parakeet-5v5zgoe.pages.github.io/04-technical-requirements/)

## Backend layering and stable exercise identity follow-up

[AND-17 / BE-05](https://linear.app/andrei-yeudakimau/issue/AND-17/be-05-complete-backend-layering-and-solid-boundaries) builds on PR #31's attempt service and [main at 8378060 after PR #33](https://github.com/Andrew-web-dev-coder/ai-learning-recommendation-assistant/commit/83780602545eb5a32c3b85a977e4222c001ad02b).

| Criterion | Current evidence |
| --- | --- |
| Layering | Express handles HTTP, centralized errors and access. Catalog, attempt and decision services own application outcomes behind their respective persistence interfaces. PostgreSQL adapters implement the queries and atomic pending-only decision update. [Architecture and sequence diagrams](api/ARCHITECTURE.md) |
| SOLID | The evidence matrix identifies responsibility boundaries, registry-based classification, observable adapter behavior, interface segregation and injected dependencies. [SOLID matrix](api/ARCHITECTURE.md#solid-evidence) |
| Existing data and reseeding | Migration 004 preserves the numeric IDs, history and sequence positions of legacy fixtures. The suite verifies the three original adoption prefixes, a recorded 003 upgrade, fresh initialization, repeated seeding and rollback on duplicate, conflicting and unmappable legacy identities. A prompt edited before migration is verified through its version-1 rule and keeps its original ID, prior decision history and exercise sequence position. The production adapters classify both migrated diagnostics on IDs outside the original seed positions. [Migration and adapter checks](../tests/migration.check.mjs) |
| API and persistence | The OpenAPI specification validates as published. Live contracts cover the existing response bodies, transactional rollback, concurrent decisions, BIGINT, OIDC, authorization, quotas and sanitized request events. [API testing guide](api/TESTING.md) |

Local verification used Node 24 and disposable PostgreSQL 17.12. The complete unit suite passed 145 tests. The scoped run passed 64 tests with 96/96 covered lines, meeting the 70% per-file threshold. The classifier covered 53/53 lines, the attempt service 33/33, the catalog service 6/6 and the decision service 4/4. The HTTP contract command passed 41 cases, including twelve migration cases and two startup regressions. ESLint, configured formatting, build, OpenAPI validation, and WIN1251/WIN1252 seed imports passed. See the [reproduction commands](api/TESTING.md) and the pull request checks for browser and container results.

Legacy diagnostics with neither verifiable prompt nor rule evidence require operator reconciliation before migration can commit. Duplicate candidates or a changed legacy classifier mapping also halt migration. The test data represents initialized application schemas and supported legacy encodings. A live data inventory, production migration rehearsal and production ingress verification remain outside this assessment.

## Centralized error mapping and request events follow-up

[AND-15 / BE-06](https://linear.app/andrei-yeudakimau/issue/AND-15/be-06-centralize-backend-error-mapping-and-structured-events) starts from [main at 5cf07c6 after PR #32](https://github.com/Andrew-web-dev-coder/ai-learning-recommendation-assistant/commit/5cf07c6b5d3b9c7fc3178d9316c4995b8961aaf0). The audit entries below this follow-up describe earlier revisions.

| Acceptance criterion | Implementation and evidence |
| --- | --- |
| Stable status and body | The [HTTP mapper](../server/http-errors.ts) owns JSON errors and the Express fallback. It preserves parser and router faults, explicit endpoint failures, and the 422 uncertainty payload. The [OpenAPI document](api/openapi.json) was validated without contract edits. |
| Structured events and correlation | The [request observer](../server/request-events.ts) emits one allowlisted event on close with severity, event name, server-generated request ID, route template, status and elapsed time. The same ID appears in the response header. The [live assertions](../tests/api.contract.mjs) cover 200, 400, 401 and 500 events, plus per-request ID uniqueness and safe route values. |
| Sensitive data exclusion | The observer serializes six specific fields. The live test supplies private request data and forces a PostgreSQL exception carrying an answer in its diagnostic detail. It checks both output streams. Rate-limit diagnostics and idle database errors use fixed service event names. |
| Access and persistence | The live suites exercise sign-in, authorization, origin checks, both quotas, PostgreSQL rollback, concurrent decisions and the Drizzle BIGINT round-trip. The coverage scope and 70% per-file business-line gate are unchanged. |

Local checks ran with Node 24 and disposable PostgreSQL 17.12. The unit suite passed 137 tests. The scoped coverage run passed 56 tests with 90/90 lines covered. The HTTP contract command passed 35 cases, including startup and migration checks. See the [API testing guide](api/TESTING.md) for reproduction. Managed log collection and production ingress verification remain separate work under AND-22 and the authorized release process.

## Drizzle ORM and migration baseline follow-up

Baseline is post-merge [main at af43a2f](https://github.com/Andrew-web-dev-coder/ai-learning-recommendation-assistant/commit/af43a2f0fb3aba4d6ba5005c80c04b21556a7db1). Implementation and acceptance are tracked in [AND-14](https://linear.app/andrei-yeudakimau/issue/AND-14/be-04-adopt-drizzle-orm-and-establish-the-postgresql-migration).

| Rubric criterion | Status and current evidence |
| --- | --- |
| Database and ORM | PostgreSQL integration verified locally. Genuine ORM reads and writes serve attempts and their recommendations, and ORM reads serve the three catalog routes. The assessment evidence is scoped to these paths. Decision writes, assessor identity lookups and readiness still use parameterized raw SQL. |
| Layering and SOLID | Improved. Catalog queries sit in a persistence adapter and attempt workflows use the existing injected interface. Remaining decision/access boundaries and stable exercise identifiers are tracked separately. |
| Reproducible state management | The [versioned migration runner](../database/README.md) bootstraps a blank database or adopts a structurally matching legacy prefix. Production use and existing live data still need an authorized rehearsal and evidence. |
| Business unit coverage | ORM schema, SQL runner and database adapters are infrastructure. The existing classifier, attempt service and decision outcomes remain under the same 70% per-file business-line gate. Live integration tests cover the persistence invariants. |
| External production | Still blocked by separate owner release authorization and live acceptance evidence. Local and CI validation use disposable PostgreSQL and synthetic fixtures. |

Local verification with disposable PostgreSQL 17.12 covered fresh schema and the SQL integrity/recommendation suites, legacy adoption at 001/002/003, rejection of drift and checksum mismatch, and 26 live/API contract tests including a BIGINT round-trip above JavaScript's safe integer limit. The contract command passed 34 cases including six migration cases and two startup regressions. Vitest passed 137 cases and the scoped coverage run passed 56 cases with 90/90 business lines covered.

## December 8 diagnostic attempt service follow-up

This update compares the diagnostic attempt extraction with [audited main at a6d1a24](https://github.com/Andrew-web-dev-coder/ai-learning-recommendation-assistant/commit/a6d1a245f3cc2e24c2b90689f525012eff7aba72). The original December 4 evidence is retained below.

| Current requirement | Status and evidence |
| --- | --- |
| Modern framework | Verified locally. The Node 24 TypeScript build and live Express contracts passed. |
| Database and ORM | Partial. The [attempt adapter](../server/attempt-postgres.ts) isolates parameterized PostgreSQL access. The live contract and SQL tests passed. ORM adoption remains open. |
| Layering and SOLID | Attempt workflow complete. The [service](../server/attempt-service.ts) owns the workflow and transaction outcome behind an injectable interface. Express still maps HTTP outcomes and owns the existing security middleware. Catalog access and decision persistence still use the concrete pool. |
| API documentation | Verified locally. The existing [OpenAPI document](api/openapi.json) was exercised by the 25 passing contract tests. |
| Centralized errors | Partial. Existing error response behavior is covered by the contracts. Shared mapping across the remaining routes is still open. |
| Structured logging | Partial. Existing sanitized event names are preserved. Consistent request correlation and deployed log evidence remain open. |
| External deployment | Blocked pending authorized release and independent HTTPS verification. The results here are local. |
| Business logic unit coverage | The defined scope passed the per-file ≥70% line threshold. The [unit coverage gate](../vitest.business.config.ts) measured 90/90 lines across the classifier, attempt service and decision outcome module. |

### Coverage before and after

| Unit line coverage scope | Audited main | After extraction |
| --- | ---: | ---: |
| Classifier | 54/54 (100%) | 54/54 (100%) |
| Attempt orchestration | 0/143 for the entire Express module containing the old handler | 32/32 (100%) for the extracted service |
| Decision outcome module | 0/4 (0%) | 4/4 (100%) |
| Workflow-bearing files | 54/201 (26.87%) including the entire Express module | 90/90 (100%) over the three scoped modules |
| All backend source | 85/349 (24.35%) | 121/369 (32.79%) |

The workflow denominator changed because the attempt logic now resides in its own module. The baseline uses the audited main V8 report and the after figures use the same Vitest/V8 version, 5.0.3. See the [reproduction commands and coverage boundaries](api/TESTING.md#reproduce-business-logic-coverage). For the broad comparison, run `npm test -- server/ --coverage --coverage.include='server/**/*.ts' --coverage.exclude='**/*.test.ts' --coverage.reporter=json-summary`. At the baseline, install the matching V8 provider separately as described in the original audit below.

On Node 24 and PostgreSQL 17.12, the TypeScript build and strict type-check of the new tests and coverage config passed, along with ESLint and formatting. Vitest passed 137 tests, including 56 in the coverage run. The 25 live HTTP contract cases and both substantive PostgreSQL SQL suites passed. The added live fixture verifies rule selection with a newer assessment rule, an inactive better-priority recommendation, and two active recommendations tied on priority. Existing contracts exercise rollback, concurrent decisions and assessor authorization. A connection loss during COMMIT can still leave the client unsure whether a write landed. The POST has no idempotency key, so retry handling remains open.

## Original December 4 assessment evidence matrix

| Requirement | Implementation location and evidence | Verification method | Status |
| --- | --- | --- | --- |
| 1. Modern backend framework | Express 5 and TypeScript on Node 24. [Manifest](../package.json) · [Express entry point](../server/index.ts#L2) · [CI runtime](../.github/workflows/ci.yml) | Inspect dependencies and boot the actual Express entry point through the HTTP contract harness. | **Implemented** |
| 2. Database and ORM integration | PostgreSQL, a shared `pg.Pool`, parameterized SQL, transactions, constraints and indexes. No ORM dependency, model mapping or ORM-backed runtime path. [Pool](../server/db.ts) · [Attempt transaction](../server/index.ts#L251) · [Schema](../database/migrations/001_initial_schema.sql) · [Indexes](../database/migrations/002_indexes.sql) | Inspect manifest, data access, schema and migration sequence. Run SQL and HTTP persistence checks below. | **Partial** — PostgreSQL implemented, ORM missing |
| 3. Layered architecture and SOLID principles | Pure classifier and pool configuration are separate. The entry point couples transport, validation, rule selection, SQL, transactions and serialization. [Classifier](../server/assessment.ts) · [Attempt handler](../server/index.ts#L216) · [Decision handler](../server/index.ts#L524) | Trace dependencies and write paths. Inspect whether business workflows can be exercised independently of Express and PostgreSQL. | **Partial** — extraction exists, service and persistence boundaries are missing |
| 4. API documentation | OpenAPI 3.0.3 covers all six operations. The textual guide covers onboarding, request/response examples and errors. [OpenAPI](api/openapi.json) · [Integration guide](api/README.md) · [Testing guide](api/TESTING.md) | Validate the spec and compare live responses and published examples with its schemas. | **Implemented** |
| 5. Centralized error handling and structured logging | Route-local catches return JSON for handled failures and print raw errors with console methods. Parser/router failures use Express defaults. [Middleware](../server/index.ts#L14) · [Attempt catch](../server/index.ts#L505) · [Decision catch and startup](../server/index.ts#L587) | Inspect middleware and logging call sites. Run contract cases for parser errors and a rolled-back SQL failure. | **Partial** — basic handling and logging exist, centralized mapping and structured backend logs are missing |
| 6. Production deployment accessible to external users | Local startup, frontend build/preview, and CI verification exist. No tracked backend release workflow, production start script or public backend URL was identified. [README](../README.md) · [Scripts](../package.json) · [CI](../.github/workflows/ci.yml) · [Hosting notes](frontend/ARCHITECTURE.md) | Inspect tracked configuration, docs and GitHub deployment metadata. See deployment evidence below. | **Missing from available evidence** — external runtime unverified |
| 7. Business logic unit tests with ≥70% coverage | Vitest exercises the pure classifier. Attempt orchestration, rule selection and decision state transitions still live in HTTP handlers and are exercised through the integration suite. [Unit tests](../server/assessment.test.ts) · [HTTP suite](../tests/api.contract.mjs) | Measure classifier-only and all-server unit coverage separately. Keep integration results separate from the unit threshold. | **Partial** — see measured scope and threshold below |

## Architecture and data boundaries

React/Vite uses a typed RTK Query client. Express registers the six routes in one module, uses JSON parsing and a fixed development CORS origin, invokes the pure deterministic classifier, and uses the PostgreSQL pool directly. The lockfile resolved Express 5.3.0, pg 8.23.1 and TypeScript 6.0.3. Node runs the TypeScript entry point with `tsx` in the development script and contract fixture. The frontend build type-checks its configured projects and bundles browser assets. The Node TypeScript config includes only `vite.config.ts`, leaving no dedicated backend type-check or release artifact in the current pipeline. [Frontend client](../src/features/learning/api.ts) · [Entry point](../server/index.ts) · [Pool](../server/db.ts) · [Scripts](../package.json) · [Node TypeScript config](../tsconfig.node.json) · [Contract fixture](../tests/contract-environment.mjs)

The classifier is independent of HTTP and storage, which helps unit testing and should be preserved. In the attempt route, rule lookup, classification, branching, write ordering and response mapping share one handler. The route depends directly on a concrete pool and classifier import. That limits single-responsibility separation and dependency inversion for workflow tests. There are no meaningful inheritance or interface hierarchies to judge for Liskov substitution or interface segregation. Start with small service and persistence boundaries around the existing workflow and test doubles at those boundaries. [Classifier](../server/assessment.ts) · [Attempt workflow](../server/index.ts#L216)

| Endpoint | Current validation and behavior |
| --- | --- |
| [GET /api/health](../server/index.ts#L51) | Verifies DB connectivity and returns the database name. Handled DB failure returns 500. |
| [GET /api/courses](../server/index.ts#L77) | Returns catalog entries ordered by title. The query has no active-course filter or pagination. |
| [GET /api/courses/{courseId}/topics](../server/index.ts#L107) | Checks positive decimal PostgreSQL BIGINT path ID and course existence. Returns ordered topics, or 400/404. |
| [GET /api/courses/{courseId}/exercises](../server/index.ts#L158) | Performs the same ID and course checks and filters active exercises. |
| [POST /api/attempts](../server/index.ts#L216) | Requires positive safe-integer body IDs and a nonblank string of at most 5,000 JavaScript code units. Validates learner and active exercise, selects the latest rule, classifies the answer and returns 201, or 400/404/422/500. Uncertainty returns a distinct 422 and no writes. |
| [PATCH /api/recommendations/{recommendationId}/decision](../server/index.ts#L524) | Validates BIGINT path ID and an accepted/rejected decision. The conditional update applies only to a pending row. Returns 200, 400, 404, 409 or 500. |

Responses use decimal strings for PostgreSQL BIGINT identifiers while POST expects safe JSON numbers. Preserve both wire conventions during ORM adoption or version a deliberate change. Server responses use JSON for handled failures, with HTML from default Express parser/router failures. Existing client recovery and OpenAPI examples need coordinated updates if those payloads change. [OpenAPI](api/openapi.json) · [Error taxonomy](api/API_DESIGN.md#error-taxonomy) · [Frontend API errors](../src/features/learning/apiErrors.ts)

## PostgreSQL and migrations

- The transactional schema defines 11 tables for learners, catalog, exercises, versioned rules, attempts and recommendations. Foreign keys and CHECK/UNIQUE constraints enforce parts of the domain, including the attempt-to-exercise rule pair and valid decision states. The index script supports key joins. Runtime values are bound with SQL placeholders. [Schema](../database/migrations/001_initial_schema.sql) · [Indexes](../database/migrations/002_indexes.sql) · [ER diagram](../database/docs/ER_DIAGRAM.md) · [Data dictionary](../database/docs/DATA_DICTIONARY.md)
- Apply the schema, indexes and reference seed in that order. The optional demo seed and targeted Lithuanian repair have separate purposes. CI and the fixture already provide a reproducible SQL bootstrap. There is no tracked migration runner or applied-version ledger. `002_indexes_views_functions.sql` shares a number with the real index script and is empty. `database/README.md` and `001_integrity_tests.sql` are also empty. Preserve existing rows and establish an adoption baseline before changing migration tooling. [Onboarding](api/README.md#getting-started) · [Fixture](../tests/contract-environment.mjs) · [Migrations](../database/migrations/) · [Repair](../database/repairs/bug-02-lithuanian-explanation.sql) · [SQL tests](../database/tests/)
- Correct assessments commit an attempt alone. Recognized incorrect answers atomically save an attempt and recommendation using the lowest active rule priority, followed by rule ID as tie-breaker. Missing configuration and exceptions roll back. Decisions are protected from concurrent overwrites by the pending-state predicate. POST has no idempotency key, so retry after an ambiguous response can create another attempt. The schema also does not enforce that a rule's error category and recommended topic belong to the same course. [Attempt workflow](../server/index.ts#L251) · [Decision update](../server/index.ts#L546) · [Schema](../database/migrations/001_initial_schema.sql#L85) · [Retry design](api/API_DESIGN.md)

## Verification results

Local Linux, Node 24.22.3 and npm 11.19.1. Commands ran from the baseline checkout unless indicated.

| Command | Observed result |
| --- | --- |
| `npm ci --cache /workspace/work/npm-cache --no-audit --no-fund` | Passed. 297 packages installed. npm flagged the esbuild install script for review. |
| `npm test` | Passed. 104 tests across six files, including backend classifier tests. |
| `npm run lint` | Passed. |
| `npm run build` | Passed. TypeScript project checks and Vite frontend build. |
| `npm exec --yes --package=@apidevtools/swagger-cli@4.0.4 -- swagger-cli validate docs/api/openapi.json` | Passed. The CLI reported its package deprecation. |
| `npm run test:contract` with `CONTRACT_DB_URL` set to the disposable loopback PostgreSQL instance | Passed. Node reported 22 passes, zero failures or skips including nested cases. Covered all six routes, persistence, rollback, concurrent decisions, parser failures and Lithuanian text repair. Express ran locally with `NODE_ENV=production`. |
| `psql -X -v ON_ERROR_STOP=1` for the six SQL files listed below | Passed on PostgreSQL 17.12. Fresh schema, indexes and both seeds applied. The integrity script passed its catalog, attempt, recommendation and foreign-key assertions. The recommendation script passed the Python and Lithuanian mappings. |
| Targeted Vitest coverage command below | Passed. 33 backend unit cases in one file. |

For SQL verification, use a separate empty UTF-8 test database on the disposable PostgreSQL 17 instance and run the files in order. The audit streamed each file to `psql` inside the container with `docker exec -i`. The two empty SQL placeholders contain no assertions or migration operations.

```sh
for file in \
  database/migrations/001_initial_schema.sql \
  database/migrations/002_indexes.sql \
  database/seeds/001_reference_data.sql \
  database/seeds/002_demo_attempts.sql \
  database/tests/001_database_integrity.sql \
  database/tests/002_recommendation_tests.sql
do
  psql -X -v ON_ERROR_STOP=1 -f "$file" || exit 1
done
```

The measured coverage run used the locked repo install and a matching Vitest V8 provider installed in a separate scratch directory. From a clean checkout after `npm ci`:

```sh
audit_tools=$(mktemp -d)
npm install --prefix "$audit_tools" --no-audit --no-fund @vitest/coverage-v8@5.0.3
ln -s "$audit_tools/node_modules/@vitest/coverage-v8" node_modules/@vitest/coverage-v8
npm test -- server/assessment.test.ts --coverage \
  --coverage.include='server/**/*.ts' --coverage.exclude='**/*.test.ts' \
  --coverage.reporter=json-summary --coverage.reportsDirectory="$audit_tools/report"
```

| Unit coverage scope | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| `server/assessment.ts` | 100% (61/61) | 100% (48/48) | 100% (11/11) | 100% (54/54) |
| All backend source, including `index.ts` and `db.ts` | 32.27% (61/189) | 44.03% (48/109) | 52.38% (11/21) | 29.67% (54/182) |

The classifier exceeds 70% on each measured metric. Both other backend files had zero executed lines in the unit run. The all-source denominator includes infrastructure and illustrates the gap, while the classifier-only denominator omits workflow decisions in `index.ts`. There is no defensible ≥70% unit-coverage claim for the full backend business logic as organized today. The live suite exercises several of those decisions and reports test outcomes separately. No CI coverage gate is configured. Browser E2E and deployed runtime tests were outside this verification run. [Unit suite](../server/assessment.test.ts) · [Contract suite](../tests/api.contract.mjs) · [CI](../.github/workflows/ci.yml)

## Production deployment and security

The GitHub repository metadata returned a null homepage and Pages disabled. The deployments endpoint returned an empty list and the environments endpoint reported zero entries. The baseline documents local defaults and a possible same-origin proxy configuration. No production URL was available for an external health request, so current reachability, deployed revision, TLS, migrations and runtime logging remain unverified. Local testing used synthetic data. [Repository metadata](https://api.github.com/repos/Andrew-web-dev-coder/ai-learning-recommendation-assistant) · [Deployments](https://api.github.com/repos/Andrew-web-dev-coder/ai-learning-recommendation-assistant/deployments) · [Environments](https://api.github.com/repos/Andrew-web-dev-coder/ai-learning-recommendation-assistant/environments) · [Frontend hosting](frontend/ARCHITECTURE.md#hosting-and-lazy-loading)

| Priority | Risk or debt | Evidence |
| --- | --- | --- |
| P0, before external access | The API accepts caller-selected learners and updates recommendations without identity or ownership. Object existence checks and the fixed CORS policy do not enforce authorization. Select an assessor access model and keep demo data synthetic. | [Security design](api/SECURITY.md) · [Learner lookup](../server/index.ts#L258) · [Decision update](../server/index.ts#L546) |
| P0, before external access | No application rate limit, explicit operational pool policy or production health response that omits database identity. Retained free-text answers may contain sensitive data. Use least privilege, managed credentials, private DB connectivity, explicit timeouts and a retention policy before using real learner data. | [Middleware and health](../server/index.ts#L14) · [Pool config](../server/db.ts) · [Attempt schema](../database/migrations/001_initial_schema.sql#L71) · [Security design](api/SECURITY.md) |
| P1 | Raw exception output can carry database diagnostics. No stable event fields, request correlation or explicit redaction are wired into the backend. | [Attempt catch](../server/index.ts#L505) · [Decision catch](../server/index.ts#L587) |
| P1 | Classification dispatch uses seed-specific numeric IDs 1 and 2. Database rule versions provide explanation and category data, but do not change classifier patterns. Adding an active exercise or changing seed ordering alone does not extend classifier support. | [Classifier dispatch](../server/assessment.ts#L122) · [Rule lookup and classifier call](../server/index.ts#L301) · [Reference seed](../database/seeds/001_reference_data.sql) |
| P2 | Unbounded catalog reads, no POST deduplication, and no DB constraint for same-course recommendation mappings. Evaluate these when broadening the catalog or permitting real learner traffic. | [Catalog query](../server/index.ts#L77) · [Attempt INSERT](../server/index.ts#L374) · [Recommendation rules](../database/migrations/001_initial_schema.sql#L85) |

## Remediation plan and proposed Linear issues

Estimates are one-engineer working days and exclude approval and hosting lead time. Ticket IDs below are proposed labels. Reuse AND-11 as the audit parent and the current HTTP/SQL checks as regression evidence. A targeted Linear search surfaced AND-11 for the backend gaps reviewed here. Check overlapping work before filing.

| Priority and proposed issue | Acceptance criteria | Effort and dependencies |
| --- | --- | --- |
| P0 · BE-02 — Establish a safe assessor access model | Document who may use the external demo. Use synthetic data, enforce authorized boundaries for learner operations, check allowlisted origins or same-origin routing, bound abusive traffic and avoid publishing database metadata. Add negative access tests. | 2–4 days. Requires project-owner decision on assessor access and data handling. Blocks public release. |
| P0 · BE-03 — Deploy the backend and capture externally reproducible evidence | Add a repeatable backend start/type-check path and release configuration. Document HTTPS, DB and secret configuration, migration execution, rollback and health checks. Record URL, revision and a dated external health/catalog check. | 2–4 days. Cloud owner must approve target and budget. Depends on BE-02 and a reproducible migration baseline. Hosting preparation can run in parallel. |
| P1 · BE-04 — Extract assessment and decision services | Move workflow rules into services with injected persistence boundaries. Keep transaction ordering, status codes, BIGINT wire types, UTF-8 output and concurrent decision behavior. Existing contracts must pass. | 2–4 days. Coordinate with BE-05 on interfaces. |
| P1 · BE-05 — Adopt ORM and version migrations | Select one PostgreSQL ORM, map the current schema, baseline existing databases, and use it in a real persistence path. Verify clean bootstrap and representative upgrade with existing rows. Preserve UTF-8 repair and transactional semantics. | 3–5 days. Depends on BE-04 boundary agreement. Blocks final production migration evidence for the ORM release. |
| P1 · BE-06 — Centralize HTTP errors and backend logs | Add one error middleware and a structured logging path with stable fields, correlation IDs and redaction. Verify parser, validation and unexpected-failure responses. Update OpenAPI and client recovery where contracts change. | 1–3 days. Coordinate with BE-04 and BE-03. |
| P1 · BE-07 — Gate business logic coverage in CI | Confirm the assessment metric and enumerate owned business modules. Unit-test classification, uncertainty, missing rules, choice ordering, rollback decisions and state transitions with test doubles where appropriate. Publish a ≥70% business logic coverage gate and retain live HTTP checks. | 2–4 days. Depends on BE-04 for meaningful workflow unit isolation. |
| P2 · BE-08 — Stabilize exercise identity and retry semantics | Use stable exercise identifiers for classifier dispatch and test re-seeding. Define POST replay behavior and same-course invariants with migration/contract checks. | 2–4 days. Depends on BE-04/05. Coordinate with AI assistant design. |

The P0/P1 work totals roughly **12–24 engineer-days** before parallelization and approvals. Prioritize a safe access decision and release planning while extracting workflow boundaries. Then baseline migrations, expand business unit coverage, and collect independent runtime evidence once the release is available.

## Back-end, Cloud and AI assistant dependencies

- **Cloud** supplies an approved runtime, private PostgreSQL connectivity, managed secrets, HTTPS, log collection, resource ownership and external reachability. Back-end supplies the runnable artifact, migration ordering, readiness contract and smoke checks. GitHub Actions currently provides disposable verification infrastructure. A successful local contract run does not establish a deployed service. [CI](../.github/workflows/ci.yml) · [Fixture](../tests/contract-environment.mjs)
- **AI assistant** currently has deterministic classification and recommendation with uncertainty and human accept/reject. No external model or tool integration is wired in. A future assistant can depend on catalog and workflow interfaces after BE-04, with stable exercise identifiers from BE-08. If an external model is required by that assessment, confirm its separate rubric and design data minimization, server-side secrets, output validation, timeouts, cost bounds and evaluation before integration. Keep the existing deterministic uncertainty behavior as a baseline for comparison. [Classifier](../server/assessment.ts) · [Decision handler](../server/index.ts#L524) · [Security design](api/SECURITY.md)
- **Shared evidence** can reuse the same deployed revision, synthetic fixtures, contract smoke checks and correlated logs. Cloud evidence needs the host and operational controls. AI evidence needs assistant behavior and evaluation. Back-end evidence still needs the ORM, layering and business logic unit coverage findings addressed independently. [API testing guide](api/TESTING.md) · [API assessment traceability](api/RUBRIC_TRACEABILITY.md)
