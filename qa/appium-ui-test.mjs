#!/usr/bin/env node
// Verificación sobre APK universal (ARM64 + ARMv7 + x86_64).
/**
 * Prueba REAL de UI de la app Yayika en Android (Appium + UiAutomator2).
 * Para cada idioma: instala el APK, hace login con la cuenta de prueba,
 * verifica que carga el dashboard y guarda screenshot + jerarquía.
 */
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

const BASE = process.env.APPIUM_URL || 'http://127.0.0.1:4723';
const APK = process.env.YAYIKA_APK || path.resolve('android/app/build/outputs/apk/release/app-release.apk');
const OUT = path.resolve('qa/results/ui');
fs.mkdirSync(OUT, { recursive: true });

// Credenciales de la cuenta de prueba: SOLO por variables de entorno
// (en CI vienen de los secrets YAYIKA_TEST_EMAIL / YAYIKA_TEST_PASSWORD).
const EMAIL = process.env.YAYIKA_TEST_EMAIL;
const PASSWORD = process.env.YAYIKA_TEST_PASSWORD;
if (!EMAIL || !PASSWORD) {
  console.error('Faltan YAYIKA_TEST_EMAIL / YAYIKA_TEST_PASSWORD (en CI: agrega los secrets del repo).');
  process.exit(1);
}
const SUPABASE_URL = 'https://odbhxiymteppgaqqdsoy.supabase.co';
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9kYmh4aXltdGVwcGdhcXFkc295Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODAwOTc1NjUsImV4cCI6MjA5NTY3MzU2NX0.-AMG1zoszc05NJjAkXmm7kCZJuN3RA2OIzZRs221gkc';
const MOOD_LABELS = {
  es: 'Estoy estresada',
  en: "I'm stressed",
  pt: 'Estou estressada',
  fr: 'Je suis stressée',
  de: 'Ich bin gestresst',
};

const CASES = [
  { lang: 'es', locale: 'ES', login: 'Iniciar sesión' },
  { lang: 'en', locale: 'US', login: 'Sign in' },
  { lang: 'pt', locale: 'BR', login: 'Entrar' },
  { lang: 'fr', locale: 'FR', login: 'Se connecter' },
  { lang: 'de', locale: 'DE', login: 'Anmelden' },
];

async function req(method, urlPath, body) {
  const r = await fetch(BASE + urlPath, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let j = {};
  try { j = JSON.parse(text); } catch {}
  if (!r.ok) throw new Error(`${method} ${urlPath} -> ${r.status} ${text.slice(0, 300)}`);
  return j.value !== undefined ? j.value : j;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const elId = (el) => (typeof el === 'string' ? el : el?.['element-6066-11e4-a52e-4f735466cecf'] || el?.ELEMENT);

async function find(session, using, value, timeoutMs = 20000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const el = await req('POST', `/session/${session}/element`, { using, value });
      if (elId(el)) return elId(el);
    } catch {}
    await sleep(500);
  }
  return null;
}

async function dismissDialogs(session) {
  for (let pass = 0; pass < 30; pass++) {
    let clicked = false;
    let buttons = [];
    try {
      buttons = await req('POST', `/session/${session}/elements`, { using: 'xpath', value: '//android.widget.Button' });
    } catch {}
    for (const b of buttons || []) {
      const id = elId(b);
      if (!id) continue;
      let text = '';
      try { text = String(await req('GET', `/session/${session}/element/${id}/text`)); } catch {}
      const acceptLabels = ['Allow', 'Entendido', 'Permitir', 'Autoriser', 'Zulassen', 'Wait', 'Esperar', 'Aguarde', 'Attendre', 'Warten', 'Got it', 'OK'];
      if (acceptLabels.includes(text.trim())) {
        try { await req('POST', `/session/${session}/element/${id}/click`, {}); clicked = true; } catch {}
        await sleep(1500);
        break;
      }
    }
    if (!clicked) break;
  }
}

async function findStable(session, xpath, timeout = 20000) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const el = await find(session, 'xpath', xpath, Math.floor(timeout / 3));
    if (el) return el;
    await dismissDialogs(session);
  }
  return null;
}

async function verifyMoodCheckin(session, lang) {
  try {
    const label = MOOD_LABELS[lang] || MOOD_LABELS.es;
    await dismissDialogs(session);
    let el = await find(session, 'xpath', `//*[@text="${label}"]`, 1500);
    for (let i = 0; i < 12 && !el; i++) {
      try {
        execSync('adb shell input swipe 540 1800 540 900 250', { stdio: 'ignore' });
      } catch {}
      await sleep(600);
      el = await find(session, 'xpath', `//*[@text="${label}"]`, 1200);
    }
    const src = await req('GET', `/session/${session}/source`).catch(() => '');
    fs.writeFileSync(path.join(OUT, `${lang}-after-scroll.xml`), typeof src === 'string' ? src : JSON.stringify(src));

    if (!el) return { ok: false, reason: 'label-not-found', label };
    await req('POST', `/session/${session}/element/${el}/click`, {});
    await sleep(2500);

    const lr = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: ANON },
      body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
    });
    const auth = await lr.json();
    if (!auth.access_token) return { ok: false, reason: 'auth-failed' };
    const r = await fetch(
      `${SUPABASE_URL}/rest/v1/yayika_mood_entries?user_id=eq.${auth.user.id}&select=id,logged_at&order=logged_at.desc&limit=1`,
      { headers: { apikey: ANON, Authorization: `Bearer ${auth.access_token}` } }
    );
    const rows = await r.json();
    if (!Array.isArray(rows) || !rows.length) return { ok: false, reason: `rest-${r.status}-empty` };
    const fresh = Date.now() - new Date(rows[0].logged_at).getTime() < 180000;
    return { ok: fresh, reason: fresh ? 'ok' : 'stale-row', logged_at: rows[0].logged_at };
  } catch (e) {
    return { ok: false, reason: String(e.message || e).slice(0, 120) };
  }
}

// Recorre las pestañas de abajo como una usuaria: entra a cada una, guarda
// captura y revisa que no queden textos en español en los otros idiomas.
const TABS = {
  es: ['Ciclo', 'Retos', 'Comunidad', 'Finanzas', 'Portal'],
  en: ['Cycle', 'Challenges', 'Community', 'Finance', 'Portal'],
  pt: ['Ciclo', 'Desafios', 'Comunidade', 'Finanças', 'Portal'],
  fr: ['Cycle', 'Défis', 'Communauté', 'Finance', 'Portail'],
  de: ['Zyklus', 'Herausforderungen', 'Community', 'Finanzen', 'Portal'],
};
const ES_ONLY = /\b(Guardar|Racha|Gastos|Ingresos|Presupuesto|Retos|Comunidad|Hidrataci[oó]n|Meditaci[oó]n|Gratitud Activa|Sin Pantallas|Ahorro Semanal|Tu ciclo|Cargando|Hoy)\b/g;
async function tourTabs(session, lang) {
  const out = [];
  for (const label of TABS[lang]) {
    await dismissDialogs(session);
    const el = await find(session, 'xpath', `//*[@text="${label}" or @content-desc="${label}" or contains(@content-desc, "${label},")]`, 8000);
    if (!el) { out.push({ tab: label, ok: false, why: 'no encontré la pestaña' }); continue; }
    try { await req('POST', `/session/${session}/element/${el}/click`, {}); } catch (e) { out.push({ tab: label, ok: false, why: 'no se pudo tocar' }); continue; }
    await sleep(5000);
    await dismissDialogs(session);
    const src = await req('GET', `/session/${session}/source`).catch(() => '');
    const xml = typeof src === 'string' ? src : JSON.stringify(src);
    const safe = label.normalize('NFD').replace(/[^A-Za-z]/g, '');
    fs.writeFileSync(path.join(OUT, `${lang}-tab-${safe}.xml`), xml);
    try { const shot = await req('GET', `/session/${session}/screenshot`); fs.writeFileSync(path.join(OUT, `${lang}-tab-${safe}.png`), Buffer.from(String(shot), 'base64')); } catch {}
    const crashed = /isn't responding|has stopped|keeps stopping|se detuvo|no responde/i.test(xml);
    const texts = [...xml.matchAll(/text="([^"]+)"/g)].map((m) => m[1]).join(' | ');
    const es = lang === 'es' ? [] : [...new Set((texts.match(ES_ONLY) || []))].filter((w) => !TABS[lang].includes(w));
    const errorShown = /Error|error al cargar|No se pudo|Couldn't load|Failed/i.test(texts);
    out.push({ tab: label, ok: !crashed && !es.length && !errorShown, why: crashed ? 'la app se detuvo' : es.length ? 'en español: ' + es.join(', ') : errorShown ? 'muestra un error' : 'ok' });
  }
  return out;
}

async function dumpDebug(session, lang) {
  try {
    const src = await req('GET', `/session/${session}/source`);
    fs.writeFileSync(path.join(OUT, `${lang}-debug-source.xml`), typeof src === 'string' ? src : JSON.stringify(src));
    const shot = await req('GET', `/session/${session}/screenshot`);
    fs.writeFileSync(path.join(OUT, `${lang}-debug.png`), Buffer.from(String(shot), 'base64'));
  } catch {}
}

async function runCase(test) {
  let session;
  const result = { lang: test.lang, locale: test.locale, ok: false, steps: [] };
  try {
    const capabilities = {
      alwaysMatch: {
        platformName: 'Android',
        'appium:automationName': 'UiAutomator2',
        'appium:deviceName': 'Android Emulator',
        'appium:app': APK,
        'appium:locale': test.locale,
        'appium:language': test.lang,
        'appium:noReset': false,
        'appium:fullReset': true,
        'appium:newCommandTimeout': 300,
        'appium:adbExecTimeout': 300000,
        'appium:uiautomator2ServerInstallTimeout': 300000,
        'appium:uiautomator2ServerLaunchTimeout': 300000,
        'appium:ignoreHiddenApiPolicyError': true,
      },
    };
    let created;
    for (let attempt = 0; attempt < 3 && !session; attempt++) {
      try {
        created = await req('POST', '/session', { capabilities });
        session = created.sessionId || created.session?.sessionId || created.sessionId_;
      } catch (e) {
        if (attempt === 2) throw e;
        await sleep(8000);
      }
    }
    if (!session) throw new Error('No sessionId: ' + JSON.stringify(created).slice(0, 300));
    result.steps.push('session');

    await sleep(10000);
    // Dismiss Android permission / system dialogs that cover the login form.
    await dismissDialogs(session);
    await sleep(2000);
    let emailEl = await findStable(session, '//android.widget.EditText[1]', 60000);
    if (!emailEl) { await dumpDebug(session, test.lang); throw new Error('No apareció el campo email'); }
    try {
      await req('POST', `/session/${session}/element/${emailEl}/value`, { text: EMAIL });
    } catch {
      emailEl = await find(session, 'xpath', '//android.widget.EditText[1]', 15000);
      if (!emailEl) { await dumpDebug(session, test.lang); throw new Error('Campo email desapareció'); }
      await req('POST', `/session/${session}/element/${emailEl}/value`, { text: EMAIL });
    }
    const passEl = await findStable(session, '//android.widget.EditText[2]', 15000);
    if (!passEl) { await dumpDebug(session, test.lang); throw new Error('No apareció el campo password'); }
    await req('POST', `/session/${session}/element/${passEl}/value`, { text: PASSWORD });
    result.steps.push('credentials');

    const btn = await findStable(session, "//*[@text='Sign in']", 9000)
      || await findStable(session, `//*[@text='${test.login}']`, 9000)
      || await findStable(session, "//*[@text='Iniciar sesión']", 9000)
      || await findStable(session, '//android.widget.Button', 9000);
    if (!btn) { await dumpDebug(session, test.lang); throw new Error('No apareció el botón de login'); }
    await req('POST', `/session/${session}/element/${btn}/click`, {});
    result.steps.push('login-click');

    await sleep(6000);
    await dismissDialogs(session);
    await sleep(2000);
    let xml = '';
    for (let attempt = 0; attempt < 5; attempt++) {
      await dismissDialogs(session);
      const source = await req('GET', `/session/${session}/source`).catch(() => '');
      xml = typeof source === 'string' ? source : JSON.stringify(source);
      if (!/isn't responding|no responde|ne répond|reagiert nicht|not responding/i.test(xml)) break;
      await sleep(2000);
    }
    fs.writeFileSync(path.join(OUT, `${test.lang}-source.xml`), xml);
    const shot = await req('GET', `/session/${session}/screenshot`);
    fs.writeFileSync(path.join(OUT, `${test.lang}.png`), Buffer.from(String(shot), 'base64'));
    const greetings = { es: 'Hola,', en: 'Hello,', pt: 'Ol\u00e1,', fr: 'Bonjour,', de: 'Hallo,' };
    const localized = xml.includes(greetings[test.lang] || '');
    const dashboardLoaded = localized && !xml.includes('Sign in');
    result.localized = localized;
    result.ok = dashboardLoaded && localized;
    if (!dashboardLoaded || !localized) await dumpDebug(session, test.lang);
    result.steps.push(dashboardLoaded ? 'dashboard-ok' : 'dashboard-unknown');
    result.steps.push(localized ? 'idioma-ok' : 'idioma-fallback');
    if (result.ok) {
      const mood = await verifyMoodCheckin(session, test.lang);
      result.moodOk = mood.ok;
      result.moodReason = mood.reason;
      result.ok = mood.ok;
      result.steps.push(mood.ok ? 'mood-ok' : `mood-fail:${mood.reason}`);
    }
    if (dashboardLoaded) {
      const tabs = await tourTabs(session, test.lang);
      result.tabs = tabs;
      for (const tb of tabs) result.steps.push(`${tb.tab}:${tb.ok ? 'ok' : tb.why}`);
      if (tabs.some((tb) => !tb.ok)) result.ok = false;
    }
  } catch (e) {
    result.error = e.message;
  } finally {
    if (session) { try { await req('DELETE', `/session/${session}`); } catch {} }
  }
  return result;
}

const results = [];
for (const t of CASES) {
  const r = await runCase(t);
  results.push(r);
  console.log(`${t.lang}: ${r.ok ? 'PASS' : 'FAIL'} ${r.steps.join(' > ')}${r.error ? ' | ' + r.error : ''}`);
}
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
const passed = results.filter((r) => r.ok).length;
console.log(`UI real: ${passed}/${results.length} idiomas OK`);
if (passed !== results.length) process.exit(1);
