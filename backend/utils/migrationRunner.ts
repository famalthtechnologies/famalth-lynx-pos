import migrations from './migrations';

export async function runMigrations(db: any, { strict = false } = {}): Promise<void> {
    const lockId = 78451239;
    await db.query(`SELECT pg_advisory_lock(${lockId})`).catch(() => {});
    try {
        await db.query(`
        CREATE TABLE IF NOT EXISTS schema_version (
          version INT PRIMARY KEY,
          applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
      `);

        const [rows]: any = await db.query(
            "SELECT MAX(version) as version FROM schema_version"
        );

        let currentVersion = rows[0]?.version || 0;

        for (const migration of migrations) {
            if (migration.version > currentVersion) {
                console.log("Running migration:", migration.version);
                const stopOnFailure = strict || migration.version >= 146;

                try {
                    await migration.up(db);
                } catch (migErr: any) {
                    if (stopOnFailure) throw new Error(`Migration ${migration.version}: ${migErr.message}`);
                    console.warn(`⚠️ Migration ${migration.version} notice:`, migErr.message);
                    await db.query("ROLLBACK;").catch(() => {});
                }

                try {
                    await db.query(
                        "INSERT INTO schema_version(version) VALUES ($1) ON CONFLICT (version) DO NOTHING",
                        { bind: [migration.version] }
                    );
                } catch (error) {
                    if (stopOnFailure) throw error;
                }

                currentVersion = migration.version;
            }
        }
    } finally {
        await db.query(`SELECT pg_advisory_unlock(${lockId})`).catch(() => {});
    }
}

(runMigrations as any).default = runMigrations;
(runMigrations as any).runMigrations = runMigrations;
module.exports = runMigrations;
export default runMigrations;
