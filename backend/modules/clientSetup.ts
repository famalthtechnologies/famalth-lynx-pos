import { normalizeOutletCountry } from '../utils/outletCountry';
import os from "os";
import fs from "fs";
import path from "path";
import { randomUUID } from "node:crypto";

import { startBackupJob } from "../jobs/backupJob";
import { upsertClient, createClientFolder } from "./driveService";
import { uploadSystemConfigs } from "./updownconfig";
import { getAllSyncStates, getSyncState, updateSyncState } from "../utils/syncTracker";
import { getBackupStatus } from "../utils/backupTracker";

const rootDir = require('../utils/runtimeDataRoot')();

const CLIENT_FILE = path.join(rootDir, "client.json");
const DATA_DIR = path.dirname(CLIENT_FILE);
const LOG_FILE = path.join(rootDir, "init_process.log");

function logToFile(message: string, isError: boolean = false): void {
    const timestamp = new Date().toISOString();
    const logPrefix = isError ? "[ERROR]" : "[INFO]";
    const formattedMessage = `${timestamp} ${logPrefix} ${message}\n`;

    if (isError) {
        console.error(formattedMessage.trim());
    } else {
        console.log(formattedMessage.trim());
    }

    try {
        fs.appendFileSync(LOG_FILE, formattedMessage);
    } catch (err: any) {
        console.error(`Failed to write to log file: ${err.message}`);
    }
}

// Use a Set to track running backup jobs per outlet to prevent duplicate executions
const activeBackupJobs = new Set<string>();

export async function initClient(config: any, outlet: any, registrationExpiry?: string | Date): Promise<any> {
    if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
    }

    let clients: any[] = [];
    let needsSave = false;

    // 1. Load and parse the client file as an array
    const candidateFiles = [
        CLIENT_FILE,
        path.join(rootDir, "backend", "client.json"),
        path.join(process.cwd(), "client.json"),
        path.join(process.cwd(), "backend", "client.json")
    ];
    const existingFile = candidateFiles.find(f => fs.existsSync(f));

    try {
        if (existingFile) {
            const fileData = fs.readFileSync(existingFile, "utf8");
            clients = JSON.parse(fileData);

            // Migrate legacy single-object configurations to an array format
            if (!Array.isArray(clients)) {
                clients = [clients];
                needsSave = true;
            }
        } else {
            needsSave = true;
        }
    } catch (err) {
        logToFile("[INIT] Invalid client.json format. Reinitializing file.", true);
        clients = [];
        needsSave = true;
    }

    // 2. Identify or create the specific client configuration
    let clientIndex = clients.findIndex(c => c.outlet_code === outlet.outlet_code);
    let client = clientIndex >= 0 ? clients[clientIndex] : null;

    if (!client) {
        client = {
            client_id: randomUUID(),
            folderId: null,
            outlet_code: outlet.outlet_code,
            outlet_id: outlet.id,
            property_name: outlet.outlet_name,
            machine_id: os.hostname(),
            db_name: config.db_database,
            created_at: new Date().toISOString(),
            status: "ACTIVE",
            expiry_date: registrationExpiry || "",
            contact_email: outlet.contact_email || "",
            contact_phone: outlet.contact_phone || "",
            tax_id: outlet.tax_id || "",
            pin: outlet.recovery_pin_hash || "",
        };
        clients.push(client);
        clientIndex = clients.length - 1;
        needsSave = true;
    }

    const country = normalizeOutletCountry(outlet.country);
    if (country && client.country !== country) {
        client.country = country;
        needsSave = true;
        updateSyncState(client.outlet_code, 'sheet_synced', false);
    }

    if (needsSave) {
        try {
            const dataStr = JSON.stringify(clients, null, 2);
            fs.writeFileSync(CLIENT_FILE, dataStr);
            const backendClientFile = path.join(rootDir, "backend", "client.json");
            if (backendClientFile !== CLIENT_FILE && fs.existsSync(path.dirname(backendClientFile))) {
                try { fs.writeFileSync(backendClientFile, dataStr); } catch (_) {}
            }
            logToFile(`[INIT] Local configuration updated successfully.`);
        } catch (err: any) {
            logToFile(`[INIT] Failed to persist local configuration: ${err.message}`, true);
        }
    }


    // Fetch synchronization state specific to this outlet
    if (!Object.hasOwn(getAllSyncStates(), client.outlet_code)) {
        updateSyncState(client.outlet_code, 'folder_created', false);
    }
    const syncState = getSyncState(client.outlet_code);

    // 3. Task: Create Cloud Directory
    if (!syncState.folder_created || !client.folderId) {
        try {
            logToFile(`[INIT] Creating cloud directory for outlet: ${client.outlet_code}`);
            const newFolderId = await createClientFolder(client.outlet_code);

            if (newFolderId) {
                client.folderId = newFolderId;
                clients[clientIndex] = client;
                updateSyncState(client.outlet_code, 'folder_created', true);

                fs.writeFileSync(CLIENT_FILE, JSON.stringify(clients, null, 2));

                logToFile(`[INIT] Directory allocated. ID: ${client.folderId}`);
            }
        } catch (err: any) {
            logToFile(`[INIT] Directory creation failed: ${err.message}`, true);
            client.folderId = null;
        }
    }

    // 4. Task: Initialize Backup Scheduler
    if (client.folderId && !syncState.backup_synced) {
        if (!activeBackupJobs.has(client.outlet_code)) {
            try {
                activeBackupJobs.add(client.outlet_code);
                updateSyncState(client.outlet_code, 'backup_synced', true);

                startBackupJob(client, config);
                logToFile(`[INIT] Backup scheduler activated for outlet: ${client.outlet_code}`);
            } catch (err: any) {
                logToFile(`[INIT] Backup scheduler failed: ${err.message}`, true);
                activeBackupJobs.delete(client.outlet_code);
            }
        }
    }

    // 5. Task: Synchronize Cloud Ledger (Sheets)
    if (!syncState.sheet_synced) {
        try {
            logToFile(`[INIT] Synchronizing ledger for outlet: ${client.outlet_code}`);
            if (await upsertClient(client)) {
                updateSyncState(client.outlet_code, 'sheet_synced', true);
            }
        } catch (err: any) {
            logToFile(`[INIT] Ledger synchronization failed: ${err.message}`, true);
        }
    }

    if (!syncState.config_synced && client.folderId) {
        try {
            logToFile(`[INIT] Uploading system configurations and license for outlet: ${client.outlet_code}`);
            await uploadSystemConfigs(client.folderId);
            updateSyncState(client.outlet_code, 'config_synced', true);
        } catch (err: any) {
            logToFile(`[INIT] Configuration upload failed: ${err.message}`, true);
        }
    }

    return client;
}

// Serialize local recovery so simultaneous POS logins do not create duplicate records.
let localInitialization = Promise.resolve();

export function restoreLocalStateAfterLogin(outlet: any): void {
    if (process.platform !== 'win32' || process.env.DATABASE_URL || process.env.DB_HOST ||
        process.env.IS_CLOUD === 'true' || !outlet?.outlet_code) return;

    localInitialization = localInitialization.then(async () => {
        if (fs.existsSync(CLIENT_FILE) && Object.hasOwn(getAllSyncStates(), outlet.outlet_code)) return;
        const loadConfig = require('../utils/decryptConfig');
        await initClient(loadConfig(), outlet);
    }).catch((error: any) => logToFile('Could not restore local outlet state: ' + error.message, true));
}

export default { initClient };
