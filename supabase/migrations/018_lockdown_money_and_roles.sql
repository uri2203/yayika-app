-- ============================================================================
-- 018 — Lock money, plans, roles and circles against client-side tampering
-- Prepared: 2026-12-23 (launch review)
-- Status: APPLIED 2026-12-23 (via Management API, HTTP 201). Verificado:
--         6/6 funciones y 6/6 triggers creados; EXECUTE de yayika_morning_push_job
--         revocado a anon y authenticated; INSERT/UPDATE/DELETE revocados a
--         anon y authenticated en yayika_subscriptions y yayika_purchases.
--         Sin regresiones: con sesion siguen en 200 el perfil, el progreso,
--         los circulos (ya sin recursion), sus miembros y comunidad.
--         Safe to run more than once. Tables that are not created by any
--         migration in this repo are guarded with to_regclass(), so the file
--         runs on databases where they don't exist.
--
-- What it closes (all verified in code on 2026-12-22):
--   1. yayika_subscriptions / yayika_user_purchases / yayika_user_items /
--      yayika_purchases: any member could INSERT/UPDATE her own row and give
--      herself plan=diamante or a paid course (013 was never applied; its
--      REVOKEs are repeated here so 018 works on its own).
--   2. yayika_affiliates: the owner could UPDATE pending_payout,
--      commission_pct, total_earnings... from the browser and then request a
--      payout. Money columns now change only server-side; client writes to
--      them are ignored (so the current web code keeps working).
--   3. yayika_payouts: a payout request is checked and charged against the
--      balance inside the database, atomically.
--   4. seller_profiles.plan (paid seller plan) can't be set by the browser.
--   5. yayika_profiles: is_banned / role / plan can't be changed by the user.
--   6. yayika_progress.xp_total: at most +500 XP per write from a client
--      (leaderboard and prestige stay meaningful; the apps keep working).
--   7. Circles: no more self-join into private circles or as 'admin'; the
--      member SELECT policy no longer references itself (infinite recursion).
--   8. SECURITY DEFINER functions meant for cron/webhook only are no longer
--      callable by anon/authenticated (anyone could trigger the morning push
--      to every member via /rest/v1/rpc/yayika_morning_push_job).
--   9. Tax records survive account deletion: subscriptions and purchases keep
--      their row with user_id = NULL instead of cascading away.
--  10. A membership paid before the account existed (stored by stripe-webhook
--      with user_id NULL) is linked when the profile with that email appears.
-- ============================================================================

-- Trusted writers: requests made with the service_role key (edge functions,
-- webhook), direct database sessions with no API claims (SQL editor, cron),
-- or our own SECURITY DEFINER functions that set the transaction-local flag
-- yayika.trusted = 'on'. Decided by the request's JWT role, NOT by
-- current_user, which SECURITY DEFINER functions change. PostgREST does not
-- expose set_config to clients.
CREATE OR REPLACE FUNCTION public.yayika_is_trusted_writer()
RETURNS boolean
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  jwt_role text := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
  );
BEGIN
  RETURN jwt_role IS NULL
      OR jwt_role = 'service_role'
      OR coalesce(current_setting('yayika.trusted', true), '') = 'on';
END;
$$;

-- ---------------------------------------------------------------------------
-- 1. Entitlements: only the Stripe webhook (service_role) writes them.
-- ---------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['yayika_subscriptions', 'yayika_user_purchases', 'yayika_user_items', 'yayika_purchases']
  LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.%I FROM anon, authenticated', t);
    END IF;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- Generic guard: client changes to protected columns are silently reverted
-- (UPDATE) or reset (INSERT). Silent on purpose: existing app/web code that
-- still sends those columns keeps working, it just can't move money.
-- TG_ARGV: list of protected column names. Missing columns are ignored.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.yayika_guard_columns()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  col text;
  reset jsonb := '{}'::jsonb;
  newj jsonb := to_jsonb(NEW);
BEGIN
  IF public.yayika_is_trusted_writer() THEN
    RETURN NEW;
  END IF;
  FOREACH col IN ARRAY TG_ARGV LOOP
    IF newj ? col THEN
      IF TG_OP = 'UPDATE' THEN
        reset := reset || jsonb_build_object(col, to_jsonb(OLD) -> col);
      ELSE
        reset := reset || jsonb_build_object(col, NULL);
      END IF;
    END IF;
  END LOOP;
  IF reset <> '{}'::jsonb THEN
    NEW := jsonb_populate_record(NEW, reset);
  END IF;
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Affiliates
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.yayika_affiliates') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS yayika_guard_affiliate_money ON public.yayika_affiliates';
    EXECUTE $t$CREATE TRIGGER yayika_guard_affiliate_money
      BEFORE INSERT OR UPDATE ON public.yayika_affiliates
      FOR EACH ROW EXECUTE FUNCTION public.yayika_guard_columns(
        'pending_payout', 'total_earnings', 'total_earned', 'total_paid', 'paid_out',
        'balance', 'total_referrals', 'total_clicks', 'level', 'status', 'user_id_locked')$t$;

    -- On INSERT the guard sets money columns to NULL; give them sane values
    -- and the published commission (30%, afiliadas.html). Change the rate
    -- here, in one place, if the program changes.
    EXECUTE $f$
      CREATE OR REPLACE FUNCTION public.yayika_affiliate_defaults()
      RETURNS trigger LANGUAGE plpgsql AS $b$
      DECLARE j jsonb := to_jsonb(NEW);
      BEGIN
        IF public.yayika_is_trusted_writer() THEN RETURN NEW; END IF;
        NEW := jsonb_populate_record(NEW, jsonb_strip_nulls(jsonb_build_object(
          'commission_pct', CASE WHEN j ? 'commission_pct' THEN to_jsonb(30.00) END,
          'pending_payout', CASE WHEN j ? 'pending_payout' THEN to_jsonb(0) END,
          'total_earnings', CASE WHEN j ? 'total_earnings' THEN to_jsonb(0) END,
          'total_earned',   CASE WHEN j ? 'total_earned' THEN to_jsonb(0) END,
          'total_referrals',CASE WHEN j ? 'total_referrals' THEN to_jsonb(0) END,
          'level',          CASE WHEN j ? 'level' THEN to_jsonb('standard'::text) END,
          'status',         CASE WHEN j ? 'status' THEN to_jsonb('active'::text) END
        )));
        RETURN NEW;
      END; $b$;
    $f$;
    EXECUTE 'DROP TRIGGER IF EXISTS yayika_zz_affiliate_defaults ON public.yayika_affiliates';
    EXECUTE $t$CREATE TRIGGER yayika_zz_affiliate_defaults
      BEFORE INSERT ON public.yayika_affiliates
      FOR EACH ROW EXECUTE FUNCTION public.yayika_affiliate_defaults()$t$;

    -- commission_pct: never editable by the owner after creation.
    EXECUTE 'DROP TRIGGER IF EXISTS yayika_guard_affiliate_rate ON public.yayika_affiliates';
    EXECUTE $t$CREATE TRIGGER yayika_guard_affiliate_rate
      BEFORE UPDATE ON public.yayika_affiliates
      FOR EACH ROW EXECUTE FUNCTION public.yayika_guard_columns('commission_pct')$t$;
  END IF;
END $$;

-- Commission bookkeeping is server-only.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['yayika_commissions', 'yayika_referrals', 'yayika_earnings']
  LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('REVOKE UPDATE, DELETE, TRUNCATE ON public.%I FROM anon, authenticated', t);
    END IF;
  END LOOP;
  IF to_regclass('public.yayika_commissions') IS NOT NULL THEN
    EXECUTE 'REVOKE INSERT ON public.yayika_commissions FROM anon, authenticated';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Payout requests: checked and charged against the balance atomically.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.yayika_payout_request_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  aff record;
BEGIN
  IF public.yayika_is_trusted_writer() THEN
    RETURN NEW;
  END IF;
  IF NEW.amount IS NULL OR NEW.amount <= 0 THEN
    RAISE EXCEPTION 'Invalid payout amount' USING ERRCODE = '22023';
  END IF;
  SELECT id, user_id, pending_payout INTO aff
    FROM public.yayika_affiliates
   WHERE id = NEW.affiliate_id
   FOR UPDATE;
  IF aff.id IS NULL OR aff.user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Not your affiliate account' USING ERRCODE = '42501';
  END IF;
  IF coalesce(aff.pending_payout, 0) < NEW.amount THEN
    RAISE EXCEPTION 'Insufficient balance' USING ERRCODE = '22023';
  END IF;
  NEW.status := 'pending';
  PERFORM set_config('yayika.trusted', 'on', true);
  UPDATE public.yayika_affiliates
     SET pending_payout = coalesce(pending_payout, 0) - NEW.amount
   WHERE id = aff.id;
  PERFORM set_config('yayika.trusted', '', true);
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.yayika_payouts') IS NOT NULL AND to_regclass('public.yayika_affiliates') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS yayika_payout_request_guard ON public.yayika_payouts';
    EXECUTE 'CREATE TRIGGER yayika_payout_request_guard BEFORE INSERT ON public.yayika_payouts
             FOR EACH ROW EXECUTE FUNCTION public.yayika_payout_request_guard()';
    -- Members never edit or delete a payout once requested.
    EXECUTE 'REVOKE UPDATE, DELETE, TRUNCATE ON public.yayika_payouts FROM anon, authenticated';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Paid seller plan: only the webhook sets it.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.seller_profiles') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS yayika_guard_seller_plan ON public.seller_profiles';
    EXECUTE $t$CREATE TRIGGER yayika_guard_seller_plan
      BEFORE INSERT OR UPDATE ON public.seller_profiles
      FOR EACH ROW EXECUTE FUNCTION public.yayika_guard_columns('plan', 'plan_status', 'plan_expires_at', 'stripe_subscription_id')$t$;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 5. Profiles: moderation and privilege columns are admin-only.
-- ---------------------------------------------------------------------------
DROP TRIGGER IF EXISTS yayika_guard_profile_privileges ON public.yayika_profiles;
CREATE TRIGGER yayika_guard_profile_privileges
  BEFORE INSERT OR UPDATE ON public.yayika_profiles
  FOR EACH ROW EXECUTE FUNCTION public.yayika_guard_columns(
    'is_banned', 'banned_at', 'ban_reason', 'role', 'is_admin', 'plan', 'subscription_status');

-- ---------------------------------------------------------------------------
-- 6. XP: at most +500 per client write, never on someone else's row.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.yayika_guard_xp()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  before_xp integer := CASE WHEN TG_OP = 'UPDATE' THEN coalesce(OLD.xp_total, 0) ELSE 0 END;
BEGIN
  IF public.yayika_is_trusted_writer() THEN
    RETURN NEW;
  END IF;
  IF coalesce(NEW.xp_total, 0) - before_xp > 500 THEN
    NEW.xp_total := before_xp + 500;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS yayika_guard_xp ON public.yayika_progress;
CREATE TRIGGER yayika_guard_xp
  BEFORE INSERT OR UPDATE OF xp_total ON public.yayika_progress
  FOR EACH ROW EXECUTE FUNCTION public.yayika_guard_xp();

-- ---------------------------------------------------------------------------
-- 7. Circles
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.yayika_is_circle_member(p_circle uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.yayika_circle_members
     WHERE circle_id = p_circle AND user_id = auth.uid() AND coalesce(status, 'active') = 'active'
  );
$$;
REVOKE ALL ON FUNCTION public.yayika_is_circle_member(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.yayika_is_circle_member(uuid) TO authenticated;

DROP POLICY IF EXISTS "Public circles visible to all" ON public.yayika_circles;
CREATE POLICY "Public circles visible to all"
  ON public.yayika_circles FOR SELECT TO authenticated
  USING (is_private = false);

DROP POLICY IF EXISTS "Private circles visible to members" ON public.yayika_circles;
CREATE POLICY "Private circles visible to members"
  ON public.yayika_circles FOR SELECT TO authenticated
  USING (creator_id = auth.uid() OR public.yayika_is_circle_member(id));

DROP POLICY IF EXISTS "Members can view circle members" ON public.yayika_circle_members;
CREATE POLICY "Members can view circle members"
  ON public.yayika_circle_members FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.yayika_is_circle_member(circle_id));

-- Join: only yourself, only as member, only public circles or with an invite.
-- The creator joins her own circle as admin (createCircle in the app).
DROP POLICY IF EXISTS "Users can join circles" ON public.yayika_circle_members;
CREATE POLICY "Users can join circles"
  ON public.yayika_circle_members FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND (
      (coalesce(role, 'member') = 'member' AND (
        EXISTS (SELECT 1 FROM public.yayika_circles c WHERE c.id = circle_id AND c.is_private = false)
        OR EXISTS (SELECT 1 FROM public.yayika_circle_invites i
                    WHERE i.circle_id = yayika_circle_members.circle_id
                      AND i.invited_user_id = auth.uid())
      ))
      OR EXISTS (SELECT 1 FROM public.yayika_circles c WHERE c.id = circle_id AND c.creator_id = auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- 8. Cron/webhook-only functions: not callable from the API.
-- ---------------------------------------------------------------------------
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.yayika_morning_push_job()',
    'public.yayika_mirror_purchase_access()',
    'public.yayika_payout_request_guard()'
  ] LOOP
    IF to_regprocedure(f) IS NOT NULL THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM public, anon, authenticated', f);
    END IF;
  END LOOP;
  -- Functions created outside the repo, called only with service_role:
  IF to_regprocedure('public.yayika_record_commission(uuid,numeric,text,text,text)') IS NOT NULL THEN
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.yayika_record_commission(uuid,numeric,text,text,text) FROM public, anon, authenticated';
  END IF;
END $$;
-- Any other overload of these names (signatures differ in production):
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS sig
             FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public'
              AND p.proname IN ('yayika_record_commission', 'yayika_process_referral', 'yayika_user_tables', 'yayika_morning_push_job')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM public, anon, authenticated', r.sig);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 9. Keep tax records when an auth user is deleted.
-- ---------------------------------------------------------------------------
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT tc.table_name, tc.constraint_name
      FROM information_schema.table_constraints tc
      JOIN information_schema.referential_constraints rc ON rc.constraint_name = tc.constraint_name AND rc.constraint_schema = tc.constraint_schema
      JOIN information_schema.key_column_usage kcu ON kcu.constraint_name = tc.constraint_name AND kcu.constraint_schema = tc.constraint_schema
     WHERE tc.constraint_schema = 'public'
       AND tc.constraint_type = 'FOREIGN KEY'
       AND tc.table_name IN ('yayika_subscriptions', 'yayika_user_purchases', 'yayika_purchases')
       AND kcu.column_name = 'user_id'
       AND rc.delete_rule = 'CASCADE'
  LOOP
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', r.table_name, r.constraint_name);
    EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL',
                   r.table_name, r.constraint_name);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 10. Link a membership paid before the account existed.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.yayika_claim_orphan_payments()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.email IS NULL THEN
    RETURN NEW;
  END IF;
  PERFORM set_config('yayika.trusted', 'on', true);
  UPDATE public.yayika_subscriptions
     SET user_id = NEW.id, updated_at = now()
   WHERE user_id IS NULL AND lower(email) = lower(NEW.email);
  IF to_regclass('public.yayika_purchases') IS NOT NULL THEN
    UPDATE public.yayika_purchases
       SET user_id = NEW.id
     WHERE user_id IS NULL AND lower(user_email) = lower(NEW.email);
  END IF;
  PERFORM set_config('yayika.trusted', '', true);
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.yayika_claim_orphan_payments() FROM public, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'yayika_profiles' AND column_name = 'email') THEN
    EXECUTE 'DROP TRIGGER IF EXISTS yayika_claim_orphan_payments ON public.yayika_profiles';
    EXECUTE 'CREATE TRIGGER yayika_claim_orphan_payments AFTER INSERT ON public.yayika_profiles
             FOR EACH ROW EXECUTE FUNCTION public.yayika_claim_orphan_payments()';
  END IF;
END $$;

-- Verify after applying (expected: false, false, false, true):
-- SELECT has_table_privilege('authenticated', 'public.yayika_subscriptions', 'UPDATE');
-- SELECT has_table_privilege('authenticated', 'public.yayika_user_purchases', 'INSERT');
-- SELECT has_function_privilege('anon', 'public.yayika_morning_push_job()', 'EXECUTE');
-- SELECT has_function_privilege('authenticated', 'public.yayika_is_circle_member(uuid)', 'EXECUTE');
