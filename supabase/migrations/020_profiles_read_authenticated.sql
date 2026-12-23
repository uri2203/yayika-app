-- Los perfiles dejan de leerse sin sesion.
--
-- Estado medido en produccion el 23-dic-2026:
--
--   [SELECT] "Users can view profiles"  roles={public}  USING (true)
--   anon: SELECT por COLUMNA sobre 14 columnas (full_name, city, country_code,
--         avatar_url, avatar_color, badge_showcase, prestige_level...).
--         email, current_cycle_day, cycle_length, is_banned y legal_accepted_at
--         estaban correctamente EXCLUIDOS.
--
-- Con la clave publica y sin sesion se leian los 11 perfiles con nombre y
-- ciudad. No era deriva accidental: lo usa la tabla de clasificacion publica
-- de rankings.html. Se cierra por decision del usuario (23-dic), porque de 11
-- perfiles solo 2 tienen nombre real, las usuarias no consintieron aparecer en
-- una web abierta, y contradice lo que la 017 acaba de hacer con comunidad.
--
-- OJO, CONSECUENCIA BUSCADA: rankings.html pasa a no obtener filas y cae a
-- renderDemoRankings(), asi que mostrara datos de demostracion SIN avisar.
-- Si se quiere clasificacion publica de verdad, hace falta una casilla de
-- aceptacion por usuaria (apagada por defecto), no reabrir esto.
--
-- Dentro de la app NO cambia nada: con sesion se siguen leyendo todos los
-- perfiles, que es lo que necesitan la clasificacion interna y los nombres de
-- autoria. Las edge functions usan service_role y se saltan el RLS.
--
-- Para revertir:
--   DROP POLICY "Signed-in users can view profiles" ON public.yayika_profiles;
--   CREATE POLICY "Users can view profiles" ON public.yayika_profiles
--     FOR SELECT USING (true);
--   GRANT SELECT (avatar_color, avatar_url, badge_showcase, city, country_code,
--     created_at, currency_code, full_name, id, notifications_enabled,
--     onboarding_completed, prestige_level, updated_at, user_id)
--     ON public.yayika_profiles TO anon;

DROP POLICY IF EXISTS "Users can view profiles" ON public.yayika_profiles;

CREATE POLICY "Signed-in users can view profiles"
  ON public.yayika_profiles FOR SELECT
  TO authenticated
  USING (true);

-- Segundo candado, debajo del RLS. Revocar el privilegio a nivel de tabla
-- revoca tambien los permisos por columna de esa tabla.
REVOKE SELECT ON public.yayika_profiles FROM anon;
