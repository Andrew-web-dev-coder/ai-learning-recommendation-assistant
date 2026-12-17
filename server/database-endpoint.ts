import { Socket } from 'node:net';

export function databaseEndpoint(env: NodeJS.ProcessEnv) {
  const host = env.DB_HOST ?? 'localhost';
  const port = Number(env.DB_PORT ?? 5432);
  const name = env.RENDER_DB_TLS_NAME;
  if (env.RENDER_INGRESS !== '1' || !name) return { host, port };

  // pg derives TLS SNI and the verified identity from host. Route only
  // the underlying TCP socket to private DNS, including on reconnect.
  if (!/^dpg-[a-z0-9-]+$/.test(host) || name !== `${host}.frankfurt-postgres.render.com`) {
    throw new Error('Expected the matching Frankfurt database TLS name');
  }
  return {
    host: name, port,
    stream: () => {
      const socket = new Socket();
      const connect = socket.connect.bind(socket);
      socket.connect = () => connect(port, host);
      return socket;
    },
  };
}
