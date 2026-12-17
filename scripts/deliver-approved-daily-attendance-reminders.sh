#!/usr/bin/env bash
# One pass only. The server requires the exact approval and atomically reserves
# the approved reminder; this scheduler grants no approvals and never retries.
set -euo pipefail

if [[ "${SELEN_ATTENDANCE_DELIVERY_SCHEDULE_ENABLED:-}" != true ]]; then
  printf '%s\n' 'Remise planifiée désactivée.'
  exit 0
fi
if [[ ! "${SELEN_ATTENDANCE_DELIVERY_WORKER_SECRET:-}" =~ ^[A-Za-z0-9_-]{32,128}$ ]]; then
  printf '%s\n' 'Clé de remise absente ou invalide.' >&2
  exit 1
fi

body=$(mktemp)
trap 'rm -f -- "$body"' EXIT
# No redirect, no retry and no response body in CI logs.
if ! status=$(printf 'Authorization: Bearer %s\n' "$SELEN_ATTENDANCE_DELIVERY_WORKER_SECRET" |
  curl -q --silent --show-error --proto '=https' --max-time 70 --max-filesize 16384 --request POST --header @- \
    --output "$body" --write-out '%{http_code}' \
    'https://www.selen-editions.fr/api/internal/daily/attendance-reminder-delivery'); then
  printf '%s\n' 'Résultat du passage inconnu ; ne pas relancer manuellement.' >&2
  exit 1
fi
if [[ "$status" != 200 ]]; then
  printf 'Passage de remise non confirmé (HTTP %s).\n' "$status" >&2
  exit 1
fi
if ! stats=$(jq -ers '
  def count: type == "number" and . >= 0 and . == floor;
  select(length == 1) | .[0] |
  select(.state == "ok" and ([.accepted,.uncertain,.receiptFailure,.skipped] | all(count))) |
  [.accepted,.uncertain,.receiptFailure,.skipped] | @tsv
' "$body" 2>/dev/null); then
  printf '%s\n' 'Remise inactive ou résultat invalide ; vérifier la configuration et le registre.' >&2
  exit 1
fi
IFS=$'\t' read -r accepted uncertain receipt_failure skipped <<< "$stats"
printf 'Remises acceptées : %s ; incertaines : %s ; écriture du résultat en erreur : %s ; écartées : %s.\n' \
  "$accepted" "$uncertain" "$receipt_failure" "$skipped"
if [[ "$uncertain" != 0 || "$receipt_failure" != 0 ]]; then
  printf '%s\n' 'Vérifier le registre ; ne jamais rejouer un envoi incertain.' >&2
  exit 1
fi
