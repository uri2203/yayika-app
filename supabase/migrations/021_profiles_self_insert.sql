-- 021_profiles_self_insert.sql
--
-- Status: APPLIED 2026-12-24 (via Management API, HTTP 201). Verificado con
--         sesion de usuaria, sin dejar ninguna fila:
--           INSERT de su propio perfil -> 409 23505 (clave duplicada): RLS LA
--             DEJA PASAR, solo choca porque su fila ya existia. El alta funciona.
--           INSERT del perfil de OTRA   -> 403 42501: BLOQUEADA. El agujero que
--             cerro la 019 sigue cerrado.
--
-- ARREGLA UNA REGRESION QUE INTRODUJO LA 019.
--
-- Que paso
-- --------
-- La 019 quito la politica "Admin can insert profiles", que era
-- [INSERT] roles={public} with_check: true, o sea: cualquiera podia insertar
-- CUALQUIER fila en yayika_profiles. Cerrarla estaba bien.
--
-- Lo que no comprobe entonces es QUIEN crea el perfil. Di por hecho que lo
-- hacia el servidor con service_role (que se salta RLS). No es asi: **lo crea
-- la propia app**, con la sesion de la usuaria recien registrada, en
-- src/contexts/AuthContext.tsx:
--
--     await supabase.from('yayika_profiles').upsert({ id, ... }, ...)
--
-- Y no hay ningun trigger que lo haga por ella: `on_auth_user_created` se
-- elimina en 000_drop_all.sql y ninguna migracion lo vuelve a crear.
--
-- Resultado medido contra produccion el 24-dic-2026, con sesion de usuaria:
--
--     POST /rest/v1/yayika_profiles
--     -> 403  42501  new row violates row-level security policy
--
-- O sea: desde la 019, **una usuaria nueva no puede crear su perfil**. Y como
-- esa linea del alta no mira el error, fallaba EN SILENCIO.
--
-- Alcance real: 11 perfiles en la base, el mas reciente del 2026-12-04, asi
-- que no hubo altas entre la 019 y este arreglo y nadie quedo sin perfil.
--
-- El arreglo
-- ----------
-- Se devuelve el INSERT, pero NO como estaba. La politica vieja dejaba
-- insertar filas ajenas; esta deja insertar UNA SOLA: la suya.
--
--   antes:  TO public         WITH CHECK (true)
--   ahora:  TO authenticated  WITH CHECK (auth.uid() = id)
--
-- service_role se salta RLS, asi que las altas desde el servidor siguen igual.
--
-- Para revertir:
--   DROP POLICY IF EXISTS "Users can create their own profile" ON public.yayika_profiles;
-- (deja de nuevo el alta rota: no revertir sin devolver otra via de insercion)

DROP POLICY IF EXISTS "Users can create their own profile" ON public.yayika_profiles;

CREATE POLICY "Users can create their own profile"
  ON public.yayika_profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = id);
