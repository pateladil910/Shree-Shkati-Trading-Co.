#!/usr/bin/env sh
# Daily PostgreSQL Backup Script for RETINA RICE
# Usage: ./backup.sh (or scheduled via cron in production)

set -eu

BACKUP_DIR="${BACKUP_DIR:-/backups}"
PGHOST="${PGHOST:-database}"
PGPORT="${PGPORT:-5432}"
PGUSER="${PGUSER:-retina_user}"
PGDATABASE="${PGDATABASE:-retina_rice}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"

TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
FILENAME="${BACKUP_DIR}/retina_rice_${TIMESTAMP}.sql.gz"

mkdir -p "${BACKUP_DIR}"

echo "[$(date -Iseconds)] Starting PostgreSQL backup for ${PGDATABASE}..."
pg_dump -h "${PGHOST}" -p "${PGPORT}" -U "${PGUSER}" -d "${PGDATABASE}" --no-owner --no-acl | gzip -9 > "${FILENAME}"

sha256sum "${FILENAME}" > "${FILENAME}.sha256"
echo "[$(date -Iseconds)] Backup created: ${FILENAME}"

# Prune backups older than RETENTION_DAYS
find "${BACKUP_DIR}" -type f -name "retina_rice_*.sql.gz*" -mtime "+${RETENTION_DAYS}" -delete
echo "[$(date -Iseconds)] Pruned backups older than ${RETENTION_DAYS} days."
