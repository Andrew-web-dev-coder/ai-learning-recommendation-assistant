// Loopback-only development identity provider. The library's development UI
// accepts synthetic usernames without a password. Never deploy this script.
import 'dotenv/config';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { Provider } from 'oidc-provider';

export async function reservePort() {
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  return {
    port: listener.address().port,
    release: () => new Promise(resolve => listener.close(resolve)),
  };
}

export async function availablePort() {
  const reservation = await reservePort();
  await reservation.release();
  return reservation.port;
}

export async function startLocalOidc({ port, appOrigin, clientId, clientSecret, idTokenLifetime, extraSubjects = [] }) {
  const issuer = `http://127.0.0.1:${port}`;
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(appOrigin) || !clientId || !clientSecret) {
    throw new Error('Provide loopback APP_ORIGIN and local OIDC client settings');
  }
  const provider = new Provider(issuer, {
    clients: [{
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uris: [appOrigin + '/api/auth/callback'],
      response_types: ['code'],
      grant_types: ['authorization_code'],
      token_endpoint_auth_method: 'client_secret_post',
    }],
    pkce: { required: () => true },
    ...(idTokenLifetime && { ttl: { IdToken: idTokenLifetime } }),
    async findAccount(_context, subject) {
      if (!['demo-assessor', 'second-assessor', 'uninvited-assessor', ...extraSubjects].includes(subject)) return undefined;
      return { accountId: subject, claims: () => ({ sub: subject }) };
    },
  });
  const server = provider.listen(port, '127.0.0.1');
  await once(server, 'listening');
  return { issuer, close: () => new Promise(resolve => server.close(resolve)) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.env.NODE_ENV !== 'development') throw new Error('Set NODE_ENV=development');
  const { issuer } = await startLocalOidc({
    port: Number(new URL(process.env.OIDC_ISSUER).port),
    appOrigin: process.env.APP_ORIGIN,
    clientId: process.env.OIDC_CLIENT_ID,
    clientSecret: process.env.OIDC_CLIENT_SECRET,
  });
  console.log(`Synthetic identity provider listening at ${issuer}`);
}
