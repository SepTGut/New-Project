#!/usr/bin/env sh
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
APP_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/../.." && pwd)"

DB_PATH="${DB_PATH:-$APP_ROOT/data/app.db}"
BACKUP_DIR="${BACKUP_DIR:-$APP_ROOT/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
CONTAINER_NAME="${CONTAINER_NAME:-}"

mkdir -p "$BACKUP_DIR"

TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
TARGET_FILE="$BACKUP_DIR/app-$TIMESTAMP.db"

if [ -n "$CONTAINER_NAME" ]; then
  TMP_IN_CONTAINER="/tmp/app-backup-$TIMESTAMP.db"
  echo "[backup-sqlite] Menjalankan backup dari kontainer '$CONTAINER_NAME'..."
  podman exec "$CONTAINER_NAME" node -e "
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(process.env.SQLITE_PATH || '/data/app.db', { readOnly: true });
    db.exec(\"VACUUM INTO '$TMP_IN_CONTAINER'\");
    db.close();
  "
  podman cp "${CONTAINER_NAME}:${TMP_IN_CONTAINER}" "$TARGET_FILE"
  podman exec "$CONTAINER_NAME" rm -f "$TMP_IN_CONTAINER" || true
else
  if [ ! -f "$DB_PATH" ]; then
    echo "[backup-sqlite] GAGAL: file database tidak ditemukan di $DB_PATH" >&2
    exit 1
  fi

  if command -v sqlite3 >/dev/null 2>&1; then
    sqlite3 "$DB_PATH" ".backup '$TARGET_FILE'"
  else
    node -e "
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync(process.argv[1], { readOnly: true });
      db.exec(\"VACUUM INTO '\" + process.argv[2].replace(/'/g, \"''\") + \"'\");
      db.close();
    " "$DB_PATH" "$TARGET_FILE"
  fi
fi

if [ ! -s "$TARGET_FILE" ]; then
  echo "[backup-sqlite] GAGAL: file backup kosong atau tidak terbentuk: $TARGET_FILE" >&2
  exit 1
fi

if [ "$RETENTION_DAYS" -gt 0 ] 2>/dev/null; then
  find "$BACKUP_DIR" -maxdepth 1 -type f -name 'app-*.db' -mtime +"$RETENTION_DAYS" -delete
fi

BYTES="$(wc -c < "$TARGET_FILE" | tr -d ' ')"
echo "[backup-sqlite] OK: $TARGET_FILE ($BYTES bytes)"
