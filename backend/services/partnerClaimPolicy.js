"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_FRAUD_STRIKES = exports.MAX_OTP_ATTEMPTS = exports.OTP_TTL_MS = exports.CONSENT_WAIT_MS = exports.CLAIM_WINDOW_MS = void 0;
exports.canSubmitClaim = canSubmitClaim;
exports.canApproveClaim = canApproveClaim;
exports.requiresManualFollowup = requiresManualFollowup;
exports.CLAIM_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
exports.CONSENT_WAIT_MS = 48 * 60 * 60 * 1000;
exports.OTP_TTL_MS = 10 * 60 * 1000;
exports.MAX_OTP_ATTEMPTS = 5;
exports.MAX_FRAUD_STRIKES = 3;
function canSubmitClaim(input) {
    const age = input.now.getTime() - input.signupAt.getTime();
    return input.resellerActive === true &&
        input.kycApproved === true &&
        Number.isInteger(input.strikes) && input.strikes >= 0 &&
        input.strikes < exports.MAX_FRAUD_STRIKES &&
        input.assignedResellerId === null &&
        Number.isFinite(age) && age >= 0 && age <= exports.CLAIM_WINDOW_MS &&
        input.hasPendingClaim === false;
}
function canApproveClaim(input) {
    return input.status === 'CLIENT_VERIFIED' &&
        input.verifiedAt instanceof Date &&
        Number.isFinite(input.verifiedAt.getTime()) &&
        input.verifiedAt.getTime() <= input.now.getTime() &&
        input.assignedResellerId === null &&
        input.resellerActive === true && input.kycApproved === true &&
        Number.isInteger(input.strikes) && input.strikes >= 0 &&
        input.strikes < exports.MAX_FRAUD_STRIKES;
}
function requiresManualFollowup(status, submittedAt, now) {
    return status === 'PENDING_CLIENT' &&
        now.getTime() - submittedAt.getTime() >= exports.CONSENT_WAIT_MS;
}
