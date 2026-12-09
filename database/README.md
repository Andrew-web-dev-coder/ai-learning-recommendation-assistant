# PostgreSQL schema and migrations

The application uses Drizzle ORM through the existing node-postgres pool. [The TypeScript mapping](../server/schema.ts) describes the 12 application tables. The numbered SQL files are authoritative for PostgreSQL DDL and grants remain separately managed. The empty legacy `002_indexes_views_functions.sql` is a historical placeholder outside the migration sequence.

## Fresh database

Run the following with Node 24 and lockfile-installed dependencies from the repository. Set the standard `PGHOST`, `PGPORT`, `PGDATABASE`, and `PGUSER` variables for a dedicated UTF-8 assessment database. Use an authorized database owner and inject its credential through the operator's secret store. The runner requires `PGSSLMODE=verify-full` for remote hosts and accepts an approved CA file through `PGSSLROOTCERT`. Loopback is for disposable development/test databases.

```sh
node database/migrate.mjs
psql -X -v ON_ERROR_STOP=1 -f database/seeds/001_reference_data.sql
```

Seed the reference catalog on a fresh database. Reference seeding can be repeated to insert missing canonical rows while preserving existing rows with the same keys. Demo seeds are optional and for synthetic fixtures only. Apply [runtime grants](deployment/runtime-grants.sql) as a separate owner operation and provision approved assessor mappings separately. The API does not run schema migrations, and the runtime role requires neither migration permissions nor access to the ledger. The migration tool runs from an operator checkout. Release ZIPs and images continue to exclude it and the SQL files.

## Adopt an existing database

1. Confirm the dedicated target and PostgreSQL version. Take or verify a restorable backup, schedule a write freeze, and rehearse on a copy. Inventory previously applied SQL, and choose the exact prefix up to `001`, `002`, `003`, or `004`.
2. Run `node database/migrate.mjs --adopt-through=003` for a database with all three baseline migrations already applied. Substitute the actual prefix for an older database. The tool builds a reference schema inside the same transaction and compares public tables, columns, constraints, index definitions and validity, owned sequence definitions, user trigger names and row-security flags. Extra public base tables or schema drift stop adoption. This comparison checks the supported baseline structure. Review ownership, grants, existing rows and release-specific operational changes independently.
3. The tool records the verified prefix and applies any remaining known migrations in one transaction under a transaction-scoped advisory lock. It does not rerun adopted migrations or reseed the database. Verify the learner history, identity sequences, grants and both learning flows before releasing the write freeze.

Migration 004 adds the unique nullable `exercises.exercise_code` used for assessment dispatch. It verifies a built-in exercise by course code, topic code and exercise type plus either the original prompt or the original version-1 explanation with its course-scoped error category. The comparisons recognize known WIN1251 and WIN1252 variants. The migration updates the verified row in place, preserving numeric IDs, learner history and sequences. An existing diagnostic scope with missing or competing evidence fails atomically, as does a previously classifiable exercise at ID 1 or 2 that would lose or change its strategy. Numeric IDs serve only as a regression check.

If migration 004 reports an identity error, use an inspected copy and compare the affected exercises, their version-1 rules and catalog placement against the original reference data. Reconcile conflicting or missing evidence using verified source records, then retry. Keep existing exercise IDs and dependent history. Delay reference seeding and application rollout until migration and both diagnostic flows succeed. A database with a valid ledger through 003 uses the normal migration command to apply 004. Adopting through 004 is for databases where the final migration already ran successfully.

The ledger lives at `assessment_migrations.applied`. Repeat the default command for subsequent runs. It verifies the ordered SHA-256 checksums and applies only new versions. Keep applied files immutable, append versioned SQL and register it in the manifest in `migrate.mjs`. Migrations use one outer BEGIN/COMMIT and must be safe inside a transaction. The tool fails closed on a ledger mismatch. Restore or reconcile drift through an approved operator procedure instead of changing ledger records to force adoption.

See [HTTP and migration tests](../docs/api/TESTING.md) and the [production runbook](../docs/AZURE_CONTAINER_RELEASE.md).
