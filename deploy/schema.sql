CREATE TABLE IF NOT EXISTS rooms (
  id text PRIMARY KEY, code text UNIQUE NOT NULL, invite text UNIQUE NOT NULL,
  doc jsonb NOT NULL, changed timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS members (
  sid text PRIMARY KEY, room text NOT NULL REFERENCES rooms(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS members_room ON members(room);
CREATE TABLE IF NOT EXISTS issued (code text PRIMARY KEY);
CREATE TABLE IF NOT EXISTS audit (
  created timestamptz DEFAULT now(), action text NOT NULL, room text NOT NULL, reason text NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (name text PRIMARY KEY, value boolean NOT NULL);
INSERT INTO settings VALUES ('pause', false) ON CONFLICT DO NOTHING;

-- Sessions are disposable. Only accounts belong in disaster recovery backups.
CREATE TABLE IF NOT EXISTS accounts (
  id text PRIMARY KEY,
  handle text NOT NULL UNIQUE,
  name text NOT NULL,
  verifier text NOT NULL,
  created timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
  sid text PRIMARY KEY,
  account text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  seen timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_seen ON sessions(seen);
CREATE INDEX IF NOT EXISTS sessions_account ON sessions(account);
ALTER TABLE members ADD COLUMN IF NOT EXISTS account text REFERENCES accounts(id);
CREATE UNIQUE INDEX IF NOT EXISTS members_account ON members(account);
