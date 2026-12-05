import assert from 'node:assert/strict';

const site = URL.parse(process.argv[2] ?? '');
if (!site || site.protocol !== 'https:' || site.href !== site.origin + '/') {
  throw new Error('Provide the public HTTPS origin without a path or credentials');
}

async function probe(path, status, options) {
  const response = await fetch(new URL(path, site), {
    ...options, redirect: 'manual', signal: AbortSignal.timeout(30_000),
  });
  assert.equal(response.status, status, path);
  return response;
}

for (const path of ['/', '/courses']) {
  const response = await probe(path, 200);
  assert.match(response.headers.get('content-type') ?? '', /^text\/html\b/);
}
const health = await probe('/api/health', 200);
const readiness = await health.json().catch(() => null);
if (readiness?.status !== 'ok' || Object.keys(readiness).length !== 1) {
  throw new Error('Unexpected public readiness payload');
}
for (const path of ['/api/health', '/api/courses', '/api/auth/session']) {
  const response = await probe(path, path === '/api/health' ? 200 : 401);
  assert.equal(response.headers.get('cache-control'), 'no-store');
}
await probe('/api/attempts', 401, { method: 'POST', headers: { Origin: site.origin } });
await probe('/api/attempts', 403, { method: 'POST' });
console.log(`${new Date().toISOString()} ${site.origin} passed HTTPS, UI, readiness and anonymous access checks`);
