#!/bin/sh
set -eu

config_path="${LITESTREAM_CONFIG:-/etc/litestream.yml}"
mount_path="${RAILWAY_VOLUME_MOUNT_PATH:-/data}"
export DB_PATH="${DB_PATH:-${mount_path}/data.sqlite}"

if [ "${NODE_ENV:-}" != "production" ]; then
  echo "Container startup rejected: NODE_ENV must be production" >&2
  exit 64
fi
if [ ! -f "$config_path" ]; then
  echo "Container startup rejected: Litestream configuration is missing" >&2
  exit 64
fi
if [ -z "${LITESTREAM_REPLICA_URL:-}" ]; then
  echo "Container startup rejected: LITESTREAM_REPLICA_URL is required" >&2
  exit 64
fi
if [ -z "${LITESTREAM_AWS_ACCESS_KEY_ID:-}" ] || [ -z "${LITESTREAM_AWS_SECRET_ACCESS_KEY:-}" ]; then
  echo "Container startup rejected: dedicated Litestream AWS credentials are required" >&2
  exit 64
fi

# Read-only preflight must happen before even the ownership lock file is created.
node server/cli/production-preflight.js

# This descriptor is inherited by Litestream and its application child, keeping
# one app-plus-replicator pair as the owner for the full supervised lifecycle.
exec 9>"${DB_PATH}.owner.lock"
if ! flock -n 9; then
  echo "Container startup rejected: another app and Litestream pair owns the database" >&2
  exit 75
fi

# Exclusive pending migrations complete before Litestream becomes the second
# process to open the SQLite database.
npm --prefix server run migrate

exec litestream replicate -config "$config_path" -exec "node server/index.js"
