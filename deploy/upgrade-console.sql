-- Run with psql as the owner of the existing avalon database.
\set ON_ERROR_STOP on
\set existing_app true
BEGIN;
SET LOCAL lock_timeout = '5s';
\ir schema.sql
\ir grants.sql
COMMIT;
