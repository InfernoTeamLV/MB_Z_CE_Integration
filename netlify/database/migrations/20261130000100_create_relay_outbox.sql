CREATE TABLE relay_events (
  event_key text PRIMARY KEY CHECK (event_key ~ '^[a-f0-9]{64}$'),
  payload_hash text NOT NULL CHECK (payload_hash ~ '^[a-f0-9]{64}$'),
  site_id bigint NOT NULL,
  payload jsonb,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sending', 'delivered', 'needs_review', 'expired')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 8),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status NOT IN ('pending', 'sending') OR payload IS NOT NULL)
);

CREATE INDEX relay_events_pending ON relay_events (site_id, next_attempt_at, event_key)
  WHERE status = 'pending';
CREATE INDEX relay_events_sending ON relay_events (updated_at) WHERE status = 'sending';
CREATE INDEX relay_events_retention ON relay_events (created_at) WHERE payload IS NOT NULL;

REVOKE ALL ON relay_events FROM PUBLIC;
