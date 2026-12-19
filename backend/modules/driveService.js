"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.isOnline = isOnline;
exports.sendToGoogleScript = sendToGoogleScript;
exports.upsertClient = upsertClient;
exports.createClientFolder = createClientFolder;
exports.uploadBackupViaScript = uploadBackupViaScript;
exports.cleanOldBackups = cleanOldBackups;
exports.restoreLatestBackup = restoreLatestBackup;
exports.uploadFambakToDrive = uploadFambakToDrive;
const outletCountry_1 = require("../utils/outletCountry");
const fs_1 = __importDefault(require("fs"));
const crypto_1 = __importDefault(require("crypto"));
const child_process_1 = require("child_process");
const configManager_1 = __importDefault(require("../utils/configManager"));
const effectiveConfig = configManager_1.default?.default || configManager_1.default || {};
const SHEET_ID = effectiveConfig.sheetId || null;
const ROOT_FOLDER_ID = effectiveConfig.rootFolderId || null;
const WEB_APP_URL = effectiveConfig.scriptUrl || null;
const HEADERS = [
    "client_id", "outlet_code", "outlet_id", "property_name",
    "db_name", "machine_id", "created_at", "expiry_date",
    "status", "last_updated", "contact_email", "contact_phone", "tax_id", "recovery_pin_hash"
];
function log(message) {
    console.log(`[DRIVE_SERVICE] ${message}`);
}
async function isOnline() {
    try {
        const response = await fetch("https://8.8.8.8", { method: "HEAD" });
        return response.ok;
    }
    catch (e) {
        return false;
    }
}
async function sendToGoogleScript(payload, timeoutMs = 45_000) {
    try {
        const response = await fetch(WEB_APP_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(timeoutMs),
        });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
        const rawText = await response.text();
        let data;
        try {
            data = JSON.parse(rawText);
        }
        catch (parseError) {
            console.error("[DRIVE_SERVICE] Non-JSON response received:", rawText.substring(0, 250));
            throw new Error("Invalid response format from cloud server. Expected JSON.");
        }
        if (data.status !== 'success') {
            throw new Error(data.message || "Unknown error occurred in cloud script.");
        }
        return data;
    }
    catch (error) {
        if (error.name === 'TimeoutError' || error.name === 'AbortError') {
            throw new Error('Google backup service timed out. Check the server’s connection to Google and retry.', { cause: error });
        }
        console.error(`[DRIVE_SERVICE] Cloud communication failed: ${error.message}`);
        throw error;
    }
}
// ---------------------------------------------------------
// GOOGLE SHEETS FUNCTIONS
// ---------------------------------------------------------
async function upsertClient(client) {
    if (!client || !client.outlet_code) {
        console.error("[DRIVE_SERVICE] upsertClient called with invalid client object.");
        return false;
    }
    const newRow = [
        client.client_id || "",
        String(client.outlet_code || ""),
        String(client.outlet_id || ""),
        client.property_name || "",
        client.db_name || "",
        client.machine_id || "",
        client.created_at || "",
        client.expiry_date || "",
        client.status || "ACTIVE",
        new Date().toISOString(),
        client.contact_email || "",
        client.contact_phone || "",
        client.tax_id || "",
        client.pin || ""
    ];
    const country = (0, outletCountry_1.normalizeOutletCountry)(client.country);
    const headers = country ? [...HEADERS, 'country'] : HEADERS;
    if (country)
        newRow.push(country);
    try {
        await sendToGoogleScript({
            action: 'upsert_client',
            sheetId: SHEET_ID,
            headers,
            newRow: newRow
        });
        log(`Client ${client.outlet_code} upserted in Google Sheets successfully`);
        return true;
    }
    catch (err) {
        console.error(`[DRIVE_SERVICE] Sheet upsert failed for ${client.outlet_code}:`, err.message);
        return false;
    }
}
// ---------------------------------------------------------
// GOOGLE DRIVE FUNCTIONS
// ---------------------------------------------------------
async function createClientFolder(outletCode) {
    try {
        const res = await sendToGoogleScript({
            action: 'create_folder',
            rootFolderId: ROOT_FOLDER_ID,
            folderName: String(outletCode)
        });
        log(`Folder created for ${outletCode}: ${res.folderId}`);
        return res.folderId;
    }
    catch (err) {
        console.error(`[DRIVE_SERVICE] Folder creation failed for ${outletCode}:`, err.message);
        throw err;
    }
}
async function uploadBackupViaScript(filePath, fileName, targetFolderId) {
    if (!(await isOnline())) {
        log("No internet, skipping upload");
        throw new Error("No internet connection.");
    }
    try {
        log(`Uploading ${fileName}...`);
        const base64Data = fs_1.default.readFileSync(filePath).toString('base64');
        const res = await sendToGoogleScript({
            action: 'upload_backup',
            folderId: targetFolderId,
            filename: fileName,
            mimeType: "application/octet-stream",
            base64: base64Data
        }, 5 * 60_000);
        log(`Upload success! File ID: ${res.fileId}`);
    }
    catch (error) {
        console.error("[DRIVE_SERVICE] Upload failed:", error.message);
        throw error;
    }
}
async function cleanOldBackups(folderId) {
    try {
        await sendToGoogleScript({
            action: 'clean_old_backups',
            folderId: folderId
        });
        log("Old backups cleaned successfully");
    }
    catch (error) {
        console.error("[DRIVE_SERVICE] Clean old backups failed:", error.message);
        throw error;
    }
}
// ---------------------------------------------------------
// RESTORE FUNCTION
// ---------------------------------------------------------
async function restoreLatestBackup(folderId, db_name) {
    try {
        log("Asking cloud for the latest backup...");
        const res = await sendToGoogleScript({
            action: 'download_latest_backup',
            folderId: folderId
        });
        log(`Downloading: ${res.filename}`);
        // Convert Base64 back to binary file
        const fileBuffer = Buffer.from(res.base64, 'base64');
        fs_1.default.writeFileSync("restore.enc", fileBuffer);
        log("File saved. Decrypting and restoring...");
        const decipher = crypto_1.default.createDecipher("aes-256-cbc", "SECRET_KEY");
        const extractProcess = (0, child_process_1.exec)(`tar -xf restore.zip`, (err) => {
            if (err)
                return console.error("[DRIVE_SERVICE] Extract error:", err);
            (0, child_process_1.exec)(`psql -U postgres ${db_name} < backup.sql`, (dbErr) => {
                if (dbErr)
                    return console.error("[DRIVE_SERVICE] Database restore failed:", dbErr);
                log("Database successfully restored from the latest backup!");
            });
        });
        fs_1.default.createReadStream("restore.enc")
            .pipe(decipher)
            .pipe(fs_1.default.createWriteStream("restore.zip"))
            .on("finish", () => {
            extractProcess;
        });
    }
    catch (error) {
        console.error("[DRIVE_SERVICE] Restore failed:", error.message);
    }
}
async function uploadFambakToDrive(filePath, fileName, outletCode) {
    try {
        let folderId = ROOT_FOLDER_ID;
        if (outletCode && outletCode !== 'ALL' && outletCode !== 'ENTERPRISE_ALL') {
            folderId = await createClientFolder(outletCode);
        }
        if (!folderId) {
            return { success: false, message: 'Google Drive folder ID not configured in system credentials.' };
        }
        const base64Data = fs_1.default.readFileSync(filePath).toString('base64');
        const res = await sendToGoogleScript({
            action: 'upload_backup',
            folderId: folderId,
            filename: fileName,
            mimeType: 'application/octet-stream',
            base64: base64Data
        }, 5 * 60_000);
        log('Fambak archive ' + fileName + ' stored on Google Drive (File ID: ' + (res?.fileId || 'ok') + ')');
        let verified = false;
        try {
            const stored = await sendToGoogleScript({ action: 'download_latest_backup', folderId, format: 'fambak' });
            verified = stored.filename === fileName && typeof stored.base64 === 'string' &&
                Buffer.from(stored.base64, 'base64').toString('base64') === base64Data;
        }
        catch (_) { }
        if (verified)
            await cleanOldBackups(folderId).catch(() => { });
        return {
            success: true, verified, fileId: res?.fileId,
            message: verified ? 'Google Drive copy verified.' : 'Uploaded to Google Drive. The uploaded file could not be verified.',
        };
    }
    catch (err) {
        console.warn('[DRIVE_SERVICE] uploadFambakToDrive error:', err.message);
        return { success: false, message: 'Google Drive upload failed: ' + err.message };
    }
}
exports.default = {
    sendToGoogleScript,
    upsertClient,
    createClientFolder,
    uploadBackupViaScript,
    cleanOldBackups,
    restoreLatestBackup,
    uploadFambakToDrive
};
