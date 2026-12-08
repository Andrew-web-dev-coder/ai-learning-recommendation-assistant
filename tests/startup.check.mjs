import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { reservePort, startLocalOidc } from './local-oidc.mjs';

const root = new URL('../', import.meta.url);

async function startBackend(t, { occupied }) {
  const app = await reservePort();
  let reserved = true;
  t.after(async () => { if (reserved) await app.release(); });
  const origin = `http://127.0.0.1:${app.port}`;
  const clientSecret = randomBytes(32).toString('base64url');
  const issuer = await reservePort();
  await issuer.release();
  const oidc = await startLocalOidc({
    port: issuer.port, appOrigin: origin, clientId: 'assessment', clientSecret,
  });
  t.after(() => oidc.close());

  if (!occupied) {
    await app.release();
    reserved = false;
  }
  const child = spawn(process.execPath, ['server/index.ts'], {
    cwd: root,
    env: {
      ...process.env, NODE_ENV: 'development', PORT: String(app.port), APP_ORIGIN: origin,
      OIDC_ISSUER: oidc.issuer, OIDC_CLIENT_ID: 'assessment', OIDC_CLIENT_SECRET: clientSecret,
      SESSION_SECRET: randomBytes(32).toString('base64url'),
      TRUSTED_PROXY_IP: '', APP_SERVICE_INGRESS: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    signal: t.signal,
  });

  let stdout = '';
  let stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  child.on('error', error => { stderr += error.message; });
  const closed = new Promise(resolve => child.once('close', (code, signal) => resolve({ code, signal, stdout, stderr })));
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await closed;
  });

  return { child, closed, origin, port: app.port };
}

test('Express reports successful startup only after binding the API port', { timeout: 10000 }, async t => {
  const { child, closed, origin, port } = await startBackend(t, { occupied: false });
  const lines = createInterface({ input: child.stdout });
  const startup = (async () => {
    for await (const line of lines) {
      if (line === `Backend running at http://localhost:${port}`) return true;
    }
    return false;
  })();
  const started = await Promise.race([startup, closed.then(() => false)]);
  lines.close();
  assert(started, 'backend exited before reporting a successful bind');
  const response = await fetch(origin, { signal: t.signal });
  assert.equal(response.status, 404);
  await response.text();
});

test('Express reports an occupied port and exits unsuccessfully', { timeout: 10000 }, async t => {
  const { closed, port } = await startBackend(t, { occupied: true });
  const result = await closed;
  assert.equal(result.code, 1, result.stderr);
  assert.equal(result.signal, null);
  assert.doesNotMatch(result.stdout, /Backend running/);
  assert.deepEqual(JSON.parse(result.stderr.trim()), {
    event: 'backend_bind_failed', code: 'EADDRINUSE', host: '127.0.0.1', port,
  });
});
