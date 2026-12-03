CREATE TABLE intake_jobs (
  intake_key text PRIMARY KEY CHECK (intake_key ~ '^[a-f0-9]{64}$'),
  email_key text NOT NULL UNIQUE CHECK (email_key ~ '^[a-f0-9]{64}$'),
  payload_hash text NOT NULL CHECK (payload_hash ~ '^[a-f0-9]{64}$'),
  site_id bigint NOT NULL CHECK (site_id <> 0),
  payload jsonb,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN (
      'pending', 'checking', 'creating', 'created', 'matched', 'needs_review', 'expired'
    )),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 8),
  reason_code text CHECK (reason_code ~ '^[a-z0-9_]{1,64}$'),
  mindbody_client_id text CHECK (length(mindbody_client_id) BETWEEN 1 AND 100),
  mindbody_unique_id bigint CHECK (mindbody_unique_id > 0),
  lease_token uuid,
  lease_expires_at timestamptz,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CHECK (status NOT IN ('pending', 'checking', 'creating') OR payload IS NOT NULL),
  CHECK (status NOT IN ('created', 'matched') OR
    (payload IS NULL AND mindbody_client_id IS NOT NULL AND mindbody_unique_id IS NOT NULL))
);

CREATE INDEX intake_jobs_pending
  ON intake_jobs (site_id, next_attempt_at, intake_key) WHERE status = 'pending';
CREATE INDEX intake_jobs_leases
  ON intake_jobs (lease_expires_at) WHERE status IN ('checking', 'creating');
CREATE INDEX intake_jobs_retention ON intake_jobs (created_at) WHERE payload IS NOT NULL;

REVOKE ALL ON intake_jobs FROM PUBLIC;
