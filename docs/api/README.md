# REST API integration guide

The [OpenAPI 3.0.3 reference](openapi.json) defines the same-origin assessment API. Use a signed-in assessor and synthetic data for catalog reads and learner operations.

## Contents

- [Quick start](#getting-started)
- [Endpoint reference](#endpoints)
- [Python and Lithuanian integration walkthrough](#browser-integration-walkthrough)
- [Error handling and recovery](#error-handling-and-recovery)
- [Swagger Editor](#swagger-editor)
- [Testing and troubleshooting](#testing-and-troubleshooting)
- [Current limitations and releases](#current-limitations-and-releases)
- [Maintaining the contract](#maintaining-the-contract)

## Documentation map

| Document | Use it for |
| --- | --- |
| [OpenAPI reference](openapi.json) | Operations, schemas, content types and examples |
| [API design](API_DESIGN.md) | Design, error taxonomy, retries, pagination and rate-limit proposals |
| [Architecture](ARCHITECTURE.md) | Context, dependencies, transactions and request sequences |
| [Security](SECURITY.md) | Approved trust boundaries, ownership and session rules |
| [Changelog](CHANGELOG.md) | API releases, compatibility and deprecation |
| [Testing](TESTING.md) | Local and CI contract verification |
| [Documentation strategy](DOCUMENTATION_STRATEGY.md) | Standards, maintenance and material for the written report |
| [Rubric traceability](RUBRIC_TRACEABILITY.md) | Repository evidence and assessment gaps |

## Getting started

Install Node.js 24 and PostgreSQL, then run `npm ci`. Create a fresh UTF-8 database. Copy [the environment example](../../.env.example) to `.env` and set the database and [local authentication settings](../../README.md#run-the-synthetic-assessment-locally). Apply these files in order using your local migration role and database name.

```sh
psql -X -v ON_ERROR_STOP=1 -d your_local_db -f database/migrations/001_initial_schema.sql
psql -X -v ON_ERROR_STOP=1 -d your_local_db -f database/migrations/002_indexes.sql
psql -X -v ON_ERROR_STOP=1 -d your_local_db -f database/migrations/003_assessor_identities.sql
psql -X -v ON_ERROR_STOP=1 -d your_local_db -f database/migrations/004_stable_exercise_identity.sql
psql -X -v ON_ERROR_STOP=1 -d your_local_db -f database/seeds/001_reference_data.sql
```

Connect to the synthetic database with `psql -X -v ON_ERROR_STOP=1 -d your_local_db`. Map the synthetic provider subject to the seeded learner. Use the same issuer as `OIDC_ISSUER`.

```sql
INSERT INTO assessor_identities (issuer, subject, learner_id)
SELECT 'http://127.0.0.1:3002', 'demo-assessor', learner_id
FROM learners WHERE learner_code = 'DEMO_LEARNER_001';
```

For an existing database, apply migration 003 once after migrations 001 and 002. Map identities only in an isolated synthetic assessment database. Use `psql -f` with the original UTF-8 SQL files. Run the three local processes listed in the [project README](../../README.md#run-the-synthetic-assessment-locally).

Check public readiness with `curl -i http://127.0.0.1:5173/api/health`. Expect HTTP 200 with `{"status":"ok"}`. Unavailable readiness returns HTTP 503 with a generic message.

### Diagnose and repair Lithuanian recommendation text

Connect to the same host, port, role, and database as Express. Substitute your local values and allow psql to prompt for the password.

```powershell
psql -X -h localhost -p 5432 -U your_local_db_user -d your_local_db_name -v ON_ERROR_STOP=1
```

Run the following read-only checks in that session. The hex output avoids dependence on the Windows terminal's display code page. The session's current client encoding alone cannot establish what an earlier import used.

```sql
SELECT current_database();
SHOW server_encoding;
SHOW client_encoding;

WITH expected(explanation) AS (
    VALUES (U&'The correct form is mokykl\0105 because \012F requires the accusative case for direction.')
)
SELECT ar.answer_rule_id, ar.rule_version, e.exercise_id,
       ar.expected_answer COLLATE "C" = expected.explanation AS matches_expected,
       ar.expected_answer COLLATE "C" =
           convert_from(convert_to(expected.explanation, 'UTF8'), 'WIN1251') AS matches_win1251,
       encode(convert_to(ar.expected_answer, 'UTF8'), 'hex') AS stored_utf8_hex
FROM exercise_answer_rules ar
JOIN exercises e USING (exercise_id)
JOIN topics t USING (topic_id)
JOIN courses c USING (course_id)
CROSS JOIN expected
WHERE c.course_code = 'LITHUANIAN' AND t.topic_code = 'NOUN_CASES'
ORDER BY ar.rule_version DESC, ar.answer_rule_id DESC;

WITH known_text(label, explanation) AS (
    VALUES
        ('assessment rule', U&'The correct form is mokykl\0105 because \012F requires the accusative case for direction.'),
        ('historical snippet', U&'The Lithuanian preposition \012F indicating direction requires the accusative case: \012F mokykl\0105.')
),
variants AS (
    SELECT label, encoding, convert_from(convert_to(explanation, 'UTF8'), encoding) AS corrupted
    FROM known_text
    CROSS JOIN (VALUES ('WIN1251'::name), ('WIN1252'::name), ('WIN1257'::name)) AS encodings(encoding)
)
SELECT r.recommendation_id, r.attempt_id, a.answer_rule_id, a.exercise_id,
       ar.rule_version, r.learner_decision, c.course_code, t.topic_code,
       ec.error_code, target.topic_code AS recommended_topic,
       (v.label IS NOT NULL AND ar.rule_version = 1 AND NOT a.is_correct
        AND c.course_code = 'LITHUANIAN' AND t.topic_code = 'NOUN_CASES'
        AND rule_ec.error_code = 'WRONG_CASE' AND rule_ec.course_id = c.course_id
        AND rr.error_category_id = a.error_category_id
        AND target.course_id = c.course_id AND target.topic_code = 'ACCUSATIVE') AS repair_match,
       v.label AS matched_text, v.encoding AS matched_encoding,
       encode(convert_to(r.explanation, 'UTF8'), 'hex') AS stored_utf8_hex
FROM recommendations r
JOIN attempts a USING (attempt_id)
JOIN exercise_answer_rules ar USING (answer_rule_id)
JOIN exercises e ON e.exercise_id = a.exercise_id
JOIN topics t ON t.topic_id = e.topic_id
JOIN courses c ON c.course_id = t.course_id
LEFT JOIN error_categories ec ON ec.error_category_id = a.error_category_id
LEFT JOIN error_categories rule_ec ON rule_ec.error_category_id = ar.error_category_id
JOIN recommendation_rules rr USING (recommendation_rule_id)
JOIN topics target ON target.topic_id = rr.recommended_topic_id
LEFT JOIN variants v ON r.explanation COLLATE "C" = v.corrupted
WHERE (c.course_code = 'LITHUANIAN' AND t.topic_code = 'NOUN_CASES')
   OR r.recommendation_id IN (1, 8, 13, 14, 15, 16, 17)
ORDER BY r.recommendation_id;
```

Correct text contains `c485` (ą) and `c4af` (į). Windows-1251 misdecoding produces `d094e280a6` and `d094d087`. Windows-1252 misdecoding produces `c384e280a6` and `c384c2af`. Use the full-text match to identify each affected recommendation. If PostgreSQL reports anything other than `UTF8` for the server encoding, stop before repair. If stored bytes are correct, inspect `recommendation.explanation` in the browser's Network response to `POST /api/attempts`. Compare with a fresh result, since the current learning session may retain a previous response.

The original reference seed in commit `ac42291` supplied “The Lithuanian preposition į indicating direction requires the accusative case: į mokyklą.” The original demo attempt seed copied approved snippet text into recommendations. ID 1's reported prefix is consistent with that text. Confirm its full match using `matched_text`, `matched_encoding` and `repair_match` above. A null match requires further investigation using the returned UTF-8 hex.

For the reported Windows database, the supplied diagnostic confirms one affected rule. Expect six recommendation updates if IDs 8, 13, 14, 15, 16 and 17 all match the full assessment-rule text under a supported encoding and have the expected rule and topic relationships. Expect seven if ID 1 also matches the full historical snippet under a supported encoding and belongs to the same repair scope. The appearance of the seven explanations alone cannot establish those counts.

Stop the app before repair so no in-flight attempt can copy the old rule. Open PowerShell in the repository root and create a backup with a PostgreSQL client matching your server major version. Use your actual role and database name. PostgreSQL prompts for the password when required.

```powershell
$backup = ".\ai_learning_db-before-bug-02-1-$(Get-Date -Format yyyyMMdd-HHmmss).dump"
pg_dump -h localhost -p 5432 -U your_local_db_user -d ai_learning_db -Fc -f $backup
if ($LASTEXITCODE -ne 0) { throw "Database backup failed" }
pg_restore --list $backup
if ($LASTEXITCODE -ne 0) { throw "Backup archive could not be read" }
```

Reconnect with the psql command above and preview the [repair script](../../database/repairs/bug-02-lithuanian-explanation.sql). It updates only explanation text for exact Windows-1251, Windows-1252 or Windows-1257 matches for the scoped version 1 Lithuanian wrong-case rule and its accusative recommendations. The historical snippet is eligible only in recommendations. The script prints counts for the two tables.

```sql
BEGIN;
\i database/repairs/bug-02-lithuanian-explanation.sql
ROLLBACK;
```

If both counts match your read-only findings, start a new transaction, run the script again, and check its counts before entering `COMMIT;`. Enter `ROLLBACK;` if the counts differ or an error occurs. After committing, rerun the read-only queries and the rollback preview. Repaired rows should have the correct UTF-8 bytes and the preview should report zero changes. For an unmatched row, retain the original value and record the full hex and import procedure.

Start a new Lithuanian diagnostic attempt with `mokykla is correct`. On the demo database the result is at `/courses/2/exercises/2/result`. Verify that the Network response and visible recommendation both say “The correct form is mokyklą because į requires the accusative case for direction.” Accept that recommendation and reject another from a separate attempt. Then submit `Aš einu į mokyklą.` and verify that it is correct with no recommendation. Repeat the Python walkthrough to check its existing flow.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/auth/session` | Check current assessor authorization |
| GET | `/api/health` | Check backend and database connectivity |
| GET | `/api/courses` | List courses ordered by title |
| GET | `/api/courses/{courseId}/topics` | List topics ordered by position and ID |
| GET | `/api/courses/{courseId}/exercises` | List active exercises ordered by topic position and exercise ID |
| POST | `/api/attempts` | Assess an answer and persist a recognized attempt with any resulting recommendation |
| PATCH | `/api/recommendations/{recommendationId}/decision` | Accept or reject a pending recommendation |

Send JSON writes with `Content-Type: application/json`, a session cookie and the exact application `Origin`. Keep PostgreSQL BIGINT response IDs as decimal strings, including in paths. Path IDs have no leading zeroes and are bounded by `9223372036854775807`. The attempt `exercise_id` is a positive JSON safe integer. The server derives the learner from the session.

## Browser integration walkthrough

1. Sign in with the synthetic assessor from the local setup. Open **Introduction to Python** and submit `python automatically converts strings to integers` for the seeded string comparison exercise. Expect a **Type Conversion** recommendation. Accept it.
2. Open **Lithuanian Grammar** and submit `mokykla is correct` for the seeded case exercise. Expect an **Accusative Case** recommendation. Reject it.
3. Try `i need to convert the string into an integer` or `aš einu į mokyklą` to see a correct result without a recommendation. Unclassifiable answers return 422 and create no rows.
4. Use the browser Network panel to inspect response status and JSON. Keep session headers and callback URLs out of shared captures.

## Error handling and recovery

See the [error taxonomy](API_DESIGN.md#error-taxonomy) for endpoint-specific status codes, response shapes and recovery. For an uncertain result, preserve the answer and invite the learner to revise it. For a decision conflict, stop submitting changes. Avoid automatically retrying a write when delivery is ambiguous. Express returns sanitized JSON for parser errors.

## Swagger Editor

Import `docs/api/openapi.json` in [Swagger Editor](https://editor.swagger.io/) to inspect operations and examples. Run authenticated calls through the same-origin application or the [local contract suite](TESTING.md).

## Testing and troubleshooting

Use `npm run test` for unit checks. The [testing guide](TESTING.md#reproduce-locally) gives the isolated PostgreSQL setup for `npm run test:contract`, plus the scope of response and persistence verification.

- **API connection refused:** confirm the backend is running at the address and port used by your HTTP client.
- **Health returns 503:** check the database process, role, database name and `.env` values. Inspect backend logs before retrying.
- **Missing learner or exercise:** recheck the reference seed and use the IDs returned by the SQL query and exercise endpoint above.
- **Browser origin error:** open the application at the exact `APP_ORIGIN` value and use the Vite API proxy.
- **Unexpected uncertainty:** verify the exact seeded exercise and use a documented answer variant.

## Current limitations and releases

Assessment uses predefined variants for the two seeded exercises. Collections are unpaginated and attempts have no idempotency key. See the [security limitations](SECURITY.md#data-handling-and-release-limits) and [API changelog](CHANGELOG.md).

## Maintaining the contract

Treat [OpenAPI](openapi.json) as the API contract. Update the spec, affected examples and changelog in the same PR when the contract changes. Review wire types, error responses, consumer assumptions and seeded paths. Run the [validation commands](TESTING.md#what-each-check-establishes), including live contract checks for HTTP or database behavior changes. See the [documentation strategy](DOCUMENTATION_STRATEGY.md#change-management-and-versioning) for PR responsibilities.
