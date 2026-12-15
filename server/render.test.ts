import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { Socket } from 'node:net';
import express from 'express';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { configureHosting } from './hosting.ts';
import { configureAccess } from './access.ts';
import { databaseEndpoint } from './database-endpoint.ts';

vi.mock('node:fs', async importOriginal => ({
  ...await importOriginal<typeof import('node:fs')>(), accessSync: vi.fn(),
}));
vi.mock('openid-client', async importOriginal => {
  const oidc = await importOriginal<typeof import('openid-client')>();
  return { ...oidc, discovery: async () => new oidc.Configuration({
    issuer: 'https://id.example', authorization_endpoint: 'https://id.example/login',
  }, 'fixture') };
});

beforeEach(() => {
  process.argv.push('--serve-frontend');
  for (const [key, value] of Object.entries({
    RENDER: 'true', RENDER_INGRESS: '1', RENDER_PROXY_IPS: '127.0.0.1',
    APP_SERVICE_INGRESS: '', TRUSTED_PROXY_IP: '', NODE_ENV: 'production', PORT: '10000',
    DB_TLS: 'require', DB_HOST: 'dpg-test-a', DB_USER: 'assessment_runtime',
    DB_PASSWORD: 'fixture', DB_NAME: 'fixture', APP_ORIGIN: 'https://app.example',
    OIDC_ISSUER: 'https://id.example', OIDC_CLIENT_ID: 'fixture', OIDC_CLIENT_SECRET: 'fixture',
    SESSION_SECRET: randomBytes(32).toString('base64url'), API_IP_LIMIT: '1',
  })) vi.stubEnv(key, value);
});
afterEach(() => {
  process.argv.pop();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it.each([
  ['RENDER', ''], ['NODE_ENV', 'development'], ['APP_SERVICE_INGRESS', '1'],
  ['PORT', '65536'], ['TRUSTED_PROXY_IP', '127.0.0.1'], ['RENDER_PROXY_IPS', '0.0.0.0/0'],
  ['DB_TLS', ''], ['NODE_TLS_REJECT_UNAUTHORIZED', '0'], ['DB_USER', 'postgres'],
])('rejects unsafe Render setting %s', (key, value) => {
  vi.stubEnv(key, value);
  expect(() => configureHosting(express())).toThrow();
});

it('keeps loopback as the default even with Render metadata', () => {
  vi.stubEnv('RENDER_INGRESS', '');
  expect(configureHosting(express())).toBe('127.0.0.1');
});

it('connects to private DNS while giving pg the matching verified name', () => {
  const tlsName = 'dpg-test-a.frankfurt-postgres.render.com';
  const env = { ...process.env, RENDER_DB_TLS_NAME: tlsName, DB_PORT: '5432' };
  const endpoint = databaseEndpoint(env);
  expect(endpoint.host).toBe(tlsName);
  const connect = vi.spyOn(Socket.prototype, 'connect').mockReturnThis();
  endpoint.stream!().connect(5432, tlsName);
  expect(connect).toHaveBeenCalledWith(5432, 'dpg-test-a');
  expect(() => databaseEndpoint({ ...env, DB_HOST: 'dpg-other-a' })).toThrow();
});

it.each(['127.0.0.1', '192.0.2.9'])('enforces ingress and access with proxy %s', async proxy => {
  vi.stubEnv('RENDER_PROXY_IPS', proxy);
  const app = express();
  expect(configureHosting(app)).toBe('0.0.0.0');
  await configureAccess(app);
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected TCP');
    const origin = `http://127.0.0.1:${address.port}`;
    expect((await fetch(origin + '/healthz')).status).toBe(204);
    const get = (ip: string, proto = 'https', path = '/api/auth/login') =>
      fetch(origin + path, { redirect: 'manual', headers: {
        'X-Forwarded-For': ip, 'X-Forwarded-Proto': proto,
      } });
    if (proxy !== '127.0.0.1') {
      expect((await get('192.0.2.1')).status).toBe(400);
      return;
    }
    for (const proto of ['http', 'https, http', '']) expect((await get('192.0.2.1', proto)).status).toBe(400);
    expect((await get('invalid')).status).toBe(400);
    const login = await get('203.0.113.1, 192.0.2.1:123');
    expect(login.status).toBe(302);
    expect(new URL(login.headers.get('location')!).searchParams.get('redirect_uri'))
      .toBe('https://app.example/api/auth/callback');
    const cookie = login.headers.get('set-cookie');
    for (const attr of ['__Host-assessor=', 'HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) {
      expect(cookie).toContain(attr);
    }
    expect((await get('203.0.113.2, 192.0.2.1:456')).status).toBe(429);
    expect((await get('192.0.2.2', 'https', '/api/courses')).status).toBe(401);
  } finally {
    server.close();
  }
});
