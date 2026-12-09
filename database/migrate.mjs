import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import pg from 'pg';

const filenames = ['001_initial_schema.sql', '002_indexes.sql', '003_assessor_identities.sql', '004_stable_exercise_identity.sql'];
const ledger = 'assessment_migrations.applied';
const reference = 'assessment_baseline_reference';

async function readMigrations() {
  return Promise.all(filenames.map(async filename => {
    const source = (await readFile(new URL(`./migrations/${filename}`, import.meta.url), 'utf8'))
      .replaceAll('\r\n', '\n');
    const transaction = /^\s*(?:--[^\n]*\n\s*)*BEGIN\s*;([\s\S]*)COMMIT\s*;\s*$/i.exec(source);
    if (!transaction) throw new Error(`Expected one outer transaction in ${filename}`);
    return {
      version: filename.slice(0, 3),
      checksum: createHash('sha256').update(source).digest('hex'),
      sql: transaction[1],
    };
  }));
}

// Render references relative to their own schema so an exact PostgreSQL clone
// can be compared without reading or rewriting any application rows.
async function describeSchema(db, schema) {
  await db.query(`SET LOCAL search_path TO ${schema}, pg_catalog`);
  const { rows } = await db.query(
    `WITH tables AS (
       SELECT c.oid, c.relname, c.relkind, c.relpersistence, c.relrowsecurity, c.relforcerowsecurity
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = $1 AND c.relkind IN ('r', 'p', 'f')
     )
     SELECT t.relname, t.relkind, t.relpersistence, t.relrowsecurity, t.relforcerowsecurity,
       ARRAY(SELECT jsonb_build_array(a.attname, format_type(a.atttypid, a.atttypmod),
                    a.attnotnull, a.attidentity, a.attgenerated, a.attcollation,
                    pg_get_expr(d.adbin, d.adrelid))
              FROM pg_attribute a LEFT JOIN pg_attrdef d
                ON d.adrelid = a.attrelid AND d.adnum = a.attnum
              WHERE a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum) AS columns,
       ARRAY(SELECT jsonb_build_array(c.conname, c.convalidated, pg_get_constraintdef(c.oid))
              FROM pg_constraint c WHERE c.conrelid = t.oid ORDER BY c.conname) AS constraints,
       ARRAY(SELECT jsonb_build_array(i.indisvalid, i.indisready,
                    replace(pg_get_indexdef(i.indexrelid), ' ON ' || quote_ident($1) || '.', ' ON '))
              FROM pg_index i JOIN pg_class x ON x.oid = i.indexrelid
              WHERE i.indrelid = t.oid ORDER BY x.relname) AS indexes,
       ARRAY(SELECT jsonb_build_array(seq.relname, dep.refobjsubid, s.seqtypid,
                    s.seqstart, s.seqincrement, s.seqmax, s.seqmin, s.seqcache, s.seqcycle)
              FROM pg_depend dep JOIN pg_class seq ON seq.oid = dep.objid
              JOIN pg_sequence s ON s.seqrelid = seq.oid
              WHERE dep.classid = 'pg_class'::regclass AND dep.refclassid = 'pg_class'::regclass
                AND dep.refobjid = t.oid AND dep.deptype IN ('a', 'i') ORDER BY seq.relname) AS sequences,
       ARRAY(SELECT tgname FROM pg_trigger WHERE tgrelid = t.oid AND NOT tgisinternal ORDER BY tgname) AS triggers
     FROM tables t ORDER BY t.relname`, [schema],
  );
  return rows;
}

// The caller supplies an owner connection to the dedicated assessment database.
export async function migrate(db, { adoptThrough } = {}) {
  const migrations = await readMigrations();
  const baseline = adoptThrough === undefined ? 0
    : migrations.findIndex(migration => migration.version === adoptThrough) + 1;
  if (adoptThrough !== undefined && baseline === 0) throw new Error('Use an existing adoption version (001, 002, 003, 004)');

  await db.query('BEGIN');
  try {
    await db.query('SET LOCAL search_path TO pg_catalog, public');
    await db.query("SELECT pg_advisory_xact_lock(hashtext('assessment-schema-migrations'))");
    const { rows: [info] } = await db.query(
      "SELECT pg_encoding_to_char(encoding) AS encoding FROM pg_database WHERE datname = current_database()",
    );
    if (info.encoding !== 'UTF8') throw new Error('Expected a dedicated UTF-8 assessment database');

    const { rows: [state] } = await db.query(`SELECT to_regclass('${ledger}') AS ledger`);
    let applied = [];
    if (state.ledger) {
      if (adoptThrough !== undefined) throw new Error('Migration ledger already exists; omit the adoption option');
      applied = (await db.query(`SELECT version, checksum FROM ${ledger} ORDER BY version`)).rows;
      if (applied.length > migrations.length || applied.some((row, i) =>
        row.version !== migrations[i].version || row.checksum !== migrations[i].checksum)) {
        throw new Error('Migration ledger does not match the repository sequence');
      }
    } else {
      const actual = await describeSchema(db, 'public');
      if (baseline) {
        await db.query(`CREATE SCHEMA ${reference}`);
        await db.query(`SET LOCAL search_path TO ${reference}, pg_catalog`);
        for (const migration of migrations.slice(0, baseline)) await db.query(migration.sql);
        const expected = await describeSchema(db, reference);
        if (JSON.stringify(actual) !== JSON.stringify(expected)) {
          throw new Error('Existing schema differs from the requested baseline; restore or reconcile it before adoption');
        }
        await db.query(`DROP SCHEMA ${reference} CASCADE`);
      } else if (actual.length) {
        throw new Error('Existing tables found; use explicit verified baseline adoption');
      }
      await db.query('CREATE SCHEMA assessment_migrations');
      await db.query('REVOKE ALL ON SCHEMA assessment_migrations FROM PUBLIC');
      await db.query(`CREATE TABLE ${ledger} (
        version text PRIMARY KEY, checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`);
    }

    await db.query('SET LOCAL search_path TO public, pg_catalog');
    for (const [i, migration] of migrations.entries()) {
      if (i < applied.length) continue;
      if (i >= baseline) await db.query(migration.sql);
      await db.query(`INSERT INTO ${ledger} (version, checksum) VALUES ($1, $2)`,
        [migration.version, migration.checksum]);
    }
    await db.query('COMMIT');
    return { adopted: baseline, applied: migrations.length - Math.max(baseline, applied.length) };
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [option, ...extra] = process.argv.slice(2);
  if (extra.length || (option && !/^--adopt-through=\d{3}$/.test(option))) {
    throw new Error('Usage: node database/migrate.mjs [--adopt-through=001|002|003|004]');
  }
  if (!process.env.PGDATABASE || !process.env.PGHOST || !process.env.PGUSER) {
    throw new Error('Supply explicit PGDATABASE, PGHOST and PGUSER for the dedicated database');
  }
  if (process.env.PGHOST !== '127.0.0.1' && process.env.PGSSLMODE !== 'verify-full') {
    throw new Error('Remote migrations require PGSSLMODE=verify-full');
  }
  if (['postgres', 'template0', 'template1'].includes(process.env.PGDATABASE)) {
    throw new Error('Use a dedicated assessment database, not a maintenance database');
  }
  const ca = process.env.PGSSLROOTCERT && await readFile(process.env.PGSSLROOTCERT, 'utf8');
  const ssl = process.env.PGSSLMODE === 'verify-full' ? {
    rejectUnauthorized: true, ...(ca && { ca }),
  } : false;
  const client = new pg.Client({ ssl });
  try {
    await client.connect();
    const result = await migrate(client, { adoptThrough: option?.split('=')[1] });
    console.log(`Schema baseline recorded: ${result.adopted} adopted, ${result.applied} applied`);
  } catch (error) {
    // PostgreSQL diagnostics can include connection or row details.
    if (error?.code === 'P0404') {
      console.error('Migration 004 could not verify the legacy exercise identities. Inspect catalog placement and version-1 rules using database/README.md before retrying or reseeding.');
    } else {
      console.error(error instanceof Error && !error.code ? error.message : 'PostgreSQL migration failed');
    }
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}
