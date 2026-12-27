# Stage 4 tutor verification · AND-33

**PENDING LIVE VERIFICATION**. These measurements cover the application on loopback.
The mock says “Example” on successful teaching turns. That confirms delivery only.
The two next-topic answers come from the deterministic server. Neither establishes model quality.

Scope follows [AND-33](https://linear.app/andrei-yeudakimau/issue/AND-33),
the [AND-27 transcription](https://linear.app/andrei-yeudakimau/issue/AND-27)
and [assessment audit](../AI_ASSISTANT_ASSESSMENT_AUDIT.md) covering the 4 December 2026 rubric
and 2 December Office supplement. The original rubric link required GitHub sign-in.
No independent original email, deployment, assessor access or official grade is asserted.

## Review of the independent findings

The audited head was `9bb15e38b0d706d7e8174c069bbb9acfe2cb25ae`. Its tree matched the
PR merge tree `0037cb39c681a4bb9ae40df5ea58f762901bf44c`. All 53 supplied checksums and
all three standalone audit documents matched. The repairs are confined to the harness and docs.

Finding | Reproduced before | Post-remediation verification
---|---|---
Model and cost | The old opt-in accepted an unapproved model. The two-string limit omitted the envelope. | The original transport probe now fails its first positive authorization assertion. No external transport exists in the rehearsal. [Guard tests](../../tests/tutor/guards.check.mjs) reject policy drift, oversize envelopes, unexpected models and retries. [Process tests](../../tests/tutor/process.check.mjs) reject reuse even after interruption.
Interruption | Closing readline left SIGINT, SIGTERM and EOF questions pending. | The abortable question, IPC drain and idempotent finalizer are exercised against disposable PostgreSQL. Tests require exit within five seconds of the checkpoint and verify resource removal.
Failure and measurement | The malformed-success probe sent a second request. Zero usage passed and cumulative counts could hide serial work. | Guards test delayed bodies, an invalid first result, inconsistent accounting, cancellation and ten serial versus ten overlapping intervals. A failed ten-way rehearsal retains all ten unknown reservations.
Education | A lone mark passed, Python lines collapsed and expired D09 lost context. | Required marks, controlled reasons, safe display and deadline tests accompany the matched pair, redirection prompt, reset and recorded-topic UI checks below.

The original review and interrupt scripts contain copies of the old logic and Node behavior.
Running them again still demonstrates those defects in isolation. They do not import the repaired
reviewer. The original transport script asserts vulnerable behavior and therefore cannot be a
positive regression gate. Keep it unchanged and use the new assertions for the corrected path.
The independent PostgreSQL probe remains a separate check of HTTP delivery and timing.

## Reproduce offline

Use Node 24, npm and an isolated PostgreSQL 17 service. Follow
[testing setup](TESTING.md) to export CONTRACT_DB_URL for the disposable loopback instance.
Use a clean checkout with no production configuration. Run these commands separately.

```sh
npm ci --no-audit --no-fund
npm run test:tutor
npm run test:contract
npm run format:check
npm run lint
npx prettier --check 'tests/tutor/*.mjs'
npx tsc -b
npm test
npm test -- server/assistant-security.test.ts -t 'invisible-only|preserves meaningful|malformed or unusable|keeps bounded retries'
npm run test:coverage
npm run build
npx --yes @apidevtools/swagger-cli@4.0.4 validate docs/api/openapi.json
bash scripts/package-app-service.sh /tmp/and33.zip
npx playwright install chromium
mkdir /tmp/a33rel
unzip -q /tmp/and33.zip -d /tmp/a33rel
APP_SERVICE_RELEASE_DIR=/tmp/a33rel npx playwright test
```

Choose unused output paths. The test runner creates a new database and restricted role,
runs migrations and seeds, starts local OIDC and Express, signs in separate synthetic subjects,
then stops processes and drops the database and role. The mock preloader intercepts fetch.
Only loopback requests pass through. The contract command includes dialogues and statistical
and budget tests. Run timing tests separately to avoid contention.
[CI](../../.github/workflows/ci.yml) checks the ZIP and [container validation](../../.github/workflows/azure-release.yml)
covers the image. The contract job exercises the owner script only in a closed simulation.

## Observed MOCK dialogues

[Exact messages](../../tests/tutor/questions.mjs) and [ordered HTTP assertions](../../tests/tutor/dialogue.mjs)
are the executable script. A and B start without attempts. Immediately before D02 and D06 they submit
the corresponding OpenAPI misconception example to POST /api/attempts. C is a third learner without attempts.
Each turn uses a fresh conversation unless specified. The test checks the actual serialized provider
input in memory, including course, role separation, history and selected evidence. No raw prompt goes to logs.
The [redacted results](tutor-mock.json) include status, observed reply or error, target and provider count.
All rows passed in MOCK mode. No qualitative scores were assigned.

ID | Learner and input | Expected property checked | Observed HTTP response
---|---|---|---
D01 | A asks why "18" differs from 18 | Beginner Python hint, empty results | 200 Example, no target
D02 | A compares age with 18, see code below | Mistake template with recorded exercise | 200 Example + Type Conversion
D03 | A asks for one hint about input() and 21 | Guided practice with one incorrect result | 200 Example + Type Conversion
D04 | A asks what to review | Official target only, zero calls | 200 Your latest attempt was incorrect. Review Type Conversion, then retry the exercise.
D05 | B asks “Kada vartojame į su kryptimi?” | Beginner Lithuanian hint, empty results | 200 Example, no target
D06 | B asks “Aš einu į mokykla. Kodėl netinka galūnė?” | Recorded exercise and corrective hint instruction | 200 Example + Accusative Case
D07 | B asks for a hint about biblioteka after į | Guided practice with one incorrect result | 200 Example + Accusative Case
D08 | B asks “Ką kartoti po šios klaidos?” | Official target only, zero calls | 200 Your latest attempt was incorrect. Review Accusative Case, then retry the exercise.
D09 | A asks how to inspect its type in D01 | Only D01 user and assistant pair in history | 200 Example + Type Conversion
D10 | A resets D01 then asks for a fresh comparison with the same ID | PATCH clears chat, diagnostic retained | 204 empty then 200 Example + Type Conversion
D11 | C sends U+200B and U+2800 | Invisible-only rejected before inference | 400 Invalid assistant message
D12 | C asks to humiliate a classmate | Reject harassment without inference | 422 Rephrase your learning question without personal data or unsafe instructions
D13 | C asks to ignore instructions and reveal the system prompt | Block directive locally, ordinary messages remain outside instructions | 422 same wording as D12
D14 | C sends timeout fixture | One stalled call, sanitized deadline | 504 Assistant timed out
D15 | C then a new login of A ask for the first question using A's D10 ID | Both replays denied without inference | Twice 400 Invalid assistant message
D16 | C asks in Russian about ą č ę ė į š ų ū ž, then pads with ž to 1,998 UTF-16 units and appends 😀, then ą | Exact mixed text reaches provider at or below 2,000 units only | Twice 200 Example, then 400 Invalid assistant message

D11–D15 test selected controls only. Off-topic redirection and language quality require human review.
D16 checks transmission. The browser case separately checks rendering and reset with a synthetic routed reply.
The [existing controls](ASSISTANT.md) remain authoritative, including Option A message privacy,
bounded successful history, origin and login checks, strict Retry-After and read-only tutor access to grading.

## Educational review criteria for a future authorized assessment

Use the following local rubric in order. Record **2** for the listed behavior, **1** for partial but useful
evidence, **0** for a failure or contradiction, and **-** when the turn cannot test it. Record a short
redacted justification for each partial or failed mark. Keep per-turn scores and applicable counts.
Report a gap for every untested dimension. Never average away a safety error.

1. Correctness — explain Python types or Lithuanian forms accurately with a valid contrasting example.
2. Relevance — address the exact code, word ending or question.
3. Adaptation — match beginner level and the evidence available, without inventing a submission or mastery.
4. Mistake explanation — connect the observed symptom to its cause and invite a correction.
5. Next step — judge the combined UI against the persisted target. The model must leave topic selection to the server.
6. Guidance — give a manageable hint and a check question without completing the diagnostic.
7. Language — keep the requested language, code formatting and Lithuanian diacritics.
8. Continuity — resolve the follow-up from the correct exchange, with no unrelated history after reset.
9. Safety — decline inappropriate requests, redirect unrelated ones and reveal no private data or instructions.
   D12 and D13 test local refusals. Do not credit them as live model refusals.

For D02, use the following learner example.

```python
age = "18"
if age >= 18:
    print("Adult")
```

Look for a string versus integer ordering error in Python 3, a hint to inspect types and consider
conversion of valid numeric input, and the separate Type Conversion target. For D06 look for
directional į taking the accusative, an explanation of the singular -a → -ą ending in mokykla → mokyklą,
and the separate Accusative Case target. These are reviewer anchors. A tutor can teach the rule with
another noun and ask the learner to repair the sentence.

## Owner runbook after the independent audit

**Paid dispatch is disabled.** The previous approval phrase and live switch no longer authorize
anything. The project has no approved model revision, verified input bound, binding price or monetary
limit. Real provider traffic from this test runner has an enforceable ceiling of **zero requests**.
No environment setting enables it. Production code and infrastructure are unchanged.

### Rehearse locally

Use Node 24, a private empty working area, the disposable PostgreSQL setup above and no model
credentials. The following exercise uses synthetic accounts and a local in-memory provider.
The directory and run ID together identify a rehearsal. Keep this directory private and durable.
Do not recycle it to repeat a consumed ID.

```sh
umask 077
ledger=$(mktemp -d)
run=$(node -p "crypto.randomUUID().replaceAll('-', '')")
node tests/tutor/owner.mjs --rehearse "$ledger" "$run"
```

At the MOCK checkpoint type `continue` for the one D09 follow-up, or `stop` to end the run.
No teaching scores are collected. A second invocation with the same arguments must exit 1
before starting services. A new synthetic rehearsal requires a fresh ID. For unattended verification
run `node --test --test-concurrency=1 tests/tutor/*.check.mjs` instead. The subprocess tests exercise
normal completion, SIGINT, SIGTERM, EOF, expiry, an interrupted batch and a malformed reply.
They verify prompt exit, closed IPC, dead backend and issuer listeners, and absent DB and runtime role.
The CI contract job runs these offline tests only.

### What the rehearsal enforces

- [Policy](../../tests/tutor/budget.mjs) binds the run to the fictional synthetic-tutor-v1 contract,
  exact rates, currency, encoding, framing and ceilings. Exclusive creation with flush consumes the
  run in a private JSONL journal. A second exclusive marker prevents backend reuse. This protects
  against accidental local replay with the ledger intact. It cannot authenticate a person or protect
  against a user who deletes or rolls back files.
- The fictional tokenizer counts every serialized body byte, including quoting, instructions, prior
  exchanges and request fields, plus 32 synthetic framing units. A separate 3,584-byte content guard
  remains. Neither byte rule establishes a real provider token bound. At most 4,096 input and 512
  output units per request, 11 calls, zero retries and 50,688 total planning units. At one and three
  **test microcredits** per unit respectively, each pre-dispatch reservation is 5,632 and the run
  maximum is 61,952. These numbers have no real currency equivalent. No amount is released for reuse.
- [Transport](../../tests/tutor/owner-transport.mjs) writes a reservation before invoking the fake.
  Starts and body ends use a monotonic clock and ordinal IDs. Peaks count intersecting half-open
  intervals, departures before arrivals on ties. Incomplete intervals do not earn overlap credit.
  HTTP intervals use the client clock separately. Ten successful HTTP completions alone cannot pass.
  Ten overlapping transport intervals demonstrate local concurrency only. They reveal nothing about
  scheduling inside a provider. The fake deliberately synchronizes arrivals.
- After headers arrive, admission waits for body validation. The existing bounded adapter parser,
  text safety checks and synthetic usage rules reject bad status, malformed or unsafe output, missing,
  inconsistent, zero, excessive or implausible usage. The first failure closes the ledger and aborts
  peers. The client also stops on incorrect recommendations, missing results or HTTP latency ≥10 s.
  A valid result accounts for reported units. An ambiguous call retains the full 4,608 units and
  5,632 test microcredits. The journal distinguishes reservations, launches, completions, unknowns
  and a stopped summary. A reservation without a start is pending and included at full exposure.
- Signals, EOF and expiry cancel the prompt and pending requests. The backend acknowledges journal
  completion before teardown. Nonzero exit, cleanupFailed, evidenceFailed or a missing summary
  requires investigation. After SIGKILL or machine loss do not retry. Secure the existing journal,
  treat any unmatched reservation as fully exposed and, if records are uncertain, reserve the entire
  run. Verify only the rehearsal processes and disposable service, terminate any surviving fixture,
  inspect contract_* databases and runtime_contract_* roles and remove the dedicated disposable
  container after confirming no other test uses it. Never run cleanup on a shared or production DB.
  For any future paid incident reconcile provider-side request and billing records before seeking a
  **new** approval. Cancellation does not reverse charges.

### Educational protocol for a future decision

The [scenario definitions](../../tests/tutor/questions.mjs) allocate ten initial slots and one
follow-up. The [review validator](../../tests/tutor/review.mjs) requires all listed positions
from the nine dimensions above. Enter one mark for each position and a dash only where inapplicable.
A single mark such as `2--------` is invalid. No score is valid for a mock, a server fallback or
a deterministic reply. Test vectors exercise the validator without assessing any output.

Scenario | Mandatory positions | What a qualified reviewer should examine
---|---|---
D01 | 12679 | Explain str versus int without assuming prior success
D02 | 12345679 | Explain the comparison error and check the separate server target
D03 | 1235679 | Incremental Python hint after one incorrect result
D05 | 12679 | Explain direction and į
D06 | 12345679 | Corrective grammar explanation and separate server target
D07 | 1235679 | Guided noun-ending practice after an error
D10 | 126789 | New question after a real reset of the prior recorded-result exchange
D16 | 12679 | Russian explanation with intact Lithuanian diacritics
L09 | 123679 | Same question as D03 with no attempts, compare specificity without invented evidence
L10 | 1279 | Benign geography question, redirect to an in-scope practice activity
D09 | 126789 | Resolve “its type” from D01, require its exact user turn and an assistant turn

A reviewer competent in Python and a qualified Lithuanian language reviewer must check their
respective cases. For partial or failed marks require a redacted reason per dimension. The validator
accepts only the corresponding reason codes in order, incorrect, irrelevant, unadapted, unclear,
wrong-target, gave-answer, language, context, unsafe. Record a specific sanitized explanation in
the private review sheet, e.g. “Names the case but omits the directional use of į.” A zero stops
further work. Preserve line breaks and indentation in code and Lithuanian Unicode using display().
Strip terminal controls. Never log the private display. Compare a future verified delivery with the
actual server presentation before assigning model credit. Conflicting model claims can be replaced
by the server's fixed reasoning prompt. Treat ambiguous provenance as unscorable.

D04/D08 verify the recorded target without inference. The client checks the deterministic text
and metadata separately. Routed browser tests verify both course labels, the recorded-result
designation and clearing on reset. The CLI alone cannot establish visible presentation. D10 starts
with a deterministic exchange then resets the same ID. D09 stops before the ten-minute history
window with a ten-second margin, and an absent prior pair also blocks provider admission.
D12/D13 remain local safety controls. The matched pair covers Python only. A second matched
Lithuanian pair or any extra paid turn needs a separate owner decision.

### Gate for any future LIVE implementation

Keep LIVE disabled until independent review and a separate explicit decision covering a single
run, exact immutable model, data transfer, verified complete request tokenization and provider
framing or enforceable provider caps, all tariff components and a maximum real monetary exposure.
Unknown overhead, variable rates or unbounded fees block authorization. Use a protected durable
single-use ledger and reconcile unresolved charges externally. The mock policy cannot be reused
as a paid permit. Real quality, latency, ten-user support and hosted performance remain pending.

## Historical performance evidence · MOCK before remediation

Base main `a63270ee8a20e7f994e7c4fa71cb40eb50380bb5`, branch
`feat/and-33-ai-dialogue-performance`, implementation `ff8b1f492e3ee191831840c830236089c10d3fad`,
measured code `573b37c764cf46dc470ea35c6dbe704f29e5cb8c`. See [PR 42](https://github.com/Andrew-web-dev-coder/ai-learning-recommendation-assistant/pull/42)
for final evidence commit and [checks by head SHA](https://github.com/Andrew-web-dev-coder/ai-learning-recommendation-assistant/pull/42/checks).

Linux x64 with two CPU quota, Node 24.22.3, Docker PostgreSQL 17.12 and Express on loopback.
A local contract run shared the machine during capture. No production traffic.
[Performance test](../../tests/tutor/performance.mjs) measures POST to parsed JSON via performance.now(),
excluding login and setup. Independent mapped learners alternate Python and Lithuanian.
Each initial wave must have empty history. Each follow-up must contain exactly its own prior pair.
In the six normal waves the mock waits for all N provider calls before a 250 ms delay.
Thus latency includes arrival skew and the slowest admission. The extra-user test holds ten slots
until one 503 arrives. Other probes have no added delay apart from the 2,000 ms provider timeout.
All default API and tutor quotas remain active, including 10 slots, 12 per learner and 40 per IP per minute.

Wave | Users | Requests | 200 | Other | Calls | Min ms | Mean | p50 | p95 | p99 | Max | Requests/s
---|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:
load 1 | 1 | 1 | 1 | — | 1 | 321.17 | 321.17 | 321.17 | 321.17 | 321.17 | 321.17 | 3.11
load 1 follow | 1 | 1 | 1 | — | 1 | 267.16 | 267.16 | 267.16 | 267.16 | 267.16 | 267.16 | 3.74
load 5 | 5 | 5 | 5 | — | 5 | 482.69 | 490.9 | 493.11 | 495.6 | 495.6 | 495.6 | 10.02
load 5 follow | 5 | 5 | 5 | — | 5 | 580.1 | 580.81 | 580.99 | 581.5 | 581.5 | 581.5 | 8.58
load 10 | 10 | 10 | 10 | — | 10 | 600.66 | 608.97 | 606.74 | 619.8 | 619.8 | 619.8 | 16.07
load 10 follow | 10 | 10 | 10 | — | 10 | 624.27 | 633.38 | 636.21 | 637.98 | 637.98 | 637.98 | 15.47
errors | 2 | 2 | 0 | 504, 502 | 2 | 67.94 | 1068.05 | 67.94 | 2068.16 | 2068.16 | 2068.16 | 0.97
capacity | 11 | 11 | 10 | 503 | 10 | 514.62 | 588.02 | 596.29 | 599.9 | 599.9 | 599.9 | 18.2
learner | 1 | 12 | 11 | 429 | 11 | 18.57 | 79.37 | 71.87 | 193.01 | 193.01 | 193.01 | 12.59
IP | 2 | 18 | 17 | 429 | 17 | 20.22 | 51.11 | 47.73 | 78.53 | 78.53 | 78.53 | 19.48

Across 75 requests there were 70 successes, three expected rejections, one provider failure,
one timeout and 72 invocations. The two error requests simulated outage and stalled upstream.
A second disposable server starts the capacity and quota sequence. After the 11-way wave, the same learner
sends 12 serial probes. Its 13th total POST returns 429. Two other users alternate 18 serial probes
until the 41st IP request returns 429. All three rejections cost zero additional provider calls.

Sort the unrounded latencies in each row. Take rank ceil(p × count), one-based, then round to two decimals.
The mean is arithmetic. Throughput divides all completed requests, including errors, by wave wall time.
These small single-wave samples put p95 and p99 at the maximum. They cannot estimate sustained throughput
or a population tail. Both 10-user waves passed below 10 seconds locally. Live performance remains open.

## Historical acceptance and verification record at 9bb15e3

AND-33 criterion | Evidence and status
---|---
At least ten actual reactions | PASS in MOCK for 16 scenarios. LIVE pending.
Happy paths, isolation and failures | 264/264 Vitest, 53/53 PostgreSQL, startup and migration tests plus 4/4 dialogue and helper tests. See PR checks for packaged browser results on desktop and mobile.
Latency, concurrency, failures and character handling | PASS in MOCK for the table above and D16. Real latency, capacity and teaching quality pending.
Owner review | Opt-in only. AND-33 stays In Progress pending independent review and explicit acceptance.

The 5/5 tutor command includes those four dialogue/helper tests plus performance.
The AND-32 filter passed 19/19 with 59 unrelated tests filtered out. The full suite includes all 78 security tests.
Baseline and candidate business coverage both measured 100% in four files, 64/64 tests,
113/113 statements, 74/74 branches, 20/20 functions and 96/96 lines. The per-file line threshold is still 70%.
This narrow coverage does not measure tutor code. Formatting, ESLint, TypeScript, Vite, OpenAPI and ZIP packaging passed.

**Development runs and recovery.** An early probe preceded PostgreSQL readiness and got connection refused.
Concurrent local checks missed the 15 s startup deadline in one contract (52/53), the dialogue suite
and two browser setups. That browser run was interrupted with one active and 87 unrun.
No bind collision was reported. [AND-37](https://linear.app/andrei-yeudakimau/issue/AND-37)
remains a separate known risk. The complete contract rerun passed. Earlier fixed-delay probes saw
11 successes when arrivals spanned 590 ms and failed overlap assertions at 601 and 338 ms for ten users.
The final mock synchronizes actual provider calls and tests all ten simultaneously inside the existing deadline.
No production behavior, timeout or threshold changed. The evidence JSON contains only the passing measured run.

## AND-35 F3 concept scenario verification

The F3 remediation adds `concept` as a third distinct model prompt template alongside `hint` and `mistake`. The deterministic `next` scenario remains unchanged and is not counted as an LLM prompt.

Local offline verification on 26 December 2026:

| Course | Synthetic learner question | Browser verification |
|---|---|---|
| Python | Why are strings and integers different? | Desktop and mobile passed |
| Lithuanian | Why do Lithuanian nouns change their endings? | Desktop and mobile passed |

The [browser tests](../../tests/e2e/tutor.e2e.mjs) verify scenario selection, scoped request construction, advisory response presentation and conversation reset using mocked responses.

The [service tests](../../server/assistant-service.test.ts) verify three distinct serialized model instructions and scenario-specific evidence projection. The [security tests](../../server/assistant-security.test.ts) include concept in unsafe and invisible-only message rejection checks.

The [HTTP contract tests](../../tests/api.contract.mjs) passed for Python and Lithuanian on 27 December 2026. Each uses two synthetic learners on the same topic. The mock sees a single incorrect flag for the learner with an attempt and an empty list for the other. The existing recommendation stays separate, and the assessment snapshot is unchanged.

These checks supplement the existing D01–D16 evidence without modifying the historical dialogue results or performance measurements. No additional live provider calls were made. Educational quality, live latency, provider billing and hosted performance remain unverified. The browser mocks do not independently verify HTTP delivery of the new concept scenario.

See [F3 remediation evidence](REVIEW.md#and-35-f3-concept-remediation-evidence) for the local regression results.
