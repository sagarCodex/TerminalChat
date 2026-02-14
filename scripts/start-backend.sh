#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
BACKEND_DIR="$SCRIPT_DIR/../backend"

echo "==> Starting TerminalChat backend..."

# Check .env exists
if [ ! -f "$BACKEND_DIR/.env" ]; then
  echo "ERROR: backend/.env not found. Run setup.sh first."
  exit 1
fi

cd "$BACKEND_DIR"

# Activate venv if it exists
if [ -f "$BACKEND_DIR/venv/bin/activate" ]; then
  source "$BACKEND_DIR/venv/bin/activate"
fi

# Start uvicorn
echo "==> Launching uvicorn on 0.0.0.0:8000 ..."
exec python -m uvicorn server:app --host 0.0.0.0 --port 8000 --reload
