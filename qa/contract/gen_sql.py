#!/usr/bin/env python3
# Convierte qa/contract/contract.json en el SQL de solo lectura.
# Uso: python3 qa/contract/gen_sql.py qa/contract/contract.json > supabase/diagnostics/contract_check.sql
import json,sys
c=json.load(open(sys.argv[1]))
def q(x): return "'"+x.replace("'","''")+"'"
cols=[];conf=[];ops=[]
for t,v in sorted(c.items()):
    if t in('users',): continue
    for col,src in sorted(v['cols'].items()): cols.append(f"({q(t)},{q(col)},{q(src)})")
    for k,src in sorted(v['conflict'].items()): conf.append(f"({q(t)},{q(k)},{q(src)})")
    need=set()
    for o in v['ops']:
        need|={'select':{'SELECT'},'insert':{'INSERT'},'update':{'UPDATE'},'delete':{'DELETE'},'upsert':{'INSERT','UPDATE'}}[o]
    for n in sorted(need):
        src=next((s for o,s in v['ops'].items() if n in {'select':{'SELECT'},'insert':{'INSERT'},'update':{'UPDATE'},'delete':{'DELETE'},'upsert':{'INSERT','UPDATE'}}[o]),'')
        ops.append(f"({q(t)},{q(n)},{q(src)})")
print("""-- Contrato codigo <-> base de datos de Yayika. SOLO LECTURA: no cambia nada.
--
-- Generado con qa/contract/scan.py + gen_sql.py a partir de lo que usan de verdad la app
-- (src/), el sitio (uri2203/yayika) y las edge functions. Cada fila que
-- devuelve es algo que el codigo pide y la base no tiene; vacio = todo cuadra.
--
--   missing_table   la tabla no existe
--   missing_column  la tabla existe pero no esa columna
--   no_unique       un upsert usa onConflict sobre columnas sin indice unico
--                   (Postgres responde 42P10 y no se guarda nada; asi fallaba
--                   el presupuesto antes del PR #22)
--   no_policy       la app o el sitio hacen esa operacion con la sesion de la
--                   usuaria y no hay politica RLS que la permita (falla en
--                   silencio: 0 filas, sin error)
--   rls_off         la tabla se usa desde el cliente y no tiene RLS
--
-- Correr en el SQL editor de Supabase o con la API de administracion.
-- Las columnas se sacan con un analisis de texto, asi que puede haber algun
-- falso positivo: la columna "source" dice donde mirarlo.
""")
print("WITH expected_cols(tbl, col, source) AS (VALUES\n  "+",\n  ".join(cols)+"\n),")
print("expected_conflicts(tbl, cols, source) AS (VALUES\n  "+",\n  ".join(conf)+"\n),")
print("expected_ops(tbl, cmd, source) AS (VALUES\n  "+",\n  ".join(ops)+"\n),")
print("""tbls AS (
  SELECT c.oid, c.relname, c.relrowsecurity
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v')
),
uniq AS (
  SELECT t.relname,
         (SELECT string_agg(a.attname, ',' ORDER BY a.attname)
            FROM unnest(i.indkey) k JOIN pg_attribute a
              ON a.attrelid = i.indrelid AND a.attnum = k) AS cols
  FROM pg_index i JOIN tbls t ON t.oid = i.indrelid
  WHERE i.indisunique AND i.indpred IS NULL
)
SELECT 'missing_table' AS kind, e.tbl AS tbl, NULL::text AS detail, min(e.source) AS source
FROM (SELECT tbl, source FROM expected_cols UNION ALL SELECT tbl, source FROM expected_ops) e
WHERE NOT EXISTS (SELECT 1 FROM tbls t WHERE t.relname = e.tbl)
GROUP BY e.tbl
UNION ALL
SELECT 'missing_column', e.tbl, e.col, e.source
FROM expected_cols e
WHERE EXISTS (SELECT 1 FROM tbls t WHERE t.relname = e.tbl)
  AND NOT EXISTS (SELECT 1 FROM information_schema.columns ic
                  WHERE ic.table_schema = 'public' AND ic.table_name = e.tbl AND ic.column_name = e.col)
UNION ALL
SELECT 'no_unique', e.tbl, e.cols, e.source
FROM expected_conflicts e
WHERE EXISTS (SELECT 1 FROM tbls t WHERE t.relname = e.tbl)
  AND NOT EXISTS (
    SELECT 1 FROM uniq u WHERE u.relname = e.tbl
      AND u.cols = (SELECT string_agg(trim(x), ',' ORDER BY trim(x)) FROM unnest(string_to_array(e.cols, ',')) x))
UNION ALL
SELECT 'no_policy', e.tbl, e.cmd, e.source
FROM expected_ops e
JOIN tbls t ON t.relname = e.tbl AND t.relrowsecurity
WHERE NOT EXISTS (
  SELECT 1 FROM pg_policies p
  WHERE p.schemaname = 'public' AND p.tablename = e.tbl
    AND p.cmd IN (e.cmd, 'ALL')
    AND (p.roles && ARRAY['public','authenticated']::name[]))
UNION ALL
SELECT DISTINCT 'rls_off', e.tbl, NULL, min(e.source) OVER (PARTITION BY e.tbl)
FROM expected_ops e
JOIN tbls t ON t.relname = e.tbl AND NOT t.relrowsecurity
ORDER BY 1, 2, 3;""")
