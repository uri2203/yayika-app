// Ambiente de prueba propio: crea una usuaria de prueba por idioma en el Supabase
// local (no toca producción) con su perfil, y deja sus credenciales en un archivo
// de variables para los pasos siguientes. Las contraseñas se generan al azar en
// cada corrida y solo existen dentro de este ambiente desechable.
import fs from 'fs';
import crypto from 'crypto';

const URL = process.env.SB_URL, SERVICE = process.env.SB_SERVICE_KEY;
const OUT = process.env.GITHUB_ENV;
const LANGS = { es: 'MX', en: 'US', pt: 'BR', fr: 'FR', de: 'DE' };
const CUR = { es: 'MXN', en: 'USD', pt: 'BRL', fr: 'EUR', de: 'EUR' };
const H = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' };

for (const [lang, cc] of Object.entries(LANGS)) {
  const email = `qa-${lang}@prueba.yayika.test`;
  const password = crypto.randomBytes(18).toString('base64url');
  if (OUT) console.log(`::add-mask::${password}`);
  const r = await fetch(`${URL}/auth/v1/admin/users`, { method: 'POST', headers: H, body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { full_name: `Prueba ${lang.toUpperCase()}`, lang, legal_accepted_at: new Date().toISOString() } }) });
  const u = await r.json();
  if (!u.id) { console.log(`FAIL crear usuaria ${lang}: HTTP ${r.status} ${JSON.stringify(u).slice(0, 200)}`); continue; }
  // Perfil (si el disparador de registro no lo creó)
  const p = await fetch(`${URL}/rest/v1/yayika_profiles?on_conflict=id`, { method: 'POST', headers: { ...H, Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ id: u.id, user_id: u.id, full_name: `Prueba ${lang.toUpperCase()}`, country_code: cc, currency_code: CUR[lang] }) });
  console.log(`ok   usuaria ${lang} creada (${email}); perfil HTTP ${p.status}${p.status >= 300 ? ' ' + (await p.text()).slice(0, 160) : ''}`);
  if (OUT) {
    fs.appendFileSync(OUT, `YAYIKA_TEST_EMAIL_${lang.toUpperCase()}=${email}\nYAYIKA_TEST_PASSWORD_${lang.toUpperCase()}=${password}\n`);
    if (lang === 'es') fs.appendFileSync(OUT, `YAYIKA_TEST_EMAIL=${email}\nYAYIKA_TEST_PASSWORD=${password}\n`);
  }
}
