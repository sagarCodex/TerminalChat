#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
FRONTEND_DIR="$SCRIPT_DIR/../frontend"

echo "==> Starting TerminalChat frontend..."

# Check .env exists
if [ ! -f "$FRONTEND_DIR/.env" ]; then
  echo "ERROR: frontend/.env not found. Run setup.sh first."
  exit 1
fi

cd "$FRONTEND_DIR"

# Install deps if node_modules missing
if [ ! -d "node_modules" ]; then
  echo "==> Installing frontend dependencies (yarn)..."
  yarn install
fi

# Start Expo with tunnel so any device on any network can connect
echo "==> Launching Expo dev server (tunnel mode)..."
exec npx expo start --tunnel
