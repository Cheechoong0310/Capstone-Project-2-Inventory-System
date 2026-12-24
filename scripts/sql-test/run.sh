#!/usr/bin/env bash
# Runs supabase/migrations + supabase/seed.sql + supabase/tests/database/*.sql on a throwaway
# postgres:17 container with a Supabase shim. Use when `supabase start` / `supabase test db` is unavailable.
# Usage: scripts/sql-test/run.sh [--keep]   (--keep leaves the DB running on localhost:55432)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
NAME=steermaster-sqltest
docker rm -f "$NAME" >/dev/null 2>&1 || true
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=postgres -p 55432:5432 postgres:17 >/dev/null
for i in $(seq 1 60); do docker exec "$NAME" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done
sleep 2
psql_run() { docker exec -i "$NAME" psql -U postgres -v ON_ERROR_STOP=1 -q "$@"; }
psql_run < "$ROOT/scripts/sql-test/00_supabase_shim.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  echo "migrate: $(basename "$f")"
  psql_run < "$f"
done
echo "seed: supabase/seed.sql"
psql_run < "$ROOT/supabase/seed.sql" >/dev/null
psql_run < "$ROOT/scripts/sql-test/01_pgtap_lite.sql"
fail=0
for t in "$ROOT"/supabase/tests/database/*.sql; do
  echo "== $(basename "$t")"
  out=$(sed '/create extension if not exists pgtap/d' "$t" | docker exec -i "$NAME" psql -U postgres -At -v ON_ERROR_STOP=1 2>&1) || { echo "$out"; fail=1; continue; }
  echo "$out" | grep -E '^(not ok|# )' || true
  echo "$out" | grep -q '^not ok' && fail=1
  echo "$out" | grep -E '^# ' | grep -qE '# ([0-9]+)/\1 passed' || fail=1
done
[ "${1:-}" = "--keep" ] || docker rm -f "$NAME" >/dev/null
exit $fail
