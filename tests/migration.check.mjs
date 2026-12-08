import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import pg from 'pg';
import { migrate } from '../database/migrate.mjs';
import { contractDatabaseConfig } from './contract-environment.mjs';

const versions = [
  'migrations/001_initial_schema.sql', 'migrations/002_indexes.sql', 'migrations/003_assessor_identities.sql',
];
const referenceSeed = 'seeds/001_reference_data.sql';
const demoSeed = 'seeds/002_demo_attempts.sql';

async function disposableDatabase(t) {
  const config = contractDatabaseConfig();
  const database = 'migration_' + randomUUID().replaceAll('-', '');
  const admin = new pg.Client({ ...config, database: 'postgres' });
  await admin.connect();
  let created = false;
  let db;
  t.after(async () => {
    try {
      await db?.end();
      if (created) await admin.query(`DROP DATABASE "${database}" WITH (FORCE)`);
    } finally {
      await admin.end();
    }
  });
  await admin.query(`CREATE DATABASE "${database}" TEMPLATE template0 ENCODING 'UTF8'`);
  created = true;
  db = new pg.Client({ ...config, database });
  await db.connect();
  return db;
}

async function apply(db, files) {
  for (const file of files) {
    await db.query(await readFile(new URL(`../database/${file}`, import.meta.url), 'utf8'));
  }
}

async function ledger(db) {
  const { rows } = await db.query('SELECT version FROM assessment_migrations.applied ORDER BY version');
  return rows.map(row => row.version);
}

async function learnerHistory(db) {
  const { rows } = await db.query(`SELECT a.attempt_id, a.submitted_answer, a.answer_rule_id,
      r.recommendation_id, r.explanation, r.learner_decision
    FROM attempts a LEFT JOIN recommendations r USING (attempt_id)
    ORDER BY a.attempt_id, r.recommendation_id`);
  assert(rows.length && rows.some(row => row.recommendation_id !== null));
  return rows;
}

test('fresh migration initializes PostgreSQL, passes SQL integrity checks and reruns safely', async t => {
  const db = await disposableDatabase(t);
  assert.deepEqual(await migrate(db), { adopted: 0, applied: 3 });
  assert.deepEqual(await ledger(db), ['001', '002', '003']);
  await apply(db, [referenceSeed, demoSeed, 'tests/001_database_integrity.sql', 'tests/002_recommendation_tests.sql']);
  assert.deepEqual(await migrate(db), { adopted: 0, applied: 0 });
});

for (const [prefix, files, remaining] of [
  ['001', versions.slice(0, 1), 2], ['002', versions.slice(0, 2), 1], ['003', versions, 0],
]) {
  test(`verified adoption through ${prefix} preserves existing attempts and decisions`, async t => {
    const db = await disposableDatabase(t);
    await apply(db, [...files, referenceSeed, demoSeed]);
    const snapshot = await learnerHistory(db);
    const sequence = (await db.query('SELECT last_value, is_called FROM attempts_attempt_id_seq')).rows;
    await assert.rejects(migrate(db), /explicit verified baseline adoption/);
    const expected = { adopted: Number(prefix), applied: remaining };
    assert.deepEqual(await migrate(db, { adoptThrough: prefix }), expected);
    assert.deepEqual(await ledger(db), ['001', '002', '003']);
    assert.deepEqual(await learnerHistory(db), snapshot);
    assert.deepEqual((await db.query('SELECT last_value, is_called FROM attempts_attempt_id_seq')).rows, sequence);
    assert.deepEqual(await migrate(db), { adopted: 0, applied: 0 });
  });
}

test('schema drift rejects adoption and leaves existing data and metadata untouched', async t => {
  const db = await disposableDatabase(t);
  await apply(db, [...versions, referenceSeed, demoSeed]);
  const snapshot = await learnerHistory(db);
  await db.query('DROP INDEX idx_attempts_learner_id');
  await assert.rejects(migrate(db, { adoptThrough: '003' }), /differs from the requested baseline/);
  const { rows } = await db.query(`SELECT to_regnamespace('assessment_migrations') AS ledger,
    to_regnamespace('assessment_baseline_reference') AS scratch`);
  assert.deepEqual(rows[0], { ledger: null, scratch: null });
  assert.deepEqual(await learnerHistory(db), snapshot);
});

test('recorded migration checksum mismatch stops before changing the schema', async t => {
  const db = await disposableDatabase(t);
  await migrate(db);
  await db.query("UPDATE assessment_migrations.applied SET checksum = 'changed' WHERE version = '001'");
  await assert.rejects(migrate(db), /ledger does not match/);
  assert.deepEqual(await ledger(db), ['001', '002', '003']);
});
