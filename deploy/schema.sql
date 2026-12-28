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
