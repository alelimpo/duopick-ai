#!/usr/bin/env bash
# Crea (se mancano) il database D1 e i namespace KV di DuoPick e stampa gli ID
# da copiare in apps/api/wrangler.toml. Idempotente: rieseguirlo non duplica nulla.
# Richiede: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, curl, jq.
set -euo pipefail

: "${CLOUDFLARE_API_TOKEN:?manca CLOUDFLARE_API_TOKEN}"
: "${CLOUDFLARE_ACCOUNT_ID:?manca CLOUDFLARE_ACCOUNT_ID}"

API="https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}"
D1_NAME="duopick-db"
KV_NAMES=("duopick-cache" "duopick-sessions")

cf() {
  local out
  out=$(curl -sS -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" -H "Content-Type: application/json" "$@")
  if [ "$(jq -r '.success' <<<"$out")" != "true" ]; then
    echo "Errore API Cloudflare: $(jq -c '.errors' <<<"$out")" >&2
    exit 1
  fi
  echo "$out"
}

d1_id=$(cf "${API}/d1/database?name=${D1_NAME}" | jq -r --arg n "$D1_NAME" '.result[] | select(.name == $n) | .uuid' | head -1)
if [ -z "$d1_id" ]; then
  d1_id=$(cf -X POST "${API}/d1/database" --data "{\"name\":\"${D1_NAME}\"}" | jq -r '.result.uuid')
  echo "Creato D1 ${D1_NAME}"
fi

kv_list=$(cf "${API}/storage/kv/namespaces?per_page=100")
declare -A kv_ids
for name in "${KV_NAMES[@]}"; do
  id=$(jq -r --arg n "$name" '.result[] | select(.title == $n) | .id' <<<"$kv_list" | head -1)
  if [ -z "$id" ]; then
    id=$(cf -X POST "${API}/storage/kv/namespaces" --data "{\"title\":\"${name}\"}" | jq -r '.result.id')
    echo "Creato KV ${name}"
  fi
  kv_ids[$name]=$id
done

summary=$(cat <<EOT
D1   duopick-db        database_id = "${d1_id}"
KV   CACHE  (duopick-cache)     id = "${kv_ids[duopick-cache]}"
KV   SESSIONS (duopick-sessions) id = "${kv_ids[duopick-sessions]}"
EOT
)
echo "$summary"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  { echo '### ID risorse Cloudflare'; echo '```'; echo "$summary"; echo '```'; } >> "$GITHUB_STEP_SUMMARY"
fi
