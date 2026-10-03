#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd -- "$SCRIPT_DIR/../.." && pwd)"
cd "$ROOT_DIR"

SERVER_PYTHON=""
for candidate in python3 python; do
  if command -v "$candidate" >/dev/null 2>&1 && "$candidate" -c 'import http.server' >/dev/null 2>&1; then
    SERVER_PYTHON="$candidate"
    break
  fi
done

if [[ -z "$SERVER_PYTHON" ]]; then
  printf 'Python is required to run the local static server.\n' >&2
  exit 1
fi

SERVER_PORT="${PORT:-8000}"
if [[ ! "$SERVER_PORT" =~ ^[0-9]+$ ]] || (( SERVER_PORT < 1 || SERVER_PORT > 65535 )); then
  printf 'PORT must be a number between 1 and 65535.\n' >&2
  exit 1
fi

printf 'Serving files from %s\n' "$PWD"
printf 'Using Python: %s\n' "$("$SERVER_PYTHON" -c 'import sys; print(sys.executable)')"
exec "$SERVER_PYTHON" -m http.server "$SERVER_PORT" --bind 127.0.0.1
