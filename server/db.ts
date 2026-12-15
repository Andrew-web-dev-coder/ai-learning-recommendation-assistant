
import 'dotenv/config';
import { Pool } from 'pg';
import { databaseEndpoint } from './database-endpoint.ts';
import { logServiceEvent } from './request-events.ts';

export const pool = new Pool({
  ...databaseEndpoint(process.env),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  max: 10,
  connectionTimeoutMillis: 3000,
  idleTimeoutMillis: 30_000,
  statement_timeout: 5000,
  idle_in_transaction_session_timeout: 10_000,
  ssl: process.env.DB_TLS === 'require' ? { rejectUnauthorized: true } : undefined,
  database: process.env.DB_NAME,
});
pool.on('error', () => logServiceEvent('idle_database_client_error'));
