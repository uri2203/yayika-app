#!/usr/bin/env bash
# Prueba la migración 018 contra un Postgres local desechable (no toca Supabase).
# Uso: PGHOST=/tmp PGPORT=55432 PGUSER=postgres bash supabase/tests/018/run.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; MIG="$HERE/../../migrations"
DB=yayika_test_018
psql -q -c "drop database if exists $DB" -c "create database $DB"
P="psql -q -v ON_ERROR_STOP=1 -d $DB"
psql -q -d $DB -f "$HERE/setup.sql" 2>/dev/null || true
for f in 001_full_schema.sql 008_missing_app_tables.sql 009_user_items.sql; do $P -f "$MIG/$f" >/dev/null 2>&1; done
sed -n '/CREATE OR REPLACE FUNCTION public.yayika_morning_push_job/,/^\$\$;/p' "$MIG/016_morning_push_cron.sql" | $P >/dev/null
$P -f "$HERE/extras.sql"
$P -f "$MIG/018_lockdown_money_and_roles.sql" 2>/dev/null
$P -f "$MIG/018_lockdown_money_and_roles.sql" 2>/dev/null   # idempotent
psql -q -d $DB -f "$HERE/checks.sql" 2>&1 | sed '/^ *$/d'
