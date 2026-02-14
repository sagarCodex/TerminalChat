#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────
# TerminalChat — Launch backend + frontend together
# Press Ctrl+C to stop both servers
# ─────────────────────────────────────────────────────────────
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
BACKEND_DIR="$ROOT_DIR/backend"
FRONTEND_DIR="$ROOT_DIR/frontend"

GREEN='\033[0;32m'
CYAN='\033[0;36m'
RED='\033[0;31m'
NC='\033[0m'

BACKEND_PID=""
FRONTEND_PID=""

cleanup() {
  echo ""
  echo -e "${CYAN}[INFO]${NC}  Shutting down..."
  [ -n "$BACKEND_PID" ]  && kill "$BACKEND_PID"  2>/dev/null && echo "  Stopped backend  (PID $BACKEND_PID)"
  [ -n "$FRONTEND_PID" ] && kill "$FRONTEND_PID" 2>/dev/null && echo "  Stopped frontend (PID $FRONTEND_PID)"
  # Kill any child processes
  jobs -p | xargs -r kill 2>/dev/null || true
  echo -e "${GREEN}[ OK ]${NC}  All servers stopped."
  exit 0
}
trap cleanup SIGINT SIGTERM EXIT

# ─── Pre-flight checks ───
if [ ! -f "$BACKEND_DIR/.env" ]; then
  echo -e "${RED}[FAIL]${NC}  backend/.env not found. Run ./setup.sh first."
  exit 1
fi
if [ ! -f "$FRONTEND_DIR/.env" ]; then
  echo -e "${RED}[FAIL]${NC}  frontend/.env not found. Run ./setup.sh first."
  exit 1
fi

# ─── Start backend ───
echo -e "${CYAN}[INFO]${NC}  Starting backend server..."
(
  cd "$BACKEND_DIR"
  if [ -f "venv/bin/activate" ]; then
    source venv/bin/activate
  fi
  python -m uvicorn server:app --host 0.0.0.0 --port 8000 --reload 2>&1 | sed 's/^/  [backend]  /'
) &
BACKEND_PID=$!

# Give backend a moment to bind the port
sleep 2

# ─── Start frontend ───
echo -e "${CYAN}[INFO]${NC}  Starting frontend dev server..."
(
  cd "$FRONTEND_DIR"
  npx expo start --tunnel 2>&1 | sed 's/^/  [frontend] /'
) &
FRONTEND_PID=$!

echo ""
echo -e "${GREEN}=========================================="
echo "   Both servers running!"
echo "==========================================${NC}"
echo ""
echo "  Backend:  http://0.0.0.0:8000"
echo "  Frontend: Scan the QR code from the Expo output above"
echo ""
echo "  Press Ctrl+C to stop both servers."
echo ""

# Wait for either process to exit
wait -n "$BACKEND_PID" "$FRONTEND_PID" 2>/dev/null || true
