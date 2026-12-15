'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const migrations = require('../utils/migrations').default;
const runMigrations = require('../utils/migrationRunner');

test('migration lock stays held for schema changes and failed versions are retried', async () => {
    const latest = Math.max(...migrations.map(migration => migration.version));
    let version = latest - 1;
    let held = false;
    let fail = true;
    const lockConnection = {};
    const db = {
        async transaction(run) {
            try { return await run(lockConnection); }
            finally { held = false; }
        },
        async query(sql, options = {}) {
            const statement = sql.trim();
            if (statement.startsWith('SELECT pg_advisory_xact_lock')) {
                assert.equal(options.transaction, lockConnection);
                held = true;
                return [];
            }
            assert.equal(held, true, 'migration queries must run while the lock connection is held');
            if (statement.startsWith('SELECT MAX(version)')) return [[{ version }]];
            if (statement.startsWith('INSERT INTO schema_version')) {
                version = options.bind[0];
            } else if (!statement.startsWith('CREATE TABLE IF NOT EXISTS schema_version') && fail) {
                throw new Error('fixture DDL denied');
            }
            return [];
        },
    };

    await assert.rejects(runMigrations(db, { strict: true }), new RegExp(`Migration ${latest}: fixture DDL denied`));
    assert.equal(held, false);
    assert.equal(version, latest - 1);
    fail = false;
    await runMigrations(db, { strict: true });
    assert.equal(held, false);
    assert.equal(version, latest);
});
