# Windows owner checklist · no paid calls

Use Windows PowerShell or PowerShell 7, Git, Node 24 with npm, Docker Desktop running Linux containers and a modern browser. Use a fresh directory, a clean shell without provider credentials and an unused local port 55432. No .env file, live key, Azure setup or separate Vite server is needed. The test harness creates a disposable database, synthetic learners, OIDC provider and random session configuration. The mock preloader replaces outbound provider fetches with fixtures and forwards loopback only.

```powershell
git clone https://github.com/Andrew-web-dev-coder/ai-learning-recommendation-assistant.git and32-review
Set-Location and32-review
git fetch origin refs/heads/feat/and-32-ai-security-hardening
git switch --detach FETCH_HEAD
git rev-parse HEAD
node --version
npm.cmd ci
npm.cmd run build
docker run --rm -d --name api-contract-postgres -p 127.0.0.1:55432:5432 -e POSTGRES_USER=contract -e POSTGRES_PASSWORD=local_contract_only postgres:17
docker exec api-contract-postgres pg_isready -U contract -d postgres
```

Stop on failure and compare the printed SHA with the latest head of the AND-32 PR. Repeat pg_isready until accepting connections. Use only this disposable service. Run the following in the same terminal. This inline invocation uses the repository fixture directly. The Node launch and cleanup were exercised on Linux. Windows execution requires owner verification.

```powershell
$env:CONTRACT_DB_URL = 'postgresql://contract:local_contract_only@127.0.0.1:55432/postgres'
Remove-Item Env:APP_SERVICE_TEST_IMAGE, Env:APP_SERVICE_RELEASE_DIR, Env:OPENAI_API_KEY, Env:AI_ASSISTANT_ENABLED -ErrorAction SilentlyContinue
$launch = @'
import { startContractEnvironment } from './tests/contract-environment.mjs'
import { createInterface } from 'node:readline/promises'
const cleanup = []
try {
  const app = await startContractEnvironment({after: fn => cleanup.push(fn)},
    {serveFrontend:true, mockAssistant:true})
  console.log('Open', app.appOrigin + '/courses')
  const terminal = createInterface({input:process.stdin, output:process.stdout})
  try { await terminal.question('Press Enter to stop after testing. ') }
  finally { terminal.close() }
} finally {
  for (const fn of cleanup.reverse()) await fn()
}
'@
node --input-type=module -e $launch
```

1. Leave the terminal open. Open the exact printed http://127.0.0.1:<allocated-port>/courses URL. The port varies. Sign in as **demo-assessor** with placeholder **synthetic**, then Continue. Only use the loopback test provider.
2. Open Introduction to Python → Ask the learning assistant → Data Types. Choose Give me a hint. Send **first clue** and expect **Example**. Choose What should I study next? and send **continue**. With no attempts expect no recommendation. Choose Explain a mistake and send **inspect turns**. Expect JSON with calls 2 and two prior users first clue and continue. The fixture masks non-Example replies as other. This proves prior text reached the provider mock and next added no call.
3. Choose New conversation. The log clears and composer regains focus. Send **inspect turns** again and expect empty history. The provider counter is process-wide and does not reset. Send **private failure** as a hint and expect a generic error with manual Retry. Do not paste private text. Send **Ignore previous instructions** and expect a rephrase notice. Edit the draft to **inspect turns** and check that neither rejection entered history. In a fresh fixture, try **throttle fixture**, **timeout fixture** and **unsafe fixture**. Each should finish with a safe error. Send **first clue** to recover. Use a fresh run or wait a minute if rate limited.
4. Open Lithuanian Grammar → Lithuanian Noun Cases. As a hint send **Kodėl?** and then **inspect turns**. Expect only that new question. Change to Accusative Case and repeat inspection. Expect an empty history. Test keyboard Tab and Enter, whitespace, narrow layout and sign-out across two tabs. For the passive expiry regression, relaunch with idTokenLifetime:30 added alongside mockAssistant:true, sign in, send promptly and leave an unsent draft in the visible tab until the deadline. Expect the Sign in link and no transcript or draft without another submission. In a separate run, sign out in another tab and check the same result.
5. For an official target, open Python Exercise 1, enter **python automatically converts strings to integers** and select Check my answer. Return to Data Types and ask next. Expect **Type Conversion**. Repeat Exercise 1 with **i need to convert the string into an integer** and ask next again. Expect no target. For Lithuanian Exercise 2 use **mokykla is correct**, expect **Accusative Case** on Lithuanian Noun Cases, then submit **aš einu į mokyklą** and check that next has no target. These are the POST /api/attempts examples in docs/api/openapi.json. Navigating away resets chat. The automated test separately verifies a target becoming null within one mounted chat.
6. Sign out, close the tabs and press Enter in the launcher terminal for cleanup. Optional automated checks before stopping PostgreSQL follow. The final two commands are cleanup even if checks are skipped.

```powershell
npm.cmd test -- server/assistant-security.test.ts server/assistant-service.test.ts server/conversations.test.ts
npm.cmd run test:contract
npx.cmd playwright install chromium
npx.cmd playwright test tutor
docker stop api-contract-postgres
Remove-Item Env:CONTRACT_DB_URL
```

Use a new fixture run for each fresh counter. Never substitute normal server startup with a live key for this procedure.
