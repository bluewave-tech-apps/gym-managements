#!/usr/bin/env bash
# Encrypted PostgreSQL backup template (run via cron / systemd timer in production).
# Required env: DATABASE_URL, BACKUP_DIR, BACKUP_AGE_RECIPIENT (or GPG_RECIPIENT)
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is required}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/gym-postgres}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
RAW_FILE="${BACKUP_DIR}/gym-${STAMP}.dump"
ENC_FILE="${RAW_FILE}.enc"

mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

echo "[backup] Dumping database..."
pg_dump --format=custom --no-owner --no-privileges --dbname="${DATABASE_URL}" --file="${RAW_FILE}"

if [[ -n "${BACKUP_PASSPHRASE_FILE:-}" && -f "${BACKUP_PASSPHRASE_FILE}" ]]; then
  echo "[backup] Encrypting backup with AES-256-CBC (PBKDF2)..."
  openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt \
    -in "${RAW_FILE}" -out "${ENC_FILE}" -pass "file:${BACKUP_PASSPHRASE_FILE}"
  rm -f "${RAW_FILE}"
  chmod 600 "${ENC_FILE}"
  echo "[backup] Saved encrypted backup: ${ENC_FILE}"
else
  echo "[backup] WARNING: BACKUP_PASSPHRASE_FILE not set — configure encryption before production use." >&2
  chmod 600 "${RAW_FILE}"
fi

echo "[backup] Pruning backups older than ${RETENTION_DAYS} days..."
find "${BACKUP_DIR}" -type f \( -name 'gym-*.dump' -o -name 'gym-*.dump.enc' \) -mtime +"${RETENTION_DAYS}" -delete
echo "[backup] Complete."
