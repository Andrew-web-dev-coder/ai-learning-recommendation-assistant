import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import pg from 'pg';
import { migrate } from '../database/migrate.mjs';
import { contractDatabaseConfig } from './contract-environment.mjs';

const versions = [
  'migrations/001_initial_schema.sql', 'migrations/002_indexes.sql', 'migrations/003_assessor_identities.sql',
];
const legacySeed = '../tests/legacy-reference-seed.sql';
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
  const { rows } = await db.query(`SELECT a.attempt_id, a.exercise_id, a.submitted_answer, a.answer_rule_id,
      r.recommendation_id, r.explanation, r.learner_decision
    FROM attempts a LEFT JOIN recommendations r USING (attempt_id)
    ORDER BY a.attempt_id, r.recommendation_id`);
  assert(rows.length && rows.some(row => row.recommendation_id !== null));
  return rows;
}

async function exerciseCodes(db) {
  return (await db.query('SELECT exercise_id, exercise_code FROM exercises ORDER BY exercise_id')).rows;
}

test('fresh migration initializes PostgreSQL, passes SQL integrity checks and reruns safely', async t => {
  const db = await disposableDatabase(t);
  assert.deepEqual(await migrate(db), { adopted: 0, applied: 4 });
  assert.deepEqual(await ledger(db), ['001', '002', '003', '004']);
  await apply(db, [referenceSeed, demoSeed, 'tests/001_database_integrity.sql', 'tests/002_recommendation_tests.sql']);
  const identities = await exerciseCodes(db);
  assert.deepEqual(identities.map(row => row.exercise_code), ['python-type-mismatch', 'lithuanian-accusative-case']);
  await apply(db, [referenceSeed]);
  assert.deepEqual(await exerciseCodes(db), identities);
  assert.deepEqual(await migrate(db), { adopted: 0, applied: 0 });
});

for (const [prefix, files, remaining] of [
  ['001', versions.slice(0, 1), 3], ['002', versions.slice(0, 2), 2], ['003', versions, 1],
]) {
  test(`verified adoption through ${prefix} preserves existing attempts and decisions`, async t => {
    const db = await disposableDatabase(t);
    await apply(db, files);
    await db.query('ALTER SEQUENCE exercises_exercise_id_seq RESTART WITH 40');
    await apply(db, [legacySeed, demoSeed]);
    await db.query(`UPDATE recommendations SET learner_decision = 'accepted'
      WHERE recommendation_id = (SELECT min(recommendation_id) FROM recommendations)`);
    const snapshot = await learnerHistory(db);
    const attemptSequence = (await db.query('SELECT last_value, is_called FROM attempts_attempt_id_seq')).rows;
    const exerciseSequence = (await db.query('SELECT last_value, is_called FROM exercises_exercise_id_seq')).rows;
    await assert.rejects(migrate(db), /explicit verified baseline adoption/);
    const expected = { adopted: Number(prefix), applied: remaining };
    assert.deepEqual(await migrate(db, { adoptThrough: prefix }), expected);
    assert.deepEqual(await ledger(db), ['001', '002', '003', '004']);
    assert.deepEqual(await learnerHistory(db), snapshot);
    assert.deepEqual(await exerciseCodes(db), [
      { exercise_id: '40', exercise_code: 'python-type-mismatch' },
      { exercise_id: '41', exercise_code: 'lithuanian-accusative-case' },
    ]);
    assert.deepEqual((await db.query('SELECT last_value, is_called FROM attempts_attempt_id_seq')).rows, attemptSequence);
    assert.deepEqual((await db.query('SELECT last_value, is_called FROM exercises_exercise_id_seq')).rows, exerciseSequence);
    assert.deepEqual(await migrate(db), { adopted: 0, applied: 0 });
  });
}

test('schema drift rejects adoption and leaves existing data and metadata untouched', async t => {
  const db = await disposableDatabase(t);
  await apply(db, [...versions, legacySeed, demoSeed]);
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
  assert.deepEqual(await ledger(db), ['001', '002', '003', '004']);
});

test('recorded 003 upgrade, repeated seeding and application adapters preserve stable identity', async t => {
  const db = await disposableDatabase(t);
  await apply(db, versions);
  await db.query(`ALTER SEQUENCE exercises_exercise_id_seq RESTART WITH 9001;
    CREATE SCHEMA assessment_migrations;
    CREATE TABLE assessment_migrations.applied (
      version text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()
    );`);
  for (const file of versions) {
    const source = (await readFile(new URL(`../database/${file}`, import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
    await db.query('INSERT INTO assessment_migrations.applied (version, checksum) VALUES ($1, $2)',
      [file.split('/')[1].slice(0, 3), createHash('sha256').update(source).digest('hex')]);
  }
  await apply(db, [legacySeed, demoSeed]);
  await db.query(`UPDATE exercises SET prompt = convert_from(convert_to(prompt, 'UTF8'), 'WIN1252')
    WHERE exercise_id = 9002;
    INSERT INTO exercises (topic_id, prompt, exercise_type, is_active)
    SELECT topic_id, 'Inactive fixture', 'code', false FROM exercises WHERE exercise_id = 9001;`);
  await db.query("UPDATE exercises SET prompt = 'Updated fixture prompt' WHERE exercise_id = 9001");
  await db.query(`UPDATE recommendations SET learner_decision = 'accepted'
    WHERE recommendation_id = (SELECT min(recommendation_id) FROM recommendations)`);
  const previousHistory = await learnerHistory(db);
  const exerciseSequence = (await db.query('SELECT last_value, is_called FROM exercises_exercise_id_seq')).rows;
  assert.deepEqual(await migrate(db), { adopted: 0, applied: 1 });
  assert.deepEqual(await migrate(db), { adopted: 0, applied: 0 });

  const expectedCodes = [
    { exercise_id: '9001', exercise_code: 'python-type-mismatch' },
    { exercise_id: '9002', exercise_code: 'lithuanian-accusative-case' },
    { exercise_id: '9003', exercise_code: null },
  ];
  assert.deepEqual(await exerciseCodes(db), expectedCodes);
  assert.deepEqual(await learnerHistory(db), previousHistory);
  assert.deepEqual((await db.query('SELECT last_value, is_called FROM exercises_exercise_id_seq')).rows, exerciseSequence);
  const tableCounts = async () => (await db.query(`SELECT
    (SELECT count(*) FROM courses) AS courses,
    (SELECT count(*) FROM topics) AS topics,
    (SELECT count(*) FROM topic_prerequisites) AS prerequisites,
    (SELECT count(*) FROM content_snippets) AS snippets,
    (SELECT count(*) FROM exercise_answer_rules) AS answer_rules,
    (SELECT count(*) FROM recommendation_rules) AS recommendation_rules,
    (SELECT count(*) FROM error_categories) AS categories,
    (SELECT count(*) FROM learners) AS learners`)).rows;
  const previousCounts = await tableCounts();
  await apply(db, [referenceSeed, referenceSeed]);
  assert.deepEqual(await exerciseCodes(db), expectedCodes);
  assert.deepEqual((await db.query('SELECT last_value, is_called FROM exercises_exercise_id_seq')).rows, exerciseSequence);
  assert.deepEqual(await tableCounts(), previousCounts);
  assert.deepEqual(await learnerHistory(db), previousHistory);
  assert.equal((await db.query('SELECT prompt FROM exercises WHERE exercise_id = 9001')).rows[0].prompt,
    'Updated fixture prompt');

  // Load the same adapters as Express against the disposable migrated database.
  const config = contractDatabaseConfig();
  const settings = { DB_HOST: config.host, DB_PORT: String(config.port), DB_NAME: db.database,
    DB_USER: config.user, DB_PASSWORD: config.password, DB_TLS: '' };
  const original = Object.fromEntries(Object.keys(settings).map(key => [key, process.env[key]]));
  Object.assign(process.env, settings);
  const { pool } = await import('../server/db.ts');
  for (const [k, v] of Object.entries(original)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    const { postgresCatalogRepository } = await import('../server/catalog-postgres.ts');
    const { createCatalogService } = await import('../server/catalog-service.ts');
    const { postgresAttemptPersistence } = await import('../server/attempt-postgres.ts');
    const { submitDiagnosticAttempt } = await import('../server/attempt-service.ts');
    const { postgresDecisionRepository } = await import('../server/decision-postgres.ts');
    const { saveDecision } = await import('../server/recommendations.ts');

    const catalog = createCatalogService(postgresCatalogRepository);
    const courses = await catalog.listCourses();
    assert.deepEqual(courses.map(course => course.course_code), ['PYTHON', 'LITHUANIAN']);
    const largeCourseId = '9007199254740993';
    assert.equal(await catalog.listTopics(largeCourseId), null);
    await db.query(`INSERT INTO courses (course_id, course_code, title) OVERRIDING SYSTEM VALUE
      VALUES ($1, 'EMPTY', 'Empty course')`, [largeCourseId]);
    assert.deepEqual(await catalog.listTopics(largeCourseId), []);
    assert.deepEqual(await catalog.listExercises(largeCourseId), []);
    assert((await catalog.listCourses()).some(course => course.course_id === largeCourseId));
    const python = courses[0];
    assert.deepEqual((await catalog.listExercises(python.course_id)).map(row => row.exercise_id), ['9001']);
    assert.deepEqual((await catalog.listTopics(python.course_id)).map(row => row.position), [1, 2]);

    const { rows: [{ learner_id: owner }] } = await db.query("SELECT learner_id FROM learners WHERE learner_code = 'DEMO_LEARNER_001'");
    const { rows: [{ learner_id: other }] } = await db.query("INSERT INTO learners (learner_code) VALUES ('OTHER') RETURNING learner_id");
    const attempt = (exerciseId, submittedAnswer) => submitDiagnosticAttempt(
      postgresAttemptPersistence, { learnerId: owner, exerciseId, submittedAnswer },
    );
    const correct = await attempt(9001, 'I need to convert the string into an integer.');
    assert.equal(correct.kind, 'correct');
    assert.deepEqual((await db.query('SELECT exercise_id, is_correct FROM attempts WHERE attempt_id = $1',
      [correct.attemptId])).rows, [{ exercise_id: '9001', is_correct: true }]);
    const classified = await attempt(9002, 'Į requires the nominative case.');
    assert.equal(classified.kind, 'incorrect');
    const id = classified.recommendation.recommendation_id;
    assert.deepEqual(await saveDecision(postgresDecisionRepository, other, id, 'accepted'), { status: 'missing' });
    assert.deepEqual(await saveDecision(postgresDecisionRepository, owner, id, 'rejected'), {
      status: 'saved',
      recommendation: { recommendation_id: id, attempt_id: classified.attemptId, learner_decision: 'rejected' },
    });
    assert.deepEqual(await saveDecision(postgresDecisionRepository, owner, id, 'accepted'), { status: 'decided' });
  } finally {
    await pool.end();
  }
});

test('edited diagnostics at the original classifier IDs retain both strategies', async t => {
  const db = await disposableDatabase(t);
  await apply(db, [...versions, legacySeed, demoSeed]);
  await db.query("UPDATE exercises SET prompt = 'Reworded: ' || prompt");
  const history = await learnerHistory(db);
  assert.deepEqual(await migrate(db, { adoptThrough: '003' }), { adopted: 3, applied: 1 });
  assert.deepEqual(await exerciseCodes(db), [
    { exercise_id: '1', exercise_code: 'python-type-mismatch' },
    { exercise_id: '2', exercise_code: 'lithuanian-accusative-case' },
  ]);
  assert.deepEqual(await learnerHistory(db), history);
  await apply(db, [referenceSeed, referenceSeed]);
  assert.equal((await exerciseCodes(db)).length, 2);
  assert.deepEqual(await learnerHistory(db), history);
});

const rollbackCases = [
  {
    name: 'duplicate legacy prompt',
    change: `INSERT INTO exercises (topic_id, prompt, exercise_type)
      SELECT topic_id, prompt, exercise_type FROM exercises WHERE exercise_id = 1`,
    message: /cannot uniquely verify python-type-mismatch/,
  },
  {
    name: 'canonical prompt and conflicting rule evidence on different rows',
    change: `WITH duplicate AS (
        INSERT INTO exercises (topic_id, prompt, exercise_type)
        SELECT topic_id, 'Edited duplicate', exercise_type FROM exercises WHERE exercise_id = 1
        RETURNING exercise_id
      )
      INSERT INTO exercise_answer_rules (exercise_id, rule_version, expected_answer, error_category_id)
      SELECT duplicate.exercise_id, ar.rule_version, ar.expected_answer, ar.error_category_id
      FROM duplicate CROSS JOIN exercise_answer_rules ar
      WHERE ar.exercise_id = 1 AND ar.rule_version = 1`,
    message: /cannot uniquely verify python-type-mismatch/,
  },
  {
    name: 'edited prompt and unrecognizable rule',
    change: `UPDATE exercises SET prompt = 'Edited prompt' WHERE exercise_id = 1;
      UPDATE exercise_answer_rules SET expected_answer = 'Edited rule' WHERE exercise_id = 1`,
    message: /cannot uniquely verify python-type-mismatch/,
  },
  {
    name: 'previously classified exercise moved outside the verified catalog coordinates',
    change: `UPDATE exercises SET topic_id = (SELECT topic_id FROM topics WHERE topic_code = 'TYPE_CONVERSION')
      WHERE exercise_id = 1`,
    message: /cannot preserve the legacy classifier mapping/,
  },
];

for (const { name, change, message } of rollbackCases) {
  test(`${name} rolls back migration 004 atomically`, async t => {
    const db = await disposableDatabase(t);
    await apply(db, [...versions, legacySeed, demoSeed]);
    await db.query(change);
    const history = await learnerHistory(db);
    const exercises = (await db.query('SELECT * FROM exercises ORDER BY exercise_id')).rows;
    const sequence = (await db.query('SELECT last_value, is_called FROM exercises_exercise_id_seq')).rows;
    await assert.rejects(migrate(db, { adoptThrough: '003' }), { code: 'P0404', message });
    assert.equal((await db.query("SELECT to_regnamespace('assessment_migrations') AS ledger")).rows[0].ledger, null);
    assert.equal((await db.query(`SELECT count(*) AS count FROM information_schema.columns
      WHERE table_name = 'exercises' AND column_name = 'exercise_code'`)).rows[0].count, '0');
    assert.deepEqual((await db.query('SELECT * FROM exercises ORDER BY exercise_id')).rows, exercises);
    assert.deepEqual((await db.query('SELECT last_value, is_called FROM exercises_exercise_id_seq')).rows, sequence);
    assert.deepEqual(await learnerHistory(db), history);
  });
}
