"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createCompleteBackup = createCompleteBackup;
exports.restoreCompleteBackup = restoreCompleteBackup;
const child_process_1 = require("child_process");
const crypto_1 = require("crypto");
const fs_1 = __importDefault(require("fs"));
const promises_1 = __importDefault(require("fs/promises"));
const os_1 = __importDefault(require("os"));
const path_1 = __importDefault(require("path"));
const promises_2 = require("stream/promises");
const sequelize_1 = require("sequelize");
const pgBinaries_1 = require("../utils/pgBinaries");
const migrationRunner_1 = __importDefault(require("../utils/migrationRunner"));
const archiver = require('archiver');
const unzipper = require('unzipper');
const format = 'FAMALTH_ENTERPRISE_SYSTEM_BACKUP_V2';
const identifier = (value) => '"' + value.replace(/"/g, '""') + '"';
const sqlString = (value) => "'" + value.replace(/'/g, "''") + "'";
function postgresEnv(db) {
    const { host, port, database, username, password } = db.config;
    return {
        ...process.env,
        PGHOST: host,
        PGPORT: String(port || 5432),
        PGDATABASE: database,
        PGUSER: username,
        PGPASSWORD: password || '',
        PGOPTIONS: '',
        PGSSLMODE: db.options?.dialectOptions?.ssl ? 'require' : 'disable',
    };
}
function postgresTool(binary, args, db) {
    return new Promise((resolve, reject) => {
        const child = (0, child_process_1.spawn)((0, pgBinaries_1.findPostgresBinary)(binary), args, {
            env: postgresEnv(db), windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'],
        });
        let errors = '';
        child.stderr.setEncoding('utf8');
        child.stderr.on('data', (chunk) => { errors = (errors + chunk).slice(-4_000); });
        child.on('error', (error) => {
            reject(new Error(error.code === 'ENOENT' ? `Install PostgreSQL client tools on the server (${binary} is required).` : `${binary} could not start: ${error.message}`));
        });
        child.on('close', (code) => {
            if (code === 0)
                resolve();
            else {
                console.error(`[${binary}] ${errors}`);
                reject(new Error(`${binary} failed. See the server log for the PostgreSQL error.`));
            }
        });
    });
}
async function checksum(filePath) {
    const hash = (0, crypto_1.createHash)('sha256');
    for await (const chunk of fs_1.default.createReadStream(filePath))
        hash.update(chunk);
    return hash.digest('hex');
}
const userSchemas = "n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'";
const userTables = `
  SELECT n.nspname AS schema, c.relname AS "table"
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE ${userSchemas} AND c.relkind IN ('r', 'p')
    AND NOT EXISTS (SELECT 1 FROM pg_depend d
      WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')
  ORDER BY n.nspname, c.relname`;
function validManifest(value) {
    return value?.format === format && /^[a-f0-9]{64}$/.test(value.database_sha256) &&
        typeof value.includes_uploads === 'boolean' && Array.isArray(value.tables) &&
        value.tables.length > 0 && value.tables.every((row) => typeof row?.schema === 'string' && row.schema.length > 0 && !row.schema.startsWith('pg_') &&
        row.schema !== 'information_schema' && typeof row.table === 'string' &&
        row.table.length > 0 && typeof row.rows === 'string' && /^\d+$/.test(row.rows));
}
function serverFiles(root) {
    const targets = new Map([
        ['uploads', { target: path_1.default.join(root, 'uploads'), directory: true }],
        ['storage', { target: path_1.default.join(root, 'storage'), directory: true }],
        ['client.json', { target: path_1.default.join(root, 'client.json'), directory: false }],
    ]);
    if (path_1.default.basename(root) !== 'backend') {
        targets.set('backend_uploads', { target: path_1.default.join(root, 'backend', 'uploads'), directory: true });
        targets.set('backend_storage', { target: path_1.default.join(root, 'backend', 'storage'), directory: true });
    }
    return targets;
}
async function createCompleteBackup(activeDb, backupDir, root, includeUploads) {
    const db = activeDb.sequelize || activeDb;
    await promises_1.default.mkdir(backupDir, { recursive: true });
    const temp = await promises_1.default.mkdtemp(path_1.default.join(backupDir, '.full-backup-'));
    const dump = path_1.default.join(temp, 'database.dump');
    const zip = path_1.default.join(temp, 'backup.zip');
    const filename = `famalth-enterprise-backup-${new Date().toISOString().replace(/[:.]/g, '-')}-${(0, crypto_1.randomUUID)()}.zip`;
    const filePath = path_1.default.join(backupDir, filename);
    try {
        const tables = await db.transaction({
            isolationLevel: sequelize_1.Transaction.ISOLATION_LEVELS.REPEATABLE_READ, readOnly: true,
        }, async (transaction) => {
            const options = { type: sequelize_1.QueryTypes.SELECT, transaction };
            const [{ snapshot }] = await db.query('SELECT pg_export_snapshot() AS snapshot', options);
            const records = await db.query(userTables, options);
            for (const entry of records) {
                const [count] = await db.query(`SELECT count(*)::text AS rows FROM ONLY ${identifier(entry.schema)}.${identifier(entry.table)}`, options);
                entry.rows = count.rows;
            }
            if (!records.length)
                throw new Error('The source database has no application tables to back up.');
            await postgresTool('pg_dump', [
                '--format=custom', '--file', dump, '--snapshot', snapshot, '--no-password',
                '--no-publications', '--no-subscriptions',
            ], db);
            return records;
        });
        const manifest = {
            format, created_at: new Date().toISOString(), database_sha256: await checksum(dump),
            tables, includes_uploads: includeUploads,
        };
        const archive = archiver('zip', { store: true });
        archive.on('warning', (error) => archive.destroy(error));
        const written = (0, promises_2.pipeline)(archive, fs_1.default.createWriteStream(zip, { mode: 0o600 }));
        archive.append(JSON.stringify(manifest), { name: 'manifest.json' });
        archive.file(dump, { name: 'database.dump' });
        if (includeUploads) {
            for (const [name, { target, directory }] of serverFiles(root)) {
                if (!fs_1.default.existsSync(target))
                    continue;
                if (!directory)
                    archive.file(target, { name });
                else
                    archive.directory(target, name, (entry) => {
                        if (entry.stats?.isSymbolicLink()) {
                            archive.destroy(new Error('Upload folders must contain regular files and directories.'));
                            return false;
                        }
                        return entry;
                    });
            }
        }
        await Promise.all([archive.finalize(), written]);
        const { size } = await promises_1.default.stat(zip);
        await promises_1.default.rename(zip, filePath);
        return {
            filename, totalRecords: tables.reduce((total, entry) => total + Number(entry.rows), 0),
            sizeBytes: size, downloadUrl: `/api/backup/download/${encodeURIComponent(filename)}`,
        };
    }
    finally {
        await promises_1.default.rm(temp, { recursive: true, force: true });
    }
}
async function mountedDirectories() {
    if (process.platform !== 'linux')
        return [];
    const mountInfo = await promises_1.default.readFile('/proc/self/mountinfo', 'utf8');
    return mountInfo.trimEnd().split('\n').map(line => line.split(' ')[4].replace(/\\([0-7]{3})/g, (_, code) => String.fromCharCode(parseInt(code, 8))));
}
async function installServerFiles(item, entries, mounts) {
    if (item.inPlace) {
        await promises_1.default.mkdir(item.original);
        const existing = await promises_1.default.readdir(item.target);
        const incoming = new Set(fs_1.default.existsSync(item.stage) ? await promises_1.default.readdir(item.stage) : []);
        const realTarget = await promises_1.default.realpath(item.target);
        for (const name of existing) {
            if (name === path_1.default.basename(item.work) && path_1.default.dirname(item.work) === item.target)
                continue;
            const target = path_1.default.join(item.target, name);
            const stage = path_1.default.join(item.stage, name);
            const realChild = path_1.default.join(realTarget, name);
            const containsMount = mounts.some(mount => mount === realChild || mount.startsWith(realChild + path_1.default.sep));
            if (!containsMount) {
                try {
                    await promises_1.default.rename(target, path_1.default.join(item.original, name));
                    item.moved.push(name);
                    continue;
                }
                catch (error) {
                    if (error.code !== 'EXDEV' && error.code !== 'EBUSY')
                        throw error;
                }
            }
            if (!(await promises_1.default.lstat(target)).isDirectory() ||
                (incoming.has(name) && !(await promises_1.default.lstat(stage)).isDirectory())) {
                throw new Error(`Cannot replace mounted path with a file: ${target}`);
            }
            const work = await promises_1.default.mkdtemp(path_1.default.join(target, '.famalth-restore-'));
            const nested = {
                target, stage, work, original: path_1.default.join(work, 'previous'), directory: true,
                swapped: false, hadOriginal: false, inPlace: true, moved: [], installed: [],
            };
            entries.push(nested);
            await installServerFiles(nested, entries, mounts);
            incoming.delete(name);
        }
        for (const name of incoming) {
            const source = path_1.default.join(item.stage, name);
            const destination = path_1.default.join(item.target, name);
            try {
                await promises_1.default.rename(source, destination);
            }
            catch (error) {
                if (error.code !== 'EXDEV')
                    throw error;
                const localCopy = path_1.default.join(item.work, 'incoming');
                await promises_1.default.cp(source, localCopy, { recursive: true, force: false, errorOnExist: true });
                await promises_1.default.rename(localCopy, destination);
            }
            item.installed.push(name);
        }
        return;
    }
    if (fs_1.default.existsSync(item.target)) {
        await promises_1.default.rename(item.target, item.original);
        item.hadOriginal = true;
    }
    if (fs_1.default.existsSync(item.stage)) {
        await promises_1.default.rename(item.stage, item.target);
        item.swapped = true;
    }
}
async function rollBackServerFiles(item) {
    if (item.inPlace) {
        for (const name of item.installed) {
            await promises_1.default.rm(path_1.default.join(item.target, name), { recursive: true, force: true });
        }
        for (const name of item.moved) {
            await promises_1.default.rename(path_1.default.join(item.original, name), path_1.default.join(item.target, name));
        }
        return;
    }
    if (item.swapped)
        await promises_1.default.rm(item.target, { recursive: true, force: true });
    if (item.hadOriginal)
        await promises_1.default.rename(item.original, item.target);
}
async function buildRestoreScript(dumpSql, output, key, prepare, verify) {
    const file = await promises_1.default.open(dumpSql, 'r');
    let size;
    let prepareAt;
    let verifyAt;
    try {
        const stat = await file.stat();
        size = stat.size;
        const window = Math.min(size, 64 * 1024);
        const head = Buffer.alloc(window);
        const tail = Buffer.alloc(window);
        await file.read(head, 0, window, 0);
        await file.read(tail, 0, window, size - window);
        const header = head.toString('latin1');
        const begin = /(?:^|\n)BEGIN;\r?\n/.exec(header);
        const footer = new RegExp('(?:^|\\n)(COMMIT;\\r?\\n\\r?\\n--\\r?\\n-- PostgreSQL database dump complete\\r?\\n--(?:\\r?\\n)+\\\\unrestrict ' + key + '\\s*)$').exec(tail.toString('latin1'));
        if (!header.includes('\\restrict ' + key) || !begin || !footer) {
            throw new Error('PostgreSQL did not generate the expected transactional restore script.');
        }
        prepareAt = begin.index + begin[0].length;
        verifyAt = size - window + footer.index + footer[0].length - footer[1].length;
        if (prepareAt >= verifyAt)
            throw new Error('PostgreSQL restore script is incomplete.');
    }
    finally {
        await file.close();
    }
    await (0, promises_2.pipeline)((async function* () {
        yield* fs_1.default.createReadStream(dumpSql, { start: 0, end: prepareAt - 1 });
        yield Buffer.from(prepare + '\n');
        yield* fs_1.default.createReadStream(dumpSql, { start: prepareAt, end: verifyAt - 1 });
        yield Buffer.from(verify + '\n');
        yield* fs_1.default.createReadStream(dumpSql, { start: verifyAt, end: size - 1 });
    })(), fs_1.default.createWriteStream(output, { mode: 0o600 }));
}
async function stageServerFiles(root, files, entries) {
    const staged = new Map();
    for (const [name, { target, directory }] of serverFiles(root)) {
        await promises_1.default.mkdir(path_1.default.dirname(target), { recursive: true });
        // Existing directories may be mount points. Stage on their filesystem and keep the directory itself in place.
        const inPlace = directory && fs_1.default.lstatSync(target, { throwIfNoEntry: false })?.isDirectory() === true;
        const work = await promises_1.default.mkdtemp(path_1.default.join(inPlace ? target : path_1.default.dirname(target), '.famalth-restore-'));
        const stage = path_1.default.join(work, 'content');
        const entry = {
            target, work, stage, original: path_1.default.join(work, 'previous'), directory,
            swapped: false, hadOriginal: false, inPlace, moved: [], installed: [],
        };
        entries.push(entry);
        if (directory)
            await promises_1.default.mkdir(stage);
        staged.set(name, entry);
    }
    for (const file of files) {
        const [name, ...parts] = file.path.replace(/\/$/, '').split('/');
        const entry = staged.get(name);
        if (!entry)
            continue;
        if (!entry.directory && (parts.length || file.type === 'Directory')) {
            throw new Error('Invalid client metadata in the system backup.');
        }
        if (parts.some((part) => !part || part === '.' || part === '..' || /[\\:\x00-\x1f]/.test(part) ||
            /[. ]$/.test(part) || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(part))) {
            throw new Error('Invalid upload path in the backup archive.');
        }
        const destination = path_1.default.join(entry.stage, ...parts);
        if (file.type === 'Directory')
            await promises_1.default.mkdir(destination, { recursive: true });
        else {
            await promises_1.default.mkdir(path_1.default.dirname(destination), { recursive: true });
            await (0, promises_2.pipeline)(file.stream(), fs_1.default.createWriteStream(destination, { flags: 'wx' }));
        }
    }
}
let restoring = false;
async function restoreCompleteBackup(activeDb, archivePath, root) {
    if (restoring)
        throw new Error('Another complete system restore is in progress.');
    restoring = true;
    const db = activeDb.sequelize || activeDb;
    const entries = [];
    let temp;
    let databaseCommitted = false;
    try {
        temp = await promises_1.default.mkdtemp(path_1.default.join(os_1.default.tmpdir(), 'famalth-restore-'));
        const archive = await unzipper.Open.file(archivePath);
        const manifests = archive.files.filter((file) => file.path === 'manifest.json');
        const dumps = archive.files.filter((file) => file.path === 'database.dump');
        if (manifests.length !== 1 || dumps.length !== 1 || manifests[0].uncompressedSize > 5 * 1024 * 1024) {
            throw new Error('This archive is not a complete PostgreSQL system backup. Create a new ZIP on the source server.');
        }
        const manifest = JSON.parse((await manifests[0].buffer()).toString('utf8'));
        if (!validManifest(manifest) || new Set(manifest.tables.map(t => JSON.stringify([t.schema, t.table]))).size !== manifest.tables.length) {
            throw new Error('The complete system backup manifest is invalid.');
        }
        const dump = path_1.default.join(temp, 'database.dump');
        const nativeSql = path_1.default.join(temp, 'native.sql');
        const sql = path_1.default.join(temp, 'restore.sql');
        await (0, promises_2.pipeline)(dumps[0].stream(), fs_1.default.createWriteStream(dump, { mode: 0o600 }));
        if (await checksum(dump) !== manifest.database_sha256)
            throw new Error('The system backup checksum does not match.');
        const restrictKey = (0, crypto_1.randomBytes)(32).toString('hex');
        await postgresTool('pg_restore', [
            '--no-owner', '--no-privileges', '--no-tablespaces', '--no-security-labels',
            '--single-transaction', '--restrict-key=' + restrictKey, '--file', nativeSql, dump,
        ], db);
        const sourceSchemas = [...new Set(manifest.tables.map(table => table.schema))];
        const targetSchemas = await db.query(`
      SELECT n.nspname AS schema FROM pg_namespace n
      WHERE ${userSchemas} AND (
        n.nspname = 'public' OR n.nspname = ANY($1::text[])
        OR (pg_has_role(n.nspowner, 'USAGE')
          AND NOT EXISTS (SELECT 1 FROM pg_extension e WHERE e.extnamespace = n.oid))
      )`, { type: sequelize_1.QueryTypes.SELECT, bind: [sourceSchemas] });
        const prepare = "SET standard_conforming_strings = on;\n" +
            targetSchemas.map(row => `DROP SCHEMA ${identifier(row.schema)} CASCADE;`).join('\n') +
            "\nCREATE SCHEMA public;\n" +
            "SELECT pg_catalog.lo_unlink(oid) FROM pg_catalog.pg_largeobject_metadata;\n";
        const tag = `$verify${(0, crypto_1.randomBytes)(16).toString('hex')}$`;
        const verify = `DO ${tag}
      DECLARE entry record; actual bigint;
      BEGIN
        FOR entry IN SELECT * FROM jsonb_to_recordset(${sqlString(JSON.stringify(manifest.tables))}::jsonb)
          AS r(schema text, "table" text, rows bigint)
        LOOP
          EXECUTE format('SELECT count(*) FROM ONLY %I.%I', entry.schema, entry."table") INTO actual;
          IF actual <> entry.rows THEN
            RAISE EXCEPTION 'Row count mismatch for %.%: expected %, restored %',
              entry.schema, entry."table", entry.rows, actual;
          END IF;
        END LOOP;
      END;
      ${tag};`;
        await buildRestoreScript(nativeSql, sql, restrictKey, prepare, verify);
        if (manifest.includes_uploads)
            await stageServerFiles(root, archive.files, entries);
        const mounts = entries.length > 0 ? await mountedDirectories() : [];
        // Nested mount entries join the rollback list, but are installed by their parent.
        for (const item of entries.slice())
            await installServerFiles(item, entries, mounts);
        await postgresTool('psql', [
            '-X', '--set=ON_ERROR_STOP=1', '--pset=pager=off', '--no-password', '--file', sql,
        ], db);
        databaseCommitted = true;
        try {
            await (0, migrationRunner_1.default)(db, { strict: true });
        }
        catch (error) {
            throw new Error(`Backup data was restored and verified, but a destination schema migration failed: ${error.message}`);
        }
        return {
            totalRecordsRestored: manifest.tables.reduce((total, entry) => total + Number(entry.rows), 0),
            tablesRestored: manifest.tables.map(entry => `${entry.schema}.${entry.table}`),
            uploadsRestored: manifest.includes_uploads,
        };
    }
    finally {
        try {
            for (const item of entries.reverse()) {
                if (!databaseCommitted)
                    await rollBackServerFiles(item);
                await promises_1.default.rm(item.work, { recursive: true, force: true });
            }
            if (temp)
                await promises_1.default.rm(temp, { recursive: true, force: true });
        }
        finally {
            restoring = false;
        }
    }
}
