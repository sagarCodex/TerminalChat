# TerminalChat

A retro terminal-themed messaging app with end-to-end encryption, built with React Native (Expo) and Python (FastAPI + Socket.IO).

## Tech Stack

**Backend**
- Python 3.10+ / FastAPI / Uvicorn
- python-socketio (async ASGI)
- MongoDB via Motor (async driver)
- bcrypt for password hashing

**Frontend**
- React Native / Expo SDK 54 / TypeScript
- Socket.IO Client (real-time messaging)
- Expo Router (file-based routing)
- AsyncStorage (local message persistence)

## Prerequisites

- Python 3.10 or later
- Node.js 18 or later
- MongoDB 6.0 or later (running on `localhost:27017`)
- Yarn (for frontend package management)

## Setup & Run

### Backend

```bash
cd backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
```

Create `backend/.env` if it does not exist:

```
MONGO_URL=mongodb://localhost:27017
DB_NAME=terminalchat
```

Start the server:

```bash
uvicorn server:app --host 0.0.0.0 --port 8001 --reload
```

The backend runs at `http://localhost:8001`.

### Frontend

```bash
cd frontend
yarn install
```

Create `frontend/.env` if it does not exist:

```
EXPO_PUBLIC_BACKEND_URL=http://localhost:8001
```

Start the dev server:

```bash
npx expo start
```

- Press **i** for iOS Simulator
- Press **a** for Android Emulator
- Scan the QR code with Expo Go on a physical device

> **Tip:** On a physical device use your machine's LAN IP instead of `localhost` in both `.env` files (e.g. `http://192.168.1.100:8001`).

### Running Tests

With the backend running on port 8001:

```bash
python backend_test.py
```

All 13 tests should pass. Exit code is `0` on success, `1` on any failure.

## Project Structure

```
TerminalChat/
├── backend/
│   ├── server.py            # FastAPI + Socket.IO server
│   ├── .env                 # MongoDB connection config
│   └── requirements.txt     # Python dependencies
├── frontend/
│   ├── app/
│   │   ├── _layout.tsx      # Root layout with providers
│   │   ├── index.tsx        # Login / register screen
│   │   ├── contacts.tsx     # Contacts list screen
│   │   └── chat.tsx         # Chat screen
│   ├── src/
│   │   ├── context/
│   │   │   ├── AuthContext.tsx    # Auth state management
│   │   │   └── SocketContext.tsx  # Socket.IO client provider
│   │   ├── services/
│   │   │   └── ChatStorageService.ts  # Local message persistence
│   │   └── utils/
│   │       └── crypto.ts    # Encryption utilities
│   └── .env                 # Backend URL config
├── backend_test.py          # Backend API + Socket.IO tests
└── README.md
```

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/auth/register` | Register a new user (username, password, keys) |
| POST | `/api/auth/login` | Login with username + password |
| GET | `/api/users` | List all registered users |
| GET | `/api/users/:id/public-key` | Get a user's public key |
| GET | `/api/messages/:id?other_user_id=...` | Message history between two users |

## Socket.IO Events

| Event | Direction | Description |
|-------|-----------|-------------|
| `connect` | Client -> Server | Authenticate with `{userId, username}` |
| `online_users` | Server -> Client | Broadcast list of online user IDs |
| `private_message` | Bidirectional | Send/receive encrypted messages |
| `message_sent` | Server -> Client | Delivery confirmation with `{id, clientId}` |

## Known Issues

1. **MVP Encryption** — Messages use simplified base64 encoding. Real libsodium-based encryption is planned for a future iteration.
2. **No User Deletion API** — Test users accumulate in the database. The test suite uses timestamped usernames to avoid collisions.
3. **Socket Reconnection** — On mobile devices with poor network connectivity, socket reconnection can be slow.
4. **Legacy Users** — Users created before the password feature lack a `passwordHash` field. Use the `/api/auth/migrate-user` endpoint to add a password.

## Troubleshooting

**Backend won't start**
- Verify MongoDB is running: `mongosh --eval "db.runCommand({ping:1})"`
- Check port 8001 is available: `lsof -i :8001`
- Ensure all pip dependencies are installed: `pip install -r requirements.txt`

**Frontend can't connect to backend**
- Confirm `EXPO_PUBLIC_BACKEND_URL` in `frontend/.env` matches the backend address.
- On physical devices use your machine's LAN IP, not `localhost`.
- Verify CORS is enabled (it is by default).

**Tests fail**
- Ensure the backend is running before running tests.
- Check MongoDB connectivity.
- If timeout errors occur, increase the `asyncio.sleep` / `wait_for` durations in `backend_test.py`.

**Expo build errors**
- Clear Metro cache: `npx expo start --clear`
- Reinstall dependencies: `rm -rf node_modules && yarn install`
