-- 022: yayika_budget no tenia politica de DELETE.
--
-- Encontrado el 25-dic por la sesion local al probar el presupuesto contra
-- produccion: SELECT, INSERT y UPDATE si tienen politica, DELETE no. Con RLS
-- activo, un borrado de la propia usuaria devolvia 0 filas y ningun error, asi
-- que "borrar mi presupuesto" no hacia nada en silencio.
--
-- Solo deja a cada usuaria borrar sus propias filas. Idempotente.

DROP POLICY IF EXISTS "Users can delete own budget" ON public.yayika_budget;
CREATE POLICY "Users can delete own budget"
  ON public.yayika_budget FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);
