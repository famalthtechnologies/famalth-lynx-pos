import { spawn } from 'child_process';
import { createHash, randomBytes, randomUUID } from 'crypto';
import fs from 'fs';
import fsp from 'fs/promises';
import os from 'os';
import path from 'path';
import { pipeline } from 'stream/promises';
import { QueryTypes, Transaction } from 'sequelize';
import { findPostgresBinary } from '../utils/pgBinaries';
import runMigrations from '../utils/migrationRunner';

const archiver = require('archiver');
const unzipper = require('unzipper');
const format = 'FAMALTH_ENTERPRISE_SYSTEM_BACKUP_V2';
const identifier = (value: string) => '"' + value.replace(/"/g, '""') + '"';
const sqlString = (value: string) => "'" + value.replace(/'/g, "''") + "'";
type TableCount = { schema: string; table: string; rows: string };
type Manifest = {
  format: string;
  created_at: string;
  database_sha256: string;
  tables: TableCount[];
  includes_uploads: boolean;
};

function postgresEnv(db: any) {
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

function postgresTool(binary: string, args: string[], db: any): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(findPostgresBinary(binary), args, {
      env: postgresEnv(db), windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'],
    });
    let errors = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => { errors = (errors + chunk).slice(-4_000); });
    child.on('error', (error: NodeJS.ErrnoException) => {
      reject(new Error(error.code === 'ENOENT' ? `Install PostgreSQL client tools on the server (${binary} is required).` : `${binary} could not start: ${error.message}`));
    });
    child.on('close', (code) => {
      if (code === 0) resolve();
      else {
        console.error(`[${binary}] ${errors}`);
        reject(new Error(`${binary} failed. See the server log for the PostgreSQL error.`));
      }
    });
  });
}

async function checksum(filePath: string) {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(filePath)) hash.update(chunk);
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

function validManifest(value: any): value is Manifest {
  return value?.format === format && /^[a-f0-9]{64}$/.test(value.database_sha256) &&
    typeof value.includes_uploads === 'boolean' && Array.isArray(value.tables) &&
    value.tables.length > 0 && value.tables.every((row: any) =>
      typeof row?.schema === 'string' && row.schema.length > 0 && !row.schema.startsWith('pg_') &&
      row.schema !== 'information_schema' && typeof row.table === 'string' &&
      row.table.length > 0 && typeof row.rows === 'string' && /^\d+$/.test(row.rows));
}

function serverFiles(root: string) {
  const targets = new Map([
    ['uploads', { target: path.join(root, 'uploads'), directory: true }],
    ['storage', { target: path.join(root, 'storage'), directory: true }],
    ['client.json', { target: path.join(root, 'client.json'), directory: false }],
  ]);
  if (path.basename(root) !== 'backend') {
    targets.set('backend_uploads', { target: path.join(root, 'backend', 'uploads'), directory: true });
    targets.set('backend_storage', { target: path.join(root, 'backend', 'storage'), directory: true });
  }
  return targets;
}

export async function createCompleteBackup(activeDb: any, backupDir: string, root: string, includeUploads: boolean) {
  const db = activeDb.sequelize || activeDb;
  await fsp.mkdir(backupDir, { recursive: true });
  const temp = await fsp.mkdtemp(path.join(backupDir, '.full-backup-'));
  const dump = path.join(temp, 'database.dump');
  const zip = path.join(temp, 'backup.zip');
  const filename = `famalth-enterprise-backup-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID()}.zip`;
  const filePath = path.join(backupDir, filename);
  try {
    const tables: TableCount[] = await db.transaction({
      isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ, readOnly: true,
    }, async (transaction: Transaction) => {
      const options = { type: QueryTypes.SELECT, transaction };
      const [{ snapshot }] = await db.query('SELECT pg_export_snapshot() AS snapshot', options);
      const records = await db.query(userTables, options);
      for (const entry of records) {
        const [count] = await db.query(
          `SELECT count(*)::text AS rows FROM ONLY ${identifier(entry.schema)}.${identifier(entry.table)}`, options,
        );
        entry.rows = count.rows;
      }
      if (!records.length) throw new Error('The source database has no application tables to back up.');
      await postgresTool('pg_dump', [
        '--format=custom', '--file', dump, '--snapshot', snapshot, '--no-password',
        '--no-publications', '--no-subscriptions',
      ], db);
      return records;
    });
    const manifest: Manifest = {
      format, created_at: new Date().toISOString(), database_sha256: await checksum(dump),
      tables, includes_uploads: includeUploads,
    };
    const archive = archiver('zip', { store: true });
    archive.on('warning', (error: Error) => archive.destroy(error));
    const written = pipeline(archive, fs.createWriteStream(zip, { mode: 0o600 }));
    archive.append(JSON.stringify(manifest), { name: 'manifest.json' });
    archive.file(dump, { name: 'database.dump' });
    if (includeUploads) {
      for (const [name, { target, directory }] of serverFiles(root)) {
        if (!fs.existsSync(target)) continue;
        if (!directory) archive.file(target, { name });
        else archive.directory(target, name, (entry: any) => {
          if (entry.stats?.isSymbolicLink()) {
            archive.destroy(new Error('Upload folders must contain regular files and directories.'));
            return false;
          }
          return entry;
        });
      }
    }
    await Promise.all([archive.finalize(), written]);
    const { size } = await fsp.stat(zip);
    await fsp.rename(zip, filePath);
    return {
      filename, totalRecords: tables.reduce((total, entry) => total + Number(entry.rows), 0),
      sizeBytes: size, downloadUrl: `/api/backup/download/${encodeURIComponent(filename)}`,
    };
  } finally {
    await fsp.rm(temp, { recursive: true, force: true });
  }
}

type StagedContent = {
  target: string; work: string; stage: string; original: string;
  directory: boolean; swapped: boolean; hadOriginal: boolean;
  inPlace: boolean; moved: string[]; installed: string[];
};

async function mountedDirectories() {
  if (process.platform !== 'linux') return [];
  const mountInfo = await fsp.readFile('/proc/self/mountinfo', 'utf8');
  return mountInfo.trimEnd().split('\n').map(line =>
    line.split(' ')[4].replace(/\\([0-7]{3})/g, (_, code) => String.fromCharCode(parseInt(code, 8))),
  );
}

async function installServerFiles(item: StagedContent, entries: StagedContent[], mounts: string[]) {
  if (item.inPlace) {
    await fsp.mkdir(item.original);
    const existing = await fsp.readdir(item.target);
    const incoming = new Set(fs.existsSync(item.stage) ? await fsp.readdir(item.stage) : []);
    const realTarget = await fsp.realpath(item.target);
    for (const name of existing) {
      if (name === path.basename(item.work) && path.dirname(item.work) === item.target) continue;
      const target = path.join(item.target, name);
      const stage = path.join(item.stage, name);
      const realChild = path.join(realTarget, name);
      const containsMount = mounts.some(mount => mount === realChild || mount.startsWith(realChild + path.sep));
      if (!containsMount) {
        try {
          await fsp.rename(target, path.join(item.original, name));
          item.moved.push(name);
          continue;
        } catch (error: any) {
          if (error.code !== 'EXDEV' && error.code !== 'EBUSY') throw error;
        }
      }
      if (!(await fsp.lstat(target)).isDirectory() ||
          (incoming.has(name) && !(await fsp.lstat(stage)).isDirectory())) {
        throw new Error(`Cannot replace mounted path with a file: ${target}`);
      }
      const work = await fsp.mkdtemp(path.join(target, '.famalth-restore-'));
      const nested: StagedContent = {
        target, stage, work, original: path.join(work, 'previous'), directory: true,
        swapped: false, hadOriginal: false, inPlace: true, moved: [], installed: [],
      };
      entries.push(nested);
      await installServerFiles(nested, entries, mounts);
      incoming.delete(name);
    }
    for (const name of incoming) {
      const source = path.join(item.stage, name);
      const destination = path.join(item.target, name);
      try {
        await fsp.rename(source, destination);
      } catch (error: any) {
        if (error.code !== 'EXDEV') throw error;
        const localCopy = path.join(item.work, 'incoming');
        await fsp.cp(source, localCopy, { recursive: true, force: false, errorOnExist: true });
        await fsp.rename(localCopy, destination);
      }
      item.installed.push(name);
    }
    return;
  }

  if (fs.existsSync(item.target)) {
    await fsp.rename(item.target, item.original);
    item.hadOriginal = true;
  }
  if (fs.existsSync(item.stage)) {
    await fsp.rename(item.stage, item.target);
    item.swapped = true;
  }
}

async function rollBackServerFiles(item: StagedContent) {
  if (item.inPlace) {
    for (const name of item.installed) {
      await fsp.rm(path.join(item.target, name), { recursive: true, force: true });
    }
    for (const name of item.moved) {
      await fsp.rename(path.join(item.original, name), path.join(item.target, name));
    }
    return;
  }

  if (item.swapped) await fsp.rm(item.target, { recursive: true, force: true });
  if (item.hadOriginal) await fsp.rename(item.original, item.target);
}

async function buildRestoreScript(dumpSql: string, output: string, key: string, prepare: string, verify: string) {
  const file = await fsp.open(dumpSql, 'r');
  let size: number;
  let prepareAt: number;
  let verifyAt: number;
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
    if (prepareAt >= verifyAt) throw new Error('PostgreSQL restore script is incomplete.');
  } finally {
    await file.close();
  }
  await pipeline((async function* () {
    yield* fs.createReadStream(dumpSql, { start: 0, end: prepareAt - 1 });
    yield Buffer.from(prepare + '\n');
    yield* fs.createReadStream(dumpSql, { start: prepareAt, end: verifyAt - 1 });
    yield Buffer.from(verify + '\n');
    yield* fs.createReadStream(dumpSql, { start: verifyAt, end: size - 1 });
  })(), fs.createWriteStream(output, { mode: 0o600 }));
}

async function stageServerFiles(root: string, files: any[], entries: StagedContent[]) {
  const staged = new Map<string, StagedContent>();
  for (const [name, { target, directory }] of serverFiles(root)) {
    await fsp.mkdir(path.dirname(target), { recursive: true });
    // Existing directories may be mount points. Stage on their filesystem and keep the directory itself in place.
    const inPlace = directory && fs.lstatSync(target, { throwIfNoEntry: false })?.isDirectory() === true;
    const work = await fsp.mkdtemp(path.join(inPlace ? target : path.dirname(target), '.famalth-restore-'));
    const stage = path.join(work, 'content');
    const entry: StagedContent = {
      target, work, stage, original: path.join(work, 'previous'), directory,
      swapped: false, hadOriginal: false, inPlace, moved: [], installed: [],
    };
    entries.push(entry);
    if (directory) await fsp.mkdir(stage);
    staged.set(name, entry);
  }
  for (const file of files) {
    const [name, ...parts] = file.path.replace(/\/$/, '').split('/');
    const entry = staged.get(name);
    if (!entry) continue;
    if (!entry.directory && (parts.length || file.type === 'Directory')) {
      throw new Error('Invalid client metadata in the system backup.');
    }
    if (parts.some((part: string) => !part || part === '.' || part === '..' || /[\\:\x00-\x1f]/.test(part) ||
        /[. ]$/.test(part) || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(part))) {
      throw new Error('Invalid upload path in the backup archive.');
    }
    const destination = path.join(entry.stage, ...parts);
    if (file.type === 'Directory') await fsp.mkdir(destination, { recursive: true });
    else {
      await fsp.mkdir(path.dirname(destination), { recursive: true });
      await pipeline(file.stream(), fs.createWriteStream(destination, { flags: 'wx' }));
    }
  }
}

let restoring = false;
export async function restoreCompleteBackup(activeDb: any, archivePath: string, root: string) {
  if (restoring) throw new Error('Another complete system restore is in progress.');
  restoring = true;
  const db = activeDb.sequelize || activeDb;
  const entries: StagedContent[] = [];
  let temp: string | undefined;
  let databaseCommitted = false;
  try {
    temp = await fsp.mkdtemp(path.join(os.tmpdir(), 'famalth-restore-'));
    const archive = await unzipper.Open.file(archivePath);
    const manifests = archive.files.filter((file: any) => file.path === 'manifest.json');
    const dumps = archive.files.filter((file: any) => file.path === 'database.dump');
    if (manifests.length !== 1 || dumps.length !== 1 || manifests[0].uncompressedSize > 5 * 1024 * 1024) {
      throw new Error('This archive is not a complete PostgreSQL system backup. Create a new ZIP on the source server.');
    }
    const manifest = JSON.parse((await manifests[0].buffer()).toString('utf8'));
    if (!validManifest(manifest) || new Set(manifest.tables.map(t => JSON.stringify([t.schema, t.table]))).size !== manifest.tables.length) {
      throw new Error('The complete system backup manifest is invalid.');
    }
    const dump = path.join(temp, 'database.dump');
    const nativeSql = path.join(temp, 'native.sql');
    const sql = path.join(temp, 'restore.sql');
    await pipeline(dumps[0].stream(), fs.createWriteStream(dump, { mode: 0o600 }));
    if (await checksum(dump) !== manifest.database_sha256) throw new Error('The system backup checksum does not match.');
    const restrictKey = randomBytes(32).toString('hex');
    await postgresTool('pg_restore', [
      '--no-owner', '--no-privileges', '--no-tablespaces', '--no-security-labels',
      '--single-transaction', '--restrict-key=' + restrictKey, '--file', nativeSql, dump,
    ], db);

    const sourceSchemas = [...new Set(manifest.tables.map(table => table.schema))];
    const targetSchemas: { schema: string }[] = await db.query(`
      SELECT n.nspname AS schema FROM pg_namespace n
      WHERE ${userSchemas} AND (
        n.nspname = 'public' OR n.nspname = ANY($1::text[])
        OR (pg_has_role(n.nspowner, 'USAGE')
          AND NOT EXISTS (SELECT 1 FROM pg_extension e WHERE e.extnamespace = n.oid))
      )`, { type: QueryTypes.SELECT, bind: [sourceSchemas] });
    const prepare = "SET standard_conforming_strings = on;\n" +
      targetSchemas.map(row => `DROP SCHEMA ${identifier(row.schema)} CASCADE;`).join('\n') +
      "\nCREATE SCHEMA public;\n" +
      "SELECT pg_catalog.lo_unlink(oid) FROM pg_catalog.pg_largeobject_metadata;\n";

    const tag = `$verify${randomBytes(16).toString('hex')}$`;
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

    if (manifest.includes_uploads) await stageServerFiles(root, archive.files, entries);
    const mounts = entries.length > 0 ? await mountedDirectories() : [];
    // Nested mount entries join the rollback list, but are installed by their parent.
    for (const item of entries.slice()) await installServerFiles(item, entries, mounts);
    await postgresTool('psql', [
      '-X', '--set=ON_ERROR_STOP=1', '--pset=pager=off', '--no-password', '--file', sql,
    ], db);
    databaseCommitted = true;
    try {
      await runMigrations(db, { strict: true });
    } catch (error: any) {
      throw new Error(`Backup data was restored and verified, but a destination schema migration failed: ${error.message}`);
    }
    return {
      totalRecordsRestored: manifest.tables.reduce((total, entry) => total + Number(entry.rows), 0),
      tablesRestored: manifest.tables.map(entry => `${entry.schema}.${entry.table}`),
      uploadsRestored: manifest.includes_uploads,
    };
  } finally {
    try {
      for (const item of entries.reverse()) {
        if (!databaseCommitted) await rollBackServerFiles(item);
        await fsp.rm(item.work, { recursive: true, force: true });
      }
      if (temp) await fsp.rm(temp, { recursive: true, force: true });
    } finally {
      restoring = false;
    }
  }
}
