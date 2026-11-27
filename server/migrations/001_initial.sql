CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), username text NOT NULL UNIQUE,
  password_hash text NOT NULL, role text NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE, expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS balances (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  balance_type text NOT NULL CHECK (balance_type IN ('main','insurance')),
  asset text NOT NULL DEFAULT 'USD' CHECK (asset='USD'), amount_usd numeric(18,2) NOT NULL DEFAULT 0 CHECK(amount_usd>=0),
  PRIMARY KEY(user_id,balance_type)
);
CREATE TABLE IF NOT EXISTS user_stats (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  completed_trades integer NOT NULL DEFAULT 0, total_volume_usd numeric(18,2) NOT NULL DEFAULT 0, profit_loss_usd numeric(18,2) NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS deposits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id), username text NOT NULL,
  type text NOT NULL CHECK(type IN ('main','insurance')), amount_usd numeric(18,2) NOT NULL CHECK(amount_usd>0),
  recipient_address text NOT NULL, status text NOT NULL DEFAULT 'awaiting_payment' CHECK(status IN ('awaiting_payment','submitted','approved','rejected')),
  created_at timestamptz NOT NULL DEFAULT now(), decided_at timestamptz
);
CREATE INDEX IF NOT EXISTS deposits_status_created_idx ON deposits(status,created_at DESC);
CREATE INDEX IF NOT EXISTS deposits_user_created_idx ON deposits(user_id,created_at DESC);

-- Local demonstration accounts are initialized by the app's memory repository.
-- PostgreSQL deployments should provision initial credentials through their private admin bootstrap process.
