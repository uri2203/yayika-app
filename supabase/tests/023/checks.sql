\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
insert into public.yayika_weekly_challenges (id, title, xp_reward, week_start, week_end) values ('11111111-1111-1111-1111-111111111111','Reto', 30, current_date, current_date + 2);
insert into public.seller_profiles (user_id, store_name) values ('00000000-0000-0000-0000-0000000000a1','Tienda A');
insert into public.seller_products (user_id, name, category, is_published, status, total_sales) values
 ('00000000-0000-0000-0000-0000000000a1','Agenda lunar','planner',true,'active',5),
 ('00000000-0000-0000-0000-0000000000a1','Borrador','planner',false,'draft',0);
set role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000000a1"}', false);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1', false);
select case when public.yayika_award_badge('00000000-0000-0000-0000-0000000000a1','first_log','Primer registro','d','🌸','gold') then 'ok   logro otorgado' else 'FAIL' end;
select case when not public.yayika_award_badge('00000000-0000-0000-0000-0000000000a1','first_log') then 'ok   el mismo logro no se repite' else 'FAIL' end;
do $$ begin perform public.yayika_award_badge('00000000-0000-0000-0000-0000000000b2','first_log'); raise notice 'FAIL otorgo a otra'; exception when insufficient_privilege then raise notice 'ok   no puede dar logros a otra'; end $$;
select 'ok   inscripcion ' || (public.yayika_enroll_challenge('00000000-0000-0000-0000-0000000000a1','11111111-1111-1111-1111-111111111111')->>'status');
select case when (public.yayika_enroll_challenge('00000000-0000-0000-0000-0000000000a1','11111111-1111-1111-1111-111111111111')->>'enrollment_id') is not null
  and (select count(*) from public.yayika_user_challenges) = 1 then 'ok   inscribirse dos veces no duplica' else 'FAIL' end;
select (public.yayika_checkin_challenge('00000000-0000-0000-0000-0000000000a1',(select id from public.yayika_user_challenges limit 1))->>'progress') = '1' as p1 \gset
select case when :'p1' = 't' then 'ok   registro 1 de 3' else 'FAIL' end;
select public.yayika_checkin_challenge('00000000-0000-0000-0000-0000000000a1',(select id from public.yayika_user_challenges limit 1)) is not null;
select case when (r->>'completed')::boolean and (r->>'xp_earned')::int = 30 then 'ok   al tercer registro se completa y da 30 XP' else 'FAIL ' || r::text end
from (select public.yayika_checkin_challenge('00000000-0000-0000-0000-0000000000a1',(select id from public.yayika_user_challenges limit 1)) r) x;
select case when (r->>'xp_earned')::int = 0 then 'ok   un registro extra no da XP otra vez' else 'FAIL' end
from (select public.yayika_checkin_challenge('00000000-0000-0000-0000-0000000000a1',(select id from public.yayika_user_challenges limit 1)) r) x;
select case when count(*) = 1 and bool_and(j->>'store_name' = 'Tienda A' and j->>'creator_name' = 'Tienda A') then 'ok   la tienda muestra solo lo publicado' else 'FAIL' end from public.yayika_get_marketplace(null, 'agenda') j;
select public.yayika_record_growth_activity('00000000-0000-0000-0000-0000000000a1','share_card_created','{"a":1}') is null;
select case when count(*) = 1 then 'ok   actividad de crecimiento guardada' else 'FAIL' end from public.yayika_activity_log;
insert into public.yayika_cycle_log (user_id, flow_intensity, sleep_hours, water_glasses, exercise_min) values ('00000000-0000-0000-0000-0000000000a1', 2, 7.5, 8, 30);
select 'ok   el ciclo acepta flujo, sueno, agua y ejercicio';
do $$ begin insert into public.yayika_cycle_log (user_id, flow_intensity) values ('00000000-0000-0000-0000-0000000000a1', 9); raise notice 'FAIL'; exception when check_violation then raise notice 'ok   flujo fuera de rango rechazado'; end $$;
reset role;
insert into public.yayika_profiles (id, full_name) values ('00000000-0000-0000-0000-0000000000a1','A');
set role authenticated;
update public.yayika_profiles set lang = 'fr' where id = '00000000-0000-0000-0000-0000000000a1';
select case when lang = 'fr' then 'ok   la usuaria guarda su idioma en el perfil' else 'FAIL' end from public.yayika_profiles where id = '00000000-0000-0000-0000-0000000000a1';
do $$ begin update public.yayika_profiles set lang = 'xx' where id = '00000000-0000-0000-0000-0000000000a1'; raise notice 'FAIL'; exception when check_violation then raise notice 'ok   idioma desconocido rechazado'; end $$;
