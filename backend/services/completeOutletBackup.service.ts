import { QueryTypes, Transaction } from 'sequelize';

export const completeOutletFormat = 'FAMALTH_COMPLETE_OUTLET_V1';

type ForeignKey = { parent: string; columns: string[]; referenced: string[] };
type Table = { name: string; columns: string[]; primaryKey: string[]; links: ForeignKey[]; level: number };
type SnapshotTable = { rows: string; count: number };
export type OutletSnapshot = Record<string, SnapshotTable>;

const ident = (name: string) => '"' + name.replace(/"/g, '""') + '"';
const relation = (name: string) => 'public.' + ident(name);

async function loadTables(db: any, transaction: any): Promise<Map<string, Table>> {
    const rows = await db.query(`
        SELECT c.relname AS name,
               (SELECT array_agg(a.attname::text ORDER BY a.attnum) FROM pg_attribute a
                 WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = '') AS columns,
               COALESCE((SELECT array_agg(a.attname::text ORDER BY k.position)
                 FROM pg_index i CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY k(attnum, position)
                 JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.attnum
                 WHERE i.indrelid = c.oid AND i.indisprimary), ARRAY[]::text[]) AS "primaryKey",
               COALESCE((SELECT json_agg(json_build_object('parent', parent.relname,
                    'columns', ARRAY(SELECT a.attname FROM unnest(f.conkey) WITH ORDINALITY k(attnum, position)
                       JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.attnum ORDER BY k.position),
                    'referenced', ARRAY(SELECT a.attname FROM unnest(f.confkey) WITH ORDINALITY k(attnum, position)
                       JOIN pg_attribute a ON a.attrelid = parent.oid AND a.attnum = k.attnum ORDER BY k.position)))
                  FROM pg_constraint f JOIN pg_class parent ON parent.oid = f.confrelid
                  JOIN pg_namespace pn ON pn.oid = parent.relnamespace
                 WHERE f.conrelid = c.oid AND f.contype = 'f' AND pn.nspname = 'public'), '[]'::json) AS links
          FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relispartition
           AND c.relname !~ '^master_' AND c.relname NOT IN ('cloud_backup_snapshots', 'schema_version')
           AND c.relname NOT IN (SELECT extname FROM pg_extension)
         ORDER BY c.relname;
    `, { type: QueryTypes.SELECT, transaction });
    const tables = new Map<string, Table>(rows.map((row: Table) => [row.name, {
        ...row, level: row.name === 'outlets' || row.columns.includes('outlet_id') || row.columns.includes('outlet_code') ? 0 : -1,
    }]));
    // Some older schemas have these parent IDs without a declared PostgreSQL constraint.
    const legacyLinks = [
        ['sales_items', 'sale_id', 'sales_headers'], ['kot_items', 'kot_header_id', 'kot_headers'],
        ['purchase_order_items', 'po_id', 'purchase_orders'], ['goods_receipt_items', 'grn_id', 'goods_receipts'],
        ['voucher_lines', 'voucher_id', 'accounting_vouchers'],
        ['milk_subscription_items', 'subscription_id', 'milk_subscriptions'],
        ['hr_pay_structure_components', 'pay_structure_id', 'hr_pay_structures'],
        ['hr_loan_transactions', 'loan_id', 'hr_loans'], ['hr_payroll_details', 'payroll_run_id', 'hr_payroll_runs'],
        ['stock_transfer_items', 'transfer_id', 'stock_transfer_headers'],
        ['damage_items', 'damage_id', 'damage_headers'],
    ];
    for (const [child, column, parent] of legacyLinks) {
        const table = tables.get(child);
        if (table?.columns.includes(column) && tables.get(parent)?.columns.includes('id') &&
            !table.links.some(link => link.parent === parent && link.columns.includes(column))) {
            table.links.push({ parent, columns: [column], referenced: ['id'] });
        }
    }
    for (let level = 1; ; level++) {
        const next = [...tables.values()].filter(table => table.level < 0 &&
            table.links.some(link => tables.get(link.parent)?.level === level - 1));
        if (!next.length) break;
        for (const table of next) table.level = level;
    }
    return new Map([...tables].filter(([, table]) => table.level >= 0));
}

function directScope(table: Table, alias: string) {
    if (table.name === 'outlets') return `${alias}.id = $outletId`;
    const id = table.columns.includes('outlet_id') ? `${alias}.outlet_id = $outletId` : '';
    const codeColumn = `NULLIF(TRIM(${alias}.outlet_code::text), '')`;
    const code = table.columns.includes('outlet_code') ? `UPPER(${codeColumn}) = $outletCode` : '';
    if (id && code) return `((${id} AND (${codeColumn} IS NULL OR ${code})) OR (${alias}.outlet_id IS NULL AND ${code}))`;
    return id || code;
}

function scopedCtes(tables: Map<string, Table>) {
    const ordered = [...tables.values()].sort((a, b) => a.level - b.level);
    const names = new Map(ordered.map((table, index) => [table.name, `outlet_rows_${index}`]));
    const definitions = ordered.map(table => {
        const direct = directScope(table, 'r');
        const links = table.links.filter(link => (tables.get(link.parent)?.level ?? -1) >= 0 &&
            tables.get(link.parent)!.level < table.level);
        const parentMatches = links.map(link => `EXISTS (SELECT 1 FROM ${names.get(link.parent)} p WHERE ${link.columns
            .map((column, index) => `r.${ident(column)} = p.${ident(link.referenced[index])}`).join(' AND ')})`);
        const scope = direct || `(${parentMatches.join(' OR ')}) AND ${links.map((link, i) =>
            `(${link.columns.map(column => `r.${ident(column)} IS NULL`).join(' OR ')} OR ${parentMatches[i]})`).join(' AND ')}`;
        return `${names.get(table.name)} AS (SELECT r.* FROM ${relation(table.name)} r WHERE ${scope})`;
    });
    return { prefix: 'WITH ' + definitions.join(', '), names };
}

export async function captureCompleteOutlet(db: any, outletId: number, code: string): Promise<OutletSnapshot> {
    return db.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ }, async (transaction: any) => {
        const tables = await loadTables(db, transaction);
        const { prefix, names } = scopedCtes(tables);
        const snapshot: OutletSnapshot = Object.create(null);
        const replacements = { outletId, outletCode: code.trim().toUpperCase() };
        for (const table of tables.values()) {
            const columns = table.columns.map(ident).join(', ');
            const [result] = await db.query(`${prefix}
                SELECT COALESCE(jsonb_agg(to_jsonb(r))::text, '[]') AS rows, count(*)::int AS count
                FROM (SELECT ${columns} FROM ${names.get(table.name)}) r`,
            { bind: replacements, type: QueryTypes.SELECT, transaction });
            snapshot[table.name] = result;
        }
        if (snapshot.outlets?.count !== 1) throw new Error('The selected outlet was not found.');
        if (JSON.parse(snapshot.outlets.rows)[0]?.outlet_code?.trim().toUpperCase() !== replacements.outletCode) {
            throw new Error('The outlet selection changed. Refresh and select it again.');
        }
        return snapshot;
    });
}

function orderForRestore(tables: Map<string, Table>, names: string[]) {
    const pending = new Set(names);
    const ordered: string[] = [];
    while (pending.size) {
        const next = [...pending].find(name => tables.get(name)!.links.every(link => link.parent === name || !pending.has(link.parent)));
        // PostgreSQL can check deferrable cycles at commit. Other unsatisfied constraints roll back.
        const name = next || pending.values().next().value!;
        ordered.push(name);
        pending.delete(name);
    }
    return ordered;
}

export async function restoreCompleteOutlet(db: any, outletId: number, code: string, snapshot: OutletSnapshot) {
    return db.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.SERIALIZABLE }, async (transaction: any) => {
        const tables = await loadTables(db, transaction);
        const { prefix, names } = scopedCtes(tables);
        const replacements = { outletId, outletCode: code.trim().toUpperCase() };
        const [outlet] = await db.query('SELECT id FROM public.outlets WHERE id = :outletId AND UPPER(outlet_code) = :outletCode FOR UPDATE',
            { replacements, type: QueryTypes.SELECT, transaction });
        if (!outlet) throw new Error('The selected outlet no longer exists.');
        if (!snapshot || typeof snapshot !== 'object' || !Object.hasOwn(snapshot, 'outlets')) throw new Error('Invalid outlet snapshot.');
        const root = JSON.parse(snapshot.outlets.rows);
        if (snapshot.outlets.count !== 1 || !Array.isArray(root) || root.length !== 1 ||
            root[0]?.id !== outletId || root[0]?.outlet_code !== code) {
            throw new Error('The archived outlet record does not match the selected outlet.');
        }
        const sections = Object.entries(snapshot);
        for (const [name, entry] of sections) {
            const table = tables.get(name);
            if (!table || typeof entry?.rows !== 'string' || !Number.isSafeInteger(entry.count) || entry.count < 0) {
                throw new Error(`The destination schema cannot restore ${name}.`);
            }
            if (entry.count > 0 && !table.primaryKey.length) throw new Error(`Cannot verify rows in ${name} without a primary key.`);
        }
        let restored = 0;
        await db.query('SET CONSTRAINTS ALL DEFERRED', { transaction });
        for (const name of orderForRestore(tables, sections.filter(([, entry]) => entry.count > 0).map(([name]) => name))) {
            const table = tables.get(name)!;
            const section = snapshot[name];
            const { columns, primaryKey } = table;
            const keyMatch = (left: string, right: string) => primaryKey.map(key => `${left}.${ident(key)} = ${right}.${ident(key)}`).join(' AND ');
            const quotedCols = columns.map(ident).join(', ');
            const archived = `archive_rows AS (SELECT (jsonb_populate_record(NULL::${relation(name)}, x)).* FROM jsonb_array_elements(CAST($rows AS jsonb)) x)`;
            const owner = names.get(name);
            const [guard] = await db.query(`${prefix}, ${archived} SELECT count(*)::int AS conflicts
                FROM archive_rows src JOIN ${relation(name)} actual ON ${keyMatch('src', 'actual')}
                WHERE NOT EXISTS (SELECT 1 FROM ${owner} mine WHERE ${keyMatch('mine', 'actual')})`,
            { bind: { ...replacements, rows: section.rows }, type: QueryTypes.SELECT, transaction });
            if (guard.conflicts) throw new Error(`Restore stopped because ${name} contains keys owned by another outlet.`);
            const assignments = columns.filter(column => !primaryKey.includes(column)).map(column => `${ident(column)} = EXCLUDED.${ident(column)}`);
            await db.query(`WITH ${archived} INSERT INTO ${relation(name)} (${quotedCols}) OVERRIDING SYSTEM VALUE
                SELECT ${quotedCols} FROM archive_rows WHERE TRUE
                ON CONFLICT (${primaryKey.map(ident).join(', ')}) DO ${assignments.length ? 'UPDATE SET ' + assignments.join(', ') : 'NOTHING'}`,
            { bind: { rows: section.rows }, transaction });
        }
        for (const [name, section] of sections) {
            const table = tables.get(name)!;
            if (section.count === 0) continue;
            const keyMatch = table.primaryKey.map(key => `dst.${ident(key)} = (jsonb_populate_record(NULL::${relation(name)}, x)).${ident(key)}`).join(' AND ');
            const [result] = await db.query(`${prefix} SELECT count(*)::int AS matched
                FROM jsonb_array_elements(CAST($rows AS jsonb)) x JOIN ${names.get(name)} dst ON ${keyMatch}
                WHERE NOT EXISTS (
                    SELECT 1 FROM jsonb_each(x) AS field(key, value) WHERE to_jsonb(dst)->field.key IS DISTINCT FROM field.value
                )`,
            { bind: { ...replacements, rows: section.rows }, type: QueryTypes.SELECT, transaction });
            if (result.matched !== section.count) throw new Error(`Restore verification failed for ${name}. All changes were rolled back.`);
            restored += result.matched;
        }
        return { totalRecordsRestored: restored, tablesRestored: sections.length };
    });
}
