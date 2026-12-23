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

// These functions are called from the app with a session token or from pg_cron
// with the service_role token, so the gateway can verify the JWT.
// stripe-webhook is not listed here: it is deployed from the uri2203/yayika repo.
const VERIFY_JWT = {};

function shouldVerifyJwt(slug) {
  return VERIFY_JWT[slug] !== false;
}

const functionsToCreate = [
  'retention-check-in',
  'send-push-notifications',
  'seasonal-events',
  'retention-projection',
  'retention-circle',
];

async function createFunction(slug) {
  const file = 'supabase/functions/' + slug + '/index.ts';
  if (!fs.existsSync(file)) { console.log(slug + ': NOT FOUND - skipping'); return; }
  
  const code = fs.readFileSync(file, 'utf8');
  const body = JSON.stringify({ slug: slug, name: slug, body: code, verify_jwt: shouldVerifyJwt(slug) });
  
  return new Promise((resolve) => {
    const opts = {
      hostname: 'api.supabase.com',
      path: `/v1/projects/${PROJECT_REF}/functions`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + PAT,
        'Content-Length': Buffer.byteLength(body)
      }
    };
    const req = https.request(opts, (res) => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => { console.log(slug + ': [' + res.statusCode + '] ' + (res.statusCode === 201 ? 'DEPLOYED OK' : d.substring(0, 200))); resolve(); });
    });
    req.on('error', e => { console.log(slug + ': ERROR ' + e.message); resolve(); });
    req.write(body);
    req.end();
  });
}

async function main() {
  for (const fn of functionsToCreate) {
    await createFunction(fn);
  }
  console.log('\nDone!');
}

main();
