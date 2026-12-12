import { randomInt, randomBytes, createHmac, timingSafeEqual } from 'crypto';
import { OTP_TTL_MS } from './partnerClaimPolicy';

export function createClaimChallenge(claimId: string, secret: string, now = new Date()) {
  if (!secret || Buffer.byteLength(secret) < 32) throw new Error('Claim consent secret must contain at least 32 bytes');
  const otp = randomInt(0, 1000000).toString().padStart(6, '0');
  const nonce = randomBytes(32).toString('hex');
  return { otp, nonce, digest: digestClaimOtp(claimId, nonce, otp, secret), expiresAt: new Date(now.getTime() + OTP_TTL_MS) };
}

export function digestClaimOtp(claimId: string, nonce: string, otp: string, secret: string): string {
  if (!secret || Buffer.byteLength(secret) < 32) throw new Error('Invalid claim consent secret');
  return createHmac('sha256', secret).update(JSON.stringify([claimId, nonce, otp])).digest('hex');
}

export function verifyClaimOtp(input: { claimId: string; nonce: string; otp: string; secret: string; digest: string }): boolean {
  if (!/^\d{6}$/.test(input.otp) || !/^[a-f0-9]{64}$/.test(input.digest)) return false;
  const actual = digestClaimOtp(input.claimId, input.nonce, input.otp, input.secret);
  return timingSafeEqual(Buffer.from(actual, 'hex'), Buffer.from(input.digest, 'hex'));
}
