// Entrar al portal de yayika.com con la cuenta de prueba en varios navegadores y
// situaciones: Chrome, Firefox y Safari (WebKit) de escritorio, iPhone y Android,
// y una visitante que vuelve (segunda visita con el service worker ya instalado).
// Solo entra y mira si aparece el panel. No cambia nada en la cuenta.
import { chromium, firefox, webkit, devices } from 'playwright';

const SITE = process.env.SITE || 'https://yayika.com';
const EMAIL = process.env.YAYIKA_TEST_EMAIL, PASSWORD = process.env.YAYIKA_TEST_PASSWORD;
if (!EMAIL || !PASSWORD) { console.log('Faltan YAYIKA_TEST_EMAIL / YAYIKA_TEST_PASSWORD'); process.exit(1); }

const CASES = [
  { name: 'Chrome escritorio', type: chromium, opts: {} },
  { name: 'Firefox escritorio', type: firefox, opts: {} },
  { name: 'Safari escritorio (WebKit)', type: webkit, opts: {} },
  { name: 'iPhone (Safari)', type: webkit, opts: { ...devices['iPhone 14'] } },
  { name: 'Android (Chrome)', type: chromium, opts: { ...devices['Pixel 7'] } },
  { name: 'Chrome, visitante que vuelve', type: chromium, opts: {}, returning: true },
];

async function tryLogin(page) {
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e.message).slice(0, 120)));
  await page.goto(`${SITE}/Portales/index.html`, { waitUntil: 'networkidle', timeout: 45000 });
  await page.locator('#yayika-cookie-reject').click({ timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(700);
  const btn = page.locator('.btn-login:visible').first();
  await btn.click({ timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(500);
  await page.locator('#emailInput').fill(EMAIL);
  await page.locator('#passInput').fill(PASSWORD);
  await btn.click({ timeout: 10000 }).catch(() => {});
  let ok = false;
  try { await page.locator('#dashboardScreen').waitFor({ state: 'visible', timeout: 25000 }); ok = true; } catch {}
  const msg = ok ? '' : ((await page.locator('#loginError').isVisible().catch(() => false)) ? await page.locator('#loginError').innerText() : '(sin mensaje visible)');
  return { ok, msg, errs: [...new Set(errs)].slice(0, 3) };
}

let fails = 0;
for (const c of CASES) {
  let browser;
  try {
    browser = await c.type.launch();
    const ctx = await browser.newContext({ locale: 'es-MX', ...c.opts });
    if (c.returning) {
      const p1 = await ctx.newPage();
      await p1.goto(`${SITE}/Portales/index.html`, { waitUntil: 'networkidle', timeout: 45000 });
      await p1.waitForTimeout(4000); // que el service worker guarde sus archivos
      await p1.close();
    }
    const r = await tryLogin(await ctx.newPage());
    if (!r.ok) fails++;
    console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${c.name} — ${r.ok ? 'aparece el panel' : r.msg}${r.errs.length ? ' | errores: ' + r.errs.join(' / ') : ''}`);
  } catch (e) {
    fails++; console.log(`FAIL ${c.name} — ${String(e.message).split('\n')[0].slice(0, 160)}`);
  } finally { await browser?.close(); }
}
console.log(`\nEntrar al portal en ${SITE}: ${CASES.length - fails} de ${CASES.length} casos entran.`);
