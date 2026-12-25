# Contrato código ↔ base de datos

El fallo del presupuesto (PR #22) pasó porque la app y la web escribían en
`yayika_budget` con formas distintas y la migración 008 se saltó la tabla sin
avisar. Las migraciones de este repo no describen la base real, así que la
única prueba que vale es contra producción.

- `scan.py` lee la app (`src/`), las edge functions y el sitio (`../yayika`)
  y anota cada tabla, columna, `onConflict` y operación que hace el cliente.
- `gen_sql.py` lo convierte en `supabase/diagnostics/contract_check.sql`.
- Ese SQL es **solo lectura**. Corrido en producción devuelve una fila por
  cada cosa que el código pide y la base no tiene. Vacío = todo cuadra.

`vs-migraciones.txt` es la misma comparación contra las migraciones del repo.
Ahí sale mucho, porque 22 tablas solo existen en producción. Sirve para ver
dónde no coinciden la web y la app. Por ejemplo, `yayika_transactions` es
`tx_type`/`tx_date`/`month_key` en la web y `type`/`date` en la app, y
`yayika_cycle_log` es `log_date` en la web y `logged_at` en la app. En
producción, uno de los dos lados falla.

Regenerar después de cambiar código:

    python3 qa/contract/scan.py supabase/migrations src supabase/functions ../yayika > qa/contract/vs-migraciones.txt
    python3 qa/contract/gen_sql.py qa/contract/contract.json > supabase/diagnostics/contract_check.sql
