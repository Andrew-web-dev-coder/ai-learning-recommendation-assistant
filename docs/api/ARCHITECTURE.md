# System architecture

The current database-backed MVP runs a Python and Lithuanian diagnostic workflow. The earlier browser-only JavaScript prototype is described in the [October practice archive](../ARCHITECTURE.md).

## System context

```mermaid
flowchart LR
    Learner["Learner"] --> Browser["Browser demo"]
    Developer["Developer or integrator"] --> Client["Direct HTTP client"]
    Browser --> Platform
    Browser <-->|Sign-in| IDP[OIDC provider]
    Client --> Platform
    subgraph Platform["Local learning recommendation system"]
        API["Express REST API"] --> Service["Diagnostic attempt service"]
        Service --> DB[("PostgreSQL")]
    end
    Operator["Local database operator"] -->|"Apply migrations and seed data"| DB
```

The browser and direct clients use the same HTTP contract. The local operator provisions the schema and seed catalog. There is one API process and one PostgreSQL database connection pool per process.

## Components and dependencies

```mermaid
flowchart LR
    Learner["Learner"] <-->|"Answer, recommendation and decision"| UI["React + TypeScript frontend"]
    UI -->|"JSON over HTTP"| API["Express REST API"]
    API -->|"Validated diagnostic attempt"| Service["Diagnostic attempt service"]
    Service -->|"Exercise ID and submitted text"| Classifier["Deterministic assessment"]
    Service -->|"Transaction and persistence interface"| Adapter["PostgreSQL attempt adapter"]
    Adapter -->|"Parameterized SQL"| DB[("PostgreSQL")]
    API -->|"Catalog and decision paths"| DB
```

| Component | Current responsibility |
| --- | --- |
| [React frontend](../../src/main.tsx) | Checks assessor session status, fetches courses and exercises, submits answers, displays outcomes, and sends decisions on the application origin. |
| [Express API](../../server/index.ts) | Validates request fields and the session learner, calls the attempt service, and maps its result to the existing HTTP response. |
| [Assessor access](../../server/access.ts) | Validates OIDC login and session ownership, enforces Origin checks and applies IP and assessor quotas. |
| [Deterministic assessment](../../server/assessment.ts) | Applies Unicode NFC normalization, lowercasing and whitespace normalization. Python (exercise 1) uses exact normalized variants. Lithuanian Grammar (exercise 2) recognizes supported noun-form and case claims across clauses. Unmatched or conflicting claims yield uncertainty. |
| [Diagnostic attempt service](../../server/attempt-service.ts) | Validates database references, coordinates classification and writes, and decides when to commit or roll back. Receives an injectable persistence interface. |
| [PostgreSQL attempt adapter](../../server/attempt-postgres.ts) | Acquires a pooled connection, implements transaction operations and uses Drizzle builders to bind PostgreSQL reads and writes to that client. |
| Recommendation selection | For an incorrect answer, uses the error category from the highest-version answer rule for the exercise (highest rule ID breaks ties). Chooses the active recommendation rule with the lowest priority number, then lowest rule ID. The stored expected answer supplies the explanation. |
| [PostgreSQL](../../database/migrations/001_initial_schema.sql) | Stores the catalog, learners, answer rules, submitted answers, persisted recommendations and decisions. Correct attempts commit alone. Incorrect attempts and their recommendations commit together. |

Learners decide whether to follow a recommendation. An accepted or rejected decision is persisted on its recommendation row. This update does not change the rule set or track completion of the recommended topic.

| Caller | Dependency | Connection or invocation |
| --- | --- | --- |
| React or direct client | Express route handlers | Local HTTP, JSON for writes and handler responses |
| Express attempt handler | Diagnostic attempt service | Passes the authenticated learner ID, numeric exercise ID and raw answer |
| Diagnostic attempt service | Classifier and attempt persistence interface | Uses the same transaction for all reads and writes |
| Express route handlers | `pg` pool and PostgreSQL | Drizzle catalog queries and parameterized raw SQL for health, assessor lookup and decision writes |
| PostgreSQL attempt adapter | Answer rules, error categories, recommendation rules and topics | SQL queries within the same attempt transaction |
| Express decision handler | Recommendations table | Owner-scoped conditional UPDATE, then an owner-scoped existence query if no row changed |

## ORM and SQL boundaries

The [Drizzle schema](../../server/schema.ts) maps the existing PostgreSQL tables. The [attempt adapter](../../server/attempt-postgres.ts) uses Drizzle query builders for learner and exercise checks, assessment rule lookup, attempt creation, recommendation lookup and recommendation creation. The [catalog adapter](../../server/catalog-postgres.ts) uses Drizzle for course existence and the three catalog reads. Both use the existing pool and convert PostgreSQL BIGINT values to decimal strings at the adapter boundary.

Transaction control remains explicit on the same checked-out client so the attempt service retains its rollback and broken-client discard behavior. Decision updates, assessor lookups, and health use the existing raw SQL. SQL migrations, seeds, grants and repair scripts remain the database authority. See the [migration baseline](../../database/README.md) for owner-only initialization and adoption.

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
            Service->>Assessment: Assess exercise ID and answer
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
    participant DB as PostgreSQL
    Client->>API: PATCH /api/recommendations/{recommendationId}/decision
    alt Invalid ID or decision
        API-->>Client: 400 Invalid recommendation ID or decision
    else Valid ID and accepted or rejected
        API->>DB: UPDATE matching pending owned row and RETURNING decision
        alt Row updated
            DB-->>API: Recommendation ID, attempt ID and saved decision
            API-->>Client: 200 Decision saved
        else Zero rows updated
            API->>DB: SELECT owned recommendation by ID
            alt Row missing
                API-->>Client: 404 Recommendation not found
            else Row exists
                API-->>Client: 409 Recommendation has already been decided
            end
        end
        Note over API,DB: If either query throws, return 500 Failed to save learner decision.
        Note over API,DB: UPDATE is a single atomic statement. There is no explicit transaction around the follow-up SELECT.
    end
```

The pending condition is part of the SQL UPDATE. Under competing accept and reject requests, one transition takes effect. A subsequent request by the owner gets 409. A request by another assessor receives 404. An existing decision cannot be overwritten through this route.

## Future LLM integration

A future LLM service could use structured learning context to draft explanations or suggest catalog topics. That design would need output validation and continued learner control. Today the classifier uses approved text variants, and recommendation selection and explanation come from database rules. The REST API makes no LLM calls.

See the [API integration guide](README.md) for local setup and the [security notes](SECURITY.md) for trust boundaries.

### Recommendation explanation encoding

The reference SQL seed stores the explanation in `exercise_answer_rules.expected_answer`. The attempt handler reads the selected rule with node-postgres, copies its text to `recommendations.explanation`, and returns the same text through Express JSON. The result card renders that response as text. Seeds declare their UTF-8 client encoding for direct imports. Existing affected records can be corrected in place by matching the full known corrupted text in both columns. [Import and repair procedure](README.md#diagnose-and-repair-lithuanian-recommendation-text)
