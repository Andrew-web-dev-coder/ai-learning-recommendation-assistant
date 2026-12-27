# AI Learning Recommendation Assistant — current diploma MVP

React and TypeScript, Express, PostgreSQL and deterministic recommendations support introductory Python and Lithuanian grammar exercises. The synthetic assessment demo requires individual assessor sign-in. Production hosting is tracked separately.

## Stage 4 · AI assistant review

Start with the [assessment matrix](docs/api/ASSESSMENT.md) for all minimum, advanced, deduction and Office items. [Learner guide and technical walkthrough](docs/api/REVIEW.md) · [Unsent handoff and access checks](docs/api/HANDOFF.md). Production URL and live sign-in await AND-36. Use synthetic data only.

| Criterion | Implementation | How to verify offline |
|---|---|---|
| Beginner tutoring for Python and Lithuanian | [Course chat](src/features/learning/Tutor.tsx) alongside [deterministic grading](server/assessment.ts) | [Learner journeys](tests/e2e/learning.e2e.mjs) and [chat tests](tests/e2e/tutor.e2e.mjs) via `npm run test:e2e` |
| Architecture, model and adaptive progress | [Flow and selection](docs/api/REVIEW.md#architecture) · [context query](server/assistant-context.ts) | Compare no history, an error and a successful retry in [service tests](server/assistant-service.test.ts) |
| Prompt engineering | [Three distinct model templates: hint, mistake and concept](server/assistant-prompt.ts) plus [deterministic next](server/assistant-service.ts) | [Annotated instructions](docs/api/REVIEW.md#prompt-contract) and `npm test -- server/assistant-service.test.ts` |
| Authenticated API, privacy and limitations | [Contract](docs/api/openapi.json) · [guards](docs/api/ASSISTANT.md) | [HTTP suite](tests/api.contract.mjs) via `npm run test:contract` |
| Dialogues, incorrect requests and timing | [D01–D16](docs/api/TUTOR_EVALUATION.md#observed-mock-dialogues) and [additional cases](docs/api/REVIEW.md#dialogue-evidence) | `npm run test:tutor` with mocks. Quality and hosted performance await AND-38 |
| Advanced monitoring | [Protected aggregates, estimates and alerts](docs/api/MONITORING.md) | `npm test -- server/usage.test.ts --reporter=verbose` and [post-merge findings](docs/api/REVIEW.md#monitoring-evidence) |

Use the [disposable database instructions](docs/frontend/TESTING.md#run-locally) for HTTP, tutor and browser tests. Keep the paid runner disabled.

## Start here

- [Frontend architecture, routes, and hosting](docs/frontend/ARCHITECTURE.md)
- [Frontend state management, RTK Query, and recovery](docs/frontend/STATE_MANAGEMENT.md)
- [Frontend UI requirements and verification](docs/frontend/UI_REQUIREMENTS.md)
- [Frontend automated testing and rubric evidence](docs/frontend/TESTING.md)
- [Frontend performance measurements and budgets](docs/frontend/PERFORMANCE.md)
- [Frontend design system](docs/frontend/DESIGN_SYSTEM.md)
- [Frontend accessibility and responsive verification](docs/frontend/ACCESSIBILITY.md)
- [FE-00 frontend baseline audit](docs/frontend/BASELINE_AUDIT.md)
- [Optional course chat, session history, scenarios, learner context, configuration and owner smoke test](docs/api/ASSISTANT.md)
- [API documentation and integration tutorial](docs/api/README.md)
- [OpenAPI 3.0.3 contract](docs/api/openapi.json)
- [Current architecture and request sequences](docs/api/ARCHITECTURE.md)
- Backend routes: `server/index.ts`; deterministic classifier: `server/assessment.ts`
- Database migration: `database/migrations/001_initial_schema.sql`; reference seed: `database/seeds/001_reference_data.sql`

## Run the synthetic assessment locally

1. Install Node 24, dependencies with `npm ci`, and PostgreSQL. Create a fresh UTF-8 database and apply the [schema, migrations and seed](docs/api/README.md#getting-started).
2. Copy [.env.example](.env.example) to `.env` and set your database values. Generate separate values for `OIDC_CLIENT_SECRET` and `SESSION_SECRET` with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`. Keep these values in the ignored file.
3. Run `npm run oidc:dev`, `npm run server:dev`, and `npm run dev` in separate terminals. Open `http://127.0.0.1:5173`, select **Sign in**, enter the synthetic username `demo-assessor` and any placeholder password such as `synthetic`, and complete the consent screen.
4. Try both learning tracks using synthetic answers. Select **Sign out** to end the application session.

The loopback identity provider is included for development and tests. The [security guide](docs/api/SECURITY.md) documents the approved access model and deployment limitations.

## Assistant security evidence

| Criterion | Where implemented | How to verify |
|---|---|---|
| Sign-in, learner isolation, quotas and safe logs | [Assistant security controls](docs/api/ASSISTANT.md#security-and-failure-handling-and-32) | Run `npm run test:contract` on disposable PostgreSQL |
| Protected assistant monitoring and estimates | [JSON view, pricing and alerts](docs/api/MONITORING.md) | Run `npm test -- server/usage.test.ts` and `npm run test:contract` with synthetic fixtures |
| Prompt boundaries, cancellation and provider failures | `server/assistant-service.ts`, `server/openai.ts` | Run `npm test -- server/assistant-security.test.ts` and the [mock walkthrough](docs/api/ASSISTANT_WINDOWS.md) |
| Tutor dialogues and concurrency (MOCK) | [AND-33 evidence and owner procedure](docs/api/TUTOR_EVALUATION.md) | With disposable PostgreSQL run `npm run test:tutor`. Paid verification is disabled. Follow the [offline rehearsal](docs/api/TUTOR_EVALUATION.md#owner-runbook-after-the-independent-audit). |

## Verify the current MVP

Run `npm ci`, `npm test`, `npm run lint` and `npm run build` with Node 24.
For browser checks, install Chromium with `npx playwright install chromium`,
start the disposable PostgreSQL service, then run `npm run test:e2e`.
The command builds the frontend and runs Playwright with isolated same-origin Express
and database fixtures for desktop and mobile Chromium. Use the same
PostgreSQL service for `npm run test:contract`. The testing guide contains the
copyable Docker setup, environment variable, and report commands. [Frontend testing guide](docs/frontend/TESTING.md#run-locally)

The historical practice report below documents an **earlier October 2026 JavaScript-only prototype** and should not be read as describing the current backend.

---

## Archived practice README (October 2026)

A browser-based educational recommendation prototype for EHU AI-Native Practice
2026. It helps a student choose the next JavaScript topic from a learning goal
and self-assessed knowledge, then explains the suggestion and links to material.

## Current MVP and architecture

The MVP contains one JavaScript catalog with five topics: Variables and Data
Types, Functions, Arrays, Objects, and DOM Manipulation. Students select a goal,
mark each topic as **Not started**, **Need practice**, or **Understood**, request
a recommendation, and accept or reject it.

Recommendations are deterministic and rule-based. The engine scans the fixed
sequence through the selected goal and chooses the first topic not understood.
If that entire path is understood, it recommends reviewing the goal topic.
Accept/reject displays feedback; it does not train or change the algorithm.

The stack is React 19, TypeScript 6, Vite 8, CSS, Vitest 5, and ESLint 10.
All application state and computation stay in the browser:

```text
Goal + knowledge levels → recommendation function → topic + explanation + link
                                                        ↓
                                                 accept/reject feedback
```

| Location | Responsibility |
| --- | --- |
| `src/main.tsx` | React entry point |
| `src/App.tsx` | Goal/knowledge inputs, recommendation display, feedback state |
| `src/data/learning.ts` | Topic catalog, initial progress, recommendation rules |
| `src/data/learning.test.ts` | Catalog tests and recommendation scenarios |
| `src/App.css`, `src/index.css` | Styling |
| `.github/workflows/ci.yml` | Node 24 installation, tests, lint, and build |
| `docs/` | Architecture, evaluation, and practice evidence |

## Prerequisites and installation

Use **Node.js 24** (matching CI), its bundled npm, Git, and a modern browser.
No API keys, environment variables, backend services, or database are required.
Internet access is needed to clone and install packages; opening learning
material requires access to `javascript.info`.

```bash
git clone https://github.com/Andrew-web-dev-coder/ai-learning-recommendation-assistant.git
cd ai-learning-recommendation-assistant
node --version
npm --version
npm ci
```

Run all commands below from the repository root. `npm ci` installs the committed
lockfile without updating it. If the default npm cache is unwritable in a cloud
workspace, use the verified alternative:

```bash
npm ci --cache /workspace/.npm-cache --no-audit --no-fund
```

In an existing Codex task, use its isolated checkout; an additional worktree is
unnecessary. Inspect `git status` and preserve any existing changes.

## Local development and verification

```bash
npm run dev
```

Open the local address printed by Vite in your browser. Stop the server with
Ctrl+C. For a fixed-port cloud/internal smoke check, the tested startup command is:

```bash
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

| Command | Purpose |
| --- | --- |
| `npm test` | Run the existing Vitest suite once |
| `npm run lint` | Run ESLint |
| `npm run build` | Run TypeScript project checks and produce Vite output in `dist/` |
| `npm run preview` | Serve an existing production build locally for inspection |

Build before using preview. Preview is a local inspection tool, not a production
hosting service. CI runs installation, tests, lint, and build on pushes to `main`
and pull requests targeting `main`.

## Step-by-step demonstration

These steps describe expected behavior from the current implementation; they
are a manual demo script, not a recorded end-to-end browser test.

1. Start the development server and open the application. Confirm the heading
   **Learning Path Assistant** and goal **DOM Manipulation**.
2. Use the initial knowledge levels: Variables and Data Types = **Understood**,
   Functions = **Need practice**, Arrays = **Understood**, Objects and DOM
   Manipulation = **Not started**.
3. Click **Get my recommendation**. Expect **Functions** and an explanation that
   strengthening this topic will help with the selected goal.
4. Click **Accept**. Expect **Recommendation accepted.** Click **Reject** to see
   **Recommendation rejected. Update your knowledge levels and try again.**
5. Change Functions to **Understood**. The previous recommendation and feedback
   clear. Request another recommendation; expect **Objects**.
6. Click **Open learning material ↗**. It opens the Objects material at
   `https://javascript.info/object` in a new tab; external availability is separate
   from the local application.
7. Mark Objects as **Understood** and request again; expect **DOM Manipulation**.
   Mark DOM Manipulation as **Understood** too and request again; expect the same
   topic with the completed-prerequisites/review explanation.
8. Change the goal to **Functions**, set Variables and Data Types to
   **Need practice**, and request again; expect **Variables and Data Types**.
9. Reload the page. Goal, knowledge levels, and feedback return to their initial
   state; progress is not persisted.

## AND-9 verification record

Executed on 2026-10-24 using Node `v24.19.0` and npm `11.9.0`, against the AND-9
documentation change based on `main` commit
`a8dc21a56c9a5f1189a1be80db163d19ac1a1207`.

| Check | Actual result |
| --- | --- |
| Lockfile installation | `npm ci --cache /workspace/.npm-cache --no-audit --no-fund` passed during this session's environment setup; 178 packages installed |
| `npm test` | Passed: 1 test file, 13 tests (3 catalog checks and 10 recommendation scenarios) |
| `npm run lint` | Passed, no diagnostics |
| `npm run build` | Passed: TypeScript checks and Vite production build |

The test, lint, and build commands were rerun for AND-9. Earlier in this session,
the development server also returned HTTP 200 and expected content for the HTML,
App module, and recommendation module. Those HTTP checks do not establish browser
interaction. The manual demo above, preview command, external material links,
accessibility, and AND-9 remote CI were not independently validated in this run.
The tests establish agreement with predefined rules, not educational effectiveness.

## Final defense package — AND-10

Start with the [package index](docs/AND_10_HANDOFF.md), then review the
[current G0–G4 matrix](docs/FINAL_EVIDENCE_MATRIX.md),
[final report](docs/FINAL_PRACTICE_REPORT.md),
[defense demo](docs/DEFENSE_DEMO.md), and
[presentation source](docs/DEFENSE_PRESENTATION.md). These prepared artifacts
do not establish browser-demo execution, student attestation, university
submission, or official gate approval.

## Project documentation

- [Architecture and data flow](docs/ARCHITECTURE.md)
- [Evaluation method, scenarios, and historical results](docs/EVALUATION_REPORT.md)
- [Practice evidence audit and remaining G0–G4 gaps](docs/PRACTICE_CLOSURE_CHECKLIST.md)
- [Codex/agent workflow and PR evidence](docs/AGENT_WORKFLOW.md)
- [Project passport and hypothesis](docs/PROJECT_PASSPORT.md)
- [Development instructions and human oversight](AGENTS.md)

The practice audit and agent workflow are dated evidence records; their earlier
README/demo gaps describe the state at those dates. This README supplies the
project-specific reproduction guide and demo script, but does not establish a
recorded demo, official practice completion, or supervisor approval of G0–G4.

## Known limitations and missing functionality

- One fixed five-topic JavaScript catalog; no additional courses.
- No LLM or runtime AI agent, backend, database, authentication, or persistent
  learning history. React state resets on reload.
- Knowledge is self-reported; the fixed sequence does not assess actual mastery
  or adapt from accept/reject feedback.
- No automated UI/end-to-end suite, recorded browser demo, or verified public
  deployment is provided by this task.
- No real-student study, comparative baseline, measured educational benefit, or
  structured user-error analysis. The 10/10 scenario result is rule agreement.
- The final report, presentation, historical agent worklog, individual-contribution
  evidence, cloud-resource cost plan, and administrative approvals remain subject
  to the practice audit and human confirmation.

AND-9 changes documentation only. New functionality and official gate decisions
require separate work and responsible human review.

For Frankfurt hosting, follow the [Render deployment guide](docs/RENDER_DEPLOYMENT.md).

See the [Azure container release guide](docs/AZURE_CONTAINER_RELEASE.md) for the approved production architecture, deployment and recovery steps. The [Cloud assessment checklist](docs/CLOUD_ASSESSMENT_CHECKLIST.md) tracks required evidence.
