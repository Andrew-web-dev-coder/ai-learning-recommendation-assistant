# System architecture

The current database-backed MVP runs a Python and Lithuanian diagnostic workflow. The earlier browser-only JavaScript prototype is described in the [October practice archive](../ARCHITECTURE.md).

An optional [single-turn assistant](ASSISTANT.md) shares the protected API middleware. It sends only the submitted message to OpenAI. It has no access to the grading pipeline or attempt persistence.

## System context

```mermaid
flowchart LR
    Learner["Learner"] --> Browser["Browser demo"]
    Developer["Developer or integrator"] --> Client["Direct HTTP client"]
    Browser --> Platform
    Browser <-->|Sign-in| IDP[OIDC provider]
    Client --> Platform
    subgraph Platform["Local learning recommendation system"]
        API["Express REST API"] --> Service["Attempt, catalog and decision services"]
        Service --> Adapters["PostgreSQL adapters"]
        Adapters --> DB[("PostgreSQL")]
    end
    Operator["Local database operator"] -->|"Apply migrations and seed data"| DB
```

The browser and direct clients use the same HTTP contract. The local operator provisions the schema and seed catalog. There is one API process and one PostgreSQL database connection pool per process.

## Components and dependencies

```mermaid
flowchart LR
    Learner["Learner"] <-->|"Answer, recommendation and decision"| UI["React + TypeScript frontend"]
    UI -->|"JSON over HTTP"| API["Express REST API"]
    API --> Attempt["Diagnostic attempt service"]
    API --> Catalog["Catalog service"]
    API --> Decision["Decision service"]
    Attempt -->|"Stable exercise code and submitted text"| Classifier["Deterministic assessment"]
    Attempt --> AttemptPort["Attempt persistence interface"]
    Catalog --> CatalogPort["Catalog repository interface"]
    Decision --> DecisionPort["Decision repository interface"]
    AttemptAdapter["Attempt adapter"] -. implements .-> AttemptPort
    CatalogAdapter["Catalog adapter"] -. implements .-> CatalogPort
    DecisionAdapter["Decision adapter"] -. implements .-> DecisionPort
    AttemptAdapter --> DB[("PostgreSQL")]
    CatalogAdapter --> DB
    DecisionAdapter --> DB
```

| Component | Current responsibility |
| --- | --- |
| [React frontend](../../src/main.tsx) | Checks assessor session status, fetches courses and exercises, submits answers, displays outcomes, and sends decisions on the application origin. |
| [Express API](../../server/index.ts) | Validates request fields and the session learner, invokes the application services, and maps their results through the existing HTTP responses and centralized error mapper. It wires the production adapters to the services. |
| [Assessor access](../../server/access.ts) | Validates OIDC login and session ownership, enforces Origin checks and applies IP and assessor quotas. |
| [Deterministic assessment](../../server/assessment.ts) | Applies Unicode NFC normalization, lowercasing and whitespace normalization. The Python type-mismatch strategy uses exact normalized variants. The Lithuanian accusative-case strategy recognizes supported noun-form and case claims across clauses. Unmatched or conflicting claims yield uncertainty. |
| [Diagnostic attempt service](../../server/attempt-service.ts) | Validates database references, coordinates classification and writes, and decides when to commit or roll back. Receives an injectable persistence interface. |
| [PostgreSQL attempt adapter](../../server/attempt-postgres.ts) | Acquires a pooled connection, implements transaction operations and uses Drizzle builders to bind PostgreSQL reads and writes to that client. |
| [Catalog service](../../server/catalog-service.ts) | Distinguishes a missing course from an empty collection through a read-only repository. The Drizzle adapter applies active-exercise filtering, ordering and decimal-string conversion. |
| [Decision service](../../server/recommendations.ts) | Returns saved, already decided or missing based on the atomic update result and an owner-scoped lookup. The PostgreSQL adapter enforces ownership and pending state in the update. |
| Recommendation selection | For an incorrect answer, uses the error category from the highest-version answer rule for the exercise (highest rule ID breaks ties). Chooses the active recommendation rule with the lowest priority number, then lowest rule ID. The stored expected answer supplies the explanation. |
| [PostgreSQL](../../database/migrations/001_initial_schema.sql) | Stores the catalog, learners, answer rules, submitted answers, persisted recommendations and decisions. Correct attempts commit alone. Incorrect attempts and their recommendations commit together. |

Learners decide whether to follow a recommendation. An accepted or rejected decision is persisted on its recommendation row. This update does not change the rule set or track completion of the recommended topic.

## ORM and SQL boundaries

The [Drizzle schema](../../server/schema.ts) maps the existing PostgreSQL tables. The [attempt adapter](../../server/attempt-postgres.ts) uses Drizzle query builders for learner and exercise checks, assessment rule lookup, attempt creation, recommendation lookup and recommendation creation. The [catalog adapter](../../server/catalog-postgres.ts) uses Drizzle for course existence and the three catalog reads. Both use the existing pool and convert PostgreSQL BIGINT values to decimal strings at the adapter boundary.

Transaction control remains explicit on the same checked-out client so the attempt service retains its rollback and broken-client discard behavior. The [decision adapter](../../server/decision-postgres.ts) owns the parameterized UPDATE and existence query. Assessor access and infrastructure readiness continue to use parameterized SQL and a fixed connectivity probe, respectively. SQL migrations, seeds, grants and repair scripts remain the database authority. See the [migration baseline](../../database/README.md) for owner-only initialization and adoption.

## Sequence diagrams

Both write sequences begin after session, Origin and quota checks and JSON parsing. A valid legacy learner ID that differs from the session learner returns 403 before a transaction starts. Parser or path-decoding failures can terminate before route logic with the [framework error responses](API_DESIGN.md#error-taxonomy).

### Diagnostic answer and recommendation

```mermaid
sequenceDiagram
    actor Client
    participant API as Express API
    participant Service as Diagnostic attempt service
    participant DB as PostgreSQL adapter
    participant Assessment as Deterministic classifier
    Client->>API: POST /api/attempts
    API->>API: Validate input and session learner
    API->>Service: Submit diagnostic attempt
    Service->>DB: Acquire pooled connection
    alt Connection acquisition fails
        Service-->>API: Connection failure
    else Connection acquired
        Service->>DB: BEGIN and read learner, exercise and latest answer rule
        opt References and rule exist
            Service->>Assessment: Assess stable exercise code and answer
            Assessment-->>Service: Correct, incorrect or uncertain
        end
        alt Correct
            Service->>DB: Insert attempt with null category and COMMIT
        else Incorrect with an approved category and active recommendation
            Service->>DB: Insert attempt, select rule, insert pending recommendation and COMMIT
        else Missing reference, configuration, uncertain answer or processing failure
            Service->>DB: ROLLBACK
        end
        Service->>DB: Release client, discarding it if rollback failed
        Service-->>API: Committed result, rejection or processing failure
    end
    API-->>Client: Existing JSON response and status
```

Correct and incorrect outputs are returned after COMMIT. A recognized misconception is categorized using the chosen answer rule. The recommendation join selects the topic for the lowest priority number, then lowest recommendation rule ID. A missing rule after the attempt insert rolls back that insert. A processing exception attempts rollback and releases the client. PostgreSQL sequence values may still advance after rollback, so gaps in returned IDs do not imply missing committed attempts.

### Recommendation decision

```mermaid
sequenceDiagram
    actor Client
    participant API as Express API
    participant Service as Decision service
    participant DB as PostgreSQL adapter
    Client->>API: PATCH /api/recommendations/{recommendationId}/decision
    alt Invalid ID or decision
        API-->>Client: 400 Invalid recommendation ID or decision
    else Valid ID and accepted or rejected
        API->>Service: Save decision for the session learner
        Service->>DB: UPDATE matching pending owned row and RETURNING decision
        alt Row updated
            DB-->>Service: Recommendation ID, attempt ID and saved decision
            Service-->>API: Saved
            API-->>Client: 200 Decision saved
        else Zero rows updated
            Service->>DB: SELECT owned recommendation by ID
            alt Row missing
                Service-->>API: Missing
                API-->>Client: 404 Recommendation not found
            else Row exists
                Service-->>API: Already decided
                API-->>Client: 409 Recommendation has already been decided
            end
        end
        Note over Service,DB: If either query throws, return 500 Failed to save learner decision.
        Note over Service,DB: UPDATE is a single atomic statement. There is no explicit transaction around the follow-up SELECT.
    end
```

The pending condition is part of the SQL UPDATE. Under competing accept and reject requests, one transition takes effect. A subsequent request by the owner gets 409. A request by another assessor receives 404. An existing decision cannot be overwritten through this route.

## Stable exercise identity

The API still identifies exercise rows with their numeric primary keys and preserves its existing JSON representations. The attempt adapter looks up the active exercise by that key. The classifier selects a strategy using the unique internal `exercise_code`. Built-in codes are `python-type-mismatch` and `lithuanian-accusative-case`. An active exercise with a configured answer rule and an absent or unregistered code yields uncertainty.

[Migration 004](../../database/migrations/004_stable_exercise_identity.sql) verifies each built-in diagnostic using its course, topic and exercise type, together with the original prompt or the version-1 explanation and course-scoped error category. The rule evidence allows a prompt edited before migration to retain its identity. The backfill recognizes known WIN1251 and WIN1252 text variants and preserves primary keys, foreign keys, learner history and sequences. Missing or competing evidence in an existing diagnostic scope causes a rollback. A separate guard detects changes to the earlier classifier behavior on previously active, rule-bearing exercise IDs 1 and 2. See the [database guide](../../database/README.md) for reconciliation.

The [reference seed](../../database/seeds/001_reference_data.sql) inserts missing exercises by code and resolves answer-rule seeds through that code. Repeating the seed preserves existing exercise rows and their IDs. Apply the migration before running the new backend or seed. The optional demo-attempt seed still creates sample history when explicitly run.

## SOLID evidence

| Principle | Source and implementation | Executable verification |
| --- | --- | --- |
| SRP | [HTTP entry point](../../server/index.ts) owns HTTP parsing, validation and response mapping. [Catalog service](../../server/catalog-service.ts) and [decision service](../../server/recommendations.ts) own application outcomes. [Catalog](../../server/catalog-postgres.ts) and [decision](../../server/decision-postgres.ts) adapters own query predicates, ordering and mapping. | `npm test -- server/` exercises service branches without Express. `npm run test:contract` checks that the same outcomes map to the published HTTP contract. |
| OCP | The [classifier registry](../../server/assessment.ts) associates a stable code with a strategy. A new diagnostic adds a strategy and registration with its matching catalog data. Dispatch, attempt orchestration and HTTP handling have no exercise-specific branches. | [Classifier unit tests](../../server/assessment.test.ts) exercise both registered strategies and the unknown-code fallback. The [migration suite](../../tests/migration.check.mjs) exercises both strategies with shifted IDs and confirms reseeding preserves their identity. |
| LSP | The application services run against typed fakes and the PostgreSQL adapters. Observable contracts include missing versus empty catalog results, decision ownership and conflict outcomes, and attempt commit versus rollback. | [Unit tests](../../server/attempt-service.test.ts) verify outcomes and transaction ordering. [Direct adapter](../../tests/migration.check.mjs) and [HTTP persistence](../../tests/api.contract.mjs) cases verify outcomes with real adapters, including rollback, foreign ownership and competing updates. |
| ISP | [Catalog reads](../../server/catalog-service.ts), [atomic decision and ownership operations](../../server/recommendations.ts), and [attempt transactions](../../server/attempt-service.ts) have separate consumer-owned shapes. A catalog dependency needs no write methods. A decision dependency needs no attempt transaction lifecycle. | [Catalog](../../server/catalog-service.test.ts) and [decision](../../server/recommendations.test.ts) tests furnish only their own operations. The backend build type-checks each adapter assignment. |
| DIP | Services define and consume repository contracts. [Adapters](../../server/attempt-postgres.ts) import the service types. [Express](../../server/index.ts) selects the concrete production adapters. | Service tests invoke real application code with fakes and without mocking the database module. The direct PostgreSQL run invokes the same service entry points with production adapters. |

## Future LLM integration

A future LLM service could use structured learning context to draft explanations or suggest catalog topics. That design would need output validation and continued learner control. Today the classifier uses approved text variants, and recommendation selection and explanation come from database rules. The REST API makes no LLM calls.

See the [API integration guide](README.md) for local setup and the [security notes](SECURITY.md) for trust boundaries.

### Recommendation explanation encoding

The reference SQL seed stores the explanation in `exercise_answer_rules.expected_answer`. The attempt service reads the selected rule through the Drizzle adapter, copies its text to `recommendations.explanation`, and returns the same text through Express JSON. The result card renders that response as text. Seeds declare their UTF-8 client encoding for direct imports. Existing affected records can be corrected in place by matching the full known corrupted text in both columns. [Import and repair procedure](README.md#diagnose-and-repair-lithuanian-recommendation-text)
