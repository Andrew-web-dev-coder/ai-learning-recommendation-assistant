import { accessSync, constants } from 'node:fs';
import { isIP } from 'node:net';
import { fileURLToPath } from 'node:url';
import express, { type Express } from 'express';

import { sendHttpError } from './http-errors.ts';
import { routes } from './request-events.ts';

const frontend = fileURLToPath(new URL('../dist/', import.meta.url));

export function configureHosting(app: Express) {
  const serveFrontend = process.argv.includes('--serve-frontend');
  const azure = process.env.APP_SERVICE_INGRESS === '1';

  if (serveFrontend) accessSync(frontend + 'index.html', constants.R_OK);
  const render = process.env.RENDER_INGRESS === '1';
  if (!azure && !render) return '127.0.0.1';
  if (azure && render) throw new Error('Choose one production ingress');
  const platform = render ? 'Render' : 'App Service';
  const instance = render ? process.env.RENDER === 'true' : process.env.WEBSITE_INSTANCE_ID;

  if (!serveFrontend || process.env.NODE_ENV !== 'production' || !instance) {
    throw new Error(render ? 'Render ingress requires a Render production release'
      : 'App Service ingress requires an Azure production release');
  }
  if (process.env.TRUSTED_PROXY_IP || process.env.DB_TLS !== 'require') {
    throw new Error(`${platform} requires verified database TLS and its own ingress configuration`);
  }
  for (const name of ['PORT', 'DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASSWORD']) {
    if (!process.env[name]) throw new Error(`Missing ${name}`);
  }
  const port = Number(process.env.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`Invalid ${platform} PORT`);
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
    throw new Error(`${platform} requires TLS certificate verification`);
  }
  // Azure isolates the worker. Render also permits private network traffic,
  // so restrict the immediate peer before consuming any forwarded headers.
  let trustedPeer: (ip: string) => boolean = () => true;
  if (render) {
    if (process.env.DB_USER !== 'assessment_runtime') throw new Error('Render requires assessment_runtime');
    const proxies = process.env.RENDER_PROXY_IPS?.split(',').map(ip => ip.trim());
    if (!proxies?.length || proxies.some(ip => !isIP(ip))) throw new Error('Invalid RENDER_PROXY_IPS');
    app.set('trust proxy', proxies);
    trustedPeer = app.get('trust proxy fn');
    // Platform liveness probes need no forwarded headers or session.
    app.get('/healthz', (_req, res) => { res.status(204).end(); });
  }
  app.set('trust proxy', (ip: string, hop: number) => hop === 0 && trustedPeer(ip));
  app.use((req, res, next) => {
    if (!trustedPeer(req.socket.remoteAddress ?? '') ||
        (render && !req.get('X-Forwarded-For')?.split(',').at(-1)?.trim())) {
      res.status(400).send('Invalid ingress');
      return;
    }
    const forwarded = req.ip ?? '';
    // Some proxies include the ephemeral source port. Rate limits use the IP alone.
    const hostWithPort = /^(?:\[([\da-f:.]+)\]|([\d.]+)):\d{1,5}$/i.exec(forwarded);
    const clientIp = hostWithPort?.[1] ?? hostWithPort?.[2] ?? forwarded;
    if (req.get('X-Forwarded-Proto') !== 'https' || !req.get('X-Forwarded-For') || !isIP(clientIp)) {
      res.status(400).send('Invalid ingress');
      return;
    }
    req.headers['x-forwarded-for'] = clientIp;
    next();
  });
  return '0.0.0.0';
}

export function mountFrontend(app: Express) {
  // Keep API misses out of the browser router, including authenticated misses.
  app.use('/api', (_req, res) => {
    sendHttpError(res, 'route_not_found');
  });
  if (!process.argv.includes('--serve-frontend')) return;
  app.use(routes.assets, express.static(frontend + 'assets', {
    immutable: true, maxAge: '1y', fallthrough: false,
  }));
  app.use(express.static(frontend, { index: false, redirect: false }));
  app.get(routes.frontend, (_req, res) => {
    res.sendFile(frontend + 'index.html', { cacheControl: false, headers: { 'Cache-Control': 'no-cache' } });
  });
}
