export const CLAIM_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
export const CONSENT_WAIT_MS = 48 * 60 * 60 * 1000;
export const OTP_TTL_MS = 10 * 60 * 1000;
export const MAX_OTP_ATTEMPTS = 5;
export const MAX_FRAUD_STRIKES = 3;

export type ClaimStatus = 'PENDING_CLIENT' | 'CLIENT_VERIFIED' | 'CLIENT_REJECTED' | 'APPROVED' | 'ADMIN_REJECTED' | 'EXPIRED';

export function canSubmitClaim(input: {
  resellerActive: boolean;
  kycApproved: boolean;
  strikes: number;
  assignedResellerId: string | null;
  signupAt: Date;
  now: Date;
  hasPendingClaim: boolean;
}): boolean {
  const age = input.now.getTime() - input.signupAt.getTime();
  return input.resellerActive === true &&
    input.kycApproved === true &&
    Number.isInteger(input.strikes) && input.strikes >= 0 &&
    input.strikes < MAX_FRAUD_STRIKES &&
    input.assignedResellerId === null &&
    Number.isFinite(age) && age >= 0 && age <= CLAIM_WINDOW_MS &&
    input.hasPendingClaim === false;
}

export function canApproveClaim(input: {
  status: ClaimStatus;
  verifiedAt: Date | null;
  assignedResellerId: string | null;
  resellerActive: boolean;
  kycApproved: boolean;
  strikes: number;
  now: Date;
}): boolean {
  return input.status === 'CLIENT_VERIFIED' &&
    input.verifiedAt instanceof Date &&
    Number.isFinite(input.verifiedAt.getTime()) &&
    input.verifiedAt.getTime() <= input.now.getTime() &&
    input.assignedResellerId === null &&
    input.resellerActive === true && input.kycApproved === true &&
    Number.isInteger(input.strikes) && input.strikes >= 0 &&
    input.strikes < MAX_FRAUD_STRIKES;
}

export function requiresManualFollowup(status: ClaimStatus, submittedAt: Date, now: Date): boolean {
  return status === 'PENDING_CLIENT' &&
    now.getTime() - submittedAt.getTime() >= CONSENT_WAIT_MS;
}
