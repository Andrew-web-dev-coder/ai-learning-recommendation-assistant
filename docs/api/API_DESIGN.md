# API design and integration practices

## Resource and representation design

The [API reference](openapi.json) defines the assessment and sign-in operations. `GET` reads health and catalog representations. Courses own topic and exercise collections addressed by path ID. `POST /api/attempts` creates an attempt after deterministic assessment and returns 201 after commit. `PATCH /api/recommendations/{recommendationId}/decision` changes one field on an existing recommendation and returns 200 with the saved decision. The API has no history or write-reconciliation read operation.

Send write bodies as `application/json` using UTF-8. Handler responses are JSON and typically carry a top-level `status`. Branch on the HTTP status and the documented discriminator fields. Parser errors are returned as sanitized JSON.

PostgreSQL BIGINT identifiers returned by the driver are decimal JSON strings. Pass path IDs as strings using digits without signs or leading zeroes, up to `9223372036854775807`. Send `exercise_id` as a positive JSON integer up to `9007199254740991`. The server derives learner ownership from the session and checks an optional legacy `learner_id` against it. Keep larger IDs as strings throughout UI state and URL construction. Answer text must contain non-whitespace and have at most 5,000 JavaScript UTF-16 code units. Count the original value, including whitespace. Decision values are exactly `accepted` or `rejected`.

The [assessment lifecycle](ARCHITECTURE.md#diagnostic-answer-and-recommendation) checks learner, active exercise and answer-rule configuration before classification. The deterministic classifier matches normalized answer variants for two known exercise IDs. Correct outcomes commit one attempt. Incorrect outcomes commit the attempt and a pending recommendation together. The selected active rule has the smallest priority number, with the rule ID as a deterministic tie-breaker. This design makes outcomes explainable and the fixture repeatable. Its trade-offs are narrow language coverage, coupling to seeded exercise IDs, and operator-maintained rules.

## Pagination

`GET /api/courses`, `GET /api/courses/{courseId}/topics` and `GET /api/courses/{courseId}/exercises` return full arrays. The seed contains two courses, two topics per course, and one exercise per course. One small request per collection is practical at this scale. When the catalog grows, full responses increase database work, memory, bandwidth and UI latency. An existing course can return an empty collection with 200.

### Proposed pagination

| Approach | Proposed request and metadata | Advantages and trade-offs |
| --- | --- | --- |
| Offset | `?limit=25&offset=50`. Return `limit`, `offset` and `has_more`. Include `total` only if the UI needs a count and its cost is acceptable. | Direct page jumps and simple clients. Large offsets scan or skip rows. Inserts and deletions between pages can cause duplicates or gaps. |
| Cursor | `?limit=25&cursor=<opaque-token>`. Return `limit` and `next_cursor` (null at the end). | Efficient indexed scans and predictable continuation on a stable sort key. Arbitrary page jumps and totals are harder. Updates to ordering fields can still shift rows across a cursor. |

Use a bounded limit and a total order. For courses, order by `title, course_id` with a consistent collation. For topics, retain `position, topic_id`. For exercises, retain topic position and exercise ID. Bind cursors to course, filters and ordering so clients cannot reuse them in a different collection. Prefer cursor pagination for sequential browsing when measured usage warrants it. Introduce it through an opt-in or versioned contract so existing consumers that expect complete arrays keep their behavior. These parameters and metadata are proposals. Current routes return complete collections.

## Rate limiting

The API defaults to 120 requests per minute per IP, with a second quota of 30 learner writes per minute per authenticated assessor. A limited response returns 429 and `Retry-After` in seconds. Respect that delay. Retry transient reads within a bounded budget. For writes, retry only after a documented pre-handler rejection or other evidence of non-delivery. [Operational limits](SECURITY.md#http-and-operational-controls)

## Error taxonomy

The [OpenAPI reference](openapi.json) has the complete endpoint/status/message examples. JSON handler errors normally have `{ "status": "error", "message": "..." }`. The uncertain response has its own shape.

| Category | Status and response | Applicable operations and examples | Recovery and retry safety |
| --- | --- | --- | --- |
| Input validation | 400 JSON error | Course topics/exercises: `Invalid course ID`. Attempts: `Invalid learner_id, exercise_id or submitted_answer`. Decision: `Invalid recommendation ID` or `Decision must be accepted or rejected`. | Fix the input before sending again. A handler validation failure occurs before writes. |
| Authentication | 401 JSON error | Catalog, learner operations and session status require an active assessor session. | Sign in again or contact the assessment operator. |
| Authorization | 403 JSON error | Unsafe requests require the exact application origin. An attempt can include only its own learner ID. | Use the same-origin application and let the API derive the learner. |
| Rate limit | 429 JSON error | IP or assessor write quota exhausted. | Wait for `Retry-After`. |
| Resource missing | 404 JSON error | Catalog children: `Course not found`. Attempts: `Learner not found` or `Active exercise not found`. Decisions: `Recommendation not found` for missing or foreign IDs. | Refresh catalog data, verify demo learner setup, or discard a stale recommendation ID. Avoid retrying unchanged requests. |
| State conflict | 409 JSON error | Decision: `Recommendation has already been decided`. | Stop submitting changes. The response does not identify which decision was saved. |
| Assessment uncertainty | 422 JSON with `status: "uncertain"`, `assessment_status: "uncertain"`, `recommendation: null` and a message | Attempts: `The submitted answer cannot be classified with sufficient confidence`. | Invite a revised answer and preserve the draft. No attempt is committed. An unchanged answer with unchanged rules will remain uncertain. |
| Missing configuration | 422 JSON error | Attempts: `No assessment rule for this exercise`, `No error category configured for this rule`, `No active recommendation rule found`. | Report a configuration issue to the maintainer. The transaction rolls back, including any attempt insert before the recommendation lookup. Retry after repair. |
| Infrastructure or database | 500 or 503 JSON error | Public readiness returns 503 `Service unavailable`. Attempt connect can return 500 `Database connection failed`. Catalog reads: `Failed to fetch courses`, `Failed to fetch topics`, `Failed to fetch exercises`. Attempt processing: `Failed to process attempt`. Decision: `Failed to save learner decision`. | Check health, service configuration and logs. Retry transient reads with a bounded policy. Preserve ambiguous write state until reconciled. |
| Parser or router | 400, 413 or 415 JSON error | Malformed JSON or path encoding (400), body exceeds 64 KiB (413), unsupported charset or request encoding (415). | Fix JSON, media parameters, body size or path encoding before retrying. |

An uncertain answer means the classifier lacked a matching variant. Missing configuration means server data failed to support a classification or recommendation. The shared 422 status is insufficient to distinguish them. Use the `status` discriminator instead of matching messages. The response body has no separate machine-readable error code. Use the response correlation header when reporting a failure.

## Request correlation and backend events

Express sets `X-Request-ID` to a new server-generated UUID on each response, including authentication, rate-limit and parser rejections. An incoming `X-Request-ID` has no effect. Report the response ID to help an operator find the corresponding backend event.

The backend writes one JSON event per request handled by Express, when the response closes. Its fields are `severity` (`info`, `warn` or `error`), `event` (a fixed event name), `request_id`, `route` (a registered API template, a shared frontend label or `null`), `status` (the HTTP status or `null` if no headers were sent) and `duration_ms` (elapsed milliseconds measured on a monotonic clock). Successes and redirects use `request_completed`. Client rejections use warning-level events, such as `sign_in_required` and `malformed_request`. Server failures use error-level events, such as `health_unavailable` and `request_failed`. A premature close without a mapped failure uses `request_aborted`. Idle pool and rate-limiter diagnostics have fixed service event names and no request fields.

Events use an explicit field allowlist. Raw paths, path parameter values, query strings, headers, cookies, client IPs, user identifiers, request and response bodies, and exception details are excluded. This keeps passwords, tokens, database credentials, personal information and submitted learner answers out of request events. Infrastructure or ingress logs have their own configuration and are outside this event stream.

The shared mapper preserves the published JSON bodies and status codes, including the 422 uncertainty shape and endpoint-specific database errors. Framework failures retain the existing mappings for 400, 404, 413 and 415. An otherwise unhandled request failure returns 500 with `{"status":"error","message":"Request failed"}`. Once headers have been sent, the server closes the interrupted response. See the [contract verification](TESTING.md#scenario-coverage) for executable evidence.

## Idempotency and retry safety

HTTP safe methods request no state change. An idempotent operation aims for the same intended server effect when repeated. Health and catalog reads are safe and idempotent. Their returned data can change. `POST /api/attempts` is neither safe nor idempotent. Repeating an identical valid POST creates another attempt and can create another recommendation.

The decision PATCH uses an atomic SQL update restricted to a pending row owned by the authenticated learner. Once a decision exists, repeating the same or a different decision returns 409. The database state remains stable. A conflicting response from a retry does not prove which caller won. If a network failure hides a POST or PATCH result, the original write may already have committed. Avoid automatic retries of ambiguous writes.

A future idempotency design can scope `Idempotency-Key` to authenticated learner and operation, store a canonical request fingerprint and committed response with the mutation, and enforce uniqueness in the database. Replay the stored response for the same key and fingerprint. Reject key reuse for different payloads. Define retention, in-flight conflict behavior and a recovery path after expiry. Treat content similarity only as a duplicate warning because learners may deliberately submit an answer again. A future authorized lookup by attempt ID or request key could reconcile ambiguous writes. There is currently no key handling, deduplication or lookup route.

## Versioning and compatibility

[Release history and version policy](CHANGELOG.md#future-versions-and-deprecation) describes the OpenAPI `info.version` (`0.2.0`), the separate npm package version, compatible additions and breaking changes. Deprecation should include a replacement, examples, an overlap period and a published removal date. Consumers should test against both supported versions during overlap before switching. A future prefix such as `/api/v1` is a proposal for parallel incompatible contracts.

## Integration best practices

- Validate payloads before sending and use the API's response as the final result. Retain the draft after validation errors and show actionable feedback.
- Disable answer and decision buttons while the respective request is pending. On success, update the UI from the returned response and keep identifiers as strings when constructing URLs.
- Display correct results without a recommendation panel. For uncertainty, preserve the answer and invite a revision. For missing configuration, surface a service issue.
- Treat 409 as a resolved recommendation state with an unknown winner unless the client already has a confirmed decision. Use a distinct network error state when delivery is ambiguous.
- Use only synthetic data for assessment and local testing. Keep database credentials, full connection strings and learner text out of client bundles, screenshots and diagnostics. See [security guidance](SECURITY.md).
