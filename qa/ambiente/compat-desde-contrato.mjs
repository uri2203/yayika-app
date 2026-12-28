// El token de Supabase del repo ya no sirve (401), así que no se pueden leer los
// tipos de producción. Esto arma las tablas y columnas que el código usa
// (qa/contract/contract.json) y que las migraciones no crean, con el tipo que
// sugiere el nombre de cada columna. Solo para el ambiente de prueba.
import fs from 'fs';
const c = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
// --tablas: solo crea las tablas que faltan; --columnas: solo agrega columnas que faltan.
const MODE = process.argv[3] || '--todo';
const NOT_UUID = /stripe|session|payment_intent|price|external|token|device|push|order|invoice|customer|sku|code|ref|slug|key|txn|message_id|event_id|template|challenge_key|badge_id|product_id|plan_id/;
function pgType(col) {
  if ((col === 'id' || /_id$/.test(col)) && !NOT_UUID.test(col)) return 'uuid';
  if (/_at$|_until$|^expires|period_end$|period_start$/.test(col)) return 'timestamptz';
  if (/_date$|^date$|^day$/.test(col)) return 'date';
  if (/^(is|has|can)_|^(completed|active|enabled|claimed|ok|read|seen|granted|verified|approved|banned|public|featured)$/.test(col)) return 'boolean';
  if (/amount|price|total|balance|commission|rate|percent|score|confidence|value$/.test(col)) return 'numeric';
  if (/^xp|_xp$|xp_|count|level|streak|days|^day_|_day$|number|quantity|position|sort_order|views|clicks|shares|minutes|duration|age|length|intensity|energy|rank|points/.test(col)) return 'bigint';
  if (/metadata|^data$|_data$|json|settings|preferences|config|payload|details|translations|answers|goals|notifications|tags|symptoms|options|content$/.test(col)) return 'jsonb';
  return 'text';
}
const out = ['-- Ambiente de prueba: tablas y columnas que usa el código y no crean las migraciones.'];
for (const [t, v] of Object.entries(c)) {
  const cols = Object.keys(v.cols || {});
  if (!cols.length || !/^[a-z0-9_]+$/.test(t)) continue;
  if (!cols.includes('id')) cols.unshift('id');
  const defs = cols.map((col) => {
    const ty = pgType(col);
    if (col === 'id') return `"id" uuid DEFAULT gen_random_uuid() PRIMARY KEY`;
    if (col === 'created_at' || col === 'updated_at') return `"${col}" timestamptz DEFAULT now()`;
    return `"${col}" ${ty}`;
  });
  if (MODE !== '--columnas') out.push(`CREATE TABLE IF NOT EXISTS public."${t}" (\n  ${defs.join(',\n  ')}\n);`);
  if (MODE !== '--tablas') for (const col of cols) if (col !== 'id') out.push(`ALTER TABLE public."${t}" ADD COLUMN IF NOT EXISTS "${col}" ${pgType(col)}${col.endsWith('_at') && /^(created|updated)_at$/.test(col) ? ' DEFAULT now()' : ''};`);
}
console.log(out.join('\n'));
console.error(`compat: ${Object.keys(c).length} tablas que usa el código`);
