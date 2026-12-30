\set ON_ERROR_STOP on
\set apppass `cat /run/secrets/app_pass`
CREATE ROLE table_app LOGIN PASSWORD :'apppass';
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO table_app;
GRANT CONNECT ON DATABASE avalon TO table_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON rooms,members TO table_app;
GRANT SELECT,UPDATE ON settings TO table_app;
GRANT INSERT ON issued TO table_app;
GRANT INSERT,DELETE,SELECT ON audit TO table_app;
GRANT SELECT,INSERT ON accounts TO table_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON sessions TO table_app;
