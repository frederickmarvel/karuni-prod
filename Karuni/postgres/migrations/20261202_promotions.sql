CREATE TABLE IF NOT EXISTS promotions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code text UNIQUE NOT NULL,
  status text NOT NULL CHECK (status IN ('draft','scheduled','active','paused','expired','archived')),
  version integer NOT NULL DEFAULT 1,
  config jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS promotion_revisions (
  promotion_id bigint NOT NULL REFERENCES promotions(id),
  version integer NOT NULL,
  config jsonb NOT NULL,
  status text NOT NULL,
  actor bigint REFERENCES users(id),
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (promotion_id, version)
);
CREATE TABLE IF NOT EXISTS promotion_quotes (
  id uuid PRIMARY KEY,
  uid bigint NOT NULL REFERENCES users(id),
  amount_idr bigint NOT NULL CHECK (amount_idr > 0),
  method text NOT NULL CHECK (method IN ('qris','crypto')),
  promotion_id bigint,
  version integer,
  bonus_idr bigint NOT NULL CHECK (bonus_idr >= 0),
  bonus_credits bigint NOT NULL CHECK (bonus_credits >= 0),
  tier bigint,
  first_deposit boolean NOT NULL,
  expires_at timestamptz NOT NULL,
  reserved_until timestamptz,
  reference text UNIQUE REFERENCES payment_orders(reference) DEFERRABLE INITIALLY DEFERRED,
  CHECK (reserved_until IS NULL OR (reference IS NOT NULL AND promotion_id IS NOT NULL)),
  CHECK ((promotion_id IS NULL AND version IS NULL AND bonus_idr=0 AND bonus_credits=0 AND tier IS NULL)
    OR (promotion_id IS NOT NULL AND version IS NOT NULL AND bonus_idr>0 AND bonus_credits>0 AND tier IS NOT NULL)),
  FOREIGN KEY (promotion_id, version) REFERENCES promotion_revisions(promotion_id, version)
);
CREATE INDEX IF NOT EXISTS promotion_quotes_limits ON promotion_quotes(promotion_id, uid, reserved_until) WHERE reference IS NOT NULL;
CREATE INDEX IF NOT EXISTS promotion_quotes_expiry ON promotion_quotes(expires_at) WHERE reference IS NULL;
CREATE TABLE IF NOT EXISTS promotion_redemptions (
  quote_id uuid PRIMARY KEY REFERENCES promotion_quotes(id),
  deposit_id bigint UNIQUE NOT NULL REFERENCES deposits(id),
  settled_at timestamptz NOT NULL DEFAULT now(),
  first_deposit boolean NOT NULL,
  reversed_at timestamptz
);
CREATE TABLE IF NOT EXISTS promotion_refund_debts (
  uid bigint PRIMARY KEY REFERENCES users(id),
  amount bigint NOT NULL CHECK (amount >= 0)
);
CREATE TABLE IF NOT EXISTS promotion_credit_lots (
  quote_id uuid PRIMARY KEY REFERENCES promotion_redemptions(quote_id),
  uid bigint NOT NULL REFERENCES users(id),
  available bigint NOT NULL CHECK (available >= 0),
  consumed bigint NOT NULL DEFAULT 0 CHECK (consumed >= 0),
  expired bigint NOT NULL DEFAULT 0 CHECK (expired >= 0),
  expires_at timestamptz,
  reversed boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS promotion_credit_lots_active ON promotion_credit_lots(uid,expires_at,quote_id) WHERE available>0;
CREATE INDEX IF NOT EXISTS promotion_credit_lots_expiry ON promotion_credit_lots(expires_at,uid) WHERE available>0 AND expires_at IS NOT NULL;
CREATE TABLE IF NOT EXISTS promotion_credit_holds (
  uid bigint NOT NULL REFERENCES users(id),
  request_ref text NOT NULL,
  quote_id uuid NOT NULL REFERENCES promotion_credit_lots(quote_id),
  position int NOT NULL,
  amount bigint NOT NULL CHECK (amount > 0),
  PRIMARY KEY(uid,request_ref,position),
  UNIQUE(uid,request_ref,quote_id)
);
