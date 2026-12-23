alter table public.yayika_affiliates add column if not exists pending_payout numeric default 0, add column if not exists commission_pct numeric default 30, add column if not exists email text;
alter table public.yayika_profiles add column if not exists email text, add column if not exists is_banned boolean default false;
alter table public.yayika_subscriptions add column if not exists email text;
create table if not exists public.yayika_payouts(id uuid primary key default gen_random_uuid(), affiliate_id uuid references public.yayika_affiliates(id), amount numeric, status text default 'requested', payout_details jsonb, created_at timestamptz default now());
create table if not exists public.seller_profiles(user_id uuid primary key, plan text default 'free', bio text);
create table if not exists public.yayika_purchases(id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) on delete cascade, user_email text, product text, status text default 'completed');
grant all on all tables in schema public to anon, authenticated, service_role;
