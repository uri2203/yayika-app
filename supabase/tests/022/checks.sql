-- Prueba local de la 022 (Postgres desechable con supabase/tests/018/setup.sql).
\set ON_ERROR_STOP 1
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000a1'),('00000000-0000-0000-0000-0000000000b2') on conflict do nothing;
grant select, insert, update, delete on public.yayika_budget to authenticated;
insert into public.yayika_budget(user_id, monthly_income) values
  ('00000000-0000-0000-0000-0000000000a1', 100), ('00000000-0000-0000-0000-0000000000b2', 200)
  on conflict do nothing;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1', false);
with d as (delete from public.yayika_budget where user_id = '00000000-0000-0000-0000-0000000000b2' returning 1)
select case when count(*) = 0 then 'ok   no puede borrar el presupuesto de otra' else 'FAIL borro el de otra' end from d;
with d as (delete from public.yayika_budget where user_id = '00000000-0000-0000-0000-0000000000a1' returning 1)
select case when count(*) = 1 then 'ok   borra su propio presupuesto' else 'FAIL no pudo borrar el suyo' end from d;
reset role;
select case when count(*) = 1 then 'ok   el de la otra sigue ahi' else 'FAIL' end
from public.yayika_budget where user_id = '00000000-0000-0000-0000-0000000000b2';
