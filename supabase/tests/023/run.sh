#!/usr/bin/env bash
# Prueba la 023 contra un Postgres local desechable con tablas de la forma de produccion.
# Uso: PGHOST=/tmp PGPORT=55432 PGUSER=postgres bash supabase/tests/023/run.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; MIG="$HERE/../../migrations"; DB=yayika_test_023
psql -q -c "drop database if exists $DB" -c "create database $DB"
P="psql -q -v ON_ERROR_STOP=1 -d $DB"
psql -q -d $DB -f "$HERE/../018/setup.sql" >/dev/null 2>&1 || true
$P -f "$HERE/prodlike.sql"
$P -f "$HERE/trusted_writer.sql"
$P -f "$MIG/023_missing_rpcs_and_columns.sql"
$P -f "$MIG/023_missing_rpcs_and_columns.sql"   # idempotente
psql -q -d $DB -f "$HERE/checks.sql" 2>&1 | sed -e 's/^psql:[^ ]* NOTICE:  //' -e '/^t$/d' -e '/^ *$/d'
