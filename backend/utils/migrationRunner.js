"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.runMigrations = runMigrations;
const migrations_1 = __importDefault(require("./migrations"));
async function runMigrations(db, { strict = false } = {}) {
    // Keep the lock on one checked-out connection. Migrations still manage their own SQL transactions.
    await db.transaction(async (lockTransaction) => {
        await db.query('SELECT pg_advisory_xact_lock(78451239)', { transaction: lockTransaction });
        await db.query(`
        CREATE TABLE IF NOT EXISTS schema_version (
          version INT PRIMARY KEY,
          applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
      `);
        const [rows] = await db.query("SELECT MAX(version) as version FROM schema_version");
        let currentVersion = rows[0]?.version || 0;
        for (const migration of migrations_1.default) {
            if (migration.version > currentVersion) {
                console.log("Running migration:", migration.version);
                const stopOnFailure = strict || migration.version >= 146;
                try {
                    await migration.up(db);
                }
                catch (migErr) {
                    if (stopOnFailure)
                        throw new Error(`Migration ${migration.version}: ${migErr.message}`);
                    console.warn(`⚠️ Migration ${migration.version} notice:`, migErr.message);
                    await db.query("ROLLBACK;").catch(() => { });
                }
                try {
                    await db.query("INSERT INTO schema_version(version) VALUES ($1) ON CONFLICT (version) DO NOTHING", { bind: [migration.version] });
                }
                catch (error) {
                    if (stopOnFailure)
                        throw error;
                }
                currentVersion = migration.version;
            }
        }
    });
}
runMigrations.default = runMigrations;
runMigrations.runMigrations = runMigrations;
module.exports = runMigrations;
exports.default = runMigrations;
