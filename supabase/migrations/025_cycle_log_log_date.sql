-- ============================================================
-- 025 — yayika_cycle_log.log_date para las funciones del ciclo.
--
-- En producción yayika_get_cycle_day y yayika_calculate_predictions fallan
-- con 'column "log_date" does not exist' (lo vio la prueba como usuaria el
-- 28-dic): la tabla real tiene logged_at, no log_date. Sin eso el portal no
-- calcula el día del ciclo ni las predicciones. Esta migración agrega log_date
-- como columna calculada desde logged_at (fecha en UTC), sin tocar las
-- funciones ni los datos. Idempotente.
-- ============================================================
do $$
declare
  t text;
begin
  if to_regclass('public.yayika_cycle_log') is null then
    raise notice 'yayika_cycle_log no existe; nada que hacer';
    return;
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'yayika_cycle_log' and column_name = 'log_date') then
    raise notice 'log_date ya existe';
    return;
  end if;
  select data_type into t from information_schema.columns
   where table_schema = 'public' and table_name = 'yayika_cycle_log' and column_name = 'logged_at';
  if t = 'timestamp with time zone' then
    execute 'alter table public.yayika_cycle_log add column log_date date generated always as ((logged_at at time zone ''UTC'')::date) stored';
  elsif t = 'timestamp without time zone' then
    execute 'alter table public.yayika_cycle_log add column log_date date generated always as (logged_at::date) stored';
  elsif t = 'date' then
    execute 'alter table public.yayika_cycle_log add column log_date date generated always as (logged_at) stored';
  else
    raise exception 'logged_at con tipo inesperado: %', coalesce(t, '(no existe)');
  end if;
end $$;

create index if not exists yayika_cycle_log_user_log_date_idx on public.yayika_cycle_log(user_id, log_date desc);
