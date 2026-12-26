-- 023: lo que el codigo usa y produccion no tiene (medido el 25-dic con la
-- cuenta de prueba, solo lectura: .github/workflows/sonda-esquema.yml).
--
-- 1. Columnas que el portal manda al registrar el ciclo (flujo, sueno, agua,
--    ejercicio), el modulo actual en el progreso, y el idioma y tipo de la
--    afirmacion diaria. Antes, el registro del
--    ciclo en la web fallaba siempre.
-- 2. Funciones que el codigo llama y PostgREST no encuentra:
--    yayika_award_badge (logros en la web), yayika_enroll_challenge y
--    yayika_checkin_challenge (retos semanales), yayika_get_marketplace
--    (tienda de Gana con Yayika) y yayika_record_growth_activity.
--    Cada una se crea SOLO si no existe ya, para no pisar una version de
--    produccion que este revocada para usuarias y por eso no se vea.
--
-- Todas exigen que la usuaria actue sobre si misma, salvo service_role.
-- Idempotente.

ALTER TABLE public.yayika_cycle_log ADD COLUMN IF NOT EXISTS flow_intensity SMALLINT; -- 0 sin flujo, 1 leve, 2 medio, 3 intenso (botones del portal)
ALTER TABLE public.yayika_cycle_log ADD COLUMN IF NOT EXISTS sleep_hours NUMERIC(4,1);
ALTER TABLE public.yayika_cycle_log ADD COLUMN IF NOT EXISTS exercise_min INTEGER;
ALTER TABLE public.yayika_cycle_log ADD COLUMN IF NOT EXISTS water_glasses INTEGER;
DO $$ BEGIN
  ALTER TABLE public.yayika_cycle_log ADD CONSTRAINT yayika_cycle_log_extras_check CHECK (
    (flow_intensity IS NULL OR flow_intensity BETWEEN 0 AND 3)
    AND (sleep_hours IS NULL OR sleep_hours BETWEEN 0 AND 24)
    AND (exercise_min IS NULL OR exercise_min BETWEEN 0 AND 1440)
    AND (water_glasses IS NULL OR water_glasses BETWEEN 0 AND 50));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE public.yayika_progress ADD COLUMN IF NOT EXISTS current_module INTEGER DEFAULT 1;

-- La afirmacion del dia se guarda por idioma, para no servir en aleman una
-- afirmacion que se genero en espanol esa misma manana.
ALTER TABLE public.yayika_daily_affirmations ADD COLUMN IF NOT EXISTS lang TEXT;
ALTER TABLE public.yayika_daily_affirmations ADD COLUMN IF NOT EXISTS affirmation_type TEXT;

-- Idioma de la usuaria en su perfil. La app lo escribe al cambiar de idioma y
-- 5 functions de notificaciones lo leen para escribirle en su idioma; la
-- sonda no lo ve con permisos de usuaria. Si ya existe, esto no cambia nada.
ALTER TABLE public.yayika_profiles ADD COLUMN IF NOT EXISTS lang TEXT DEFAULT 'es';
DO $$ BEGIN
  ALTER TABLE public.yayika_profiles ADD CONSTRAINT yayika_profiles_lang_check
    CHECK (lang IS NULL OR lang IN ('es','en','pt','fr','de'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
GRANT SELECT (lang), UPDATE (lang) ON public.yayika_profiles TO authenticated;

-- Helper: la usuaria solo actua sobre si misma; service_role sobre cualquiera.
CREATE OR REPLACE FUNCTION public.yayika_assert_self(p_user_id uuid)
RETURNS void LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF p_user_id IS NULL THEN RAISE EXCEPTION 'user required' USING ERRCODE = '22004'; END IF;
  IF NOT public.yayika_is_trusted_writer() AND p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
END $$;

DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname = 'public' AND p.proname = 'yayika_award_badge') THEN
    EXECUTE $f$
    CREATE FUNCTION public.yayika_award_badge(
      p_user_id uuid, p_badge_key text, p_badge_name text DEFAULT NULL,
      p_badge_desc text DEFAULT NULL, p_badge_icon text DEFAULT NULL, p_badge_tier text DEFAULT NULL)
    RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $b$
    BEGIN
      PERFORM public.yayika_assert_self(p_user_id);
      IF p_badge_key IS NULL OR p_badge_key !~ '^[a-z0-9_]{2,60}$' THEN
        RAISE EXCEPTION 'invalid badge key' USING ERRCODE = '22023';
      END IF;
      IF EXISTS (SELECT 1 FROM public.yayika_badges WHERE user_id = p_user_id AND badge_key = p_badge_key) THEN
        RETURN false;
      END IF;
      INSERT INTO public.yayika_badges (user_id, badge_key, badge_name, badge_desc, badge_icon, badge_tier, earned_at)
      VALUES (p_user_id, p_badge_key, left(p_badge_name, 120), left(p_badge_desc, 300), left(p_badge_icon, 16),
              CASE WHEN p_badge_tier IN ('bronze','silver','gold','diamond') THEN p_badge_tier ELSE 'bronze' END, now());
      RETURN true;
    END $b$;
    $f$;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname = 'public' AND p.proname = 'yayika_enroll_challenge') THEN
    EXECUTE $f$
    CREATE FUNCTION public.yayika_enroll_challenge(p_user_id uuid, p_challenge_id uuid)
    RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $b$
    DECLARE ch record; uc record;
    BEGIN
      PERFORM public.yayika_assert_self(p_user_id);
      SELECT * INTO ch FROM public.yayika_weekly_challenges WHERE id = p_challenge_id AND coalesce(is_active, true);
      IF NOT FOUND THEN RAISE EXCEPTION 'challenge not found' USING ERRCODE = 'P0002'; END IF;
      SELECT * INTO uc FROM public.yayika_user_challenges
        WHERE user_id = p_user_id AND challenge_id = p_challenge_id ORDER BY created_at DESC LIMIT 1;
      IF NOT FOUND THEN
        INSERT INTO public.yayika_user_challenges (user_id, challenge_id, status, progress)
        VALUES (p_user_id, p_challenge_id, 'active', 0) RETURNING * INTO uc;
      END IF;
      RETURN jsonb_build_object('enrollment_id', uc.id, 'challenge_id', uc.challenge_id,
                                'status', uc.status, 'progress', uc.progress);
    END $b$;
    $f$;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname = 'public' AND p.proname = 'yayika_checkin_challenge') THEN
    EXECUTE $f$
    CREATE FUNCTION public.yayika_checkin_challenge(p_user_id uuid, p_enrollment_id uuid, p_notes text DEFAULT NULL)
    RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $b$
    DECLARE uc record; ch record; target int; done boolean := false;
    BEGIN
      PERFORM public.yayika_assert_self(p_user_id);
      SELECT * INTO uc FROM public.yayika_user_challenges WHERE id = p_enrollment_id AND user_id = p_user_id FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'enrollment not found' USING ERRCODE = 'P0002'; END IF;
      SELECT * INTO ch FROM public.yayika_weekly_challenges WHERE id = uc.challenge_id;
      -- Un registro por dia de la semana del reto (7 si no trae fechas).
      target := greatest(1, least(7, coalesce(ch.week_end - ch.week_start + 1, 7)));
      IF uc.status = 'completed' THEN
        RETURN jsonb_build_object('completed', true, 'already', true, 'progress', uc.progress, 'target', target, 'xp_earned', 0);
      END IF;
      uc.progress := least(coalesce(uc.progress, 0) + 1, target);
      done := uc.progress >= target;
      UPDATE public.yayika_user_challenges
        SET progress = uc.progress,
            status = CASE WHEN done THEN 'completed' ELSE 'active' END,
            completed_at = CASE WHEN done THEN now() ELSE completed_at END
        WHERE id = uc.id;
      RETURN jsonb_build_object('completed', done, 'progress', uc.progress, 'target', target,
                                'xp_earned', CASE WHEN done THEN coalesce(ch.xp_reward, 0) ELSE 0 END);
    END $b$;
    $f$;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname = 'public' AND p.proname = 'yayika_get_marketplace') THEN
    EXECUTE $f$
    CREATE FUNCTION public.yayika_get_marketplace(p_category text DEFAULT NULL, p_search text DEFAULT NULL)
    RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $b$
      -- creator_name es el campo que lee el sitio (js/gana-con-yayika.js), igual que la funcion de produccion
      SELECT to_jsonb(p) || jsonb_build_object('store_name', s.store_name, 'creator_name', s.store_name)
      FROM public.seller_products p
      LEFT JOIN public.seller_profiles s ON s.user_id = p.user_id
      WHERE coalesce(p.is_published, false)
        AND coalesce(p.status, 'active') NOT IN ('draft','archived','rejected')
        AND (p_category IS NULL OR p.category = p_category)
        AND (p_search IS NULL OR p.name ILIKE '%' || p_search || '%' OR p.description ILIKE '%' || p_search || '%'
             OR p.name_en ILIKE '%' || p_search || '%')
      ORDER BY p.total_sales DESC NULLS LAST, p.created_at DESC
      LIMIT 100
    $b$;
    $f$;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                 WHERE n.nspname = 'public' AND p.proname = 'yayika_record_growth_activity') THEN
    EXECUTE $f$
    CREATE FUNCTION public.yayika_record_growth_activity(p_user_id uuid, p_activity_type text, p_metadata jsonb DEFAULT '{}'::jsonb)
    RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $b$
    BEGIN
      PERFORM public.yayika_assert_self(p_user_id);
      -- details es texto o jsonb segun el entorno: se inserta como corresponda.
      IF (SELECT data_type FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'yayika_activity_log' AND column_name = 'details') IN ('json','jsonb') THEN
        EXECUTE 'INSERT INTO public.yayika_activity_log (user_id, action, details) VALUES ($1, $2, $3)'
          USING p_user_id, left(p_activity_type, 60), coalesce(p_metadata, '{}'::jsonb);
      ELSE
        EXECUTE 'INSERT INTO public.yayika_activity_log (user_id, action, details) VALUES ($1, $2, $3)'
          USING p_user_id, left(p_activity_type, 60), coalesce(p_metadata, '{}'::jsonb)::text;
      END IF;
    END $b$;
    $f$;
  END IF;
END
$do$;

REVOKE ALL ON FUNCTION public.yayika_assert_self(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.yayika_assert_self(uuid) TO authenticated, service_role;
