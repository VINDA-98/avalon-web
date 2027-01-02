\set ON_ERROR_STOP on
\if :{?existing_app}
\else
\set apppass `cat /run/secrets/app_pass`
CREATE ROLE table_app LOGIN PASSWORD :'apppass';
\endif
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO table_app;
GRANT CONNECT ON DATABASE avalon TO table_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON rooms,members TO table_app;
GRANT SELECT,UPDATE ON settings TO table_app;
GRANT INSERT ON issued TO table_app;
GRANT INSERT,DELETE,SELECT ON audit TO table_app;
GRANT SELECT,INSERT ON accounts TO table_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON sessions TO table_app;
-- Console v2
GRANT UPDATE(name,display_key,verifier,status,ban_until,ban_reason,credential_version,must_change,changed_at,last_login_at,version) ON accounts TO table_app;
GRANT SELECT,INSERT,UPDATE ON admin_accounts TO table_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON announcements TO table_app;
GRANT SELECT,INSERT,DELETE ON admin_sessions,admin_audit_logs,room_close_logs,online_samples TO table_app;
GRANT SELECT,INSERT ON game_completions TO table_app;
GRANT SELECT,INSERT,UPDATE ON role_runs TO table_app;
GRANT SELECT,UPDATE ON system_config TO table_app;
GRANT USAGE ON SEQUENCE admin_audit_logs_seq_seq TO table_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON close_notices TO table_app;
