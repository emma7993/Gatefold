#!/usr/bin/env bash
# Runs all migrations + pgTAP tests on a throwaway database in a plain
# Postgres 16 (no Docker / Supabase CLI needed).
#
#   PGHOST=/tmp PGPORT=54329 PGUSER=postgres ./scripts/test-db.sh
#
# With the Supabase CLI and Docker available, prefer:  supabase test db
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DB="${TEST_DB:-gatefold_test}"

dropdb --if-exists "$DB" >/dev/null
createdb "$DB"
psql_run() { psql -v ON_ERROR_STOP=1 -q -X -d "$DB" "$@"; }

psql_run -f "$ROOT/supabase/tests/local-shim.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  echo "→ $(basename "$f")"
  psql_run -f "$f"
done
psql_run -c "create extension if not exists pgtap with schema extensions;"

if [ -f "$ROOT/supabase/seed.sql" ]; then
  echo "→ seed.sql"
  psql_run -f "$ROOT/supabase/seed.sql"
fi

status=0
for t in "$ROOT"/supabase/tests/database/*.test.sql; do
  echo "== $(basename "$t")"
  if ! out=$(PGOPTIONS="-c search_path=public,extensions" psql -X -q -At -d "$DB" -v ON_ERROR_STOP=1 -f "$t" 2>&1); then
    status=1
  fi
  echo "$out" | grep -E '^(ok|not ok|#|1\.\.)|ERROR|error' || true
  if echo "$out" | grep -qE '^not ok|Looks like you failed|ERROR'; then status=1; fi
done

[ "$status" -eq 0 ] && echo "ALL DB TESTS PASSED" || echo "DB TESTS FAILED"
exit "$status"
