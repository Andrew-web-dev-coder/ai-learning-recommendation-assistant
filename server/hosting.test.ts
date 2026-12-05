import { afterEach, expect, it, vi } from 'vitest';
import express from 'express';
import { once } from 'node:events';
import { configureHosting } from './hosting.ts';

vi.mock('node:fs', async importOriginal => ({
  ...await importOriginal<typeof import('node:fs')>(),
  accessSync: vi.fn(),
}));

afterEach(() => vi.unstubAllEnvs());

it('refuses to open Azure ingress outside an Azure production release', () => {
  vi.stubEnv('APP_SERVICE_INGRESS', '1');
  vi.stubEnv('WEBSITE_INSTANCE_ID', '');
  expect(() => configureHosting(express())).toThrow('App Service ingress requires an Azure production release');
});

it('uses the nearest forwarded address without its source port and requires HTTPS', async () => {
  vi.stubEnv('APP_SERVICE_INGRESS', '1');
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('WEBSITE_INSTANCE_ID', 'fixture');
  vi.stubEnv('TRUSTED_PROXY_IP', '');
  vi.stubEnv('DB_TLS', 'require');
  for (const name of ['DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASSWORD']) vi.stubEnv(name, 'fixture');
  vi.stubEnv('PORT', '3001');
  const app = express();
  process.argv.push('--serve-frontend');
  try {
    vi.stubEnv('NODE_TLS_REJECT_UNAUTHORIZED', '0');
    expect(() => configureHosting(app)).toThrow('App Service requires TLS certificate verification');
    vi.stubEnv('NODE_TLS_REJECT_UNAUTHORIZED', undefined);
    expect(configureHosting(app)).toBe('0.0.0.0');
  } finally {
    process.argv.pop();
  }
  app.get('/', (req, res) => { res.json({ ip: req.ip, secure: req.secure }); });
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected TCP');
    const origin = `http://127.0.0.1:${address.port}`;
    const headers = { 'X-Forwarded-For': '192.0.2.1, [2001:db8::1]:54321', 'X-Forwarded-Proto': 'https' };
    expect(await (await fetch(origin, { headers })).json()).toEqual({ ip: '2001:db8::1', secure: true });
    expect((await fetch(origin, { headers: { ...headers, 'X-Forwarded-Proto': 'http, https' } })).status).toBe(400);
    expect((await fetch(origin, { headers: { 'X-Forwarded-Proto': 'https' } })).status).toBe(400);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
