import assert from 'node:assert/strict';

const site = new URL(process.argv[2] ?? '');
assert.equal(site.href, site.origin + '/', 'Provide the public origin without a path or credentials');
assert.equal(site.protocol, 'https:', 'The deployed origin must use HTTPS');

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
assert.deepEqual(await health.json(), { status: 'ok' });
for (const path of ['/api/health', '/api/courses', '/api/auth/session']) {
  const response = await probe(path, path === '/api/health' ? 200 : 401);
  assert.equal(response.headers.get('cache-control'), 'no-store');
}
await probe('/api/attempts', 401, { method: 'POST', headers: { Origin: site.origin } });
await probe('/api/attempts', 403, { method: 'POST' });
console.log(`${new Date().toISOString()} ${site.origin} passed HTTPS, UI, readiness and anonymous access checks`);
