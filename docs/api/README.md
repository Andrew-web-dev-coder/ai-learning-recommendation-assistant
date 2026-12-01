# REST API integration guide

The [OpenAPI 3.0.3 reference](openapi.json) defines all six operations for API version 0.1.0. The local educational MVP requires no login or token. Use only synthetic data on a trusted local network.

## Contents

- [Quick start](#getting-started)
- [Endpoint reference](#endpoints)
- [Python and Lithuanian integration walkthrough](#powershell-integration-walkthrough)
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
| [Security](SECURITY.md) | Current trust boundaries and future identity and ownership design |
| [Changelog](CHANGELOG.md) | API releases, compatibility and deprecation |
| [Testing](TESTING.md) | Local and CI contract verification |
| [Documentation strategy](DOCUMENTATION_STRATEGY.md) | Standards, maintenance and material for the written report |
| [Rubric traceability](RUBRIC_TRACEABILITY.md) | Repository evidence and assessment gaps |

## Getting started

Use Node.js 24, npm, a local PostgreSQL server and its `psql` client. Run commands from the repository root. The setup commands work in PowerShell and POSIX shells.

```sh
npm ci
```

For a first-time setup, create a fresh, empty PostgreSQL database with `UTF8` encoding accessible to a local development role. Create a local `.env` using your database settings. The repository ignores `.env`.

```dotenv
DB_HOST=localhost
DB_PORT=5432
DB_USER=your_local_db_user
DB_PASSWORD=your_local_db_password
DB_NAME=your_local_db_name
PORT=3001
```

Apply the [schema](../../database/migrations/001_initial_schema.sql), [indexes](../../database/migrations/002_indexes.sql), then [reference seed](../../database/seeds/001_reference_data.sql). Replace the database name and role placeholders and stop if any command fails. `psql` can prompt for the password. The reference seed is intended to run once on an empty database. Use `psql -f` directly so psql receives the checked-in UTF-8 bytes. Avoid piping through PowerShell `Get-Content`, which can decode or re-encode SQL using a different code page. The seeds set the UTF-8 client encoding for their own transactions.

```sh
psql -h localhost -p 5432 -U your_local_db_user -d your_local_db_name -v ON_ERROR_STOP=1 -f database/migrations/001_initial_schema.sql
psql -h localhost -p 5432 -U your_local_db_user -d your_local_db_name -v ON_ERROR_STOP=1 -f database/migrations/002_indexes.sql
psql -h localhost -p 5432 -U your_local_db_user -d your_local_db_name -v ON_ERROR_STOP=1 -f database/seeds/001_reference_data.sql
psql -h localhost -p 5432 -U your_local_db_user -d your_local_db_name -c "SELECT learner_id FROM learners WHERE learner_code = 'DEMO_LEARNER_001';"
npm run server:dev
```

In a separate terminal, verify that the API returns HTTP 200 and a body with `status: "ok"`, the local database name and `message: "Backend connected to PostgreSQL"`.

```sh
curl -i http://localhost:3001/api/health
```

In Windows PowerShell, use `curl.exe` for the same command or `Invoke-RestMethod` as below. To run the React demo, run `npm run dev` in a separate terminal and open `http://localhost:5173`. The frontend targets port 3001 and uses demo learner ID 1.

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
| GET | `/api/health` | Check backend and database connectivity |
| GET | `/api/courses` | List courses ordered by title |
| GET | `/api/courses/{courseId}/topics` | List topics ordered by position and ID |
| GET | `/api/courses/{courseId}/exercises` | List active exercises ordered by topic position and exercise ID |
| POST | `/api/attempts` | Assess an answer and persist a recognized attempt with any resulting recommendation |
| PATCH | `/api/recommendations/{recommendationId}/decision` | Accept or reject a pending recommendation |

Send JSON writes with `Content-Type: application/json`. Keep returned PostgreSQL BIGINT IDs as decimal strings, including when interpolating a URL. Path IDs are positive, have no leading zeroes and are bounded by `9223372036854775807`. Only `learner_id` and `exercise_id` in attempt bodies must be JSON numbers in the range 1 through `9007199254740991`. Validate that range before converting a returned ID for use in a request body.

## PowerShell integration walkthrough

### Discover courses and exercises

```powershell
$api = 'http://localhost:3001'
Invoke-RestMethod -Uri "$api/api/health"

$courses = (Invoke-RestMethod -Uri "$api/api/courses").courses
$pythonCourse = $courses | Where-Object { $_.course_code -eq 'PYTHON' }
$lithuanianCourse = $courses | Where-Object { $_.course_code -eq 'LITHUANIAN' }

$pythonExercises = (Invoke-RestMethod -Uri "$api/api/courses/$($pythonCourse.course_id)/exercises").exercises
$lithuanianExercises = (Invoke-RestMethod -Uri "$api/api/courses/$($lithuanianCourse.course_id)/exercises").exercises
$pythonExercises | Format-Table exercise_id, prompt
$lithuanianExercises | Format-Table exercise_id, prompt
```

Use the ID returned by the learner query above. Match the exercise IDs to the displayed prompts. The Python string comparison and Lithuanian grammar prompts must have IDs 1 and 2 respectively for these patterns to work. The classifier keys on numeric IDs, so adding seed data to an existing database can change how a prompt is classified. Use a freshly initialized reference database for this walkthrough.

```powershell
$learnerId = [long](Read-Host 'Enter the demo learner ID')
$pythonExerciseId = [long](Read-Host 'Enter the Python exercise ID')
$lithuanianExerciseId = [long](Read-Host 'Enter the Lithuanian exercise ID')
```

### Python diagnostic and acceptance

Submit a recognized misconception. Expect HTTP 201 with `assessment_status: "incorrect"` and a pending **Type Conversion** recommendation.

```powershell
$pythonBody = @{
    learner_id = $learnerId
    exercise_id = $pythonExerciseId
    submitted_answer = 'python automatically converts strings to integers'
} | ConvertTo-Json

$pythonAttempt = Invoke-RestMethod -Method Post -Uri "$api/api/attempts" `
    -ContentType 'application/json; charset=utf-8' -Body $pythonBody
$pythonAttempt | ConvertTo-Json -Depth 5

$pythonRecommendationId = $pythonAttempt.recommendation.recommendation_id
Invoke-RestMethod -Method Patch -Uri "$api/api/recommendations/$pythonRecommendationId/decision" `
    -ContentType 'application/json' -Body '{"decision":"accepted"}'
```

The PATCH returns HTTP 200 with the saved decision in `recommendation.learner_decision`.

### Lithuanian diagnostic and rejection

Submit a recognized misconception. Expect HTTP 201 with a pending **Accusative Case** recommendation, then HTTP 200 with `learner_decision: "rejected"` for that recommendation.

```powershell
$lithuanianBody = @{
    learner_id = $learnerId
    exercise_id = $lithuanianExerciseId
    submitted_answer = 'mokykla is correct'
} | ConvertTo-Json

$lithuanianAttempt = Invoke-RestMethod -Method Post -Uri "$api/api/attempts" `
    -ContentType 'application/json; charset=utf-8' -Body $lithuanianBody
$lithuanianAttempt | ConvertTo-Json -Depth 5

$lithuanianRecommendationId = $lithuanianAttempt.recommendation.recommendation_id
Invoke-RestMethod -Method Patch -Uri "$api/api/recommendations/$lithuanianRecommendationId/decision" `
    -ContentType 'application/json' -Body '{"decision":"rejected"}'
```

To see the correct-answer path, submit `i need to convert the string into an integer` for Python or `aš einu į mokyklą` for Lithuanian. Keep the UTF-8 content type and save any script containing Lithuanian text as UTF-8 with BOM if running it in Windows PowerShell 5.1. A correct attempt returns HTTP 201 with `recommendation: null`.

### Inspect error responses

Re-run either decision request to get HTTP 409. PowerShell's `Invoke-RestMethod` throws on non-2xx responses by default. Use `curl.exe -i "$api/api/courses/0/topics"` on Windows to inspect a raw HTTP 400 response.

```json
{"status":"error","message":"Invalid course ID"}
```

A repeated decision returns:

```json
{"status":"error","message":"Recommendation has already been decided"}
```

An answer such as `Something unrelated` for either seeded exercise returns HTTP 422:

```json
{
  "status": "uncertain",
  "assessment_status": "uncertain",
  "message": "The submitted answer cannot be classified with sufficient confidence",
  "recommendation": null
}
```

## Error handling and recovery

See the [error taxonomy](API_DESIGN.md#error-taxonomy) for endpoint-specific status codes, response shapes and recovery. For an uncertain result, preserve the answer and invite the learner to revise it. For a decision conflict, stop submitting changes. Avoid automatically retrying a write when delivery is ambiguous. Inspect the response content type before interpreting an error because Express parser errors can return HTML.

## Swagger Editor

Import `docs/api/openapi.json` through **File → Import File** in [Swagger Editor](https://editor.swagger.io/) to inspect operations, response variants and request examples. The specification points to `http://localhost:3001`. Hosted Swagger Editor can inspect the file, but its browser origin is outside the current API's CORS configuration for live requests. Use PowerShell or curl for live calls with the standard local setup.

## Testing and troubleshooting

Use `npm run test` for unit checks. The [testing guide](TESTING.md#reproduce-locally) gives the isolated PostgreSQL setup for `npm run test:contract`, plus the scope of response and persistence verification.

- **API connection refused:** confirm the backend is running at the address and port used by your HTTP client.
- **Health returns 500:** check the database process, role, database name and `.env` values. Inspect backend logs before retrying.
- **Missing learner or exercise:** recheck the reference seed and use the IDs returned by the SQL query and exercise endpoint above.
- **Browser CORS error:** use the configured Vite origin `http://localhost:5173`. A direct HTTP client can inspect the live API independently of the browser origin.
- **Unexpected uncertainty:** verify the exact seeded exercise and use a documented answer variant.

## Current limitations and releases

The backend accepts caller-supplied learner IDs and lacks authentication and ownership checks. The frontend assumes the demo learner has ID 1. Assessment uses predefined variants for two exercise IDs and cannot classify arbitrary answers. Collections are unpaginated. Rate limiting and idempotency keys are future design proposals. See [API design](API_DESIGN.md) and [security](SECURITY.md) for details. The [changelog](CHANGELOG.md) tracks the current API contract version 0.1.0 and future versioning policy.

## Maintaining the contract

Treat [OpenAPI](openapi.json) as the API contract. Update the spec, affected examples and changelog in the same PR when the contract changes. Review wire types, error responses, consumer assumptions and seeded paths. Run the [validation commands](TESTING.md#what-each-check-establishes), including live contract checks for HTTP or database behavior changes. See the [documentation strategy](DOCUMENTATION_STRATEGY.md#change-management-and-versioning) for PR responsibilities.
