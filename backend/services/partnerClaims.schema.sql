BEGIN;
ALTER TABLE master_resellers ADD COLUMN IF NOT EXISTS kyc_status text NOT NULL DEFAULT 'PENDING';
ALTER TABLE master_resellers ADD COLUMN IF NOT EXISTS fraud_strikes integer NOT NULL DEFAULT 0 CHECK (fraud_strikes >= 0);
CREATE TABLE IF NOT EXISTS master_partner_claims (
 id uuid PRIMARY KEY,
 tenant_id uuid NOT NULL REFERENCES master_tenants(id),
 reseller_id uuid NOT NULL REFERENCES master_resellers(id),
 requested_by uuid NOT NULL REFERENCES master_staff_users(id),
 status text NOT NULL DEFAULT 'PENDING_CLIENT' CHECK (status IN ('PENDING_CLIENT','CLIENT_VERIFIED','CLIENT_REJECTED','APPROVED','ADMIN_REJECTED','EXPIRED')),
 note text,
 created_at timestamptz NOT NULL DEFAULT now(),
 verified_at timestamptz,
 verification_method text,
 decided_at timestamptz,
 decided_by uuid REFERENCES master_staff_users(id),
 CHECK (status NOT IN ('CLIENT_VERIFIED','APPROVED') OR verified_at IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS master_partner_claims_pending_tenant ON master_partner_claims(tenant_id) WHERE status IN ('PENDING_CLIENT','CLIENT_VERIFIED');
CREATE INDEX IF NOT EXISTS master_partner_claims_reseller ON master_partner_claims(reseller_id,created_at DESC);
CREATE TABLE IF NOT EXISTS master_partner_claim_challenges (
 claim_id uuid PRIMARY KEY REFERENCES master_partner_claims(id),
 secret_digest text NOT NULL,
 expires_at timestamptz NOT NULL,
 attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
 consumed_at timestamptz
);
CREATE TABLE IF NOT EXISTS master_partner_claim_events (
 id bigserial PRIMARY KEY,
 claim_id uuid NOT NULL REFERENCES master_partner_claims(id),
 event_type text NOT NULL,
 actor_type text NOT NULL,
 actor_id text,
 created_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
