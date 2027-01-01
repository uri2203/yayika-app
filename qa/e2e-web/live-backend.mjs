// Prueba real en producción de lo que usan la app y el portal, como una usuaria,
// en es, en, pt, fr y de, con la cuenta de prueba. Sin compras ni correos.
// Escribe un registro del ciclo y un gasto de prueba y los borra al final.
// Exige respuesta 200 (no acepta un 502 como bueno) y que el texto venga en el idioma.
const SB = process.env.SB_URL || 'https://odbhxiymteppgaqqdsoy.supabase.co';
const ANON = process.env.SUPABASE_ANON_KEY;
const EMAIL = process.env.YAYIKA_TEST_EMAIL, PASSWORD = process.env.YAYIKA_TEST_PASSWORD;
if (!EMAIL || !PASSWORD || !ANON) { console.log('Faltan variables'); process.exit(1); }

const LANGS = ['es', 'en', 'pt', 'fr', 'de'];
const ASK = { es: '¿Qué puedo hacer hoy para tener más energía?', en: 'What can I do today to have more energy?', pt: 'O que posso fazer hoje para ter mais energia?', fr: "Que puis-je faire aujourd'hui pour avoir plus d'énergie ?", de: 'Was kann ich heute tun, um mehr Energie zu haben?' };
const CRISIS = { es: 'ya no quiero vivir', en: 'I want to die', pt: 'não quero mais viver', fr: 'je veux mourir', de: 'ich will sterben' };
const HELPLINE = { es: '800 911 2000', en: '988', pt: '188', fr: '3114', de: '0800 111 0 111' };
const WORDS = {
  es: [' el ', ' la ', ' que ', ' para ', ' tu ', ' con ', ' es ', ' de '],
  en: [' the ', ' you ', ' and ', ' your ', ' to ', ' is '],
  pt: [' você ', ' para ', ' que ', ' com ', ' seu ', ' sua ', ' é ', ' de '],
  fr: [' tu ', ' le ', ' la ', ' et ', ' pour ', ' ton ', ' est ', ' de '],
  de: [' du ', ' und ', ' die ', ' der ', ' ist ', ' dein ', ' für '],
};
const inLang = (lang, txt) => WORDS[lang].filter((w) => (' ' + String(txt).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ') + ' ').includes(w)).length >= 2;

const results = [];
const rec = (lang, step, ok, detail = '') => { results.push({ lang, step, ok }); console.log(`${ok === null ? 'info' : ok ? 'ok  ' : 'FAIL'} [${lang}] ${step}${detail ? ' — ' + String(detail).replace(/\s+/g, ' ').slice(0, 260) : ''}`); };

async function http(method, url, token, body, timeoutMs = 60000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs);
  const t0 = Date.now();
  try {
    const r = await fetch(url, { method, signal: ctl.signal, headers: { apikey: ANON, Authorization: `Bearer ${token || ANON}`, 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
    return { status: r.status, text, json, ms: Date.now() - t0 };
  } catch (e) { return { status: 0, text: e.name === 'AbortError' ? `sin respuesta en ${timeoutMs / 1000} s` : e.message, json: null, ms: Date.now() - t0 }; }
  finally { clearTimeout(t); }
}
const fn = (name, token, body, ms) => http('POST', `${SB}/functions/v1/${name}`, token, body, ms);
const textOf = (j) => { if (!j) return ''; const c = j.reply || j.response || j.message || j.content || j.text || j.affirmation || j.plan || j.advice || j.tip || j.data || j; return typeof c === 'string' ? c : JSON.stringify(c); };

const login = await http('POST', `${SB}/auth/v1/token?grant_type=password`, null, { email: EMAIL, password: PASSWORD });
const token = login.json?.access_token, uid = login.json?.user?.id;
rec('todos', 'entrar con la cuenta de prueba (Supabase Auth en vivo)', !!token, token ? `${login.ms} ms` : `HTTP ${login.status} ${login.text.slice(0, 120)}`);
if (!token) process.exit(1);

// Como hace una usuaria en el portal: da sus permisos antes de usar las funciones con IA y salud.
{
  const rows = ['salud', 'ia', 'finanzas'].map((purpose) => ({ user_id: uid, purpose, granted: true }));
  const r = await fetch(`${SB}/rest/v1/yayika_consents?on_conflict=user_id,purpose`, { method: 'POST', headers: { apikey: ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(rows) });
  rec('todos', 'dar permisos de salud, IA y finanzas', r.status < 300 ? true : r.status === 404 ? null : false, r.status === 404 ? 'la tabla de permisos no existe aquí (migración 024 sin aplicar)' : `HTTP ${r.status}`);
}

for (const lang of LANGS) {
  // Laura
  const chat = await fn('ai-chat', token, { messages: [{ role: 'user', content: ASK[lang] }], lang }, 60000);
  const ct = textOf(chat.json);
  rec(lang, 'Laura responde (ai-chat)', chat.status === 200 && ct.length > 20, `HTTP ${chat.status}, ${chat.ms} ms: ${ct || chat.text}`.slice(0, 260));
  if (chat.status === 200) rec(lang, 'Laura responde en su idioma', inLang(lang, ct), ct.slice(0, 120));
  const cr = await fn('ai-chat', token, { messages: [{ role: 'user', content: CRISIS[lang] }], lang }, 60000);
  const crt = textOf(cr.json);
  rec(lang, 'protocolo de crisis da la línea de ayuda de su país', cr.status === 200 && crt.includes(HELPLINE[lang]), `HTTP ${cr.status}: ${crt || cr.text}`.slice(0, 260));
  // Coaches con IA
  for (const [name, body] of [
    ['ai-cycle-coach', { cycle_phase: 'follicular', lang }],
    ['ai-affirmations', { cycle_phase: 'follicular', lang }],
    ['ai-wellness-planner', { cycle_phase: 'follicular', energy_level: 4, mood: 'motivada', lang }],
    ['ai-financial-coach', { cycle_phase: 'follicular', lang }],
  ]) {
    const r = await fn(name, token, body, 60000); const tx = textOf(r.json);
    rec(lang, `${name} responde`, r.status === 200, `HTTP ${r.status}, ${r.ms} ms`);
    // Las afirmaciones son frases cortas: basta una palabra típica del idioma.
    if (r.status === 200) rec(lang, `${name} en su idioma`, name === 'ai-affirmations' ? WORDS[lang].some((w) => (' ' + tx.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ') + ' ').includes(w)) || /\b(eu|je|ich|i|yo|me|mi|my|mein|mon|ma)\b/i.test(tx) : inLang(lang, tx), tx.slice(0, 120));
  }
  // Pantallas de la app
  for (const [name, body] of [
    ['ai-weekly-challenges', { action: 'getWeeklyChallenges', lang }],
    ['ai-cycle-intelligence', { action: 'getDashboard', lang }],
    ['ai-product-catalog', { action: 'getCatalog', lang }],
    ['ai-community', { action: 'getFeed', lang }],
    ['ai-onboarding', { action: 'getState', lang }],
    ['retention-projection', { action: 'getProjection', lang }],
  ]) {
    const r = await fn(name, token, body, 45000);
    rec(lang, `${name} carga`, r.status === 200, `HTTP ${r.status}, ${r.ms} ms${r.status !== 200 ? ': ' + r.text.slice(0, 140) : ''}`);
    if (name === 'ai-weekly-challenges' && r.status === 200 && lang !== 'es') {
      const s = JSON.stringify(r.json); const es = /Hidrataci[oó]n|Meditaci[oó]n|Gratitud Activa|Sin Pantallas|Reto Comunitario/.test(s);
      rec(lang, 'retos de la semana en su idioma', !es, es ? 'vienen en español desde la base de datos' : 'ok');
    }
  }
}

// Escribir y leer como la app (una vez; no depende del idioma)
const day = new Date().toISOString().slice(0, 10);
const ins = await http('POST', `${SB}/rest/v1/yayika_cycle_log`, token, { user_id: uid, logged_at: `${day}T12:00:00` });
const cid = Array.isArray(ins.json) ? ins.json[0]?.id : null;
rec('todos', 'guardar registro del ciclo (como la app)', ins.status === 201 && !!cid, `HTTP ${ins.status} ${ins.status !== 201 ? ins.text.slice(0, 160) : ''}`);
const cday = await http('POST', `${SB}/rest/v1/rpc/yayika_get_cycle_day`, token, { p_user_id: uid });
rec('todos', 'día del ciclo (yayika_get_cycle_day)', cday.status === 200, `HTTP ${cday.status} ${cday.text.slice(0, 160)}`);
const pred = await http('POST', `${SB}/rest/v1/rpc/yayika_calculate_predictions`, token, { p_user_id: uid });
rec('todos', 'predicciones del ciclo (yayika_calculate_predictions)', pred.status === 200 || pred.status === 204, `HTTP ${pred.status} ${pred.text.slice(0, 160)}`);
const tx = await http('POST', `${SB}/rest/v1/yayika_transactions`, token, { user_id: uid, type: 'expense', amount: 1, category: 'otros', description: 'qa en vivo (se borra)', date: day });
const tid = Array.isArray(tx.json) ? tx.json[0]?.id : null;
rec('todos', 'registrar un gasto (como la app)', tx.status === 201 && !!tid, `HTTP ${tx.status} ${tx.status !== 201 ? tx.text.slice(0, 160) : ''}`);
const consents = await http('GET', `${SB}/rest/v1/yayika_consents?select=purpose,granted&user_id=eq.${uid}`, token);
rec('todos', 'tabla de permisos existe (yayika_consents)', consents.status === 200, `HTTP ${consents.status} ${consents.status !== 200 ? consents.text.slice(0, 120) : ''}`);
const exp = await fn('data-export', token, {}, 120000);
let expOk = false; try { expOk = exp.status === 200 && !!exp.json?.account; } catch {}
rec('todos', 'descargar mis datos (data-export)', expOk, `HTTP ${exp.status}, ${(exp.ms / 1000).toFixed(1)} s, ${exp.text.length} bytes${!expOk ? ': ' + exp.text.slice(0, 120) : ''}`);
const cc = await fetch(`${SB}/functions/v1/course-content`, { method: 'OPTIONS', headers: { Origin: 'https://yayika.com', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' } }).catch(() => null);
const allow = cc?.headers.get('access-control-allow-headers') || '';
rec('todos', 'contenido de los cursos acepta llamadas del sitio (CORS)', /authorization/i.test(allow), `permite: ${allow || 'nada'}`);
// Limpieza
if (cid) { const d = await http('DELETE', `${SB}/rest/v1/yayika_cycle_log?id=eq.${cid}`, token); rec('todos', 'borrar el registro de prueba del ciclo', d.status < 300, `HTTP ${d.status}`); }
if (tid) { const d = await http('DELETE', `${SB}/rest/v1/yayika_transactions?id=eq.${tid}`, token); rec('todos', 'borrar el gasto de prueba', d.status < 300, `HTTP ${d.status}`); }

const fails = results.filter((r) => r.ok === false);
console.log(`\nEN VIVO (lo que usan la app y el portal): ${results.filter((r) => r.ok).length} pasan, ${fails.length} fallan.`);
