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
