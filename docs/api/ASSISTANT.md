# Course assistant (AND-29 through AND-32)

## Course chat and session history

Sign in, open Introduction to Python or Lithuanian Grammar and expand **Ask the learning assistant**. Select a catalog topic and a hint, mistake explanation, concept explanation or next step. Type a question and activate Send. Tab moves through controls and Enter activates a focused button. New conversation clears the draft, transcript and recommendation and returns focus to the composer. Leaving the course or changing topic also starts fresh. Switching scenarios keeps context. Only **Official recommendation** comes from the response target. Null clears it. AI guidance is untrusted plain text.

Chat is optional. The existing cookie and Origin protections still apply. The UI reads a random per-login X-Session-Marker from GET /api/auth/session. This value confers no access. Each conversation uses a new lowercase UUID in X-Conversation and the current marker on POST /api/assistant with topic_id. A stale marker returns 401 before inference. The server binds the ID to that login, mapped learner and topic. Reuse outside the scope fails. The existing active topic query derives the course. No history or identity fields are accepted in JSON.

The single-process server keeps up to 1,000 successful conversations in RAM. Under pressure it removes expired entries first, then the oldest idle conversation. Each has a fixed ten-minute lifetime limited by login expiry. A per-entry timer schedules removal at the deadline. The server checks expiry on access and before committing. Event-loop delays, unfinished operations and garbage collection can delay physical reclamation. Successful turns only are retained, up to five complete pairs, 2,000 UTF-16 units per message and 8,000 total units of prior text. Oldest pairs drop first. Current message and existing bounded progress are separate. Learning tutor v2.1 receives this history only as untrusted JSON data for hint, mistake and concept. Next uses only the latest diagnostic and never calls the model. Its exchange can appear in subsequent model context. Do not enter personal information.

React keeps the last five exchanges in memory for up to ten minutes from first submission. No chat goes to browser storage, Redux or database. Logout clears server entries and signals other tabs. Returning tabs recheck login. Reset aborts pending UI work and abandons the ID immediately. Authenticated same-origin PATCH /api/assistant with X-Conversation and the current marker forgets that login's entry (204 even if absent). This cleanup is best effort on reset and unmount. If offline or rate limited, expiry still applies. Late completions cannot reattach discarded entries. Reload, restart or eviction can lose context. There is no cross-device recovery or multi-instance coordination. Cancellation cannot recall a provider request. Retry is manual and could incur another charge.

### Account transitions and privacy

The supported account switch is **Sign out**, then **Sign in** with the other account. There is no in-place account selector. In a secure browser context (HTTPS or loopback), participating tabs in the same origin and storage partition use Web Locks and BroadcastChannel. Each protected view holds a shared lock named with its non-authorizing login marker. A separate exclusive lock serializes admission, sign-in initiation and sign-out. No transcript, draft, session cookie or identity token is sent through the channel.

Sign-out synchronously unmounts the initiating view. Siblings receive a retirement request. Unmounting aborts chat work, abandons the ID, requests best-effort reset and removes the transcript, draft and protected controls. Each tab releases its shared lock after unmounting. The coordinator waits for exclusive access to the old locks before posting logout. The sign-in link checks for an existing session before starting OIDC. After the redirect, admission checks the authenticated marker and waits for views with different markers to retire before rendering. Tabs with the same login keep their conversation. A restored document rechecks via reload.

A notification alone is insufficient. If coordination is unavailable or times out (eight seconds waiting for the transition lock, four seconds for retiring views), the requesting page does not display protected UI. A blocked sign-out may leave the server session active. Close other learning tabs, reload and retry sign-out before handing over the browser. Tabs running older code and other storage partitions cannot participate.

**Out-of-band cookie changes.** External replacement of the HttpOnly cookie bypasses the application transition. JavaScript cannot directly observe that change. An already displayed draft and transcript can remain visible and interactive until the next check. Polling does not guarantee instantaneous confidentiality. Browser suspension or network delay can extend detection. On detection the old UI is discarded. The server independently checks the current login marker and learner ownership before accepting a conversation turn. Never use cookie manipulation as an account switch.

### Session and ordering safeguards

The original browser checked identity on navigation or submission. An idle page could display a transcript beyond login expiry. GET /api/auth/session now returns X-Session-Remaining-Ms. The browser subtracts request elapsed time, sets a deadline, rechecks on focus or return to visibility and before displaying a reply, and polls every five seconds while the course tutor is mounted and the page is visible. This costs up to 12 periodic checks per minute per visible course tab against the shared IP quota. Background scheduling can pause timers. During checks the form is masked and inert. A failed check (including a four-second timeout) unmounts protected UI. Reload after service recovery. Replacement reloads the application to clear cached state. Closed or superseded checks cannot restore an old login.

Previously, overlapping submissions could read the same old history and append in completion order. After input and enablement checks, a request reserves its scoped ID before asynchronous catalog lookup. Only one turn can proceed. A concurrent submission, including next, receives HTTP 409 before inference. Rejection avoids queuing a duplicate paid operation. Wait and retry manually if appropriate. Invalidated work also returns 409 instead of committing a late success. Only the explicit throttle policy below can repeat a provider request. There is no exactly-once delivery guarantee. Requests without conversation headers remain independent.

At most 1,000 reservations can exist in addition to stored histories. Reservation capacity exhaustion returns 503. Unsupported topics and failed generations never displace stored entries. A finally block releases the matching reservation. Reset, logout and the fixed deadline detach it even while work is pending. A late completion cannot release a replacement reservation. These safeguards are local to one process.

### Offline-provider owner checks

Use the [Windows PowerShell mock walkthrough](ASSISTANT_WINDOWS.md) for the historical baseline UI and synthetic provider without a key. For current F3 evidence, see [REVIEW.md](REVIEW.md#and-35-f3-concept-remediation-evidence).

Use the README synthetic setup with the assistant disabled. No provider key is needed.

1. Sign in, open each course, expand chat by keyboard, pick a topic and submit whitespace. Check validation and focus. Send a valid question and verify the disabled notice. Confirm exercises remain usable.
2. With the disposable PostgreSQL fixture from [testing](TESTING.md), run `npm run test:contract`. The mock intercepts provider requests. Inspect the conversation test for real follow-up input, login/topic rejection, reset, unchanged attempts and zero extra next calls.
3. Run `npm run build` then `npx playwright test tutor` for both Chromium layouts. The browser suite uses synthetic replies for network retry, unsafe markup, target clearing and pending changes. Authentication and the disabled endpoint use the real local server. Run with `--headed` to watch locally.
4. Sign out with another tab open. Check that the previous draft and transcript disappear. Sign in again and check for a fresh conversation.

AND-31 adds eight unit/component checks, two PostgreSQL tests and fourteen browser cases per layout. The remediation tests cover a delayed provider, timeout recovery, reset during catalog lookup, idle expiry, passive account replacement, delayed replies, foreground validation and stable log entries. Transition tests pause logout, inspect both pages before the response and after 500 ms, complete a second synthetic OIDC login, verify cancellation and same-login continuity, and exercise delayed or missing lock release. The 64 business coverage tests exclude assistant behavior. These checks do not measure live model quality or latency.

POST /api/assistant follows the existing /api resource convention. It accepts a single message without creating a conversation or an assessment attempt. The route runs after the IP limit, origin check, mapped assessor session, subject write limit and 64 KiB JSON parser. It shares the request ID, structured route events and HTTP error catalog.

The service in server/assistant-service.ts validates input and invokes an injected LlmProvider only for hint, mistake and concept. The OpenAI adapter in server/openai.ts uses Node fetch with a fixed HTTPS endpoint, rejects redirects and sends only the model, versioned instructions, JSON input, output cap and store=false. No tools are supplied. It collects completed assistant output_text parts in order, skipping reasoning items. No learner identifiers, submitted or expected answers from storage, or session credentials go to the model. The provider processes submitted text externally. Use synthetic data only. Disabling storage of the response does not guarantee zero provider retention.

## Security and failure handling (AND-32)

These controls address Stage 4 security and error handling in the [AND-27 rubric and Office audit](../AI_ASSISTANT_ASSESSMENT_AUDIT.md). The automated evidence uses synthetic learners and a mock transport. It establishes neither live provider quality nor external deployment or assessment approval.

| Boundary | Enforcement | Verification |
|---|---|---|
| Identity and reset | `access.ts` checks Origin, session and active mapping. After parsing and any context read, it checks the mapping and stored login again. `index.ts` accepts a bodyless reset only for an absent ID or one owned by the login and learner. The UI sends its marker. Legacy resets may omit it. Any supplied stale marker fails, even on a standalone POST. | `tests/api.contract.mjs` covers anonymous requests, foreign origin, a second learner, a second login of the same learner, stale markers and reset during lookup. |
| Input | `assistant-service.ts` accepts only message, scenario and topic_id. Arrays, blank or invisible-only text (including default-ignorable code points and the blank Braille cell), malformed Unicode, oversized text and all client history or context fields fail before generation. Only server history enters the model. | `server/assistant-security.test.ts` checks malformed fields and zero calls. Contract tests exercise the JSON parser, DB catalog and both courses. |
| Quotas | `access.ts` applies API-wide limits and separate authenticated assistant POST limits. `limit-store.ts` caps each counter store at 10,000 keys across both generations. At capacity, new keys receive 429. Existing counters survive. Idle keys rotate out within two one-minute intervals. | Fake clock and saturation tests, real HTTP checks with multiple sessions, forged forwarding headers and mock call counts. |
| In-flight work | `conversations.ts` serializes each ID before catalog lookup. `assistant-service.ts` admits model work only after validation and authorization. A full pool returns 503 without queuing. Next bypasses this pool and still makes zero calls. | Overlap, timeout, reset, logout, expiry, disconnect and late completion tests. A one-slot HTTP fixture verifies recovery. |
| Trust and recovery | `assistant-safety.ts`, `assistant-prompt.ts` and `openai.ts` screen content, separate roles and validate provider results. Only successful exchanges enter history. | English, Lithuanian and Russian examples, code, secret requests, throttling, transport errors, unavailable service, refusals and malformed responses. |
| Privacy | `request-events.ts` generates a fresh request ID. `http-errors.ts` maps failures to fixed categories and messages. | Contract fixtures inspect backend stdout and stderr, correlate response IDs and check sentinel values on success, rejection and provider failure. Chromium exercises draft editing, reset and the account transitions above. |

### Operating limits

The default 120 API requests per IP and 30 writes per authenticated subject per minute still apply. Assistant POST also allows 40 requests per IP and 12 per mapped learner per minute across sessions. Rejected submissions count against applicable request quotas. Reset uses only shared limits. These are fixed windows per key. A 429 includes Retry-After in seconds. Use the existing IP generator with IPv6 subnet grouping. By default the socket peer determines the IP. Only configure TRUSTED_PROXY_IP for an isolated loopback TLS proxy that overwrites incoming forwarding headers. Only its immediate hop is trusted. The existing Azure and Render ingress rules still apply. Verify that clients cannot reach a trusted listener directly. Clients behind NAT share quotas.

One process admits ten concurrent provider operations by default, including retry waits and body reads. Admission and history are process-local. Restart loses them. Additional replicas would multiply capacity and quotas and require shared state or gateway enforcement. Slot release occurs in finally. Reset, logout and expiry abort scoped work. Disconnect aborts the request. An already dispatched generation can still complete or incur charges upstream. A detached DB read can finish under the existing database timeouts.

### Data and provider policy

The filter checks a normalized copy for nearby directives and targets, common credential formats, instructional overrides, unauthorized learner access, grading manipulation, abuse and scope bypass. It inspects code and model text too. Responses instructions contain only fixed tutor rules and the selected server template. The separate string input has the Responses user role. Its JSON keeps both historical roles, current text and catalog evidence as data. No provider tools, writes or grade authority exist. The app renders plain text. Pattern matching can miss paraphrases, obfuscation, split attacks, other languages or unsolicited disclosures. It can also reject legitimate examples. Use synthetic data only.

The adapter accepts at most 128 KiB of UTF-8 response data. Completed assistant text must be nonempty and at most 16,000 UTF-16 units. Reasoning is discarded. Unknown output types, refusals, detected unsafe content, full instruction echoes and key echoes fail without appending a turn. The separate advisory claim safeguard below remains in place.

One provider deadline covers fetch, optional wait, retry and body reading. Only an explicit HTTP 429 with a valid Retry-After (nonnegative integer seconds or canonical IMF-fixdate with a valid calendar date and matching weekday; past valid dates mean zero delay) may repeat once, when the wait is at most two seconds and fits inside the remaining deadline. A final throttle maps to 503 with the valid delay rounded up to at least one second. Missing or unusable delays and local saturation use two seconds. There is no automatic replay of ambiguous network errors, timeouts, 5xx, permanent client failures or invalid output. Check the draft, wait for the indicated interval and retry manually when appropriate.

Application request logs contain only severity, category, generated request ID, route template, status and elapsed milliseconds. Limiter diagnostics use fixed service categories. Never log headers, bodies, provider errors, cookies, tokens, session markers, personal identifiers or transcripts. Leave dependency debug logging disabled and configure any external proxies and tracing separately. See [assistant monitoring](MONITORING.md) for the separate usage event, catalog IDs and aggregate access.

Run `npm test -- server/assistant-security.test.ts server/assistant-service.test.ts server/conversations.test.ts`, `npm run test:contract` and `npx playwright test tutor` using [disposable PostgreSQL](TESTING.md#reproduce-locally). The [Windows mock walkthrough](ASSISTANT_WINDOWS.md) requires no provider account. Business coverage remains a separate four-module check.

## Server settings

Set these in the backend process before startup. Restart after changes.

| Variable | Value |
|---|---|
| AI_ASSISTANT_ENABLED | Only exact true enables the feature. Defaults to false. |
| OPENAI_API_KEY | Required when enabled. Use a restricted Responses Write key. |
| OPENAI_MODEL | Required when enabled. The example uses the owner-tested gpt-6-luna. |
| AI_REQUEST_TIMEOUT_MS | Integer 1000–60000, default 20000 including body reading. |
| AI_USER_LIMIT | Positive integer, default 12 assistant POSTs per minute per learner. |
| AI_IP_LIMIT | Positive integer, default 40 assistant POSTs per minute per IP. Invalid rate settings fail startup. |
| AI_MAX_CONCURRENT | Integer 1–64, default 10 active provider operations. |
| AI_MAX_OUTPUT_TOKENS | Integer 16–2048, default 512 including reasoning. |

Missing provider settings and invalid provider bounds leave other routes operational. Credential validity and model access can only be confirmed by the provider. For future Render Docker or Azure App Service releases, inject the key through protected runtime settings (Azure Key Vault reference where available). Keep it out of VITE_ variables, build arguments, images, CI output and request tracing. Leave the feature disabled until cost, privacy and release approval.

## Tutor v2.1 and UI contract

Without conversation headers each turn stands alone. The UI can send `{"message":"What should I review?","scenario":"next","topic_id":"1"}` using an actual catalog topic ID. Clear the selection when switching courses. Omit both optional fields for a general hint without a database lookup. Extra fields including learner IDs, history and progress are rejected. Unknown scenarios, missing required topics and unsupported topics return 400 when enabled.

| Scenario | Selection and teaching rule |
|---|---|
| hint (default) | Topic optional. Give one clue and a check question. Ask for clarification if needed. |
| mistake | Topic required. Discuss a possible cause for the most recent error in the window. Ask for a diagnostic if none exists. |
| concept | Topic required. Explain the selected concept with a contrasting practice example, adapt to recent recorded results and ask a conceptual understanding question without revealing the diagnostic solution. |
| next | Topic required. Explain only the latest attempt’s persisted recommendation. After a correct result or without a target, acknowledge there is no recorded next topic. Start with a diagnostic for empty history. |

For hint, mistake and concept, the shared instructions in server/assistant-prompt.ts set subject and teaching style first, isolate untrusted JSON next, then reserve assessment authority for recorded results. Only a fixed scenario instruction is appended to Responses instructions. The JSON input carries the trimmed message and progress (null for a general hint).

The client supplies only a positive decimal PostgreSQL BIGINT topic_id string for context. Course and exercise IDs are rejected as input. The read-only query resolves an active PYTHON or LITHUANIAN course through the topic and joins exercises by topic and attempts by authenticated learner. Other courses and missing topics fail with 400 before inference. The query orders by submission time then attempt ID descending and limits history to five rows. It follows the recommendation persisted by submitDiagnosticAttempt for the same attempt and course. The query resolves the stored rule against the current target and title. Renames or changes to rule mappings can change the displayed target because there is no historical snapshot. If multiple saved relationships exist, current priority then rule ID break ties. It never searches for a replacement rule or calculates mastery. The shared query reads bounded exercise and target data internally for all scenarios. Narrower per-scenario SQL is a possible optimization.

Each topic-scoped model input includes course code and topic title. Titles are at most 150 database characters. Additional fields depend on the scenario.

- hint sends recentResults, up to five correctness flags newest first, empty without attempts.
- mistake sends mistake, the newest incorrect exercise prompt in that window (first 300 PostgreSQL characters, additionally capped at 300 UTF-16 units without splitting a surrogate pair), or null. A cause can only be a hypothesis.
- concept sends recentResults, up to five correctness flags newest first, empty without attempts. The template uses this evidence to adapt the explanation without inferring mastery.
- next uses the server template explainNext in server/assistant-service.ts. No model request is made. The assistant feature flag and configuration checks still apply.

### Official recommendation for AI-04

Every successful request with topic_id returns recommendation. Only this top-level field is authoritative for the selected topic. When the latest attempt is incorrect and has a same-course target, the server returns its decimal string topic_id and title. For example, a next response could be

```json
{"text":"Your latest attempt was incorrect. Review Type Conversion, then retry the exercise.","usage":null,"recommendation":{"topic_id":"2","title":"Type Conversion"}}
```

With no attempts, the response to next is

```json
{"text":"No recommendation yet. Try a diagnostic exercise on this topic first.","usage":null,"recommendation":null}
```

A correct latest attempt or a missing target also returns null, with distinct guidance to practice or retry. No earlier target is reused. For next, text always comes from the server and usage is null. For hint, mistake and concept the same official field accompanies advisory text. Never parse text for a destination, grade or mastery. Clear stale selections when the topic changes or the target is null. Without topic_id the AND-29 response remains exactly text and usage. Absence of the field means no lookup occurred.

Generated responses cannot set official fields. The service builds a fresh response and replaces detected assessment or next-topic claims with a neutral question, retaining usage when available. This display check uses limited English patterns and can miss paraphrases or other languages and reject legitimate explanations. It cannot certify truthfulness or injection resistance. Even if it misses a contradiction, the next template and official fields never depend on generated prose. The server supplies no provider tools or assessment writes.

No client history, learner ID, attempt ID or stored answers are copied into input. Free text can still contain personal details. Use synthetic data only. The window cannot establish mastery. A generated suggestion may be wrong and never updates the stored recommendation. Display it as advisory plain text alongside the deterministic result.

This addresses prompt and context evidence in the [AND-27 Stage 4 audit](../AI_ASSISTANT_ASSESSMENT_AUDIT.md). Mock checks cover request construction and isolation. They do not measure live teaching quality or establish an official grade.

## HTTP contract

Send application/json with a required nonblank string field, message, up to 2000 UTF-16 code units before trimming. Include the signed-in session cookie and matching Origin. See [OpenAPI](openapi.json). An illustrative 200 response is

```json
{"text":"Example","usage":{"input_tokens":2,"output_tokens":1,"total_tokens":3}}
```

Usage is null if counts are absent, negative, inconsistent or unsafe integers. Treat generated text as untrusted. Errors use the existing status=error and message envelope. Invalid input returns 400, missing session 401, rejected origin 403, overlap or invalidated work 409, unsafe messages 422 and local limits 429. Disabled, unconfigured and upstream throttled requests return 503 with distinct messages. Upstream authorization failures, outages, incomplete, refused, malformed or empty output return 502. Local timeout returns 504. Only the bounded 429 policy above allows a retry. The display safeguard only handles successful responses. Use X-Request-ID to correlate failures without recording prompts or provider bodies.

## Owner-only application smoke test

1. Follow the [local setup](../../README.md#run-the-synthetic-assessment-locally) for Node 24, PostgreSQL and loopback OIDC. Keep the key out of the frontend environment. In the backend terminal only, set AI_ASSISTANT_ENABLED=true and OPENAI_MODEL=gpt-6-luna and inject OPENAI_API_KEY privately from a secret manager. Start npm run server:dev in that terminal.
2. Sign in as demo-assessor at http://127.0.0.1:5173. If you approve one potentially billable call, run this once in that page's developer console. No key or copied cookie is needed.

```js
const response = await fetch('/api/assistant', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ message: 'Explain a Python list in one sentence.' })
})
const result = await response.json()
console.log(response.status, response.headers.get('x-request-id'), Boolean(result.text?.trim()), result.usage)
```

3. Check for 200, a request ID, nonempty text and usage if supplied. Record the commit, model, status, request ID, nonempty-text check, token counts and backend duration. Omit prompts, generated text and credentials. Stop the backend, remove the secret and enable flag from the process environment and restart disabled. A valid signed-in request should now return 503 without contacting OpenAI.

## Owner-verified local application results

On December 20, 2026, the owner approved and ran the live smoke test through `POST /api/assistant` at commit `5d355f0d0eb9a0d8e99e8b8a796814e47317cb54` with model `gpt-6-luna`.

| Local request | HTTP result | Request ID |
|---|---|---|
| Signed in, assistant enabled | 200, nonempty generated text confirmed | `9a8ed062-8187-468a-9ac9-1d2db0c6a3f8` |
| Anonymous | 401, Sign-in required | `8ebeb371-a53c-47a3-8e55-552f6fd3320f` |
| Signed in again after restart with assistant disabled | 503, Assistant disabled | `e7c65d2c-01cc-4f3e-9331-002f3a7b8d71` |

The successful request used 14 input tokens and 21 output tokens (35 total). Backend request duration was 2649 ms.

The owner restarted the backend with `AI_ASSISTANT_ENABLED=false`, removed `OPENAI_API_KEY` from the backend PowerShell environment and confirmed its absence. The Git working tree was clean.

This verifies the local AND-29 backend path. The December 18 standalone test verified provider connectivity only. Automated unit and contract checks use synthetic responses. Production enablement and the full AI Assistant assessment remain outside this verification.

## Follow-up

AI-06 evaluates dialogues. AI-07 adds cost and usage controls beyond the shared limits. AI-08 assembles assessment evidence. AI-09 handles deployment. Generated text never determines grades or changes recommendations.
