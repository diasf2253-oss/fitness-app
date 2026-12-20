#!/bin/bash
# ---------------------------------------------------------------------------
# Refresh staging with an anonymised copy of production, then fill the
# admin's account with labelled fictional data.
#
#   ./scripts/seed_staging.sh                 # copy + anonymise + fiction
#   ./scripts/seed_staging.sh --no-fiction    # copy + anonymise only
#
# Copies PROD_DATABASE_URL → STAGING_DATABASE_URL (both from
# scripts/.env.backup), replacing staging's rows, then scrubs personal data
# with scripts/anonymise_staging.sql. Production is only ever READ.
#
# Then app.cli.seed_sample fills ONE account — ADMIN_EMAIL from backend/.env,
# the account you sign in to staging with — with the last 60 days of
# fictional workouts, weight, steps, sleep, nutrition and football, so every
# screen has data to show. It only fills days that have no (anonymised) real
# data, and every row is labelled (source='sample' / "[sample]" workout
# notes), so `python -m app.cli.purge_sample --yes` removes exactly that.
# Other staging accounts are left as the anonymised copy.
# Guards (it refuses to write to production, or to anything that isn't a
# Supabase database) live in backend/app/cli/copy_database.py.
#
# After a refresh, sign in to staging with a STAGING Supabase login: the
# admin keeps its email and links on first sign-in; everyone else is
# user<id>@example.test.
# ---------------------------------------------------------------------------
set -euo pipefail
cd "$(dirname "$0")/.."   # repo root
. scripts/lib.sh
[ -x backend/.venv/bin/python ] || { echo "backend/.venv missing — run ./start.sh once first." >&2; exit 1; }
cd backend
.venv/bin/python -m app.cli.copy_database --from prod --to staging

if [ "${1:-}" = "--no-fiction" ]; then
  echo "Skipping fictional data (--no-fiction)."
  exit 0
fi

# seed_sample writes to whatever DATABASE_URL names, so make very sure that is
# staging and never production before handing it over.
: "${STAGING_DATABASE_URL:?STAGING_DATABASE_URL is not set (scripts/.env.backup)}"
host_of() { .venv/bin/python -c 'import sys, urllib.parse; print(urllib.parse.urlparse(sys.argv[1]).hostname or "")' "$1"; }
user_of() { .venv/bin/python -c 'import sys, urllib.parse; print(urllib.parse.urlparse(sys.argv[1]).username or "")' "$1"; }
if [ -n "${PROD_DATABASE_URL:-}" ] && [ "$(host_of "$STAGING_DATABASE_URL")" = "$(host_of "$PROD_DATABASE_URL")" ] \
    && [ "$(user_of "$STAGING_DATABASE_URL")" = "$(user_of "$PROD_DATABASE_URL")" ]; then
  echo "Refusing: STAGING_DATABASE_URL points at the production database." >&2
  exit 1
fi

echo "Filling the admin account on staging with fictional data (seed_sample)…"
DATABASE_URL="$STAGING_DATABASE_URL" .venv/bin/python -m app.cli.seed_sample --yes
