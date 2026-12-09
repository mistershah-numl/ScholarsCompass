#!/bin/sh
# Runs forever: one backup at BACKUP_HOUR_UTC (default 02) every day, plus one at start
# when BACKUP_ON_START=1. Keeps BACKUP_KEEP_DAYS (default 14) in the bucket.
set -eu

: "${POSTGRES_HOST:=postgres}"
: "${BACKUP_HOUR_UTC:=02}"
: "${BACKUP_KEEP_DAYS:=14}"
: "${S3_BUCKET:=scholar-compass}"

mcli alias set store "http://minio:9000" "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null

backup() {
  name="scholar-compass-$(date -u +%Y-%m-%dT%H-%M-%SZ).sql.gz"
  echo "backup: dumping to backups/$name"
  if PGPASSWORD="$POSTGRES_PASSWORD" pg_dump -h "$POSTGRES_HOST" -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-privileges | gzip -9 > "/tmp/$name"; then
    mcli cp --quiet "/tmp/$name" "store/$S3_BUCKET/backups/$name"
    rm -f "/tmp/$name"
    mcli rm --quiet --recursive --force --older-than "${BACKUP_KEEP_DAYS}d" "store/$S3_BUCKET/backups/" || true
    echo "backup: done"
  else
    rm -f "/tmp/$name"
    echo "backup: pg_dump failed" >&2
  fi
}

[ "${BACKUP_ON_START:-0}" = "1" ] && backup
last=""
while true; do
  today=$(date -u +%Y-%m-%d)
  hour=$(date -u +%H)
  if [ "$hour" = "$BACKUP_HOUR_UTC" ] && [ "$last" != "$today" ]; then
    backup
    last="$today"
  fi
  sleep 300
done
