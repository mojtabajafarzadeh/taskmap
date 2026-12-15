#!/bin/sh
set -e
cd "$(dirname "$0")"
export PORT="${PORT:-3100}"
export HOSTNAME="${HOSTNAME:-127.0.0.1}"
mkdir -p data
echo "TaskMap starting at http://127.0.0.1:$PORT  (Ctrl+C to stop)"
exec ./runtime/node server.js
