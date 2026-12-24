import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { migrate } from '../database/migrate.mjs';
import { reservePort, startLocalOidc } from './local-oidc.mjs';

const root = new URL('../', import.meta.url);

export function contractDatabaseConfig() {
  const input = process.env.CONTRACT_DB_URL;
  assert(input, 'Set CONTRACT_DB_URL for the disposable PostgreSQL service. See docs/api/TESTING.md.');
  const url = new URL(input);
  assert(
    url.protocol === 'postgresql:' && url.hostname === '127.0.0.1' &&
    url.port && url.username && url.password && url.pathname === '/postgres' &&
    !url.search && !url.hash,
    'Use an explicit loopback postgresql://user:password@127.0.0.1:port/postgres URL.',
  );
  return {
    host: url.hostname, port: Number(url.port),
    user: decodeURIComponent(url.username), password: decodeURIComponent(url.password),
    connectionTimeoutMillis: 5000,
  };
}

export async function startContractEnvironment(context, {
  monitorSubject, monitorEnvFile, serveFrontend, writeLimit = 30, idTokenLifetime, onBackendLine, mockAssistant, extraSubjects, onSample, trial,
  aiUserLimit = 12, aiIpLimit = 40, aiConcurrent = 10,
} = {}) {
  if (monitorEnvFile) assert(mockAssistant && !serveFrontend && !trial);
  const config = contractDatabaseConfig();
  const admin = new pg.Client({ ...config, database: 'postgres' });
  const database = 'contract_' + randomUUID().replaceAll('-', '');
  const runtime = 'runtime_' + database;
  const runtimePassword = randomBytes(32).toString('hex');
  const release = serveFrontend && process.env.APP_SERVICE_RELEASE_DIR;
  const image = serveFrontend && process.env.APP_SERVICE_TEST_IMAGE;
  assert(!(release && image), 'Choose either the extracted release or the container image.');
  const containerName = image ? database.replaceAll('_', '-') : undefined;
  let created = false;
  let runtimeCreated = false;
  let db;
  let server;
  let oidc;
  let serverClosed;
  let serverLog = '';
  let closing;
  const drained = trial && Promise.withResolvers();
  context.after(() => closing ??= teardown());
  async function teardown() {
    try {
      if (image && server && server.exitCode === null) {
        try {
          execFileSync('docker', ['rm', '-f', containerName], { stdio: 'ignore' });
        } catch {
          server.kill();
        }
      }
      if (server) {
        let acknowledged = true;
        if (trial && server.connected) {
          server.send('stop', () => {});
          acknowledged = await Promise.race([drained.promise, delay(1500, false, { ref: false })]);
        }
        if (release && server.pid && server.exitCode === null && server.signalCode === null) {
          process.kill(-server.pid, 'SIGTERM');
        } else {
          server.kill();
        }
        const force = trial && setTimeout(() => server.kill('SIGKILL'), 3000);
        try { await serverClosed; } finally { clearTimeout(force); }
        if (trial && (!acknowledged || server.connected || server.signalCode === 'SIGKILL')) throw Error('Backend teardown failed');
      }
    } finally {
      // Attempt every release even if another resource failed to close.
      const failures = [];
      for (const releaseResource of [
        () => oidc?.close(),
        () => db?.end(),
        () => created && admin.query(`DROP DATABASE "${database}" WITH (FORCE)`),
        () => runtimeCreated && admin.query(`DROP ROLE "${runtime}"`),
        () => admin.end(),
      ]) {
        try { await releaseResource(); } catch (error) { failures.push(error); }
      }
      if (failures.length) throw new AggregateError(failures, 'Fixture cleanup failed');
    }
  }

  await admin.connect();
  // All fixture writes target a newly created database. The maintenance DB only
  // receives CREATE/DROP for the specific database created by this run.
  await admin.query(`CREATE DATABASE "${database}" TEMPLATE template0`);
  created = true;
  db = new pg.Client({ ...config, database });
  await db.connect();
  const identity = await db.query('SELECT current_database() AS name');
  assert.equal(identity.rows[0].name, database);
  await migrate(db);
  await db.query(await readFile(new URL('database/seeds/001_reference_data.sql', root), 'utf8'));

  // Generated identifiers and password contain only known-safe characters.
  await admin.query(`CREATE ROLE "${runtime}" LOGIN PASSWORD '${runtimePassword}'`);
  runtimeCreated = true;
  const grants = await readFile(new URL('database/deployment/runtime-grants.sql', root), 'utf8');
  await db.query(grants.replaceAll(':"DBNAME"', `"${database}"`).replaceAll(':"runtime_role"', `"${runtime}"`));
  const probe = new pg.Client({ ...config, database, user: runtime, password: runtimePassword });
  await probe.connect();
  try {
    await probe.query(await readFile(new URL("database/deployment/verify-runtime.sql", root), "utf8"));
  } finally {
    await probe.end();
  }

  await db.query(`INSERT INTO learners (learner_id, learner_code) OVERRIDING SYSTEM VALUE
    VALUES (9007199254740992, 'DEMO_LEARNER_002')`);

  const reservation = await reservePort();
  const { port } = reservation;
  const origin = `http://127.0.0.1:${port}`;
  const appOrigin = origin;
  const startup = release ? ['run', 'start'] : ['server/index.ts', ...(serveFrontend ? ['--serve-frontend'] : [])];
  if (trial) {
    assert(!mockAssistant && !serveFrontend && trial.file && trial.signal);
    startup.unshift('--import', './tests/tutor/simulation.mjs');
  }
  if (mockAssistant) startup.unshift('--import', './tests/mock-openai.mjs');
  const clientId = 'assessment';
  const clientSecret = randomBytes(32).toString('base64url');
  try {
    const issuer = await reservePort();
    await issuer.release();
    oidc = await startLocalOidc({ port: issuer.port, appOrigin, clientId, clientSecret, idTokenLifetime, extraSubjects });
    await db.query(`INSERT INTO assessor_identities (issuer, subject, learner_id)
      SELECT $1, CASE learner_code WHEN 'DEMO_LEARNER_001' THEN 'demo-assessor' ELSE 'second-assessor' END, learner_id
      FROM learners WHERE learner_code IN ('DEMO_LEARNER_001', 'DEMO_LEARNER_002')`, [oidc.issuer]);
  } catch (error) {
    await reservation.release();
    throw error;
  }
  // npm start is the Azure entry point. Capture and terminate its process group
  // so its Node child exits before the disposable database is dropped.
  const appEnv = {
    AI_MONITOR_ISSUER: oidc.issuer, AI_MONITOR_SUBJECT: monitorSubject ?? '',
    AI_PRICE_MODEL: 'synthetic-tutor-v1', AI_PRICE_DATE: '2026-01-01',
    AI_INPUT_CENTS_PER_MILLION: '100', AI_OUTPUT_CENTS_PER_MILLION: '200',
    AI_ERROR_PERCENT: '20', AI_P95_MS: '10000',
    AI_ASSISTANT_ENABLED: 'false',
    TUTOR_SAMPLE: mockAssistant && onSample ? 'mock' : '',
    AI_USER_LIMIT: String(aiUserLimit), AI_IP_LIMIT: String(aiIpLimit), AI_MAX_CONCURRENT: String(aiConcurrent),
    NODE_ENV: 'development', PORT: String(port),
    APP_ORIGIN: appOrigin, OIDC_ISSUER: oidc.issuer, OIDC_CLIENT_ID: clientId,
    OIDC_CLIENT_SECRET: clientSecret, SESSION_SECRET: randomBytes(32).toString('base64url'),
    TRUSTED_PROXY_IP: '', APP_SERVICE_INGRESS: '', DB_TLS: '', API_WRITE_LIMIT: String(writeLimit), API_IP_LIMIT: '120',
    DB_HOST: config.host, DB_PORT: String(config.port), DB_USER: runtime,
    DB_PASSWORD: runtimePassword, DB_NAME: database,
  };
  if (mockAssistant) appEnv.OPENAI_MODEL = 'synthetic-tutor-v1';
  if (monitorEnvFile) {
    // Omit both inherited and fixture values from the child. Only the app loads the file.
    appEnv.DOTENV_CONFIG_PATH = monitorEnvFile;
    for (const key of ['OPENAI_MODEL', 'AI_PRICE_MODEL', 'AI_PRICE_DATE', 'AI_INPUT_CENTS_PER_MILLION',
      'AI_OUTPUT_CENTS_PER_MILLION', 'AI_ERROR_PERCENT', 'AI_P95_MS']) appEnv[key] = undefined;
  }
  // Linux test runners share the loopback fixtures with the container. No port
  // is published and the synthetic provider is never included in the image.
  const dockerArgs = image && [
    'run', '--rm', '--name', containerName, '--network', 'host',
    ...Object.keys(appEnv).flatMap(name => ['--env', name]),
    image,
  ];
  // Hold the port through OIDC and database setup. Node and Docker need to bind
  // their own listener, so release immediately before starting the process.
  await reservation.release();
  server = spawn(image ? 'docker' : release ? 'npm' : process.execPath, dockerArgs || startup, {
    cwd: release || root,
    detached: Boolean(release),
    env: trial ? {
      ...appEnv, TRIAL_FILE: trial.file, TRIAL_MODE: trial.mode,
      AND33_OWNER: 'simulation-only', OPENAI_MODEL: 'synthetic-tutor-v1', OPENAI_API_KEY: 'fixture-only',
      DOTENV_CONFIG_PATH: '/dev/null', NODE_COMPILE_CACHE: process.env.NODE_COMPILE_CACHE,
    } : { ...process.env, ...appEnv },
    stdio: mockAssistant || trial ? ['ignore', 'pipe', 'pipe', 'ipc'] : ['ignore', 'pipe', 'pipe'],
  });
  if (trial) {
    const stop = () => { if (server.connected) server.send('stop', () => {}); };
    if (trial.signal.aborted) stop();
    else trial.signal.addEventListener('abort', stop, { once: true });
    trial.resources?.({ backend: server.pid, origin, issuer: oidc.issuer, database });
  }
  // Only test preloaders report samples. No test hooks in the production service.
  let calls = 0;
  server.on('message', sample => {
    if (sample === 'drained') drained?.resolve(true);
    else if (typeof sample === 'number') calls = sample;
    else onSample?.(sample);
  });
  let exitStatus;
  let spawnError;
  serverClosed = new Promise(resolve => server.once('close', (code, signal) => {
    exitStatus = { code, signal };
    resolve();
  }));
  server.on('error', error => { spawnError = error.code ?? error.name; });
  for (const stream of [server.stdout, server.stderr]) {
    stream.on('data', chunk => { serverLog = (serverLog + chunk).slice(-8000); });
    if (onBackendLine) createInterface({ input: stream }).on('line', onBackendLine);
  }

  const deadline = Date.now() + 15000;
  let lastProbe = 'not attempted (waiting for the bind confirmation)';
  while (Date.now() < deadline && server.exitCode === null && server.signalCode === null && !spawnError) {
    if (serverLog.includes(`Backend running at http://localhost:${port}`)) {
      const response = await fetch(origin + '/api/health', { signal: AbortSignal.timeout(1000) })
        .catch(error => {
          lastProbe = error.cause?.code ?? error.name;
          return null;
        });
      if (response) {
        lastProbe = `HTTP ${response.status}`;
        if (response.ok) {
          try {
            assert.deepEqual(await response.json(), { status: 'ok' });
          } catch (error) {
            lastProbe += ` (invalid readiness body: ${error.name})`;
            break;
          }
          const disableDatabase = async () => {
            await db.end();
            db = undefined;
            await admin.query(`ALTER DATABASE "${database}" ALLOW_CONNECTIONS false`);
            await admin.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1', [database]);
          };
          return { db, origin, database, appOrigin, disableDatabase, providerCalls: () => calls,
            releaseLoad: () => server.send('release') };
        } else {
          await response.body?.cancel();
        }
      }
    }
    await delay(100);
  }
  if (spawnError || server.exitCode !== null || server.signalCode !== null) await serverClosed;
  const processStatus = spawnError ? `spawn error ${spawnError}`
    : exitStatus ? `code=${exitStatus.code}, signal=${exitStatus.signal}` : 'still running';
  throw new Error(
    `API readiness failed. Child process: ${processStatus}. Last readiness probe: ${lastProbe}.\n`
    + `Backend output:\n${serverLog || '(none)'}`,
  );
}
