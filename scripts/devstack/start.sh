#!/usr/bin/env bash
# Minimal local Supabase (Postgres + GoTrue + PostgREST + proxy) without pulling Supabase images.
# Needs Docker with the postgres:17 image, and downloads the official GoTrue/PostgREST macOS arm64
# release binaries into .devstack/. API: http://127.0.0.1:55321  DB: localhost:55433
# Writes .env.devstack (local-only keys) for `vite --mode devstack`. Stop with scripts/devstack/stop.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; DS="$ROOT/.devstack"; mkdir -p "$DS/logs"
AUTH_V=v2.197.0; PGRST_V=v16.4
if [ ! -x "$DS/auth/auth" ]; then
  mkdir -p "$DS/auth"; curl -sSL -o "$DS/auth.tgz" "https://github.com/supabase/auth/releases/download/$AUTH_V/auth-$AUTH_V-darwin-arm64.tar.gz"
  tar -xzf "$DS/auth.tgz" -C "$DS/auth"
fi
# PostgREST runs as a static Linux binary inside the postgres:17 container image (no host libpq needed).
if [ ! -x "$DS/postgrest-linux/postgrest" ]; then
  mkdir -p "$DS/postgrest-linux"; curl -sSL -o "$DS/pgrst-linux.txz" "https://github.com/PostgREST/postgrest/releases/download/$PGRST_V/postgrest-$PGRST_V-linux-static-aarch64.tar.xz"
  tar -xJf "$DS/pgrst-linux.txz" -C "$DS/postgrest-linux"
fi
[ -f "$DS/jwt_secret" ] || openssl rand -hex 32 > "$DS/jwt_secret"
SECRET=$(cat "$DS/jwt_secret"); PW=devstack-local-pw
"$ROOT/scripts/devstack/stop.sh" >/dev/null 2>&1 || true
docker run -d --name steermaster-devdb -e POSTGRES_PASSWORD=postgres -p 55433:5432 postgres:17 >/dev/null
for i in $(seq 1 60); do docker exec steermaster-devdb pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done; sleep 2
psql_run() { docker exec -i steermaster-devdb psql -U postgres -v ON_ERROR_STOP=1 -q "$@"; }
psql_run <<SQL
create role anon nologin noinherit; create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role authenticator login noinherit password '$PW'; grant anon, authenticated, service_role to authenticator;
create role supabase_auth_admin login createrole password '$PW';
create schema auth authorization supabase_auth_admin; grant create on database postgres to supabase_auth_admin;
alter role supabase_auth_admin set search_path = auth;
create schema extensions; create extension pgcrypto with schema extensions;
grant usage on schema public, extensions to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
SQL
export GOTRUE_DB_DRIVER=postgres GOTRUE_DB_DATABASE_URL="postgres://supabase_auth_admin:$PW@127.0.0.1:55433/postgres?sslmode=disable"
export GOTRUE_DB_MIGRATIONS_PATH="$DS/auth/migrations" GOTRUE_JWT_SECRET="$SECRET" GOTRUE_JWT_EXP=3600 GOTRUE_JWT_AUD=authenticated
export GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated GOTRUE_SITE_URL=http://127.0.0.1:3000 API_EXTERNAL_URL=http://127.0.0.1:55321/auth/v1
export GOTRUE_API_HOST=127.0.0.1 PORT=55435 GOTRUE_DISABLE_SIGNUP=true GOTRUE_MAILER_AUTOCONFIRM=true GOTRUE_EXTERNAL_EMAIL_ENABLED=true
(cd "$DS/auth" && ./auth migrate > "$DS/logs/auth-migrate.log" 2>&1)
psql_run <<SQL
grant usage on schema auth to anon, authenticated, service_role, postgres;
grant execute on all functions in schema auth to anon, authenticated, service_role;
SQL
for f in "$ROOT"/supabase/migrations/*.sql; do psql_run < "$f"; done
[ -f "$ROOT/.devstack/live-data.sql" ] && psql_run < "$ROOT/.devstack/live-data.sql" >/dev/null
[ -f "$ROOT/supabase/seed.sql" ] && psql_run < "$ROOT/supabase/seed.sql" >/dev/null
# Fictional demo records, only when no live-data copy was loaded.
[ -f "$ROOT/.devstack/live-data.sql" ] || psql_run < "$ROOT/supabase/demo-data.sql" >/dev/null
(cd "$DS/auth" && nohup ./auth serve > "$DS/logs/auth.log" 2>&1 < /dev/null & echo $! > "$DS/auth.pid")
docker run -d --name steermaster-pgrst -p 127.0.0.1:55434:3000 -v "$DS/postgrest-linux:/opt/pgrst:ro" \
  -e PGRST_DB_URI="postgres://authenticator:$PW@host.docker.internal:55433/postgres" -e PGRST_DB_SCHEMAS=public \
  -e PGRST_DB_ANON_ROLE=anon -e PGRST_JWT_SECRET="$SECRET" -e PGRST_SERVER_PORT=3000 -e PGRST_SERVER_HOST='*' \
  --entrypoint /opt/pgrst/postgrest postgres:17 >/dev/null
nohup node "$ROOT/scripts/devstack/proxy.mjs" 55321 55435 55434 > "$DS/logs/proxy.log" 2>&1 < /dev/null & echo $! > "$DS/proxy.pid"
ANON=$(node "$ROOT/scripts/devstack/jwt.mjs" "$SECRET" anon)
printf 'VITE_SUPABASE_URL=http://127.0.0.1:55321\nVITE_SUPABASE_ANON_KEY=%s\n' "$ANON" > "$ROOT/.env.devstack"
# Local-only service key for the Telegram agent (agent/), which calls the agent_* database functions.
printf 'SUPABASE_SERVICE_ROLE_KEY=%s\n' "$(node "$ROOT/scripts/devstack/jwt.mjs" "$SECRET" service_role)" >> "$ROOT/.env.devstack"
for i in $(seq 1 30); do curl -sf http://127.0.0.1:55321/auth/v1/health >/dev/null && curl -sf -H "apikey: $ANON" http://127.0.0.1:55321/rest/v1/ >/dev/null && break; sleep 1; done
echo "devstack up: API http://127.0.0.1:55321 (run: npx vite --mode devstack)"
