#!/usr/bin/env bash
# Resets the devstack database to migrations + local live-data copy + seed (keeps GoTrue's auth schema). Used by Playwright globalSetup.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
psql_run() { docker exec -i steermaster-devdb psql -U postgres -v ON_ERROR_STOP=1 -q "$@"; }
psql_run <<'SQL'
drop schema public cascade;
create schema public;
grant usage on schema public to anon, authenticated, service_role;
grant all on schema public to postgres;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
delete from auth.identities where user_id in (select id from auth.users where email like '%@steermaster.test');
delete from auth.users where email like '%@steermaster.test';
SQL
for f in "$ROOT"/supabase/migrations/*.sql; do psql_run < "$f"; done
# Local copy of live data (scripts/devstack/pull-live-data.mjs), then test accounts.
[ -f "$ROOT/.devstack/live-data.sql" ] && psql_run < "$ROOT/.devstack/live-data.sql" >/dev/null
[ -f "$ROOT/supabase/seed.sql" ] && psql_run < "$ROOT/supabase/seed.sql" >/dev/null
# Fictional demo records, only when no live-data copy was loaded.
[ -f "$ROOT/.devstack/live-data.sql" ] || psql_run < "$ROOT/supabase/demo-data.sql" >/dev/null
# Ask PostgREST to reload its schema cache.
psql_run -c "notify pgrst, 'reload schema';" >/dev/null
echo "devstack db reset"
