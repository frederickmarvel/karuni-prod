BEGIN;

ALTER TABLE requests
  ADD COLUMN IF NOT EXISTS streaming BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS phase TEXT NOT NULL DEFAULT 'reserved',
  ADD COLUMN IF NOT EXISTS upstream_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_activity_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS lease_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS execution_owner TEXT,
  ADD COLUMN IF NOT EXISTS termination_reason TEXT,
  ADD COLUMN IF NOT EXISTS usage_source TEXT,
  ADD COLUMN IF NOT EXISTS usage_metadata JSONB;

CREATE INDEX IF NOT EXISTS requests_pending_lease
  ON requests(state, lease_expires_at);

-- Legacy pending rows have no proof that upstream was not reached. Preserve their
-- reservations for administrator review rather than refunding them automatically.
UPDATE requests
SET state = 'review', phase = 'review', termination_reason = 'legacy_pending_unknown'
WHERE state = 'pending' AND lease_expires_at IS NULL;

COMMIT;
