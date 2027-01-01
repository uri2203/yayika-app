-- ============================================================
-- 024 — Permisos separados (consentimientos) y desistimientos.
--
-- yayika_consents: un renglón por usuaria y propósito (salud, ia, finanzas,
--   marketing). Lo escribe js/consent.js en la web (y la app). Las funciones
--   ai-* lo leen con la service role y responden 403 sin el permiso.
-- yayika_consent_events: historial que solo crece, para poder demostrar cuándo
--   se dio o retiró cada permiso (RGPD art. 7.1, LFPDPPP). Lo llena un trigger.
-- yayika_withdrawals: solicitudes de desistimiento del formulario
--   /desistir.html (función withdrawal-request, service role). La usuaria puede
--   leer las suyas.
-- Idempotente: se puede correr dos veces.
-- ============================================================

create table if not exists public.yayika_consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  purpose text not null check (purpose in ('salud', 'ia', 'finanzas', 'marketing')),
  granted boolean not null default false,
  version text not null default '3.0',
  source text not null default 'web' check (source in ('web', 'app', 'soporte')),
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, purpose)
);
create index if not exists yayika_consents_user_idx on public.yayika_consents(user_id);

create table if not exists public.yayika_consent_events (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  purpose text not null,
  granted boolean not null,
  version text not null,
  source text not null,
  at timestamptz not null default now()
);
create index if not exists yayika_consent_events_user_idx on public.yayika_consent_events(user_id, at desc);

alter table public.yayika_consents enable row level security;
alter table public.yayika_consent_events enable row level security;

drop policy if exists yayika_consents_self_select on public.yayika_consents;
create policy yayika_consents_self_select on public.yayika_consents
  for select to authenticated using (user_id = auth.uid());
drop policy if exists yayika_consents_self_insert on public.yayika_consents;
create policy yayika_consents_self_insert on public.yayika_consents
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists yayika_consents_self_update on public.yayika_consents;
create policy yayika_consents_self_update on public.yayika_consents
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists yayika_consent_events_self_select on public.yayika_consent_events;
create policy yayika_consent_events_self_select on public.yayika_consent_events
  for select to authenticated using (user_id = auth.uid());

revoke all on public.yayika_consents from anon;
revoke all on public.yayika_consent_events from anon;
revoke insert, update, delete on public.yayika_consent_events from authenticated;
revoke delete on public.yayika_consents from authenticated;

-- La hora la pone el servidor, no el navegador.
create or replace function public.yayika_consents_stamp()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.created_at := old.created_at;
    new.user_id := old.user_id;
    new.purpose := old.purpose;
  end if;
  return new;
end $$;
revoke all on function public.yayika_consents_stamp() from public, anon, authenticated;

-- Cada cambio de permiso queda en el historial. Es AFTER: en un upsert el
-- BEFORE INSERT corre aunque al final sea UPDATE, y duplicaría el registro.
create or replace function public.yayika_consents_log()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.granted is distinct from old.granted or new.version is distinct from old.version then
    insert into public.yayika_consent_events(user_id, purpose, granted, version, source)
    values (new.user_id, new.purpose, new.granted, new.version, new.source);
  end if;
  return null;
end $$;
revoke all on function public.yayika_consents_log() from public, anon, authenticated;

drop trigger if exists yayika_consents_stamp on public.yayika_consents;
create trigger yayika_consents_stamp before insert or update on public.yayika_consents
  for each row execute function public.yayika_consents_stamp();
drop trigger if exists yayika_consents_log on public.yayika_consents;
create trigger yayika_consents_log after insert or update on public.yayika_consents
  for each row execute function public.yayika_consents_log();

create table if not exists public.yayika_withdrawals (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique,
  user_id uuid references auth.users(id) on delete set null,
  name text not null,
  email text not null,
  product text not null,
  order_ref text,
  purchase_date date,
  country text,
  lang text,
  status text not null default 'received' check (status in ('received', 'refunded', 'rejected', 'closed')),
  received_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists yayika_withdrawals_email_idx on public.yayika_withdrawals(lower(email));
create index if not exists yayika_withdrawals_user_idx on public.yayika_withdrawals(user_id);
alter table public.yayika_withdrawals enable row level security;
revoke all on public.yayika_withdrawals from anon;
revoke insert, update, delete on public.yayika_withdrawals from authenticated;
drop policy if exists yayika_withdrawals_self_select on public.yayika_withdrawals;
create policy yayika_withdrawals_self_select on public.yayika_withdrawals
  for select to authenticated using (user_id = auth.uid());

-- Para ligar un desistimiento a la cuenta con el mismo correo. El formulario es
-- público, así que esto solo lo puede llamar la función withdrawal-request (service_role).
create or replace function public.yayika_user_id_by_email(p_email text)
returns uuid language sql stable security definer set search_path = public, auth as $$
  select id from auth.users where lower(email) = lower(trim(p_email)) limit 1;
$$;
revoke all on function public.yayika_user_id_by_email(text) from public, anon, authenticated;
grant execute on function public.yayika_user_id_by_email(text) to service_role;
