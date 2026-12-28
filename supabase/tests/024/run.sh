#!/usr/bin/env bash
# Prueba la 024 contra un Postgres local desechable.
# Uso: PGHOST=/tmp PGPORT=55432 PGUSER=postgres bash supabase/tests/024/run.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; MIG="$HERE/../../migrations"; DB=yayika_test_024
psql -q -c "drop database if exists $DB" -c "create database $DB"
P="psql -q -v ON_ERROR_STOP=1 -d $DB"
psql -q -d $DB -f "$HERE/../018/setup.sql" >/dev/null 2>&1 || true
$P -c "create extension if not exists pgcrypto"
$P -f "$MIG/024_consents_withdrawals.sql"
$P -f "$MIG/024_consents_withdrawals.sql"   # idempotente
psql -q -d $DB -f "$HERE/checks.sql" 2>&1 | sed -e 's/^psql:[^ ]* NOTICE:  //' -e '/^t$/d' -e '/^ *$/d'
