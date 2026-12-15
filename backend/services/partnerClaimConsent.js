"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createClaimChallenge = createClaimChallenge;
exports.digestClaimOtp = digestClaimOtp;
exports.verifyClaimOtp = verifyClaimOtp;
const crypto_1 = require("crypto");
const partnerClaimPolicy_1 = require("./partnerClaimPolicy");
function createClaimChallenge(claimId, secret, now = new Date()) {
    if (!secret || Buffer.byteLength(secret) < 32)
        throw new Error('Claim consent secret must contain at least 32 bytes');
    const otp = (0, crypto_1.randomInt)(0, 1000000).toString().padStart(6, '0');
    const nonce = (0, crypto_1.randomBytes)(32).toString('hex');
    return { otp, nonce, digest: digestClaimOtp(claimId, nonce, otp, secret), expiresAt: new Date(now.getTime() + partnerClaimPolicy_1.OTP_TTL_MS) };
}
function digestClaimOtp(claimId, nonce, otp, secret) {
    if (!secret || Buffer.byteLength(secret) < 32)
        throw new Error('Invalid claim consent secret');
    return (0, crypto_1.createHmac)('sha256', secret).update(JSON.stringify([claimId, nonce, otp])).digest('hex');
}
function verifyClaimOtp(input) {
    if (!/^\d{6}$/.test(input.otp) || !/^[a-f0-9]{64}$/.test(input.digest))
        return false;
    const actual = digestClaimOtp(input.claimId, input.nonce, input.otp, input.secret);
    return (0, crypto_1.timingSafeEqual)(Buffer.from(actual, 'hex'), Buffer.from(input.digest, 'hex'));
}
