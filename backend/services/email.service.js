"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getGmailAccessToken = getGmailAccessToken;
exports.sendViaGmailOAuthApi = sendViaGmailOAuthApi;
exports.sendMail = sendMail;
const nodemailer_1 = __importDefault(require("nodemailer"));
const https_1 = __importDefault(require("https"));
/**
 * Helper function to fetch OAuth2 Access Token from Google
 */
async function getGmailAccessToken(clientId, clientSecret = '', refreshToken) {
    const postData = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token'
    }).toString();
    return new Promise((resolve, reject) => {
        const req = https_1.default.request({
            hostname: 'oauth2.googleapis.com',
            path: '/token',
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                'Content-Length': Buffer.byteLength(postData)
            }
        }, (res) => {
            let data = '';
            res.on('data', (chunk) => (data += chunk));
            res.on('end', () => {
                try {
                    const parsed = JSON.parse(data);
                    if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300 && parsed.access_token) {
                        resolve(parsed.access_token);
                    }
                    else {
                        reject(new Error(`OAuth2 Token error (${res.statusCode}): ${parsed.error_description || parsed.error || data}`));
                    }
                }
                catch (e) {
                    reject(new Error(`Failed to parse OAuth2 token response: ${e.message}`));
                }
            });
        });
        req.on('error', reject);
        req.write(postData);
        req.end();
    });
}
/**
 * Send email strictly via Gmail OAuth2 REST API (HTTPS Port 443)
 */
async function sendViaGmailOAuthApi({ clientId, clientSecret = '', refreshToken, user, fromName, to, subject, htmlContent, attachments = [] }) {
    console.log(`[EMAIL SERVICE] Fetching OAuth2 access token for ${user} (Gmail REST API)...`);
    const accessToken = await getGmailAccessToken(clientId, clientSecret, refreshToken);
    const senderHeader = fromName ? `"${fromName}" <${user}>` : user;
    const utf8Subject = `=?utf-8?B?${Buffer.from(subject).toString('base64')}?=`;
    const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
    let message = '';
    if (!hasAttachments) {
        const messageParts = [
            `From: ${senderHeader}`,
            `To: ${to}`,
            `Subject: ${utf8Subject}`,
            'MIME-Version: 1.0',
            'Content-Type: text/html; charset=utf-8',
            '',
            htmlContent
        ];
        message = messageParts.join('\r\n');
    }
    else {
        const boundary = `----=_Part_${Date.now()}_${Math.random().toString(36).slice(2)}`;
        const parts = [
            `From: ${senderHeader}`,
            `To: ${to}`,
            `Subject: ${utf8Subject}`,
            'MIME-Version: 1.0',
            `Content-Type: multipart/mixed; boundary="${boundary}"`,
            '',
            `--${boundary}`,
            'Content-Type: text/html; charset=utf-8',
            'Content-Transfer-Encoding: 7bit',
            '',
            htmlContent,
            ''
        ];
        for (const att of attachments) {
            if (!att || !att.content)
                continue;
            const fname = att.filename || 'attachment.pdf';
            const ctype = att.contentType || 'application/pdf';
            const buf = Buffer.isBuffer(att.content) ? att.content : Buffer.from(att.content);
            const b64 = buf.toString('base64').replace(/(.{76})/g, '$1\r\n');
            parts.push(`--${boundary}`, `Content-Type: ${ctype}; name="${fname}"`, `Content-Disposition: attachment; filename="${fname}"`, 'Content-Transfer-Encoding: base64', '', b64, '');
        }
        parts.push(`--${boundary}--`);
        message = parts.join('\r\n');
    }
    const encodedMessage = Buffer.from(message)
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
    const postData = JSON.stringify({ raw: encodedMessage });
    return new Promise((resolve, reject) => {
        const req = https_1.default.request({
            hostname: 'gmail.googleapis.com',
            path: '/gmail/v1/users/me/messages/send',
            method: 'POST',
            headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(postData)
            }
        }, (res) => {
            let data = '';
            res.on('data', (chunk) => (data += chunk));
            res.on('end', () => {
                if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
                    console.log(`[GMAIL API PO SUCCESS] Sent to ${to}: ${data}`);
                    resolve(true);
                }
                else {
                    reject(new Error(`Gmail REST API error (${res.statusCode}): ${data}`));
                }
            });
        });
        req.on('error', reject);
        req.write(postData);
        req.end();
    });
}
/**
 * Helper service to send email via database-configured or environment email credentials.
 *
 * ROUTING RULES:
 * - systemEmail: true  → Famalth platform emails (OTP, registration). Uses system/env config as fallback.
 * - systemEmail: false (default) → Outlet business emails (Offer Letter, PO, termination, welcome).
 *   ONLY uses the outlet's own configured email. If the outlet has no email config → silently skipped (no fallback).
 */
async function sendMail({ db, outlet_id, to, subject, text, html, attachments, fromName: fromNameOverride, systemEmail = false }) {
    try {
        let config = null;
        if (!db || !db.models) {
            try {
                db = require('../db/models/index');
            }
            catch (e) { }
        }
        if (db && db.models && db.models.email_configurations) {
            if (outlet_id) {
                // Always try outlet-specific config first
                config = await db.models.email_configurations.findOne({
                    where: { outlet_id }
                });
            }
            if (!config && systemEmail) {
                // For system/platform emails only: fall back to system-wide active config
                config = await db.models.email_configurations.findOne({
                    where: { is_active: true },
                    order: [['id', 'DESC']]
                });
            }
            if (!config && !systemEmail) {
                // Outlet email with no outlet config → skip silently, do NOT use system email
                console.warn(`[EMAIL SERVICE] Outlet ${outlet_id} has no email configuration. Outlet email to ${to} (${subject}) skipped — not falling back to system email.`);
                return false;
            }
        }
        else if (!systemEmail && outlet_id) {
            // DB models unavailable; for outlet emails, we cannot send without outlet config
            console.warn(`[EMAIL SERVICE] DB models not available for outlet ${outlet_id}. Outlet email to ${to} skipped.`);
            return false;
        }
        // For outlet emails: if still no DB config found, never use env/system credentials
        if (!config && !systemEmail) {
            console.warn(`[EMAIL SERVICE] No outlet email config found for outlet ${outlet_id}. Outlet email to ${to} skipped.`);
            return false;
        }
        const providerType = (config?.provider_type || (systemEmail ? process.env.EMAIL_PROVIDER : '') || '').toString().toUpperCase();
        const gmailClientId = config?.gmail_client_id || (systemEmail ? (process.env.GMAIL_CLIENT_ID || process.env.GMAIL_OAUTH_CLIENT_ID) : '');
        const gmailClientSecret = config?.gmail_client_secret || (systemEmail ? (process.env.GMAIL_CLIENT_SECRET || process.env.GMAIL_OAUTH_CLIENT_SECRET) : '');
        const gmailRefreshToken = config?.gmail_refresh_token || (systemEmail ? (process.env.GMAIL_REFRESH_TOKEN || process.env.GMAIL_OAUTH_REFRESH_TOKEN) : '');
        const emailUser = config?.smtp_user || config?.from_email || (systemEmail ? (process.env.EMAIL_USER || process.env.EMAIL_ID) : '');
        const isGmailOAuth = providerType === 'GMAIL_OAUTH' || providerType === 'GMAIL' || (gmailClientId && gmailRefreshToken);
        const fromEmail = config?.from_email || config?.smtp_user || emailUser || 'noreply@retail.com';
        const fromName = (fromNameOverride && fromNameOverride.trim()) || config?.from_name || config?.sender_name || process.env.EMAIL_FROM_NAME || 'Retail POS';
        const htmlContent = html || `<p>${text || subject}</p>`;
        // MODE 1: GMAIL OAUTH2 REST API (HTTPS Port 443 - Ultra fast)
        if (isGmailOAuth && gmailClientId && gmailRefreshToken) {
            console.log(`[EMAIL SERVICE] Sending PO/Invoice via Gmail OAuth2 REST API (Port 443) to ${to}...`);
            return await sendViaGmailOAuthApi({
                clientId: gmailClientId,
                clientSecret: gmailClientSecret,
                refreshToken: gmailRefreshToken,
                user: emailUser || fromEmail,
                fromName: fromName,
                to: to,
                subject: subject,
                htmlContent: htmlContent,
                attachments: attachments
            });
        }
        // MODE 2: STANDARD SMTP FALLBACK
        const isSecure = Number(config?.smtp_port) === 465 ||
            (config?.encryption_type && String(config.encryption_type).includes('SSL'));
        const smtpPass = config?.smtp_pass || (systemEmail ? (process.env.EMAIL_PASS || process.env.SMTP_PASS) : '');
        if (!emailUser || !smtpPass) {
            console.warn(`[EMAIL SERVICE] No SMTP credentials configured (user or password missing) for outlet ${outlet_id || 'system'}. Email to ${to} skipped.`);
            return false;
        }
        const transporter = nodemailer_1.default.createTransport({
            host: config?.smtp_host || process.env.EMAIL_HOST || 'smtp.gmail.com',
            port: Number(config?.smtp_port) || Number(process.env.EMAIL_PORT) || 587,
            secure: isSecure,
            auth: {
                user: emailUser,
                pass: smtpPass
            },
            tls: { rejectUnauthorized: false }
        });
        const mailOptions = {
            from: `"${fromName}" <${fromEmail}>`,
            to,
            subject,
            text,
            html: htmlContent,
            attachments
        };
        const info = await transporter.sendMail(mailOptions);
        console.log(`[EMAIL SERVICE SMTP SUCCESS] Message sent to ${to}: ${info.messageId}`);
        return true;
    }
    catch (error) {
        console.warn(`[EMAIL SERVICE NOTICE] Delivery to ${to} could not be completed: ${error?.message || error}`);
        return false;
    }
}
module.exports = {
    getGmailAccessToken,
    sendViaGmailOAuthApi,
    sendMail
};
