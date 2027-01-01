// Ambiente de prueba propio, segunda parte: lo que no se puede hacer con la
// cuenta de producción. Registro desde el portal en cada idioma, desistimiento
// enviado de verdad, páginas de logros, rankings, afiliadas y billetera con
// sesión, y borrar la cuenta. Todo contra el Supabase local desechable.
import { chromium } from 'playwright';
import crypto from 'crypto';

const SITE = process.env.SITE || 'http://127.0.0.1:8080';
const SB = process.env.SB_URL, SERVICE = process.env.SB_SERVICE_KEY;
const LANGS = ['es', 'en', 'pt', 'fr', 'de'];
const LOCALE = { es: 'es-MX', en: 'en-US', pt: 'pt-BR', fr: 'fr-FR', de: 'de-DE' };
const COUNTRY = { es: 'MX', en: 'US', pt: 'BR', fr: 'FR', de: 'DE' };
const DESISTIR = { es: 'desistir.html', en: 'desistir-en.html', pt: 'desistir-pt.html', fr: 'desistir-fr.html', de: 'desistir-de.html' };
const ES_MARKERS = /\b(Guardar|Cargando|Racha|Gastos|Ingresos|Comisiones|Retiros|Saldo|Logros|Insignias|Iniciar sesión|Cerrar sesión|Volver|Aún no|Tus |Mis |Ganancias|Solicitar|Cuenta creada)\b/;
const results = [];
const rec = (lang, step, ok, detail = '') => { results.push({ lang, step, ok }); console.log(`${ok === null ? 'info' : ok ? 'ok  ' : 'FAIL'} [${lang}] ${step}${detail ? ' — ' + String(detail).replace(/\s+/g, ' ').slice(0, 260) : ''}`); };
const admin = (path, opts = {}) => fetch(`${SB}${path}`, { ...opts, headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json', ...(opts.headers || {}) } });

const browser = await chromium.launch();
for (const lang of LANGS) {
  const ctx = await browser.newContext({ locale: LOCALE[lang], acceptDownloads: true });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(`JS: ${e.message}`.slice(0, 160)));
  page.on('response', (r) => { if (r.status() >= 500) errs.push(`HTTP ${r.status()} ${new URL(r.url()).pathname}`); });
  page.on('dialog', (d) => d.accept());
  const email = `alta-${lang}-${Date.now()}@prueba.yayika.test`;
  const pass = 'Qa!' + crypto.randomBytes(12).toString('base64url') + '9a';

  // 1) Registro desde el portal
  try {
    await page.goto(`${SITE}/Portales/index.html?lang=${lang}&country=${COUNTRY[lang]}`, { waitUntil: 'networkidle' });
    await page.locator('#yayika-cookie-reject').click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(600);
    const link = page.locator('#loginRegisterLink a:visible, #loginRegisterLink [onclick]:visible').first();
    if (await link.count()) await link.click(); else await page.evaluate(() => toggleToRegister());
    if (!(await page.locator('#nameInput').isVisible())) await page.evaluate(() => toggleToRegister());
    await page.waitForTimeout(400);
    await page.fill('#nameInput', `Alta ${lang.toUpperCase()}`);
    await page.fill('#emailInput', email);
    await page.fill('#passInput', pass);
    await page.fill('#confirmPassInput', pass);
    await page.fill('#dobInput', '1990-05-05');
    await page.check('#acceptTerms'); await page.check('#acceptPrivacy'); await page.check('#acceptHealth');
    await page.locator('.btn-login:visible').first().click();
    await page.waitForTimeout(4000);
    const msg = (await page.locator('#loginError').innerText().catch(() => '')) || '';
    const dash = await page.locator('#dashboardScreen').isVisible().catch(() => false);
    const u = await (await admin(`/auth/v1/admin/users?page=1&per_page=200`)).json();
    const created = (u.users || []).find((x) => x.email === email);
    rec(lang, 'registrarse desde el portal', !!created, created ? (dash ? 'entró directo al panel' : `mensaje: ${msg}`) : `no se creó la cuenta; mensaje: ${msg}`);
    if (created) {
      const md = created.user_metadata || {};
      rec(lang, 'registro guarda lo que aceptó (términos, privacidad, idioma, salud)', !!md.legal_accepted_at && md.legal_lang === lang && md.health_data_consent === true, JSON.stringify({ legal_lang: md.legal_lang, terms: md.terms_version, salud: md.health_data_consent }));
      if (!dash && msg) rec(lang, 'mensaje del registro en su idioma', lang === 'es' || !ES_MARKERS.test(msg), msg);
    }
    if (!dash) {
      await page.goto(`${SITE}/Portales/index.html?lang=${lang}&country=${COUNTRY[lang]}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(1500);
      if (!(await page.locator('#dashboardScreen').isVisible().catch(() => false))) {
        // Pantalla de entrar: si quedó en modo registro, se regresa a entrar.
        if (await page.locator('#nameInput').isVisible().catch(() => false)) await page.evaluate(() => toggleToLogin());
        await page.locator('#emailInput').waitFor({ state: 'visible', timeout: 10000 });
        await page.fill('#emailInput', email); await page.fill('#passInput', pass);
        await page.locator('.btn-login:visible').first().click();
        await page.locator('#dashboardScreen').waitFor({ state: 'visible', timeout: 20000 });
      }
    }
    rec(lang, 'la usuaria nueva entra al portal', true);
  } catch (e) { rec(lang, 'registro y entrada de usuaria nueva', false, String(e.message).split('\n')[0]); }

  // 2) Páginas con sesión
  for (const p of ['Logros/index.html', 'rankings.html', 'afiliadas.html', 'billetera.html']) {
    try {
      const before = errs.length;
      await page.goto(`${SITE}/${p}?lang=${lang}`, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForTimeout(2500);
      const txt = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
      const es = lang === 'es' ? null : txt.match(ES_MARKERS);
      const newErrs = errs.slice(before);
      rec(lang, `${p} carga sin errores`, newErrs.length === 0, newErrs.join(' | '));
      if (lang !== 'es') rec(lang, `${p} sin textos en español`, !es, es ? `"${es[0]}" en: …${txt.slice(Math.max(0, txt.indexOf(es[0]) - 40), txt.indexOf(es[0]) + 60)}…` : 'ok');
    } catch (e) { rec(lang, `${p} carga`, false, String(e.message).split('\n')[0]); }
  }

  // 3) Desistimiento enviado de verdad
  try {
    await page.goto(`${SITE}/${DESISTIR[lang]}`, { waitUntil: 'networkidle' });
    await page.fill('#wdName', `Alta ${lang.toUpperCase()}`);
    await page.fill('#wdEmail', email);
    const prod = page.locator('#wdProduct');
    if (await prod.evaluate((el) => el.tagName === 'SELECT')) await prod.selectOption({ index: 1 }); else await prod.fill('Membresía Semilla');
    await page.locator('#wdForm [type=submit], #wdForm button').first().click();
    await page.locator('#wdConfirm').click({ timeout: 5000 });
    await page.locator('#wdMsg').filter({ hasText: /DES-\d{8}-|hola@yayika|@/ }).waitFor({ timeout: 30000 });
    const m = await page.locator('#wdMsg').innerText();
    const ref = (m.match(/DES-\d{8}-[A-Z0-9]+/) || [])[0];
    const rows = ref ? await (await admin(`/rest/v1/yayika_withdrawals?ref=eq.${ref}&select=ref,lang,status,user_id`)).json() : [];
    rec(lang, 'desistimiento enviado: folio en pantalla', !!ref, m.slice(0, 200));
    rec(lang, 'desistimiento guardado en la base y ligado a su cuenta', Array.isArray(rows) && rows.length === 1 && !!rows[0].user_id, JSON.stringify(rows).slice(0, 160));
    rec(lang, 'el aviso no promete un acuse por correo que no se mandó', null, m.slice(0, 200));
  } catch (e) { rec(lang, 'desistimiento enviado', false, String(e.message).split('\n')[0]); }

  // 4) Borrar la cuenta (derecho de cancelación), una vez
  if (lang === 'es') {
    try {
      await page.goto(`${SITE}/Portales/index.html?lang=${lang}`, { waitUntil: 'networkidle' });
      await page.locator('#dashboardScreen').waitFor({ state: 'visible', timeout: 20000 });
      await page.waitForTimeout(1500);
      // Si aparece la ventana de permisos, la usuaria la contesta (acepta lo que esté marcado).
      const modal = page.locator('#yk-consent-modal');
      if (await modal.isVisible().catch(() => false)) { await modal.locator('button').last().click().catch(() => {}); await page.waitForTimeout(800); }
      await page.evaluate(() => document.getElementById('yk-consent-modal')?.remove());
      // La ventana del check-in del día sale sola a una usuaria nueva: la cierra como lo haría ella.
      await page.evaluate(() => { if (typeof closeCheckin === 'function') closeCheckin(); });
      await page.waitForTimeout(500);
      await page.locator('button[onclick^="deleteMyAccount"]').scrollIntoViewIfNeeded();
      await page.locator('button[onclick^="deleteMyAccount"]').click();
      await page.waitForTimeout(6000);
      const u = await (await admin(`/auth/v1/admin/users?page=1&per_page=200`)).json();
      const still = (u.users || []).some((x) => x.email === email);
      rec(lang, 'borrar mi cuenta la elimina de verdad', !still, still ? 'la cuenta sigue existiendo' : 'cuenta borrada');
    } catch (e) { rec(lang, 'borrar mi cuenta', false, String(e.message).split('\n').filter((l) => /intercepts|not visible|not stable|Timeout|waiting for/.test(l)).slice(0, 4).join(' / ')); }
  }
  await ctx.close();
}
await browser.close();
const f = results.filter((r) => r.ok === false).length;
console.log(`\nAMBIENTE PROPIO, SEGUNDA PARTE: ${results.filter((r) => r.ok).length} pasan, ${f} fallan.`);
