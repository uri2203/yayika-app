#!/usr/bin/env bash
# Uso: PGHOST=/tmp PGPORT=55432 PGUSER=postgres bash supabase/tests/025/run.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; MIG="$HERE/../../migrations"
for typ in timestamptz timestamp; do
  DB=yayika_test_025_$typ
  psql -q -c "drop database if exists $DB" -c "create database $DB" 2>/dev/null
  P="psql -q -v ON_ERROR_STOP=1 -d $DB"
  $P -c "create table public.yayika_cycle_log(id bigserial primary key, user_id uuid, logged_at $typ default now(), mood text)"
  $P -c "insert into public.yayika_cycle_log(user_id, logged_at) values ('00000000-0000-0000-0000-000000000001','2026-12-27 23:30:00+00')"
  $P -f "$MIG/025_cycle_log_log_date.sql" 2>&1 | grep -v NOTICE || true
  $P -f "$MIG/025_cycle_log_log_date.sql" 2>&1 | grep -v NOTICE || true
  $P -c "create function public.yayika_get_cycle_day(p_user_id uuid) returns int language sql as \$\$ select (current_date - max(log_date))::int + 1 from public.yayika_cycle_log where user_id = p_user_id \$\$"
  d=$(psql -tA -d $DB -c "select log_date from public.yayika_cycle_log limit 1")
  [ "$d" = "2026-12-27" ] && echo "ok   [$typ] log_date sale de logged_at ($d)" || echo "FAIL [$typ] log_date=$d"
  psql -tA -d $DB -c "insert into public.yayika_cycle_log(user_id, logged_at, mood) values ('00000000-0000-0000-0000-000000000001', now(), 'x') returning (log_date is not null)" | grep -q t && echo "ok   [$typ] insertar sin log_date sigue funcionando" || echo "FAIL [$typ] insert"
  r=$(psql -tA -d $DB -c "select public.yayika_get_cycle_day('00000000-0000-0000-0000-000000000001') is not null" 2>&1 || true)
  [ "$r" = "t" ] && echo "ok   [$typ] una función que usa log_date ya corre" || echo "FAIL [$typ] funcion: $r"
done
