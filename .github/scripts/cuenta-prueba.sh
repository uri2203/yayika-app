#!/usr/bin/env bash
# Deja lista la cuenta de prueba para las pruebas en vivo, sin que nadie
# escriba ni vea su contraseña.
#
# - Si el repo ya tiene los secrets YAYIKA_TEST_EMAIL y YAYIKA_TEST_PASSWORD,
#   se usan tal cual y este script no toca nada.
# - Si no, con SUPABASE_ACCESS_TOKEN (el mismo secret que ya usan los
#   despliegues) crea la cuenta $1 en Supabase Auth, ya confirmada, o la
#   reutiliza si existe, y le pone una contraseña aleatoria nueva en cada
#   corrida. La contraseña se enmascara en los logs antes de usarse y solo
#   vive en este job.
#
# Uso: .github/scripts/cuenta-prueba.sh qa-ui@yayika.com
# Deja YAYIKA_TEST_EMAIL y YAYIKA_TEST_PASSWORD en $GITHUB_ENV.
set -euo pipefail
set +x

EMAIL_DEFAULT="${1:?falta el correo de la cuenta de prueba}"
REF="${PROJECT_REF:-odbhxiymteppgaqqdsoy}"
SB="https://$REF.supabase.co"

if [ -n "${SECRET_TEST_EMAIL:-}" ] && [ -n "${SECRET_TEST_PASSWORD:-}" ]; then
  echo "::add-mask::$SECRET_TEST_PASSWORD"
  {
    echo "YAYIKA_TEST_EMAIL=$SECRET_TEST_EMAIL"
    echo "YAYIKA_TEST_PASSWORD=$SECRET_TEST_PASSWORD"
  } >> "$GITHUB_ENV"
  echo "Uso los secrets YAYIKA_TEST_* del repo."
  exit 0
fi

if [ -z "${SUPABASE_ACCESS_TOKEN:-}" ]; then
  echo "::error::No hay secrets YAYIKA_TEST_* ni SUPABASE_ACCESS_TOKEN: no puedo preparar la cuenta de prueba."
  exit 1
fi

# Llave service_role, solo para la API de administración de Auth.
KEYS=$(curl -fsS -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  "https://api.supabase.com/v1/projects/$REF/api-keys?reveal=true")
SERVICE=$(printf '%s' "$KEYS" | jq -r '[.[] | select(.name=="service_role" or .type=="secret")][0].api_key // empty')
unset KEYS
if [ -z "$SERVICE" ] || [ "$SERVICE" = "null" ]; then
  echo "::error::La API de Supabase no devolvió la llave service_role."
  exit 1
fi
echo "::add-mask::$SERVICE"

PW="Qa$(openssl rand -hex 16)!"
echo "::add-mask::$PW"

auth() { # metodo ruta [json]
  local args=(-sS -o /tmp/auth-resp.json -w '%{http_code}' -X "$1" "$SB/auth/v1$2"
    -H "apikey: $SERVICE" -H "Authorization: Bearer $SERVICE"
    -H 'Content-Type: application/json')
  if [ $# -ge 3 ]; then args+=(--data "$3"); fi
  curl "${args[@]}"
}

BODY=$(jq -nc --arg e "$EMAIL_DEFAULT" --arg p "$PW" \
  '{email:$e, password:$p, email_confirm:true, user_metadata:{full_name:"QA Yayika", qa_account:true}}')
CODE=$(auth POST /admin/users "$BODY")

if [ "$CODE" = "200" ] || [ "$CODE" = "201" ]; then
  echo "Cuenta de prueba creada: $EMAIL_DEFAULT"
else
  # Ya existe: se busca y se le pone la contraseña nueva.
  UID_=""
  for page in $(seq 1 50); do
    C=$(auth GET "/admin/users?page=$page&per_page=200")
    [ "$C" = "200" ] || { echo "::error::No pude listar usuarias (HTTP $C)."; exit 1; }
    UID_=$(jq -r --arg e "$EMAIL_DEFAULT" '.users[]? | select((.email|ascii_downcase)==($e|ascii_downcase)) | .id' /tmp/auth-resp.json | head -1)
    [ -n "$UID_" ] && break
    [ "$(jq '.users | length' /tmp/auth-resp.json)" -lt 200 ] && break
  done
  if [ -z "$UID_" ]; then
    echo "::error::No pude crear la cuenta (HTTP $CODE) y tampoco existe."
    jq -c '{code: (.code // .error_code // null), msg: (.msg // .message // null)}' /tmp/auth-resp.json || true
    exit 1
  fi
  BODY=$(jq -nc --arg p "$PW" '{password:$p, email_confirm:true, ban_duration:"none"}')
  C=$(auth PUT "/admin/users/$UID_" "$BODY")
  [ "$C" = "200" ] || { echo "::error::No pude renovar la contraseña (HTTP $C)."; exit 1; }
  echo "Cuenta de prueba ya existía; contraseña renovada: $EMAIL_DEFAULT"
fi
rm -f /tmp/auth-resp.json

{
  echo "YAYIKA_TEST_EMAIL=$EMAIL_DEFAULT"
  echo "YAYIKA_TEST_PASSWORD=$PW"
} >> "$GITHUB_ENV"
