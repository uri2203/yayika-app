\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000a1','a@x.com'), ('00000000-0000-0000-0000-0000000000b2','b@x.com');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1', false);
-- la usuaria da permisos como lo hace js/consent.js (upsert por user_id,purpose)
insert into public.yayika_consents(user_id, purpose, granted, version, source, updated_at)
values ('00000000-0000-0000-0000-0000000000a1','salud',true,'3.0','web','2000-01-01'), ('00000000-0000-0000-0000-0000000000a1','ia',false,'3.0','web', now())
on conflict (user_id, purpose) do update set granted = excluded.granted, version = excluded.version, source = excluded.source, updated_at = excluded.updated_at;
select case when (select updated_at > now() - interval '1 minute' from public.yayika_consents where purpose = 'salud') then 'ok   la hora la pone el servidor' else 'FAIL hora del navegador' end;
insert into public.yayika_consents(user_id, purpose, granted, version, source)
values ('00000000-0000-0000-0000-0000000000a1','ia',true,'3.0','web')
on conflict (user_id, purpose) do update set granted = excluded.granted;
select case when (select granted from public.yayika_consents where purpose = 'ia') then 'ok   upsert cambia el permiso sin duplicar' else 'FAIL' end;
select case when (select count(*) from public.yayika_consents) = 2 then 'ok   un renglón por propósito' else 'FAIL' end;
select case when (select count(*) from public.yayika_consent_events where purpose = 'ia') = 2 then 'ok   el historial guarda dar y cambiar' else 'FAIL historial' end;
update public.yayika_consents set source = 'web' where purpose = 'salud';
select case when (select count(*) from public.yayika_consent_events where purpose = 'salud') = 1 then 'ok   sin cambio de permiso no ensucia el historial' else 'FAIL' end;
do $$ begin insert into public.yayika_consents(user_id, purpose, granted) values ('00000000-0000-0000-0000-0000000000b2','ia',true); raise notice 'FAIL dio permiso por otra'; exception when insufficient_privilege then raise notice 'ok   no puede dar permisos por otra'; end $$;
do $$ begin insert into public.yayika_consents(user_id, purpose, granted) values ('00000000-0000-0000-0000-0000000000a1','venta_datos',true); raise notice 'FAIL propósito libre'; exception when check_violation then raise notice 'ok   solo los 4 propósitos'; end $$;
do $$ begin delete from public.yayika_consent_events; if found then raise notice 'FAIL borró historial'; else raise notice 'ok   no puede borrar su historial'; end if; exception when insufficient_privilege then raise notice 'ok   no puede borrar su historial'; end $$;
do $$ begin insert into public.yayika_consent_events(user_id, purpose, granted, version, source) values ('00000000-0000-0000-0000-0000000000a1','ia',true,'3.0','web'); raise notice 'FAIL escribió historial'; exception when insufficient_privilege then raise notice 'ok   no puede inventar historial'; end $$;
do $$ begin insert into public.yayika_withdrawals(ref, name, email, product) values ('DES-X','A','a@x.com','semilla'); raise notice 'FAIL insertó desistimiento'; exception when insufficient_privilege then raise notice 'ok   desistimientos solo por la función'; end $$;
reset role;
insert into public.yayika_withdrawals(ref, user_id, name, email, product, purchase_date, lang) values
 ('DES-20261227-AAAAAA','00000000-0000-0000-0000-0000000000a1','Ana','a@x.com','semilla','2026-12-20','es'),
 ('DES-20261227-BBBBBB','00000000-0000-0000-0000-0000000000b2','Bea','b@x.com','guerrera',null,'en');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1', false);
select case when (select count(*) from public.yayika_withdrawals) = 1 then 'ok   cada una ve solo sus desistimientos' else 'FAIL' end;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b2', false);
select case when (select count(*) from public.yayika_consents) = 0 then 'ok   no ve permisos de otra' else 'FAIL' end;
reset role;
select case when public.yayika_user_id_by_email(' B@X.com ') = '00000000-0000-0000-0000-0000000000b2' then 'ok   el correo del desistimiento encuentra su cuenta' else 'FAIL busca cuenta por correo' end;
set role authenticated;
do $$ begin perform public.yayika_user_id_by_email('a@x.com'); raise notice 'FAIL usuaria busca cuentas por correo'; exception when insufficient_privilege then raise notice 'ok   nadie más puede buscar cuentas por correo'; end $$;
reset role;
set role anon;
do $$ begin perform 1 from public.yayika_consents; raise notice 'FAIL anon lee permisos'; exception when insufficient_privilege then raise notice 'ok   anónima no lee permisos'; end $$;
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-0000000000a1';
select case when (select count(*) from public.yayika_consents) = 0 and (select user_id from public.yayika_withdrawals where ref='DES-20261227-AAAAAA') is null then 'ok   al borrar la cuenta se borran permisos y el desistimiento se conserva sin liga' else 'FAIL' end;
