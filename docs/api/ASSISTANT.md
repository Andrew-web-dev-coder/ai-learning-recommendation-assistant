# Optional assistant backend (AND-29 and AND-30)

POST /api/assistant follows the existing /api resource convention. It accepts a single message without creating a conversation or an assessment attempt. The route runs after the IP limit, origin check, mapped assessor session, subject write limit and 64 KiB JSON parser. It shares the request ID, structured route events and HTTP error catalog.

The service in server/assistant-service.ts validates input and invokes an injected LlmProvider. The OpenAI adapter in server/openai.ts uses Node fetch with a fixed HTTPS endpoint, rejects redirects and sends only the model, versioned instructions, JSON input, output cap and store=false. No tools are supplied. It collects completed assistant output_text parts in order, skipping reasoning items. No learner identifiers, submitted or expected answers from storage, or session credentials go to the model. The provider processes submitted text externally. Use synthetic data only. Disabling storage of the response does not guarantee zero provider retention.

## Server settings

Set these in the backend process before startup. Restart after changes.

| Variable | Value |
|---|---|
| AI_ASSISTANT_ENABLED | Only exact true enables the feature. Defaults to false. |
| OPENAI_API_KEY | Required when enabled. Use a restricted Responses Write key. |
| OPENAI_MODEL | Required when enabled. The example uses the owner-tested gpt-6-luna. |
| AI_REQUEST_TIMEOUT_MS | Integer 1000–60000, default 20000 including body reading. |
| AI_MAX_OUTPUT_TOKENS | Integer 16–2048, default 512 including reasoning. |

Missing required settings and invalid bounds leave other routes operational. Credential validity and model access can only be confirmed by the provider. For future Render Docker or Azure App Service releases, inject the key through protected runtime settings (Azure Key Vault reference where available). Keep it out of VITE_ variables, build arguments, images, CI output and request tracing. Leave the feature disabled until cost, privacy and release approval.

## Tutor v1 and UI contract

Each turn stands alone. The UI can send `{"message":"What should I review?","scenario":"next","topic_id":"1"}` using an actual catalog topic ID. Clear the selection when switching courses. Omit both optional fields for a general hint without a database lookup. Extra fields including learner IDs, history and progress are rejected. Unknown scenarios, missing required topics and unsupported topics return 400 when enabled.

| Scenario | Selection and teaching rule |
|---|---|
| hint (default) | Topic optional. Give one clue and a check question. Ask for clarification if needed. |
| mistake | Topic required. Discuss a possible cause for the most recent error in the window. Ask for a diagnostic if none exists. |
| next | Topic required. Explain only the latest attempt’s persisted recommendation. After a correct result or without a target, acknowledge there is no recorded next topic. Start with a diagnostic for empty history. |

The shared instructions in server/assistant-prompt.ts set subject and teaching style first, isolate untrusted JSON next, then reserve assessment authority for recorded results. Only a fixed scenario instruction is appended to Responses instructions. The JSON input carries the trimmed message and progress (null for a general hint).

The client supplies only a positive decimal PostgreSQL BIGINT topic_id string for context. Course and exercise IDs are rejected as input. The read-only query resolves an active PYTHON or LITHUANIAN course through the topic and joins exercises by topic and attempts by authenticated learner. Other courses and missing topics fail with 400 before inference. The query orders by submission time then attempt ID descending and limits history to five rows. It follows the recommendation persisted by submitDiagnosticAttempt for the same attempt and course. No new rule ranking or mastery calculation runs.

Every contextual payload includes course code and topic title. Titles are at most 150 database characters. Additional fields depend on the scenario.

- hint sends recentResults, up to five correctness flags newest first, empty without attempts.
- mistake sends mistake, the newest incorrect exercise prompt in that window (first 300 PostgreSQL characters, additionally capped at 300 UTF-16 units), or null. A cause can only be a hypothesis.
- next sends correct and recommendation for the newest attempt. Both are null without attempts. A successful latest attempt suppresses earlier targets.

No client history, learner ID, attempt ID or stored answers are copied into input. Free text can still contain personal details. Use synthetic data only. The window cannot establish mastery. A generated suggestion may be wrong and never updates the stored recommendation. Display it as advisory plain text alongside the deterministic result.

This addresses prompt and context evidence in the [AND-27 Stage 4 audit](../AI_ASSISTANT_ASSESSMENT_AUDIT.md). Mock checks cover request construction and isolation. They do not measure live teaching quality or establish an official grade.

## HTTP contract

Send application/json with a required nonblank string field, message, up to 2000 UTF-16 code units before trimming. Include the signed-in session cookie and matching Origin. See [OpenAPI](openapi.json). An illustrative 200 response is

```json
{"text":"Example","usage":{"input_tokens":2,"output_tokens":1,"total_tokens":3}}
```

Usage is null if counts are absent, negative, inconsistent or unsafe integers. Treat generated text as untrusted. Errors use the existing status=error and message envelope. Invalid input returns 400, missing session 401, rejected origin 403 and local limits 429. Disabled, unconfigured and upstream throttled requests return 503 with distinct messages. Upstream authorization failures, outages, incomplete, refused, malformed or empty output return 502. Local timeout returns 504. There is no automatic retry or fallback answer. Use X-Request-ID to correlate failures without recording prompts or provider bodies.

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

AI-04 adds chat UI and history. AI-05 covers deeper security and injection defenses. AI-06 evaluates dialogues. AI-07 adds cost and usage controls beyond the shared limits. AI-08 assembles assessment evidence. AI-09 handles deployment. Generated text never determines grades or changes recommendations.
