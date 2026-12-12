import { strict as assert } from 'assert';
import { canSubmitClaim, canApproveClaim, requiresManualFollowup, CLAIM_WINDOW_MS, CONSENT_WAIT_MS } from './partnerClaimPolicy';

const now = new Date('2026-01-31T00:00:00Z');
const eligible = {
  resellerActive: true, kycApproved: true, strikes: 0,
  assignedResellerId: null, signupAt: now, now, hasPendingClaim: false,
};
assert.equal(canSubmitClaim(eligible), true);
assert.equal(canSubmitClaim({ ...eligible, kycApproved: false }), false);
assert.equal(canSubmitClaim({ ...eligible, resellerActive: false }), false);
assert.equal(canSubmitClaim({ ...eligible, strikes: 3 }), false);
assert.equal(canSubmitClaim({ ...eligible, strikes: -1 }), false);
assert.equal(canSubmitClaim({ ...eligible, assignedResellerId: 'other' }), false);
assert.equal(canSubmitClaim({ ...eligible, hasPendingClaim: true }), false);
assert.equal(canSubmitClaim({ ...eligible, signupAt: new Date(now.getTime() - CLAIM_WINDOW_MS) }), true);
assert.equal(canSubmitClaim({ ...eligible, signupAt: new Date(now.getTime() - CLAIM_WINDOW_MS - 1) }), false);
assert.equal(canSubmitClaim({ ...eligible, signupAt: new Date(now.getTime() + 1) }), false);
assert.equal(canSubmitClaim({ ...eligible, signupAt: new Date(NaN) }), false);

const approval = {
  status: 'CLIENT_VERIFIED' as const, verifiedAt: now, assignedResellerId: null,
  resellerActive: true, kycApproved: true, strikes: 0, now,
};
assert.equal(canApproveClaim(approval), true);
assert.equal(canApproveClaim({ ...approval, status: 'PENDING_CLIENT' }), false);
assert.equal(canApproveClaim({ ...approval, verifiedAt: null }), false);
assert.equal(canApproveClaim({ ...approval, assignedResellerId: 'other' }), false);
assert.equal(canApproveClaim({ ...approval, strikes: 3 }), false);
assert.equal(requiresManualFollowup('PENDING_CLIENT', new Date(now.getTime() - CONSENT_WAIT_MS), now), true);
assert.equal(requiresManualFollowup('CLIENT_VERIFIED', new Date(now.getTime() - CONSENT_WAIT_MS), now), false);
