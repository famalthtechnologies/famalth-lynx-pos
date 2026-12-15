import { sendToGoogleScript } from '../../modules/driveService';
import sysConfig from '../../utils/configManager';

const { isCloudEnvironment } = require('../../utils/backupTracker');

export function usesControlPlaneRecovery(): boolean {
    return process.env.FAMALTH_SERVER_LAUNCHER !== 'true' && isCloudEnvironment();
}

const controlPlaneOutlets = `
    SELECT o.outlet_code, o.outlet_name AS property_name, t.client_code AS client_id,
           t.contact_email, t.contact_phone, t.status, t.pin_hash AS recovery_pin_hash
      FROM master_outlets o
      JOIN master_tenants t ON t.id = o.tenant_id
     WHERE o.is_active = TRUE AND COALESCE(o.is_kill_switched, FALSE) = FALSE
       AND UPPER(t.status) = 'ACTIVE'`;

export async function findRecoveryOutlet(db: any, code: string) {
    const outletCode = String(code || '').trim();
    if (!outletCode) return null;
    if (usesControlPlaneRecovery()) {
        const [rows] = await db.query(`${controlPlaneOutlets} AND UPPER(o.outlet_code) = UPPER($1)`, { bind: [outletCode] });
        return rows[0] ? { client: rows[0], folderId: null } : null;
    }
    const result = await sendToGoogleScript({
        action: 'verify_and_get_client', outletCode, requireFolder: false,
        rootFolderId: sysConfig.rootFolderId, sheetId: sysConfig.sheetId,
    });
    if (String(result?.client?.outlet_code || '').trim().toUpperCase() !== outletCode.toUpperCase()) return null;
    return result;
}

export async function findRecoveryOutletsByContact(db: any, contact: string) {
    const value = String(contact || '').trim();
    if (!value) return [];
    let outlets: any[];
    if (usesControlPlaneRecovery()) {
        const isEmail = value.includes('@');
        const lookup = isEmail ? value.toLowerCase() : value.replace(/\D/g, '');
        if (!lookup) return [];
        const condition = isEmail ? 'LOWER(TRIM(t.contact_email)) = $1'
            : "regexp_replace(t.contact_phone, '[^0-9]', '', 'g') = $1";
        [outlets] = await db.query(`${controlPlaneOutlets} AND ${condition} ORDER BY o.outlet_code`, { bind: [lookup] });
    } else {
        const result = await sendToGoogleScript({ action: 'lookup_outlet_by_contact', sheetId: sysConfig.sheetId, contact: value });
        outlets = Array.isArray(result?.outlets) ? result.outlets : [];
    }
    return outlets.map(({ outlet_code, property_name, contact_email }) => ({ outlet_code, property_name, contact_email }));
}
