// NO USAR PARA DESPLEGAR: este script sube el codigo con
// PATCH /v1/projects/{ref}/functions/{slug} y el campo body, y esa API ya no
// construye un bundle que arranque. El 23-dic-2026 se desplegaron asi
// ai-community y streak-insurance y las dos quedaron en BOOT_ERROR (503) en
// produccion hasta redesplegarlas con el CLI.
//
// Usa el CLI, que si construye el bundle:
//   supabase functions deploy <slug> --project-ref odbhxiymteppgaqqdsoy
//   (anade --no-verify-jwt para stripe-webhook)
// o lanza el workflow .github/workflows/deploy-seguridad.yml
if (!process.env.FORZAR_DESPLIEGUE_ROTO) {
  console.error("Este script deja las functions en BOOT_ERROR. Usa: supabase functions deploy <slug> --project-ref odbhxiymteppgaqqdsoy");
  process.exit(1);
}
const https = require('https');
const fs = require('fs');
const { requireEnv } = require('./_env');
const PAT = requireEnv('SUPABASE_ACCESS_TOKEN');
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'odbhxiymteppgaqqdsoy';

// JWT verification is enabled by default. Only functions that cannot receive a
// Supabase JWT are exempt.
//
// stripe-webhook is deliberately absent: its canonical source lives in the
// uri2203/yayika repo (supabase/functions/stripe-webhook), which is what is
// deployed. Deploying it from here used to overwrite the live payments webhook
// with a divergent, shorter copy.
const VERIFY_JWT = {};

function shouldVerifyJwt(slug) {
  return VERIFY_JWT[slug] !== false;
}

async function updateFunction(slug) {
  const file = 'supabase/functions/' + slug + '/index.ts';
  const code = fs.readFileSync(file, 'utf8');
  const body = JSON.stringify({ slug: slug, name: slug, body: code, verify_jwt: shouldVerifyJwt(slug) });
  return new Promise((resolve) => {
    const opts = {
      hostname: 'api.supabase.com',
      path: `/v1/projects/${PROJECT_REF}/functions/` + slug,
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + PAT,
        'Content-Length': Buffer.byteLength(body)
      }
    };
    const req = https.request(opts, (res) => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => { console.log(slug + ': [' + res.statusCode + '] ' + d.substring(0, 200)); resolve(); });
    });
    req.on('error', e => { console.log('Error:', e.message); resolve(); });
    req.write(body);
    req.end();
  });
}

async function main() {
  // Update retention-check-in and send-push-notifications and seasonal-events
  for (const fn of ['retention-check-in', 'send-push-notifications', 'seasonal-events', 'retention-projection', 'retention-circle', 'ai-onboarding']) {
    const file = 'supabase/functions/' + fn + '/index.ts';
    if (fs.existsSync(file)) {
      await updateFunction(fn);
    }
  }

  // List all deployed functions
  return new Promise((resolve) => {
    const opts = {
      hostname: 'api.supabase.com',
      path: `/v1/projects/${PROJECT_REF}/functions`,
      method: 'GET',
      headers: { 'Authorization': 'Bearer ' + PAT }
    };
    const req = https.request(opts, (res) => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => {
        const fns = JSON.parse(d);
        console.log('\n=== ALL DEPLOYED FUNCTIONS ===');
        fns.forEach(f => console.log('  ' + f.slug + ' (v' + f.version + ') ' + f.status));
        resolve();
      });
    });
    req.on('error', e => { console.log('Error:', e.message); resolve(); });
    req.end();
  });
}

main();
