"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.verifySetupOtp = exports.requestSetupOtp = void 0;
exports.hasVerifiedSetupEmail = hasVerifiedSetupEmail;
exports.clearVerifiedSetupEmail = clearVerifiedSetupEmail;
const crypto_1 = require("crypto");
const emailService_1 = require("./emailService");
const setupOtpStore = new Map();
const verifiedSetupEmails = new Map();
function hasVerifiedSetupEmail(email, token) {
    if (typeof email !== 'string' || typeof token !== 'string')
        return false;
    const key = email.trim().toLowerCase();
    const verified = verifiedSetupEmails.get(key);
    if (!verified)
        return false;
    if (verified.expiresAt <= Date.now()) {
        verifiedSetupEmails.delete(key);
        return false;
    }
    return verified.token === token;
}
function clearVerifiedSetupEmail(email, token) {
    if (hasVerifiedSetupEmail(email, token))
        verifiedSetupEmails.delete(email.trim().toLowerCase());
}
const requestSetupOtp = async (req, res) => {
    const { email } = req.body;
    try {
        if (typeof email !== "string" || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
            return res.status(400).json({ success: false, message: "Valid email is required." });
        }
        const emailKey = email.toLowerCase().trim();
        const now = Date.now();
        for (const [key, record] of setupOtpStore) {
            if (record.expiresAt <= now)
                setupOtpStore.delete(key);
        }
        for (const [key, record] of verifiedSetupEmails) {
            if (record.expiresAt <= now)
                verifiedSetupEmails.delete(key);
        }
        const existingRecord = setupOtpStore.get(emailKey);
        if (existingRecord) {
            const timeSinceLast = Date.now() - existingRecord.lastSentAt;
            if (timeSinceLast < 60000) {
                const waitSecs = Math.ceil((60000 - timeSinceLast) / 1000);
                throw new Error(`Please wait ${waitSecs} seconds before requesting a new code.`);
            }
        }
        const otpCode = String((0, crypto_1.randomInt)(0, 1_000_000)).padStart(6, "0");
        setupOtpStore.set(emailKey, {
            otp: otpCode,
            expiresAt: Date.now() + 600000,
            lastSentAt: Date.now(),
            attempts: 0
        });
        const sent = await (0, emailService_1.sendEmail)(emailKey, 'Famalth Lynx outlet verification', `<p>Your outlet verification code is <strong>${otpCode}</strong>. It expires in 10 minutes.</p>`);
        if (!sent) {
            setupOtpStore.delete(emailKey);
            return res.status(502).json({ success: false, message: 'Could not send verification email.' });
        }
        res.json({ success: true, message: "Verification code sent to your email." });
    }
    catch (error) {
        console.error(`[SETUP_VERIFY] Request Error: ${error.message}`);
        res.status(400).json({ success: false, message: error.message });
    }
};
exports.requestSetupOtp = requestSetupOtp;
// ============================================================================
// 2. VERIFY SETUP OTP
// ============================================================================
const verifySetupOtp = async (req, res) => {
    const { email, otp } = req.body;
    try {
        if (!email || !otp) {
            return res.status(400).json({ success: false, message: "Email and OTP are required." });
        }
        const emailKey = email.toLowerCase().trim();
        const storedRecord = setupOtpStore.get(emailKey);
        if (!storedRecord) {
            return res.status(400).json({ success: false, message: "No active verification request found for this email." });
        }
        if (Date.now() > storedRecord.expiresAt) {
            setupOtpStore.delete(emailKey);
            return res.status(400).json({ success: false, message: "This code has expired. Please request a new one." });
        }
        const trimmedOtp = otp.toString().trim();
        if (storedRecord.attempts >= 5) {
            return res.status(429).json({ success: false, message: 'Too many attempts. Request a new code.' });
        }
        if (storedRecord.otp !== trimmedOtp) {
            storedRecord.attempts++;
            return res.status(401).json({ success: false, message: "Invalid verification code." });
        }
        setupOtpStore.delete(emailKey);
        const setup_token = (0, crypto_1.randomBytes)(32).toString('hex');
        verifiedSetupEmails.set(emailKey, { token: setup_token, expiresAt: Date.now() + 30 * 60_000 });
        res.json({ success: true, message: "Email verified successfully.", setup_token });
    }
    catch (error) {
        console.error(`[SETUP_VERIFY] Verify Error: ${error.message}`);
        res.status(500).json({ success: false, message: "An error occurred during verification." });
    }
};
exports.verifySetupOtp = verifySetupOtp;
module.exports = {
    requestSetupOtp: exports.requestSetupOtp,
    verifySetupOtp: exports.verifySetupOtp,
    hasVerifiedSetupEmail,
    clearVerifiedSetupEmail
};
exports.default = module.exports;
