#!/usr/bin/env bash
# Preparation only. Never invoke the delivery endpoint from this scheduler.
set -euo pipefail

if [[ "${SELEN_ATTENDANCE_PREVIEW_SCHEDULE_ENABLED:-}" != true ]]; then
  printf '%s\n' 'Préparation planifiée désactivée.'
  exit 0
fi

if [[ ! "${SELEN_ATTENDANCE_PREVIEW_WORKER_SECRET:-}" =~ ^[A-Za-z0-9_-]{32,128}$ ]]; then
  printf '%s\n' 'Clé de préparation absente ou invalide.' >&2
  exit 1
fi

# No redirection, no retry and no response body in CI logs.
status=$(printf 'Authorization: Bearer %s\n' "$SELEN_ATTENDANCE_PREVIEW_WORKER_SECRET" |
  curl --silent --show-error --max-time 70 --request POST --header @- \
    --output /dev/null --write-out '%{http_code}' \
    'https://www.selen-editions.fr/api/internal/daily/attendance-reminder-previews')
if [[ "$status" != 200 ]]; then
  printf 'Préparation non confirmée (HTTP %s).\n' "$status" >&2
  exit 1
fi
printf '%s\n' 'Passage de préparation accepté, aucun envoi déclenché.'
