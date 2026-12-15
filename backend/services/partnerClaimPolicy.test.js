"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const assert_1 = require("assert");
const partnerClaimPolicy_1 = require("./partnerClaimPolicy");
const now = new Date('2026-01-31T00:00:00Z');
const eligible = {
    resellerActive: true, kycApproved: true, strikes: 0,
    assignedResellerId: null, signupAt: now, now, hasPendingClaim: false,
};
assert_1.strict.equal((0, partnerClaimPolicy_1.canSubmitClaim)(eligible), true);
assert_1.strict.equal((0, partnerClaimPolicy_1.canSubmitClaim)({ ...eligible, kycApproved: false }), false);
assert_1.strict.equal((0, partnerClaimPolicy_1.canSubmitClaim)({ ...eligible, resellerActive: false }), false);
assert_1.strict.equal((0, partnerClaimPolicy_1.canSubmitClaim)({ ...eligible, strikes: 3 }), false);
assert_1.strict.equal((0, partnerClaimPolicy_1.canSubmitClaim)({ ...eligible, strikes: -1 }), false);
assert_1.strict.equal((0, partnerClaimPolicy_1.canSubmitClaim)({ ...eligible, assignedResellerId: 'other' }), false);
assert_1.strict.equal((0, partnerClaimPolicy_1.canSubmitClaim)({ ...eligible, hasPendingClaim: true }), false);
assert_1.strict.equal((0, partnerClaimPolicy_1.canSubmitClaim)({ ...eligible, signupAt: new Date(now.getTime() - partnerClaimPolicy_1.CLAIM_WINDOW_MS) }), true);
assert_1.strict.equal((0, partnerClaimPolicy_1.canSubmitClaim)({ ...eligible, signupAt: new Date(now.getTime() - partnerClaimPolicy_1.CLAIM_WINDOW_MS - 1) }), false);
assert_1.strict.equal((0, partnerClaimPolicy_1.canSubmitClaim)({ ...eligible, signupAt: new Date(now.getTime() + 1) }), false);
assert_1.strict.equal((0, partnerClaimPolicy_1.canSubmitClaim)({ ...eligible, signupAt: new Date(NaN) }), false);
const approval = {
    status: 'CLIENT_VERIFIED', verifiedAt: now, assignedResellerId: null,
    resellerActive: true, kycApproved: true, strikes: 0, now,
};
assert_1.strict.equal((0, partnerClaimPolicy_1.canApproveClaim)(approval), true);
assert_1.strict.equal((0, partnerClaimPolicy_1.canApproveClaim)({ ...approval, status: 'PENDING_CLIENT' }), false);
assert_1.strict.equal((0, partnerClaimPolicy_1.canApproveClaim)({ ...approval, verifiedAt: null }), false);
assert_1.strict.equal((0, partnerClaimPolicy_1.canApproveClaim)({ ...approval, assignedResellerId: 'other' }), false);
assert_1.strict.equal((0, partnerClaimPolicy_1.canApproveClaim)({ ...approval, strikes: 3 }), false);
assert_1.strict.equal((0, partnerClaimPolicy_1.requiresManualFollowup)('PENDING_CLIENT', new Date(now.getTime() - partnerClaimPolicy_1.CONSENT_WAIT_MS), now), true);
assert_1.strict.equal((0, partnerClaimPolicy_1.requiresManualFollowup)('CLIENT_VERIFIED', new Date(now.getTime() - partnerClaimPolicy_1.CONSENT_WAIT_MS), now), false);
