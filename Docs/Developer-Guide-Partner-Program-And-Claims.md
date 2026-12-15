# Developer Guide: Partner Program, Claims Consent & Payout Architecture

This guide documents the backend architecture, fail-closed claim policy guardrails, cryptographic consent challenges, transactional persistence, and payout workflows for the **Famalth Partner Program**.

---

## Table of Contents
1. [Architecture & Route Mounting](#1-architecture--route-mounting)
2. [Fail-Closed Partner Claim Policy & Guardrails](#2-fail-closed-partner-claim-policy--guardrails)
3. [Cryptographic Claim Consent Challenge Flow](#3-cryptographic-claim-consent-challenge-flow)
4. [Transactional Claim & Ownership Transfer Persistence](#4-transactional-claim--ownership-transfer-persistence)
5. [Partner Onboarding, Analytics, Documents & Payouts](#5-partner-onboarding-analytics-documents--payouts)
6. [Client-Side Partner Consent API](#6-client-side-partner-consent-api)

---

## 1. Architecture & Route Mounting

Partner routes are split across Control Plane and Public namespaces:
- `/api/v1/control-plane/partner-claims` (`backend/routes/partnerClaims.routes.ts`)
- `/api/v1/control-plane/partner-onboarding` (`backend/routes/partnerOnboarding.routes.ts`)
- `/api/public/client-partner` & `/api/v1/public/client-partner` (`backend/routes/clientPartner.routes.ts`)

```mermaid
sequenceDiagram
    autonumber
    participant Partner as Reseller Partner
    participant ClaimsAPI as partnerClaims.routes.ts
    participant Owner as Store Owner
    participant Admin as Root Admin

    Partner->>ClaimsAPI: POST /partner-claims (Submit claim + eligibility check)
    Partner->>ClaimsAPI: POST /:claimId/proof (Upload supporting proof)
    Partner->>ClaimsAPI: POST /:claimId/email-consent (Send signed consent link)
    Owner->>ClaimsAPI: POST /:claimId/consent (Verify cryptographic challenge)
    Admin->>ClaimsAPI: POST /:claimId/admin-call & POST /:claimId/approve
```

---

## 2. Fail-Closed Partner Claim Policy & Guardrails

- Claims enforce strict **fail-closed eligibility rules**:
  - Unauthenticated or unverified resellers cannot submit claims (`requireControlPlaneAuth` + `RESELLER_ADMIN` role guard).
  - Duplicate active claims or claims against outlets already locked to another partner without transfer consent are rejected transactionally.
  - Guardrails are covered by automated unit tests (`test: cover partner claim eligibility and consent guardrails`).

---

## 3. Cryptographic Claim Consent Challenge Flow

- `POST /api/v1/control-plane/partner-claims/:claimId/email-consent`: Generates a time-bound cryptographic challenge token and emails the consent URL to the store owner.
- `GET /api/v1/control-plane/partner-claims/:claimId/consent`: Renders the interactive consent verification page.
- `POST /api/v1/control-plane/partner-claims/:claimId/consent`: Validates the challenge token and records owner approval/rejection atomically.

---

## 4. Transactional Claim & Ownership Transfer Persistence

- All claim submissions (`POST /`), owner approvals (`POST /:claimId/approve`), and partner transfers (`GET /transfers`, `POST /transfers/:id/review`) execute inside PostgreSQL transactions to guarantee atomic attribution updates.
- Root admins record pre-approval verification calls via `POST /:claimId/admin-call` and inspect pending queues via `GET /pending-counts`.

---

## 5. Partner Onboarding, Analytics, Documents & Payouts

Mounted at `/api/v1/control-plane/partner-onboarding`:
- **Public Application & KYC**: `POST /applications`, `POST /verify-email`, `POST /status`, `POST /kyc`.
- **Reseller Client Management**: `GET /clients`, `POST /clients/:id/extend-license` (country-aware billing and renewal history).
- **Analytics & Tier Upgrades**: `GET /analytics`, `POST /profile-upgrade`, `POST /commission-requests`.
- **Documents**: `GET/POST /profile-documents`, `GET/DELETE /profile-documents/:docId` (plus `admin-profile-documents/:docId` for root review).
- **Bank Payouts**: `GET/POST /payout-profile`, `GET /payout-admin`, `GET/POST /payout-admin/bank/:id`, `POST /payout-admin/pay/:id`.
- **Root Admin Analytics & Review**: `GET /admin-analytics`, `POST /admin-profile-requests/:id`, `POST /admin-commission-requests/:id`, `GET /review`, `POST /review/:id`.

---

## 6. Client-Side Partner Consent API

Mounted at `/api/public/client-partner` (`backend/routes/clientPartner.routes.ts`):
- `GET /api/public/client-partner` - Lists active partner attribution and pending claim/transfer requests for the authenticated store owner.
- `POST /api/public/client-partner/claims/:id` - Store owner approves or rejects a partner claim.
- `POST /api/public/client-partner/transfer` - Store owner initiates or approves partner ownership transfer.
