-- YOURCIRCLE Cloudflare D1 schema.
-- The backend stores ciphertext only for circle content: names, amounts,
-- messages and Pay Addresses are encrypted on-device with a per-circle key
-- that never reaches this database. Plain columns are limited to anonymous
-- account IDs, membership, invite hashes and timestamps.
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS circles (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES accounts(id),
  profile_ciphertext TEXT NOT NULL,
  profile_nonce TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS circle_members (
  circle_id TEXT NOT NULL REFERENCES circles(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  profile_ciphertext TEXT NOT NULL,
  profile_nonce TEXT NOT NULL,
  joined_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (circle_id, account_id)
);
CREATE TABLE IF NOT EXISTS invites (
  token_hash TEXT PRIMARY KEY,
  circle_id TEXT NOT NULL REFERENCES circles(id),
  created_by TEXT NOT NULL REFERENCES accounts(id),
  max_uses INTEGER NOT NULL DEFAULT 5,
  uses INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS encrypted_events (
  id TEXT PRIMARY KEY,
  circle_id TEXT NOT NULL REFERENCES circles(id),
  author_id TEXT NOT NULL REFERENCES accounts(id),
  ciphertext TEXT NOT NULL,
  nonce TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_events_circle ON encrypted_events(circle_id, created_at);
CREATE INDEX IF NOT EXISTS idx_members_account ON circle_members(account_id);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  ciphertext TEXT NOT NULL,
  nonce TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS payment_contributions (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL REFERENCES payments(id),
  ciphertext TEXT NOT NULL,
  nonce TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS payment_links (
  code TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL REFERENCES payments(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- payments.owner_hash / closed_at added 2026-12-31 (ALTER TABLE in live D1)
