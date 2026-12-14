# User Guide: Famalth Partner Program, Claims & Payouts

This guide explains how **Resellers, Implementation Partners, Store Owners, and Platform Administrators** use the **Famalth Partner Program** inside the Famalth Lynx Control Plane and Store Console.

---

## Table of Contents
1. [Partner Onboarding & KYC Verification](#1-partner-onboarding--kyc-verification)
2. [Referral Codes, Client Invites & License Extensions](#2-referral-codes-client-invites--license-extensions)
3. [Client Ownership Claims & Cryptographic Consent](#3-client-ownership-claims--cryptographic-consent)
4. [Partner Analytics, Documents & Higher Share Requests](#4-partner-analytics-documents--higher-share-requests)
5. [Bank Payout Profile & Settlement Review](#5-bank-payout-profile--settlement-review)
6. [Store Owner Controls: Approving or Transferring Partners](#6-store-owner-controls-approving-or-transferring-partners)

---

## 1. Partner Onboarding & KYC Verification

Prospective partners apply directly through the public onboarding portal:
1. Submit a partner application with business name, contact details, and country (`POST /api/v1/control-plane/partner-onboarding/applications`).
2. Verify the registered email address using the emailed verification token (`verify-email`).
3. Upload KYC verification details (`kyc`) and track approval status (`status`).
4. Once approved by a Root Administrator (`review/:id`), the partner receives a `RESELLER_ADMIN` account and unique referral code.

---

## 2. Referral Codes, Client Invites & License Extensions

- **Referral Code**: View and copy your unique partner referral code (`GET /partner-claims/referral-code`) for new outlet registrations.
- **Client Invites**: Send direct onboarding invitations to prospective stores (`POST /partner-claims/client-invites`) with pre-linked partner attribution.
- **Client Directory & License Extensions**:
  - View all attributed client outlets, country-aware billing rates, and renewal history (`GET /partner-onboarding/clients`).
  - Extend client store licenses directly from the partner portal (`POST /partner-onboarding/clients/:id/extend-license`).

---

## 3. Client Ownership Claims & Cryptographic Consent

If an existing store was onboarded offline or without a referral code, a partner can submit an ownership claim:
1. **Submit Claim**: Provide target outlet details (`POST /partner-claims`).
2. **Upload Proof**: Attach supporting onboarding agreement or invoice proof (`POST /partner-claims/:claimId/proof`).
3. **Send Consent Link**: Dispatch a cryptographic consent email to the store owner (`POST /partner-claims/:claimId/email-consent`).
4. **Owner Consent & Admin Review**: The store owner confirms consent via the signed challenge link (`GET/POST /partner-claims/:claimId/consent`), and Root Admins perform final call verification (`admin-call`) and approval (`approve`).

---

## 4. Partner Analytics, Documents & Higher Share Requests

- **AdSense-Style Partner Analytics**: Monitor active clients, renewal trends, commission earnings, and payout history (`GET /partner-onboarding/analytics`).
- **Profile Documents**: Upload and manage tax/business compliance documents (`profile-documents`).
- **Higher Share / Commission Requests**: Submit formal requests to upgrade your commission percentage (`POST /partner-onboarding/commission-requests`) or profile tier (`POST /partner-onboarding/profile-upgrade`) for Root Admin approval.

---

## 5. Bank Payout Profile & Settlement Review

1. **Configure Bank Details**: Enter beneficiary account name, account number, IFSC/SWIFT/routing details (`POST /partner-onboarding/payout-profile`).
2. **Admin Bank Verification**: Root Admins verify submitted bank accounts (`payout-admin/bank/:id`) before releasing funds.
3. **Payout Execution**: Approved earnings are settled and marked paid (`POST /partner-onboarding/payout-admin/pay/:id`) with full ledger audit history.

---

## 6. Store Owner Controls: Approving or Transferring Partners

Store owners can review pending partner requests directly inside their store console (`/api/public/client-partner`):
- View assigned partner and pending claims (`GET /api/public/client-partner`).
- Approve or reject a claim (`POST /api/public/client-partner/claims/:id`).
- Request or confirm a partner transfer (`POST /api/public/client-partner/transfer`).
