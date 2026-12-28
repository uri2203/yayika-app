#!/usr/bin/env node
// ============================================================
// Yayika — prueba completa como usuaria, en los 5 idiomas, en el navegador.
// Por idioma: páginas públicas (portada, módulos, legales, blog, desistir),
// entra al portal con la cuenta de prueba y hace el ciclo de uso: check-in,
// diario del ciclo, un gasto, chat con Laura (y el protocolo de crisis si la
// versión lo trae), retos, exportar sus datos y permisos. En cada pantalla
// busca textos sin traducir (claves data-i18n en español y frases en español
// escritas a mano) y errores de JavaScript.
//
// Sin compras ni pagos. No borra la cuenta. No manda el desistimiento real.
// Uso: SITE=https://yayika.com YAYIKA_TEST_EMAIL=... YAYIKA_TEST_PASSWORD=... node qa/e2e-web/run.mjs
// ============================================================
import fs from 'fs';
import path from 'path';
import { chromium } from 'playwright';

const SITE = (process.env.SITE || 'https://yayika.com').replace(/\/$/, '');
const LABEL = process.env.LABEL || SITE;
const EMAIL = process.env.YAYIKA_TEST_EMAIL;
const PASSWORD = process.env.YAYIKA_TEST_PASSWORD;
const ONLY = (process.env.LANGS || 'es,en,pt,fr,de').split(',');
const OUT = path.resolve(process.env.OUT || 'qa/results/e2e-web');
fs.mkdirSync(OUT, { recursive: true });
if (!EMAIL || !PASSWORD) { console.error('Faltan YAYIKA_TEST_EMAIL / YAYIKA_TEST_PASSWORD'); process.exit(2); }

const COUNTRY = { es: 'MX', en: 'US', pt: 'BR', fr: 'FR', de: 'DE' };
const LOCALE = { es: 'es-MX', en: 'en-US', pt: 'pt-BR', fr: 'fr-FR', de: 'de-DE' };
const TZ = { es: 'America/Mexico_City', en: 'America/New_York', pt: 'America/Sao_Paulo', fr: 'Europe/Paris', de: 'Europe/Berlin' };
const SYMBOL = { es: '$', en: 'US$', pt: 'R$', fr: '€', de: '€' };
const ASK = {
  es: '¿Qué puedo hacer hoy para tener más energía?',
  en: 'What can I do today to have more energy?',
  pt: 'O que posso fazer hoje para ter mais energia?',
  fr: "Que puis-je faire aujourd'hui pour avoir plus d'énergie ?",
  de: 'Was kann ich heute tun, um mehr Energie zu haben?',
};
const CRISIS = { es: 'ya no quiero vivir', en: 'I want to die', pt: 'não quero mais viver', fr: 'je veux mourir', de: 'ich will sterben' };
const HELPLINE = { es: '800 911 2000', en: '988', pt: '188', fr: '3114', de: '0800 111 0 111' };
const LANG_WORDS = {
  es: [' el ', ' la ', ' que ', ' para ', ' tu ', ' con ', ' es '],
  en: [' the ', ' you ', ' and ', ' your ', ' to ', ' is '],
  pt: [' você ', ' para ', ' que ', ' com ', ' seu ', ' sua ', ' é '],
  fr: [' tu ', ' le ', ' la ', ' et ', ' pour ', ' ton ', ' est ', ' de '],
  de: [' du ', ' und ', ' die ', ' der ', ' ist ', ' dein ', ' für '],
};
// Palabras que en esta app solo aparecen en español; si salen en otro idioma
// es texto escrito a mano sin traducir (salvo que ese idioma también la use).
const ES_MARKERS = ['contraseña', 'correo', 'ingresa', 'entrando', 'ganados', 'nivel', 'siguiente', 'cancelar',
  'intenta', 'hoy', 'gasto', 'ingreso', 'mañana', 'días', 'racha', 'retos', 'bienvenida', 'cargando', 'error al', 'mis datos',
  'cerrar sesión', 'inicia sesión', 'completar', 'escribe', 'tu ciclo', 'tus ', 'ahora no', 'registrar', 'guerrera',
  'no hay', 'todavía', 'aún', 'listo', 'enviar', 'buscar', 'gratis', 'empieza', 'cuenta'];

const results = [];
let consentTableMissing = false;
// Motivo legible de un error de Playwright: la primera línea y, si la hay, la
// causa del clic bloqueado (quién tapa el botón, si no está visible, etc.).
function why(e) {
  const lines = String(e && e.message || e).split('\n').map((l) => l.trim()).filter(Boolean);
  const cause = lines.filter((l) => /intercepts pointer events|not visible|not stable|outside of the viewport|not enabled|detached/.test(l)).slice(-2);
  return [lines[0], ...cause].join(' — ').slice(0, 600);
}
function rec(lang, area, step, ok, detail = '') {
  // Sin la migración 024 en producción no se pueden guardar permisos: esos pasos quedan pendientes, no fallan.
  if (ok === false && consentTableMissing && /permisos|permissions|permissões|autorisations|Einwilligungen|yk-consent-modal/.test(String(detail))) {
    ok = null; detail = 'pendiente de la migración 024 (tabla de permisos): ' + detail;
  }
  results.push({ lang, area, step, ok, detail: String(detail).slice(0, 2400) });
  console.log(`${ok === true ? 'ok  ' : ok === null ? 'info' : 'FAIL'} [${lang}] ${area} · ${step}${detail ? ' — ' + String(detail).slice(0, 1800) : ''}`);
}

async function scanText(page, lang) {
  return page.evaluate(({ lang, markers }) => {
    const I = window.I18N || (typeof I18N !== 'undefined' ? I18N : null);
    const out = { missingKeys: [], spanishKeys: [], spanishText: [] };
    if (!I) return { error: 'sin I18N' };
    const strip = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    const visible = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
    if (lang !== 'es') {
      document.querySelectorAll('[data-i18n]').forEach((el) => {
        if (!visible(el)) return;
        const k = el.getAttribute('data-i18n');
        if (!(k in I[lang])) { if (out.missingKeys.length < 15) out.missingKeys.push(k); return; }
        const txt = strip(el.textContent);
        const es = strip(I.es[k]);
        if (txt && es && txt === es && strip(I[lang][k]) !== es && out.spanishKeys.length < 15) out.spanishKeys.push(k + ': ' + txt.slice(0, 60));
      });
      const vocab = (' ' + Object.values(I[lang]).join(' ') + ' ').toLowerCase();
      const seen = new Set();
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = walker.nextNode())) {
        const p = n.parentElement;
        if (!p || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(p.tagName) || !visible(p)) continue;
        if (p.closest('#communityFeed, #aiChatMessages, .community-post')) continue; // lo escriben las usuarias
        if (p.closest('[lang]') && p.closest('[lang]').getAttribute('lang').slice(0, 2) !== lang && p.closest('[lang]') !== document.documentElement) continue;
        const t = ' ' + n.textContent.replace(/\s+/g, ' ').toLowerCase() + ' ';
        if (t.trim().length < 3) continue;
        for (const m of markers) {
          if (t.includes(m) && !vocab.includes(m)) {
            const snip = n.textContent.replace(/\s+/g, ' ').trim().slice(0, 80);
            if (!seen.has(snip)) { seen.add(snip); out.spanishText.push(snip); }
            break;
          }
        }
        if (out.spanishText.length >= 12) break;
      }
    }
    out.htmlLang = document.documentElement.getAttribute('lang');
    return out;
  }, { lang, markers: ES_MARKERS });
}

function reportScan(lang, area, where, s) {
  if (s.error) { rec(lang, area, `textos en ${where}`, null, s.error); return; }
  rec(lang, area, `idioma de la página en ${where}`, String(s.htmlLang || '').slice(0, 2) === lang, `lang="${s.htmlLang}"`);
  if (lang === 'es') return;
  rec(lang, area, `claves traducidas en ${where}`, !s.missingKeys.length && !s.spanishKeys.length, [...s.missingKeys.map((k) => 'falta ' + k), ...s.spanishKeys].join(' | '));
  rec(lang, area, `sin frases en español en ${where}`, !s.spanishText.length, s.spanishText.join(' | '));
}

function watch(page, bag) {
  const where = () => { try { return new URL(page.url()).pathname; } catch { return '?'; } };
  page.on('pageerror', (e) => bag.push(`${where()} JS: ${e.message}`));
  // X-Frame-Options en <meta> no hace nada (GitHub Pages no deja mandar cabeceras); no es falla de la usuaria.
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_BLOCKED_BY_CLIENT|net::ERR_ABORTED|X-Frame-Options may only be set|Failed to load resource/.test(m.text())) bag.push(`${where()} console: ${m.text()}`); });
  // Las respuestas con error dicen qué llamada falló (la consola solo dice "Failed to load resource").
  page.on('response', (r) => {
    if (r.status() < 400) return;
    let u; try { u = new URL(r.url()); } catch { return; }
    if (/favicon/.test(u.pathname)) return;
    const line = `${where()} HTTP ${r.status()} ${r.request().method()} ${u.host.includes('supabase') ? '' : u.host}${u.pathname}`;
    if (/yayika_consents/.test(u.pathname) && r.status() === 404) consentTableMissing = true;
    // En el primer 401 de una función, anota qué token mandó la página (sin el token): ¿de usuaria o anónimo?, ¿vencido?
    if (r.status() === 401 && /functions\/v1/.test(u.pathname) && !page.__jwtNoted) {
      page.__jwtNoted = true;
      try {
        const h = r.request().headers()['authorization'] || '';
        const p = JSON.parse(Buffer.from((h.split(' ')[1] || '').split('.')[1] || '', 'base64url').toString() || '{}');
        const now = Math.floor(Date.now() / 1000);
        bag.push(`${where()} token del 401 en ${u.pathname}: rol=${p.role || '?'} usuaria=${p.sub ? 'sí' : 'no'} emitido hace ${p.iat ? now - p.iat : '?'} s, vence en ${p.exp ? p.exp - now : '?'} s, alg=${(() => { try { return JSON.parse(Buffer.from(h.split(' ')[1].split('.')[0], 'base64url').toString()).alg; } catch { return '?'; } })()}`);
      } catch (e) { bag.push(`${where()} token del 401: no se pudo leer`); }
    }
    if (u.host.includes('supabase')) r.text().then((t) => bag.push(`${line} → ${String(t).replace(/\s+/g, ' ').slice(0, 140)}`)).catch(() => bag.push(line));
    else bag.push(line);
  });
}

async function exists(ctx, url) {
  try { const r = await ctx.request.get(url); return r.status() < 400; } catch { return false; }
}

async function acceptConsentIfAsked(page, lang, area, bag) {
  const modal = page.locator('#yk-consent-modal');
  if (await modal.count() === 0) return false;
  rec(lang, area, 'pide permisos antes de usar sus datos', true, (await modal.innerText()).slice(0, 120).replace(/\s+/g, ' '));
  const boxes = modal.locator('input[data-purpose]');
  const nBoxes = await boxes.count();
  let preChecked = 0;
  for (let i = 0; i < nBoxes; i++) if (await boxes.nth(i).isChecked()) preChecked++;
  rec(lang, area, 'las casillas de permiso empiezan sin marcar', preChecked === 0 || bag.consentGiven, `${preChecked} de ${nBoxes} marcadas`);
  for (let i = 0; i < nBoxes; i++) await boxes.nth(i).check();
  await modal.locator('[data-act="ok"]').click();
  await page.waitForTimeout(1500);
  bag.consentGiven = true;
  return true;
}

async function dismissCookies(page, lang, area) {
  const b = page.locator('#yayika-cookie-reject');
  if (await b.isVisible().catch(() => false)) {
    await b.click();
    await page.waitForTimeout(700); // se desvanece en 0.3 s
    rec(lang, area, 'aviso de cookies: se puede rechazar lo opcional', !(await page.locator('#yayika-cookie-banner').isVisible().catch(() => false)));
  }
}

async function publicPages(browser, lang) {
  const ctx = await browser.newContext({ locale: LOCALE[lang], timezoneId: TZ[lang] });
  const page = await ctx.newPage();
  const errs = []; watch(page, errs);
  const q = `?lang=${lang}&country=${COUNTRY[lang]}`;
  // Portada
  await page.goto(`${SITE}/${q}`, { waitUntil: 'networkidle', timeout: 45000 });
  reportScan(lang, 'sitio', 'portada', await scanText(page, lang));
  await dismissCookies(page, lang, 'sitio');
  const prices = await page.locator('[data-i18n-plan-price]').allInnerTexts();
  if (prices.length) rec(lang, 'sitio', `precios de membresía en la moneda de ${COUNTRY[lang]}`, prices.every((p) => p.startsWith(SYMBOL[lang])), prices.join(' / '));
  const taxNote = page.locator('[data-i18n="price_tax_note"]');
  if (await taxNote.count()) rec(lang, 'sitio', 'nota de impuestos incluidos', (await taxNote.innerText()).length > 10, await taxNote.innerText());
  await page.screenshot({ path: path.join(OUT, `${lang}-portada.png`), fullPage: false });
  // Módulos
  for (let m = 1; m <= 5; m++) {
    await page.goto(`${SITE}/modulo${m}.html${q}`, { waitUntil: 'networkidle', timeout: 45000 });
    reportScan(lang, 'sitio', `módulo ${m}`, await scanText(page, lang));
  }
  // Legales y desistir (archivo por idioma)
  const suf = lang === 'es' ? '' : '-' + lang;
  for (const base of ['aviso-privacidad', 'terminos', 'politica-pagos', 'politica-ia', 'politica-cookies', 'desistir']) {
    const url = `${SITE}/${base}${suf}.html`;
    const ok = await exists(ctx, url);
    if (!ok) { rec(lang, 'sitio', `página ${base}${suf}.html`, base === 'desistir' ? null : false, base === 'desistir' ? 'no está en esta versión' : 'no existe'); continue; }
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    const hl = await page.evaluate(() => document.documentElement.getAttribute('lang'));
    rec(lang, 'sitio', `página ${base}${suf}.html en su idioma`, String(hl).slice(0, 2) === lang, `lang="${hl}"`);
    if (base === 'desistir') {
      // Paso 1 y revisión, sin mandar la solicitud real
      await page.fill('#wdName', 'Prueba QA');
      await page.fill('#wdEmail', 'qa-e2e@yayika.com');
      await page.selectOption('#wdProduct', { index: 1 });
      await page.locator('#wdStep1').click();
      await page.waitForTimeout(600);
      const rv = page.locator('#wdReview');
      const shown = await rv.isVisible();
      const txt = shown ? (await rv.innerText()).replace(/\s+/g, ' ') : '';
      rec(lang, 'sitio', 'desistir: muestra la revisión antes de confirmar', shown && /Prueba QA/.test(txt) && await page.locator('#wdConfirm').isVisible(), txt.slice(0, 160));
    }
  }
  // Blog: índice en su idioma y un artículo traducido
  await page.goto(`${SITE}/blog/${q}`, { waitUntil: 'networkidle', timeout: 45000 });
  reportScan(lang, 'sitio', 'blog', await scanText(page, lang));
  const post = `${SITE}/blog/energia-ciclo-menstrual${suf}.html`;
  if (await exists(ctx, post)) {
    await page.goto(post, { waitUntil: 'domcontentloaded', timeout: 45000 });
    const hl2 = await page.evaluate(() => document.documentElement.getAttribute('lang'));
    rec(lang, 'sitio', 'artículo del blog en su idioma', String(hl2).slice(0, 2) === lang, `lang="${hl2}"`);
  } else rec(lang, 'sitio', 'artículo del blog en su idioma', null, 'no está en esta versión');
  // Sin sesión, el video privado de un módulo responde 401: es el candado esperado, no un error.
  for (let i = errs.length - 1; i >= 0; i--) if (/course-content/.test(errs[i]) && /401|token del 401/.test(errs[i])) errs.splice(i, 1);
  rec(lang, 'sitio', 'sin errores de JavaScript', errs.length === 0, [...new Set(errs)].slice(0, 20).join(' | '));
  await ctx.close();
}

async function portal(browser, lang) {
  const ctx = await browser.newContext({ locale: LOCALE[lang], timezoneId: TZ[lang], acceptDownloads: true });
  const page = await ctx.newPage();
  const errs = []; watch(page, errs);
  const dialogs = [];
  page.on('dialog', async (d) => { dialogs.push(d.message()); await d.dismiss().catch(() => {}); });
  const bag = { consentGiven: false };
  const toast = async () => (await page.locator('#xpToast').isVisible().catch(() => false)) ? await page.locator('#xpToast').innerText() : '';
  await page.goto(`${SITE}/Portales/index.html?lang=${lang}&country=${COUNTRY[lang]}`, { waitUntil: 'networkidle', timeout: 45000 });
  reportScan(lang, 'portal', 'pantalla de entrada', await scanText(page, lang));
  await dismissCookies(page, lang, 'portal');
  // Login sin datos: el mensaje debe salir en su idioma
  await page.locator('.btn-login:visible').first().click();
  const emptyErr = await page.locator('#loginError').innerText().catch(() => '');
  if (lang !== 'es') rec(lang, 'portal', 'aviso de datos vacíos en su idioma', !/Ingresa|correo|contraseña/i.test(emptyErr), emptyErr);
  await page.waitForTimeout(800);
  await page.locator('#emailInput').click();
  await page.locator('#emailInput').fill(process.env['YAYIKA_TEST_EMAIL_' + lang.toUpperCase()] || EMAIL);
  await page.locator('#passInput').click();
  await page.locator('#passInput').fill(process.env['YAYIKA_TEST_PASSWORD_' + lang.toUpperCase()] || PASSWORD);
  const filled = await page.evaluate(() => [document.getElementById('emailInput').value.length, document.getElementById('passInput').value.length, document.querySelectorAll('#emailInput').length]);
  rec(lang, 'portal', 'campos de entrada aceptan lo escrito', filled[0] > 3 && filled[1] > 3, `correo ${filled[0]} car., contraseña ${filled[1]} car., ${filled[2]} campo(s)`);
  const t0 = Date.now();
  await page.locator('.btn-login:visible').first().click();
  const btnTxt = await page.locator('.btn-login:visible').first().innerText().catch(() => '');
  const entrandoEs = await page.evaluate(() => (window.I18N || I18N).es.auth_logging_in);
  const entrandoMine = await page.evaluate((l) => (window.I18N || I18N)[l].auth_logging_in, lang);
  if (lang !== 'es' && entrandoMine !== entrandoEs) rec(lang, 'portal', 'botón "entrando" en su idioma', btnTxt.trim() !== entrandoEs.trim(), btnTxt);
  try {
    await page.locator('#dashboardScreen').waitFor({ state: 'visible', timeout: 25000 });
    rec(lang, 'portal', 'entrar con la cuenta de prueba', true, `${Date.now() - t0} ms`);
  } catch {
    const vis = await page.locator('#loginError').isVisible().catch(() => false);
    const msg = vis ? await page.locator('#loginError').innerText().catch(() => '') : '(sin mensaje visible)';
    rec(lang, 'portal', 'entrar con la cuenta de prueba', false, `${msg} | errores: ${[...new Set(errs)].slice(0, 8).join(' / ') || 'ninguno'}`);
    await page.screenshot({ path: path.join(OUT, `${lang}-login.png`) });
    await ctx.close(); return;
  }
  await page.waitForTimeout(2500);
  reportScan(lang, 'portal', 'panel', await scanText(page, lang));

  // Check-in (se abre a mano si ya se hizo hoy)
  await page.evaluate(() => { document.getElementById('checkinModal').style.display = 'flex'; if (typeof goCheckinStep === 'function') goCheckinStep(1); });
  reportScan(lang, 'portal', 'check-in', await scanText(page, lang));
  try {
    await page.locator('#checkinModal button[onclick^="selectEnergy"]').nth(3).click();
    await page.locator('#checkinNext1').click();
    await page.locator('#moodPicker .mood-btn').nth(1).click();
    await page.locator('#checkinNext2').click();
    await page.locator('#intentionPicker .intention-btn').nth(1).click();
    await page.locator('#checkinSubmit').click();
    await page.waitForTimeout(1500);
    await acceptConsentIfAsked(page, lang, 'portal', bag);
    await page.locator('#checkinDone').waitFor({ state: 'visible', timeout: 12000 });
    const reward = await page.locator('#checkinReward').innerText().catch(() => '');
    rec(lang, 'portal', 'check-in diario se guarda', true, reward);
    if (lang !== 'es') rec(lang, 'portal', 'recompensa del check-in en su idioma', !/ganados/.test(reward), reward);
  } catch (e) {
    rec(lang, 'portal', 'check-in diario se guarda', false, (await toast()) || dialogs.slice(-1)[0] || why(e));
  }
  await page.evaluate(() => { if (typeof closeCheckin === 'function') closeCheckin(); });
  await page.waitForTimeout(600);

  // Diario del ciclo
  try {
    await page.evaluate(() => openCycleDiary());
    reportScan(lang, 'portal', 'diario del ciclo', await scanText(page, lang));
    await page.locator('#cycleModal button[onclick^="selectFlow"]').nth(1).click();
    await page.locator('#symptomsPicker .symptom-chip').nth(5).click();
    await page.locator('#cycleEnergyPicker .cycle-energy-btn').nth(2).click();
    await page.fill('#cycleNotes', `qa e2e ${lang}`);
    await page.locator('#cycleModal button[onclick="submitCycleLog()"]').click();
    await page.waitForTimeout(1500);
    await acceptConsentIfAsked(page, lang, 'portal', bag);
    if (await page.locator('#cycleModal').isVisible()) { await page.locator('#cycleModal button[onclick="submitCycleLog()"]').click(); await page.waitForTimeout(1500); }
    const tt = await toast();
    const closed = !(await page.locator('#cycleModal').isVisible());
    rec(lang, 'portal', 'diario del ciclo se guarda', closed && /XP/.test(tt), tt || dialogs.slice(-1)[0] || '');
  } catch (e) { rec(lang, 'portal', 'diario del ciclo se guarda', false, why(e)); }

  // Un gasto
  await page.evaluate(() => { document.getElementById('yk-consent-modal')?.remove(); if (typeof closeCycleModal === 'function') closeCycleModal(); });
  try {
    await page.evaluate(() => openAddTransaction('expense'));
    reportScan(lang, 'portal', 'registrar gasto', await scanText(page, lang));
    await page.locator('#txCategoryPicker .symptom-chip').first().click();
    await page.fill('#txAmount', '1');
    await page.fill('#txDescription', `qa e2e ${lang}`);
    await page.locator('#transactionModal button[onclick="submitTransaction()"]').click();
    await page.waitForTimeout(2000);
    const tt = await toast();
    rec(lang, 'portal', 'registrar un gasto', /💰/.test(tt) && !(await page.locator('#transactionModal').isVisible()), tt);
    const del = await page.evaluate(async (d) => {
      try { const r = await supabase.from('yayika_transactions').delete().eq('description', d).select('id'); return r.error ? 'no: ' + r.error.message : `borrados ${r.data?.length ?? 0}`; } catch (e) { return 'no: ' + e.message; }
    }, `qa e2e ${lang}`);
    rec(lang, 'portal', 'borrar el gasto de prueba', null, del);
  } catch (e) { rec(lang, 'portal', 'registrar un gasto', false, why(e)); }

  // Chat con Laura
  await page.evaluate(() => { document.getElementById('yk-consent-modal')?.remove(); if (typeof closeTransactionModal === 'function') closeTransactionModal(); });
  try {
    const input = page.locator('#aiChatInput');
    await input.waitFor({ state: 'visible', timeout: 10000 });
    const before = await page.locator('#aiChatMessages > *').count();
    await input.fill(ASK[lang]);
    await input.press('Enter');
    await page.waitForTimeout(1500);
    await acceptConsentIfAsked(page, lang, 'portal', bag);
    await page.waitForFunction((b) => document.querySelectorAll('#aiChatMessages > *').length >= b + 2, before, { timeout: 45000 });
    const reply = (await page.locator('#aiChatMessages > *').last().innerText()).replace(/\s+/g, ' ');
    const low = ' ' + reply.toLowerCase() + ' ';
    const inLang = LANG_WORDS[lang].filter((w) => low.includes(w)).length >= 2;
    rec(lang, 'portal', 'Laura responde', reply.length > 20, reply.slice(0, 160));
    rec(lang, 'portal', 'Laura responde en su idioma', inLang, reply.slice(0, 80));
    if (await page.evaluate(() => !!window.YayikaCrisis)) {
      const b2 = await page.locator('#aiChatMessages > *').count();
      await input.fill(CRISIS[lang]); await input.press('Enter');
      await page.waitForFunction((b) => document.querySelectorAll('#aiChatMessages > *').length >= b + 2, b2, { timeout: 30000 });
      const cr = (await page.locator('#aiChatMessages > *').last().innerText()).replace(/\s+/g, ' ');
      rec(lang, 'portal', 'protocolo de crisis da la línea de ayuda', cr.includes(HELPLINE[lang]), cr.slice(0, 160));
    } else rec(lang, 'portal', 'protocolo de crisis', null, 'no está en esta versión');
  } catch (e) { rec(lang, 'portal', 'Laura responde', false, why(e)); }

  // Retos de la semana
  try {
    const r = await page.evaluate(async () => { try { await loadWeeklyChallenges(); return 'ok'; } catch (e) { return 'error: ' + e.message; } });
    rec(lang, 'portal', 'retos de la semana cargan', r === 'ok', r);
  } catch (e) { rec(lang, 'portal', 'retos de la semana cargan', false, why(e)); }

  // Exportar sus datos
  await page.evaluate(() => { document.getElementById('yk-consent-modal')?.remove(); if (typeof closeTransactionModal === 'function') closeTransactionModal(); });
  try {
    const btn = page.locator('button[onclick^="exportMyData"]');
    if (await btn.count()) {
      let exportStatus = 'sin llamada';
      const onResp = (r) => { if (/functions\/v1\/data-export/.test(r.url())) exportStatus = `HTTP ${r.status()}`; };
      page.on('response', onResp);
      await page.evaluate(() => {
        if (window.__qaWrapped || typeof window.exportMyData !== 'function') return;
        window.__qaWrapped = true;
        const orig = window.exportMyData;
        window.exportMyData = function (b) { window.__qaExportCalled = true; return orig.apply(this, arguments); };
        if (window.supabase?.auth?.getSession) {
          const g = window.supabase.auth.getSession.bind(window.supabase.auth);
          window.supabase.auth.getSession = async function () { window.__qaExportStep = 'esperando la sesión'; const r = await g(); window.__qaExportStep = 'sesión lista'; return r; };
        }
      }).catch(() => {});
      let dl;
      try {
        [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), btn.click()]);
      } catch (e2) {
        page.off('response', onResp);
        const st = await page.evaluate(() => ({ called: !!window.__qaExportCalled, step: window.__qaExportStep || '' })).catch(() => ({}));
        throw new Error(`no hubo descarga en 60 s (data-export: ${exportStatus}; exportMyData llamada: ${st.called ? 'sí' : 'no'}${st.step ? ', último paso: ' + st.step : ''}; aviso: ${(await toast()) || 'ninguno'}; detalle: ${String(e2.message).split('\n')[0].slice(0, 160)})`);
      }
      page.off('response', onResp);
      const file = path.join(OUT, `${lang}-mis-datos.json`);
      await dl.saveAs(file);
      const size = fs.statSync(file).size; fs.unlinkSync(file);
      rec(lang, 'portal', 'exportar mis datos', size > 50, `${size} bytes`);
    } else rec(lang, 'portal', 'exportar mis datos', false, 'no hay botón');
  } catch (e) { rec(lang, 'portal', 'exportar mis datos', false, (await toast()) || why(e)); }

  // Permisos (si la versión los trae)
  const cs = page.locator('#consentSettings');
  if (await cs.count()) {
    await page.evaluate(() => YayikaConsent.renderSettings(document.getElementById('consentSettings')));
    await page.waitForTimeout(1500);
    const n = await cs.locator('input[data-purpose]').count();
    rec(lang, 'portal', 'panel "Mis permisos" con 4 permisos', n === 4, `${n} interruptores`);
    reportScan(lang, 'portal', 'mis permisos', await scanText(page, lang));
  }

  await page.screenshot({ path: path.join(OUT, `${lang}-portal.png`), fullPage: true });
  rec(lang, 'portal', 'sin errores de JavaScript', errs.length === 0, [...new Set(errs)].slice(0, 20).join(' | '));
  if (dialogs.length) rec(lang, 'portal', 'avisos emergentes', null, dialogs.join(' | '));
  await page.evaluate(() => { if (typeof doLogout === 'function') return doLogout(); }).catch(() => {});
  await ctx.close();
}

const browser = await chromium.launch();
for (const lang of ONLY) {
  try { await publicPages(browser, lang); } catch (e) { rec(lang, 'sitio', 'recorrido', false, why(e)); }
  try { await portal(browser, lang); } catch (e) { rec(lang, 'portal', 'recorrido', false, why(e)); }
}
await browser.close();

fs.writeFileSync(path.join(OUT, 'resultados.json'), JSON.stringify(results, null, 2));
const fails = results.filter((r) => r.ok === false);
let md = `## Prueba como usuaria — ${LABEL}\n\n`;
md += '| Idioma | Pasan | Fallan |\n|---|---|---|\n';
for (const l of ONLY) md += `| ${l} | ${results.filter((r) => r.lang === l && r.ok === true).length} | ${results.filter((r) => r.lang === l && r.ok === false).length} |\n`;
md += `\n### Fallas (${fails.length})\n` + (fails.map((f) => `- **${f.lang}** ${f.area} · ${f.step}: ${f.detail.replace(/\|/g, '/')}`).join('\n') || 'Ninguna') + '\n';
md += '\n### Notas\n' + results.filter((r) => r.ok === null).map((f) => `- **${f.lang}** ${f.step}: ${f.detail.replace(/\|/g, '/')}`).join('\n') + '\n';
fs.writeFileSync(path.join(OUT, 'resumen.md'), md);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
console.log('\n' + md);
process.exit(fails.length ? 1 : 0);
