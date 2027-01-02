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

-- Console v2. Also run against existing installations, inside a transaction.
ALTER TABLE accounts
 ADD COLUMN IF NOT EXISTS login_name text,
 ADD COLUMN IF NOT EXISTS display_key text,
 ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'normal',
 ADD COLUMN IF NOT EXISTS ban_until timestamptz,
 ADD COLUMN IF NOT EXISTS ban_reason text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS credential_version bigint NOT NULL DEFAULT 1,
 ADD COLUMN IF NOT EXISTS must_change boolean NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS changed_at timestamptz NOT NULL DEFAULT now(),
 ADD COLUMN IF NOT EXISTS last_login_at timestamptz,
 ADD COLUMN IF NOT EXISTS version bigint NOT NULL DEFAULT 1;
UPDATE accounts SET login_name=name,display_key=handle WHERE login_name IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS accounts_display_key ON accounts(display_key);
ALTER TABLE sessions
 ADD COLUMN IF NOT EXISTS credential_version bigint NOT NULL DEFAULT 1,
 ADD COLUMN IF NOT EXISTS revoked_at timestamptz,
 ADD COLUMN IF NOT EXISTS device_id text NOT NULL DEFAULT gen_random_uuid()::text;
CREATE TABLE IF NOT EXISTS admin_accounts (
 login text PRIMARY KEY, role text NOT NULL CHECK(role IN ('root','operator','viewer')),
 verifier text NOT NULL,
 enabled boolean NOT NULL DEFAULT true, version bigint NOT NULL DEFAULT 1
);
-- Legacy consoles required a paired authenticator. Keep existing values for rollback.
DO $console_login$
BEGIN
 IF EXISTS (SELECT FROM pg_attribute WHERE attrelid='admin_accounts'::regclass
            AND attname='otp' AND attnotnull AND NOT attisdropped) THEN
   ALTER TABLE admin_accounts ALTER COLUMN otp DROP NOT NULL;
 END IF;
END
$console_login$;
CREATE TABLE IF NOT EXISTS admin_sessions (
 sid text PRIMARY KEY, login text NOT NULL REFERENCES admin_accounts(login) ON DELETE CASCADE,
 expires timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_audit_logs (
 seq bigserial PRIMARY KEY, created timestamptz NOT NULL DEFAULT now(),
 actor text NOT NULL, action text NOT NULL, target text NOT NULL, reason text NOT NULL,
 result text NOT NULL, op text, summary jsonb, UNIQUE(actor,op)
);
CREATE INDEX IF NOT EXISTS admin_audit_created ON admin_audit_logs(created);
INSERT INTO admin_audit_logs(created,actor,action,target,reason,result,op)
 SELECT created,'legacy',action,room,reason,'ok','legacy-'||md5(audit::text)
 FROM audit ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS room_close_logs (
 room text PRIMARY KEY, code text NOT NULL, created timestamptz NOT NULL DEFAULT now(),
 kind text NOT NULL, seats int NOT NULL, watchers int NOT NULL
);
-- A single server-only summary per account. No seat, room or game log.
CREATE TABLE IF NOT EXISTS role_runs (
 account text PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
 last_role text NOT NULL,
 same_count smallint NOT NULL CHECK (same_count BETWEEN 1 AND 3),
 red_count smallint NOT NULL CHECK (red_count BETWEEN 0 AND 3)
);
CREATE TABLE IF NOT EXISTS game_completions (
 room text NOT NULL, game int NOT NULL, finished timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(room,game)
);
CREATE INDEX IF NOT EXISTS games_finished ON game_completions(finished);
CREATE TABLE IF NOT EXISTS system_config (
 id int PRIMARY KEY CHECK (id=1), version bigint NOT NULL DEFAULT 1,
 options jsonb NOT NULL DEFAULT '{}', invite_hash text NOT NULL DEFAULT '', create_hash text NOT NULL DEFAULT ''
);
INSERT INTO system_config(id) VALUES (1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS announcements (
 id text PRIMARY KEY, message text NOT NULL, scope text NOT NULL, room text NOT NULL DEFAULT '',
 pinned boolean NOT NULL DEFAULT false, starts timestamptz NOT NULL, ends timestamptz NOT NULL,
 version bigint NOT NULL DEFAULT 1, enabled boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS online_samples (
 at timestamptz PRIMARY KEY, people int NOT NULL
);
CREATE TABLE IF NOT EXISTS close_notices (sid text PRIMARY KEY, expires timestamptz NOT NULL);
