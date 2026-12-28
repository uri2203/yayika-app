-- Ambiente de prueba: imitaciones de funciones SQL que solo existen en producción
-- (no están en ninguna migración del repo). Sirven para que el sitio y la app
-- funcionen en el ambiente de prueba; no son el código de producción.
CREATE OR REPLACE FUNCTION public.yayika_user_tables() RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.table_name::text FROM information_schema.columns c
  JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
  WHERE c.table_schema = 'public' AND c.column_name = 'user_id' AND c.table_name LIKE 'yayika_%' ORDER BY 1;
$$;

CREATE OR REPLACE FUNCTION public.yayika_get_cycle_day(p_user_id uuid) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT cycle_day FROM yayika_cycle_log WHERE user_id = p_user_id AND cycle_day IS NOT NULL ORDER BY log_date DESC NULLS LAST, logged_at DESC LIMIT 1), 1)::int;
$$;

CREATE OR REPLACE FUNCTION public.yayika_calculate_predictions(p_user_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE last_start date;
BEGIN
  SELECT MAX(log_date) INTO last_start FROM yayika_cycle_log WHERE user_id = p_user_id AND (cycle_day = 1 OR phase = 'menstrual');
  IF last_start IS NULL THEN RETURN; END IF;
  BEGIN
    DELETE FROM yayika_cycle_predictions WHERE user_id = p_user_id;
    INSERT INTO yayika_cycle_predictions (user_id, predicted_date, prediction_type, confidence)
    VALUES (p_user_id, last_start + 28, 'period', 0.7), (p_user_id, last_start + 14, 'ovulation', 0.6);
  EXCEPTION WHEN undefined_table OR undefined_column THEN NULL; END;
END $$;

CREATE TABLE IF NOT EXISTS public.yayika_weekly_challenges (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY, name text, description text, category text,
  difficulty text DEFAULT 'easy', duration_days int DEFAULT 7, xp_reward int DEFAULT 50, icon text, is_active boolean DEFAULT true, created_at timestamptz DEFAULT now());
ALTER TABLE public.yayika_weekly_challenges ADD COLUMN IF NOT EXISTS name text;
ALTER TABLE public.yayika_weekly_challenges ADD COLUMN IF NOT EXISTS title text;
ALTER TABLE public.yayika_weekly_challenges ADD COLUMN IF NOT EXISTS description text;
ALTER TABLE public.yayika_weekly_challenges ADD COLUMN IF NOT EXISTS is_active boolean DEFAULT true;
INSERT INTO public.yayika_weekly_challenges (name, title, description, category)
SELECT v.n, v.n, v.d, v.c FROM (VALUES
 ('Check-in Diario','Registra tu ciclo y animo todos los dias por 7 dias','cycle'),
 ('Hidratacion Perfecta','Bebe al menos 8 vasos de agua al dia por 7 dias','fitness'),
 ('Meditacion Matutina','Medita 5 minutos al despertar por 7 dias','mindfulness'),
 ('Sin Compras Impulsivas','No hagas compras no planeadas por 7 dias','finance'),
 ('Paso a Paso','Camina al menos 30 minutos al dia por 7 dias','fitness'),
 ('Gratitud Activa','Escribe 3 cosas por las que estas agradecida cada dia','mindfulness'),
 ('Ciclo Consciente','Registra todos los sintomas de tu ciclo por 7 dias','cycle'),
 ('Ahorro Semanal','Ahorra una pequena cantidad cada dia por 7 dias','finance'),
 ('Sin Pantallas','Pasa 1 hora sin pantallas cada dia por 5 dias','mindfulness'),
 ('Reto Comunitario','Comparte 1 logro o reflexion en la comunidad','social')) v(n,d,c)
WHERE NOT EXISTS (SELECT 1 FROM public.yayika_weekly_challenges w WHERE w.name = v.n OR w.title = v.n);

CREATE OR REPLACE FUNCTION public.yayika_get_weekly_challenges(p_user_id uuid)
RETURNS TABLE(available jsonb, active jsonb, completed jsonb, stats jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT jsonb_agg(to_jsonb(w) || jsonb_build_object('name', COALESCE(w.name, w.title))) FROM yayika_weekly_challenges w WHERE COALESCE(w.is_active, true) AND COALESCE(w.name, w.title) IS NOT NULL), '[]'::jsonb),
         '[]'::jsonb, '[]'::jsonb, jsonb_build_object('active', 0, 'completed', 0, 'streak', 0);
$$;

GRANT EXECUTE ON FUNCTION public.yayika_user_tables(), public.yayika_get_cycle_day(uuid), public.yayika_calculate_predictions(uuid), public.yayika_get_weekly_challenges(uuid) TO authenticated, service_role;
GRANT SELECT ON public.yayika_weekly_challenges TO authenticated, anon;

-- En producción el ánimo del check-in se guarda como texto ("🌸 Tranquila"); la
-- migración 001 lo declara entero.
DO $$ BEGIN ALTER TABLE public.yayika_daily_mood ALTER COLUMN mood TYPE text USING mood::text; EXCEPTION WHEN others THEN NULL; END $$;
ALTER TABLE public.yayika_daily_mood ADD COLUMN IF NOT EXISTS intention text;

CREATE OR REPLACE FUNCTION public.yayika_add_xp(p_user_id uuid, p_xp integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE total integer;
BEGIN
  INSERT INTO yayika_progress (user_id, xp_total) VALUES (p_user_id, GREATEST(p_xp, 0))
  ON CONFLICT (user_id) DO UPDATE SET xp_total = COALESCE(yayika_progress.xp_total, 0) + GREATEST(p_xp, 0), updated_at = now()
  RETURNING xp_total INTO total;
  UPDATE yayika_progress SET level = total / 100 + 1 WHERE user_id = p_user_id;
  RETURN total;
END $$;

CREATE OR REPLACE FUNCTION public.yayika_update_streak(p_user_id uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO yayika_progress (user_id, streak_days) VALUES (p_user_id, 1)
  ON CONFLICT (user_id) DO UPDATE SET streak_days = COALESCE(yayika_progress.streak_days, 0) + 1, updated_at = now();
$$;

CREATE OR REPLACE FUNCTION public.yayika_use_freeze(p_user_id uuid) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT false $$;

CREATE OR REPLACE FUNCTION public.yayika_generate_ref_code(p_user_id uuid) RETURNS text
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT 'YK' || upper(substr(replace(p_user_id::text, '-', ''), 1, 6)) $$;

CREATE OR REPLACE FUNCTION public.yayika_process_referral(p_ref_code text, p_referred_user_id uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT $$;

GRANT EXECUTE ON FUNCTION public.yayika_add_xp(uuid, integer), public.yayika_update_streak(uuid), public.yayika_use_freeze(uuid), public.yayika_generate_ref_code(uuid), public.yayika_process_referral(text, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.yayika_get_catalog(p_category text DEFAULT NULL) RETURNS SETOF jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT to_jsonb(p) FROM yayika_products p WHERE COALESCE(p.is_active, true) AND (p_category IS NULL OR p.category = p_category) ORDER BY p.created_at;
$$;
CREATE OR REPLACE FUNCTION public.yayika_get_my_products(p_user_id uuid) RETURNS SETOF jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY SELECT to_jsonb(p) FROM yayika_products p JOIN yayika_user_purchases u ON u.product_id::text = p.id::text WHERE u.user_id = p_user_id;
EXCEPTION WHEN undefined_table OR undefined_column THEN RETURN;
END $$;
INSERT INTO public.yayika_products (name, description, price, category)
SELECT v.n, v.d, v.p, v.c FROM (VALUES ('Ciclo Productivo', 'Curso de prueba del ambiente', 349, 'course'), ('Guía de finanzas', 'Guía de prueba del ambiente', 99, 'guide')) v(n,d,p,c)
WHERE NOT EXISTS (SELECT 1 FROM public.yayika_products);
GRANT EXECUTE ON FUNCTION public.yayika_get_catalog(text), public.yayika_get_my_products(uuid) TO authenticated, anon, service_role;

-- En producción hay 10 retos activos; los 6 de ejemplo de la migración 002 no están.
UPDATE public.yayika_weekly_challenges SET is_active = false
WHERE COALESCE(name, title) NOT IN ('Check-in Diario','Hidratacion Perfecta','Meditacion Matutina','Sin Compras Impulsivas','Paso a Paso','Gratitud Activa','Ciclo Consciente','Ahorro Semanal','Sin Pantallas','Reto Comunitario');
