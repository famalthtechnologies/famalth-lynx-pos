const fs = require("fs");
const path = require("path");
const bcrypt = require("bcryptjs");
const { sendToGoogleScript } = require("../../modules/driveService");
const { restoreLatestOutletBackup } = require("../../modules/restore");
const https = require('https');
const { spawn } = require('child_process');
const { randomBytes, randomInt } = require('crypto');
const { findRecoveryOutlet, findRecoveryOutletsByContact, usesControlPlaneRecovery } = require('./recoveryDirectory');
const { TenantBackupService } = require('../../services/tenantBackup.service');
const { callBackupKeyService } = require('./backupKeyRecovery');
const { canonicalBackupOutlet, saveOutletBackupKey } = require('../../services/outletBackupKeys');
const rootDir = require('../../utils/runtimeDataRoot')();

const CLIENT_FILE = path.join(rootDir, "client.json");
const { sendEmail } = require("../../modules/emailService");
const { sendOutletRecoveryEmail } = require("../../modules/emailService");

const OTP_STORE_FILE = path.join(rootDir, "data", "otp_store.json");
const recoveryTickets = new Map<string, { folderId: string | null; clientData: any; expires: number; emailVerified: boolean }>();
const driveKeyChallenges = new Map<string, { challenge: string; email: string; expires: number }>();

function issueRecoveryTicket(folderId: string | null, clientData: any, emailVerified = false) {
    const now = Date.now();
    for (const [id, ticket] of recoveryTickets) {
        if (ticket.expires <= now) recoveryTickets.delete(id);
    }
    if (!clientData?.outlet_code) throw new Error('Outlet recovery details are incomplete.');
    const token = randomBytes(32).toString('hex');
    recoveryTickets.set(token, { folderId, clientData, expires: now + 10 * 60 * 1000, emailVerified });
    return token;
}

function normalizeValue(value: any) {
    return value ? value.toString().trim().toLowerCase() : "";
}

function readOtpStore(): Record<string, any> {
    try {
        if (!fs.existsSync(OTP_STORE_FILE)) {
            return {};
        }

        const raw = fs.readFileSync(OTP_STORE_FILE, "utf8");
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch (error: any) {
        console.error(`[RECOVERY] OTP store read failed: ${error.message}`);
        return {};
    }
}

function writeOtpStore(store: any) {
    fs.mkdirSync(path.dirname(OTP_STORE_FILE), { recursive: true });
    fs.writeFileSync(OTP_STORE_FILE, JSON.stringify(store, null, 2));
}

function pruneExpiredOtps(store: any) {
    const now = Date.now();
    for (const [key, record] of Object.entries(store) as any) {
        if (!record || !record.expiresAt || now > record.expiresAt) {
            delete store[key];
        }
    }
}

function recordFailedOtpAttempt(store: any, key: string, record: any) {
    record.attempts = (record.attempts || 0) + 1;
    if (record.attempts >= 5) delete store[key];
    writeOtpStore(store);
}

function findStoredOtp(store: any, outletCode: any, contactStr: any) {
    const normalizedOutletCode = normalizeValue(outletCode);
    const normalizedContactStr = normalizeValue(contactStr);

    for (const [emailKey, record] of Object.entries(store) as any) {
        const recordOutletCode = normalizeValue(record && record.outletCode);
        const recordContactStr = normalizeValue(record && record.contactStr);
        const recordEmail = normalizeValue(record && (record.targetEmail || emailKey));

        const outletMatches = normalizedOutletCode && recordOutletCode === normalizedOutletCode;
        const contactMatches = !recordOutletCode && normalizedContactStr &&
            (recordContactStr === normalizedContactStr || recordEmail === normalizedContactStr);
        if (normalizedOutletCode ? outletMatches : contactMatches) {
            return { emailKey, record };
        }
    }

    return { emailKey: "", record: null };
}
/**
 * STEP 1: Verifies the Outlet Code AND the Recovery PIN
 */
async function verifyOutletForRecovery(req: any, res: any) {
    if (req.setTimeout) req.setTimeout(5 * 60 * 1000);
    if (res.setTimeout) res.setTimeout(5 * 60 * 1000);
    const { outletCode, pin } = req.body;

    if (!outletCode || !pin) {
        return res.status(400).json({
            success: false,
            message: "Both Outlet Code and Recovery PIN are required."
        });
    }

    try {
        console.log(`[RECOVERY] Requesting cloud verification for: ${outletCode}...`);

        const response = await findRecoveryOutlet(req.propertyDb, outletCode);

        if (normalizeValue(response?.client?.outlet_code) !== normalizeValue(outletCode)) {
            throw new Error('Outlet not found in cloud records.');
        }
        // 1. Verify the PIN against the hashed PIN from the cloud
        const storedHash = response.client.recovery_pin_hash;
        if (!storedHash) {
            throw new Error("Security Error: This outlet does not have a valid Recovery PIN configured. Please contact support.");
        }

        const isPinValid = await bcrypt.compare(pin.toString(), storedHash);
        if (!isPinValid) {
            return res.status(401).json({
                success: false,
                message: "Authentication Failed: Incorrect Recovery PIN."
            });
        }

        console.log(`[RECOVERY] PIN verified successfully for ${outletCode}.`);

        // 2. Strip the hash before sending the payload back to the Flutter UI
        delete response.client.recovery_pin_hash;

        return res.json({
            success: true,
            message: `Identity verified. Ready to restore data for ${response.client.property_name}.`,
            folderId: response.folderId,
            clientData: response.client,
            recovery_token: issueRecoveryTicket(response.folderId, response.client)
        });

    } catch (error) {
        console.error(`[RECOVERY] Verification failed: ${error.message}`);
        return res.status(400).json({ success: false, message: error.message });
    }
}

/**
 * STEP 2: Executes the Restore and Saves Extended Config
 */
async function executeFullSystemRecovery(req: any, res: any) {
    if (req.setTimeout) req.setTimeout(15 * 60 * 1000);
    if (res.setTimeout) res.setTimeout(15 * 60 * 1000);
    const token = String(req.body?.recovery_token || '');
    const ticket = recoveryTickets.get(token);
    if (!ticket || ticket.expires <= Date.now()) {
        return res.status(403).json({ success: false, message: 'Verify this outlet again before starting recovery.' });
    }
    recoveryTickets.delete(token);
    const { folderId, clientData } = ticket;
    const skipRestore = req.body.skipRestore === true;

    try {
        console.log(`[RECOVERY] Executing system setup for: ${clientData.outlet_code} (skipRestore: ${!!skipRestore})`);

        if (usesControlPlaneRecovery()) {
            if (!skipRestore && !ticket.emailVerified) {
                return res.status(403).json({ success: false, message: 'Verify the outlet’s registered email before restoring a cloud backup.' });
            }
            const outlet = await findRecoveryOutlet(req.propertyDb, clientData.outlet_code);
            if (!outlet || normalizeValue(outlet.client.contact_email) !== normalizeValue(clientData.contact_email)) {
                return res.status(403).json({ success: false, message: 'Outlet registration changed. Verify this outlet again.' });
            }
            if (!skipRestore) {
                const code = outlet.client.outlet_code;
                const snapshots = await TenantBackupService.listCloudSnapshots(code, false, req.propertyDb);
                const snapshot = snapshots.find(item => item.scope === 'OUTLET' && /\.fambak$/i.test(item.filename));
                if (!snapshot) throw new Error('No cloud .fambak snapshot was found for this outlet.');
                const bytes = await TenantBackupService.readBackupBuffer(req.propertyDb, snapshot.filename, code, false);
                if (!bytes?.length) throw new Error('The outlet’s cloud snapshot could not be opened.');
                const manifest = await TenantBackupService.inspectBackupManifest(bytes);
                if (manifest.scope !== 'OUTLET' || manifest.outlets.length !== 1 ||
                    normalizeValue(manifest.outlets[0].code) !== normalizeValue(code)) {
                    throw new Error('The cloud snapshot does not belong to the verified outlet.');
                }
                await TenantBackupService.restoreFambakBackup(req.propertyDb, bytes, {
                    scope: 'OUTLET', selectedOutletCode: code, targetOutletCode: code, overwriteExisting: false,
                    requireActiveUser: true,
                });
            }
            return res.json({ success: true, message: skipRestore ? 'Outlet verified.' : 'Cloud outlet backup restored.' });
        }

        if (!skipRestore) {
            if (!folderId) throw new Error('No Google Drive backup folder was found for this outlet.');
            await restoreLatestOutletBackup(folderId, clientData.outlet_code);
        }

        // 1. Read existing configuration safely
        let clients = [];
        if (fs.existsSync(CLIENT_FILE)) {
            try {
                const fileData = fs.readFileSync(CLIENT_FILE, "utf8");
                clients = JSON.parse(fileData);
                if (!Array.isArray(clients)) {
                    clients = [clients];
                }
            } catch (err) {
                console.error("[RECOVERY] Existing client.json is corrupted. Rebuilding array.");
                clients = [];
            }
        }

        // 2. Rebuild the restored client object WITH new enterprise fields
        const restoredClientObj = {
            client_id: clientData.client_id,
            folderId: folderId,
            outlet_code: clientData.outlet_code,
            outlet_id: clientData.outlet_id,
            property_name: clientData.property_name,
            db_name: clientData.db_name,
            status: clientData.status,

            // New Identity Fields synced from Google Sheets
            contact_email: clientData.contact_email || "",
            contact_phone: clientData.contact_phone || "",
            tax_id: clientData.tax_id || ""
        };

        // 3. Upsert the restored client into the array
        const clientIndex = clients.findIndex(c => c.outlet_code === restoredClientObj.outlet_code);
        if (clientIndex >= 0) {
            clients[clientIndex] = restoredClientObj;
        } else {
            clients.push(restoredClientObj);
        }

        fs.writeFileSync(CLIENT_FILE, JSON.stringify(clients, null, 2));
        console.log(`[RECOVERY] Local client.json configuration updated.`);

        // 4. Download external dependencies and restore database
        console.log("[RECOVERY] Sequence complete. Awaiting system restart.");

        res.json({
            success: true,
            message: "System recovered successfully!"
        });

    } catch (error) {
        console.error(`[RECOVERY] Critical Failure: ${error.message}`);

        res.status(500).json({
            success: false,
            message: "Restore failed: " + error.message
        });
    }
}

// ============================================================================
// OTP FALLBACK FUNCTIONS (To support your Flutter UI's "Forgot PIN / ID" flow)
// ============================================================================

async function requestRecoveryOtp(req, res) {
    const { outletCode, contactStr } = req.body;

    try {
        const otpStore = readOtpStore();
        pruneExpiredOtps(otpStore);

        let targetEmail = "";
        let targetOutletCode = outletCode || "";
        let matchedOutlets = [];
        let targetContact = contactStr || "";
        // Scenario A: User knows Outlet Code, forgot PIN
        if (outletCode) {
            const response = await findRecoveryOutlet(req.propertyDb, outletCode);
            if (normalizeValue(response?.client?.outlet_code) !== normalizeValue(outletCode)) {
                throw new Error('Outlet not found in cloud records.');
            }
            targetEmail = response.client.contact_email;
            if (!targetEmail) throw new Error("No recovery email is registered to this outlet.");
            if (req.body.provisionBackupKey === true && !usesControlPlaneRecovery()) {
                const code = canonicalBackupOutlet(outletCode);
                const broker = await callBackupKeyService('request-otp', { outletCode: code, email: targetEmail });
                const now = Date.now();
                for (const [id, entry] of driveKeyChallenges) {
                    if (entry.expires <= now) driveKeyChallenges.delete(id);
                }
                driveKeyChallenges.set(code, { challenge: broker.challenge, email: normalizeValue(targetEmail), expires: now + 600_000 });
                return res.json({ success: true, message: broker.message });
            }
        }
        // Scenario B: User forgot Outlet Code, provided Email/Phone
        else if (contactStr) {
            const outlets = await findRecoveryOutletsByContact(req.propertyDb, contactStr);
            targetEmail = outlets[0]?.contact_email;
            if (!targetEmail) throw new Error('No recovery email is registered for this contact.');
            matchedOutlets = outlets.filter(outlet => normalizeValue(outlet.contact_email) === normalizeValue(targetEmail));
            targetOutletCode = "";
        } else {
            throw new Error("Must provide either Outlet Code or Contact details.");
        }

        const emailKey = normalizeValue(targetEmail);

        // ---------------------------------------------------------
        // SPAM PREVENTION: 3-Minute Cooldown Check
        // ---------------------------------------------------------
        const existingRecord = otpStore[emailKey];
        if (existingRecord) {
            const timeSinceLastSent = Date.now() - existingRecord.lastSentAt;
            const cooldownMs = 3 * 60 * 1000; // 3 minutes in milliseconds

            if (timeSinceLastSent < cooldownMs) {
                const remainingSecs = Math.ceil((cooldownMs - timeSinceLastSent) / 1000);
                throw new Error(`Please wait ${remainingSecs} seconds before requesting a new OTP.`);
            }
        }

        // 1. Generate 6-digit OTP
        const otpCode = String(randomInt(100000, 1000000));

        // 2. Save OTP to memory
        otpStore[emailKey] = {
            otp: otpCode,
            outletCode: targetOutletCode,
            contactStr: targetContact,
            targetEmail,
            outlets: matchedOutlets,
            expiresAt: Date.now() + 600000, // Valid for 10 minutes
            lastSentAt: Date.now()          // Tracked for 3-minute cooldown
        };

        writeOtpStore(otpStore);

        // 3. Send Email
        if (await sendEmail(targetEmail, 'Famalth Lynx outlet recovery code',
            '<p>Your outlet recovery code is <strong>' + otpCode + '</strong>. It expires in ten minutes.</p>') !== true) {
            delete otpStore[emailKey];
            writeOtpStore(otpStore);
            throw new Error('Unable to send the code to the registered email.');
        }

        res.json({
            success: true,
            message: "OTP sent successfully. Please check your inbox."
        });

    } catch (error) {
        res.status(400).json({ success: false, message: error.message });
    }
}

async function verifyAndRecoverConfig(req, res) {
    try {
        const { outletCode, otp } = req.body;

        if (!outletCode) {
            return res.status(400).json({ success: false, message: "Outlet Code is required." });
        }
        if (!otp) {
            return res.status(400).json({ success: false, message: "OTP is required." });
        }

        console.log(`[RECOVERY] Verifying OTP for Outlet: ${outletCode}...`);

        const cloudResponse = await findRecoveryOutlet(req.propertyDb, outletCode);

        if (normalizeValue(cloudResponse?.client?.outlet_code) !== normalizeValue(outletCode)) {
            return res.status(404).json({ success: false, message: "Outlet not found in cloud records." });
        }

        const targetEmail = cloudResponse.client.contact_email;
        const folderId = cloudResponse.folderId;

        if (!targetEmail || (!usesControlPlaneRecovery() && !folderId)) {
            return res.status(400).json({
                success: false,
                message: "Cloud record is incomplete (missing email or folder ID)."
            });
        }

        const otpStore = readOtpStore();
        pruneExpiredOtps(otpStore);
        const emailKey = normalizeValue(targetEmail);

        // 2. Verify the OTP from the persistent store
        const storedRecord = otpStore[emailKey];

        if (normalizeValue(storedRecord?.outletCode) !== normalizeValue(outletCode)) {
            return res.status(401).json({
                success: false,
                message: "OTP expired or not requested. Please request a new one."
            });
        }

        if (Date.now() > storedRecord.expiresAt) {
            delete otpStore[emailKey]; // Clean up expired OTP immediately
            writeOtpStore(otpStore);
            return res.status(401).json({
                success: false,
                message: "OTP has expired. Please request a new one."
            });
        }

        if (storedRecord.otp !== otp) {
            recordFailedOtpAttempt(otpStore, emailKey, storedRecord);
            return res.status(401).json({
                success: false,
                message: "Invalid OTP entered. Please try again."
            });
        }


        delete otpStore[emailKey];
        writeOtpStore(otpStore);
        if (usesControlPlaneRecovery()) return res.json({ success: true, message: 'Outlet verified by the control plane.' });
        console.log(`✅ [RECOVERY] OTP Verified! Downloading config.enc from Folder: ${folderId}`);

        let downloaded = false;
        try {
            const resEnc = await sendToGoogleScript({
                action: 'download_config',
                folderId: folderId,
                filename: "config.enc"
            });
            if (resEnc && resEnc.base64) {
                const configPath = path.join(rootDir, 'config.enc');
                fs.writeFileSync(configPath, Buffer.from(resEnc.base64, 'base64'));
                downloaded = true;
            }
        } catch (e) {
            console.warn(`⚠️ Cloud config.enc download notice: ${e.message}`);
        }

        if (!downloaded && !process.env.DATABASE_URL && !process.env.DB_HOST) {
            throw new Error("config.enc file is missing in the cloud backup.");
        }

        res.json({
            success: true,
            message: "System configuration recovered successfully!"
        });

    } catch (error) {
        console.error("[RECOVERY_ERROR]", error.message);
        res.status(500).json({
            success: false,
            message: error.message || "Failed to verify OTP or download configuration."
        });
    }
};



// ============================================================================
// 2. VERIFY OTP
// ============================================================================
async function verifyRecoveryOtp(req, res) {
    const { otp, contactStr, outletCode } = req.body;

    try {
        if (!otp) throw new Error("OTP code is required.");
        if (outletCode && !usesControlPlaneRecovery()) {
            const code = canonicalBackupOutlet(outletCode);
            const portable = driveKeyChallenges.get(code);
            if (portable && portable.expires > Date.now()) {
                const response = await findRecoveryOutlet(req.propertyDb, code);
                if (!response || normalizeValue(response.client.contact_email) !== portable.email) {
                    throw new Error('Outlet registration changed. Request a new email code.');
                }
                const broker = await callBackupKeyService('verify-otp', { challenge: portable.challenge, otp });
                driveKeyChallenges.delete(code);
                if (broker.outletCode !== code) throw new Error('The verified key does not match this outlet.');
                saveOutletBackupKey(code, broker.key);
                delete response.client.recovery_pin_hash;
                return res.json({
                    success: true, clientData: response.client,
                    recovery_token: issueRecoveryTicket(response.folderId, response.client, true),
                });
            }
        }

        const otpStore = readOtpStore();
        pruneExpiredOtps(otpStore);
        const { emailKey: storedEmailKey, record: storedRecord }: any = findStoredOtp(
            otpStore,
            outletCode,
            contactStr
        ) || {};

        if (!storedRecord) {
            throw new Error("No active OTP request found. Please request a new code.");
        }

        // 1. Check if expired (past 10 minutes)
        if (Date.now() > storedRecord.expiresAt) {
            delete otpStore[storedEmailKey];
            writeOtpStore(otpStore);
            throw new Error("This OTP has expired. Please request a new one.");
        }

        // 2. Verify Code
        if (storedRecord.otp !== otp.toString().trim()) {
            recordFailedOtpAttempt(otpStore, storedEmailKey, storedRecord);
            throw new Error("Invalid OTP code. Please try again.");
        }

        // 3. Success! Delete it so it cannot be reused.
        delete otpStore[storedEmailKey];
        writeOtpStore(otpStore);

        if (storedRecord.outlets && storedRecord.outlets.length > 0) {

            // 1. Send the email with the list of their outlets
            await sendOutletRecoveryEmail(storedEmailKey, storedRecord.outlets);

            // 2. Return the list to Flutter for the Checkbox UI
            return res.json({
                success: true,
                message: "Outlets found! A backup copy has been sent to your email.",
                data: {
                    outlets: storedRecord.outlets,
                    verified_email: storedEmailKey
                }
            });
        }

        const response = await findRecoveryOutlet(req.propertyDb, storedRecord.outletCode);

        if (!response || normalizeValue(response.client.contact_email) !== normalizeValue(storedEmailKey)) {
            throw new Error('Outlet registration changed. Request a new verification code.');
        }
        // Strip the pin hash before sending data back to the Flutter UI
        if (response.client && response.client.recovery_pin_hash) {
            delete response.client.recovery_pin_hash;
        }

        // 5. Return everything Flutter needs to execute the restore
        res.json({
            success: true,
            message: "Identity verified successfully.",
            folderId: response.folderId,
            clientData: response.client,
            recovery_token: issueRecoveryTicket(response.folderId, response.client, true),
            data: {
                outlet_code: storedRecord.outletCode,
                verified_email: storedEmailKey
            }
        });

    } catch (error) {
        console.error(`[OTP VERIFY ERROR] ${error.message}`);
        res.status(400).json({ success: false, message: error.message });
    }
}


async function triggerAutoReinstall(req, res) {
    const candidatePaths = [path.join(rootDir, 'Famalth_Lynx_Installer.exe'), path.join(rootDir, 'Retailpos_Installer.exe')];
    const localInstallerPath = candidatePaths.find(p => fs.existsSync(p)) || candidatePaths[0];
    const onlineUrl = "https://github.com/famalthtechnologies/famalth-lynx-pos/releases/download/1.0.0.0/Famalth_Lynx_Installer.exe";
    const downloadDest = path.join(rootDir, 'Famalth_Lynx_Installer_Downloaded.exe');

    // const launchInstaller = (exePath) => {
    //     // Added Inno Setup silent flags to hide the UI and suppress prompts
    //    // const silentArgs = ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'];

    //     const child = spawn(exePath, silentArgs, { detached: true, stdio: 'ignore' });
    //     child.unref();
    // };

    const launchInstaller = (exePath) => {
        const targetDir = rootDir;
        const args = [
            '/VERYSILENT',
            '/SUPPRESSMSGBOXES',
            '/NORESTART',
            `/DIR=${targetDir}`,
            `/D=${targetDir}`
        ];
        // Run detached so Node doesn't block the installer from killing it!
        const child = spawn(exePath, args, { detached: true, stdio: 'ignore' });
        child.unref();
    };

    if (fs.existsSync(localInstallerPath)) {
        console.log("[RECOVERY] Local installer found. Launching silently...");
        res.json({ success: true, message: "Local installer found. Launching recovery in background..." });
        return launchInstaller(localInstallerPath);
    }

    console.log("[RECOVERY] Local installer missing. Downloading from online utility...");

    const file = fs.createWriteStream(downloadDest);

    https.get(onlineUrl, (response) => {
        if (response.statusCode !== 200) {
            return res.status(500).json({
                success: false,
                message: "Not possible to recover automatically. Please contact your provider or manually run Retailpos_Installer.exe."
            });
        }

        response.pipe(file);

        file.on('finish', () => {
            file.close(() => {
                console.log("[RECOVERY] Download complete. Waiting for OS file lock release...");

                res.json({
                    success: true,
                    message: "Recovery tool downloaded. Running background repair..."
                });

                setTimeout(() => {
                    console.log("[RECOVERY] Launching installer silently...");
                    launchInstaller(downloadDest);
                }, 1000);
            });
        });

    }).on('error', (err) => {
        console.error("[RECOVERY_ERROR] Download failed:", err.message);
        fs.unlink(downloadDest, () => { });

        return res.status(500).json({
            success: false,
            message: "Not possible to recover automatically. Please contact your provider or manually run Retailpos_Installer.exe."
        });
    });
}

const recoveryController = {
    verifyRecoveryOtp,
    verifyOutletForRecovery,
    executeFullSystemRecovery,
    requestRecoveryOtp,
    triggerAutoReinstall,
    verifyAndRecoverConfig
};

module.exports = recoveryController;
export default recoveryController;


