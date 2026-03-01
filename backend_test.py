#!/usr/bin/env python3
"""
TerminalChat Backend API and Socket.IO Testing — Phase 5 Hardened Tests
Covers all REST endpoints, Socket.IO events, bug fix regressions, and improvement validations.
"""

import asyncio
import aiohttp
import socketio
import json
import time
import traceback
import sys

BASE_URL = "http://localhost:8001"
API_URL = f"{BASE_URL}/api"


class TerminalChatTester:
    def __init__(self):
        self.session = None
        self.test_users = []
        self.socket_clients = []
        self.test_prefix = f"t{int(time.time())}_"
        self.passed = 0
        self.failed = 0
        self.test_results = {}

    def _uname(self, base):
        """Generate a unique test username to avoid cross-run collisions."""
        return f"{self.test_prefix}{base}"

    async def setup(self):
        self.session = aiohttp.ClientSession()

    async def cleanup(self):
        for client in self.socket_clients:
            try:
                if client.connected:
                    await client.disconnect()
            except Exception:
                pass
        self.socket_clients.clear()
        if self.session:
            await self.session.close()

    async def _run_test(self, name, coro):
        """Run a single test, capture pass/fail, print result."""
        try:
            await coro()
            self.test_results[name] = True
            self.passed += 1
            return True
        except AssertionError as e:
            print(f"  FAIL: {e}")
            self.test_results[name] = False
            self.failed += 1
            return False
        except Exception as e:
            print(f"  ERROR: {type(e).__name__}: {e}")
            traceback.print_exc()
            self.test_results[name] = False
            self.failed += 1
            return False

    # ------------------------------------------------------------------ #
    #  1. User Registration (core — creates users for downstream tests)
    # ------------------------------------------------------------------ #
    async def test_user_registration(self):
        print("\n--- Test: User Registration ---")

        users_data = [
            {"username": self._uname("alice"),   "password": "testpass123", "publicKey": "alice_pk_b64", "signingKey": "alice_sk_b64"},
            {"username": self._uname("bob"),     "password": "testpass456", "publicKey": "bob_pk_b64",   "signingKey": "bob_sk_b64"},
            {"username": self._uname("charlie"), "password": "testpass789", "publicKey": "charlie_pk_b64", "signingKey": "charlie_sk_b64"},
        ]

        for ud in users_data:
            async with self.session.post(f"{API_URL}/auth/register", json=ud) as resp:
                assert resp.status == 200, f"Registration failed for {ud['username']}: status {resp.status} — {await resp.text()}"
                body = await resp.json()
                assert "userId" in body, f"Missing userId in response for {ud['username']}"
                assert body["username"] == ud["username"]
                assert "createdAt" in body
                self.test_users.append({
                    "userId": body["userId"],
                    "username": ud["username"],
                    "password": ud["password"],
                    "publicKey": ud["publicKey"],
                    "signingKey": ud["signingKey"],
                })
                print(f"  PASS: Registered {ud['username']} (ID: {body['userId']})")

    # ------------------------------------------------------------------ #
    #  2. Duplicate Username Rejected  (was BUG-5 fix)
    # ------------------------------------------------------------------ #
    async def test_duplicate_username_rejected(self):
        print("\n--- Test: Duplicate Username Rejected ---")
        assert self.test_users, "No test users — registration must run first"

        dup = {
            "username": self.test_users[0]["username"],
            "password": "anypassword1",
            "publicKey": "dup_pk",
            "signingKey": "dup_sk",
        }
        async with self.session.post(f"{API_URL}/auth/register", json=dup) as resp:
            assert resp.status == 400, f"Expected 400, got {resp.status}"
            body = await resp.json()
            assert "already exists" in body.get("detail", "").lower(), f"Unexpected detail: {body}"
            print(f"  PASS: Duplicate username rejected with 400")

    # ------------------------------------------------------------------ #
    #  3. Login
    # ------------------------------------------------------------------ #
    async def test_login(self):
        print("\n--- Test: Login ---")
        assert self.test_users, "No test users"
        u = self.test_users[0]

        # Valid login
        async with self.session.post(f"{API_URL}/auth/login", json={"username": u["username"], "password": u["password"]}) as resp:
            assert resp.status == 200, f"Valid login failed: {resp.status}"
            body = await resp.json()
            assert body["userId"] == u["userId"]
            assert body["username"] == u["username"]
            print(f"  PASS: Valid login for {u['username']}")

        # Wrong password
        async with self.session.post(f"{API_URL}/auth/login", json={"username": u["username"], "password": "wrongpw"}) as resp:
            assert resp.status == 401, f"Expected 401 for wrong password, got {resp.status}"
            print(f"  PASS: Wrong password rejected with 401")

        # Non-existent user
        async with self.session.post(f"{API_URL}/auth/login", json={"username": "nonexistent_xyz_999", "password": "any"}) as resp:
            assert resp.status == 401, f"Expected 401 for non-existent user, got {resp.status}"
            print(f"  PASS: Non-existent user rejected with 401")

    # ------------------------------------------------------------------ #
    #  4. Password Validation (FI-3)
    # ------------------------------------------------------------------ #
    async def test_password_validation(self):
        print("\n--- Test: Password Validation (FI-3) ---")

        payload = {"username": self._uname("shortpw"), "password": "12345", "publicKey": "pk", "signingKey": "sk"}
        async with self.session.post(f"{API_URL}/auth/register", json=payload) as resp:
            assert resp.status == 400, f"Expected 400 for short password, got {resp.status}"
            body = await resp.json()
            assert "password" in body.get("detail", "").lower(), f"Error should mention password: {body}"
            print(f"  PASS: Short password (5 chars) rejected — {body['detail']}")

    # ------------------------------------------------------------------ #
    #  5. Username Validation (BUG-1)
    # ------------------------------------------------------------------ #
    async def test_username_validation(self):
        print("\n--- Test: Username Validation (BUG-1) ---")

        cases = [
            ({"username": "",          "password": "testpass1", "publicKey": "pk", "signingKey": "sk"}, "empty username"),
            ({"username": "ab",        "password": "testpass1", "publicKey": "pk", "signingKey": "sk"}, "too short (2 chars)"),
            ({"username": "a" * 31,    "password": "testpass1", "publicKey": "pk", "signingKey": "sk"}, "too long (31 chars)"),
            ({"username": "bad user!", "password": "testpass1", "publicKey": "pk", "signingKey": "sk"}, "special chars (space+!)"),
            ({"username": "bad@user",  "password": "testpass1", "publicKey": "pk", "signingKey": "sk"}, "@ symbol"),
        ]

        for payload, desc in cases:
            async with self.session.post(f"{API_URL}/auth/register", json=payload) as resp:
                assert resp.status in (400, 422), f"Expected 400/422 for {desc}, got {resp.status}"
                print(f"  PASS: {desc} -> {resp.status}")

    # ------------------------------------------------------------------ #
    #  6. Get Users List — includes userId (BUG-2)
    # ------------------------------------------------------------------ #
    async def test_get_users_list(self):
        print("\n--- Test: Get Users List (BUG-2) ---")

        async with self.session.get(f"{API_URL}/users") as resp:
            assert resp.status == 200, f"GET /users failed: {resp.status}"
            users = await resp.json()
            assert isinstance(users, list), "Expected list"
            assert len(users) >= 3, f"Expected >= 3 users, got {len(users)}"
            print(f"  Total users in DB: {len(users)}")

            # Verify structure includes userId (BUG-2 fix)
            for u in users[:5]:
                assert "userId" in u, f"Missing 'userId' in user: {u}"
                assert "_id" in u, f"Missing '_id' in user: {u}"
                assert u["userId"] == u["_id"], f"userId != _id: {u['userId']} vs {u['_id']}"
                assert "username" in u
                assert "lastSeen" in u
            print(f"  PASS: User objects contain both userId and _id (matching)")

    # ------------------------------------------------------------------ #
    #  7. Get Public Key
    # ------------------------------------------------------------------ #
    async def test_get_public_key(self):
        print("\n--- Test: Get Public Key ---")
        assert self.test_users, "No test users"
        uid = self.test_users[0]["userId"]

        async with self.session.get(f"{API_URL}/users/{uid}/public-key") as resp:
            assert resp.status == 200, f"GET public-key failed: {resp.status}"
            body = await resp.json()
            assert "publicKey" in body
            assert "signingKey" in body
            print(f"  PASS: Public key retrieved for {uid}")

    # ------------------------------------------------------------------ #
    #  8. Invalid ObjectId returns 400 (BUG-3)
    # ------------------------------------------------------------------ #
    async def test_invalid_object_id(self):
        print("\n--- Test: Invalid ObjectId Handling (BUG-3) ---")

        bad_ids = ["not_valid", "12345", "xyz"]
        for bid in bad_ids:
            async with self.session.get(f"{API_URL}/users/{bid}/public-key") as resp:
                assert resp.status in (400, 422), f"Expected 400/422 for '{bid}', got {resp.status}"
                print(f"  PASS: '{bid}' -> {resp.status}")

    # ------------------------------------------------------------------ #
    #  9. CORS Headers (BUG-7)
    # ------------------------------------------------------------------ #
    async def test_cors_headers(self):
        print("\n--- Test: CORS Headers (BUG-7) ---")

        headers = {
            "Origin": "http://localhost:3000",
            "Access-Control-Request-Method": "GET",
        }
        async with self.session.options(f"{API_URL}/users", headers=headers) as resp:
            assert resp.status in (200, 204), f"OPTIONS failed: {resp.status}"
            h = resp.headers
            assert "access-control-allow-origin" in {k.lower() for k in h.keys()}, "Missing CORS allow-origin header"
            print(f"  PASS: CORS allow-origin header present")

    # ------------------------------------------------------------------ #
    #  10. Socket.IO Connection
    # ------------------------------------------------------------------ #
    async def test_socket_connection(self):
        print("\n--- Test: Socket.IO Connection ---")
        assert len(self.test_users) >= 2, "Need >= 2 users"

        user = self.test_users[0]
        sio = socketio.AsyncClient()

        connected = asyncio.Event()
        online_received = asyncio.Event()

        @sio.event
        async def connect():
            connected.set()

        @sio.on("online_users")
        async def on_online(data):
            online_received.set()

        await sio.connect(BASE_URL, auth={"userId": user["userId"], "username": user["username"]})
        self.socket_clients.append(sio)

        await asyncio.wait_for(connected.wait(), timeout=5)
        await asyncio.wait_for(online_received.wait(), timeout=5)

        print(f"  PASS: Socket connected, online_users event received for {user['username']}")

    # ------------------------------------------------------------------ #
    #  11. Private Messaging
    # ------------------------------------------------------------------ #
    async def test_private_messaging(self):
        print("\n--- Test: Private Messaging ---")
        assert len(self.test_users) >= 2, "Need >= 2 users"

        user1, user2 = self.test_users[0], self.test_users[1]

        sio1 = socketio.AsyncClient()
        sio2 = socketio.AsyncClient()

        msg_received = asyncio.Event()
        received_data = {}

        @sio2.on("private_message")
        async def on_msg(data):
            received_data.update(data)
            msg_received.set()

        await sio1.connect(BASE_URL, auth={"userId": user1["userId"], "username": user1["username"]})
        await sio2.connect(BASE_URL, auth={"userId": user2["userId"], "username": user2["username"]})
        self.socket_clients.extend([sio1, sio2])

        await asyncio.sleep(1)

        await sio1.emit("private_message", {
            "recipientId": user2["userId"],
            "encryptedContent": "test_encrypted_content",
            "ephemeralPublicKey": "test_ephemeral_key",
        })

        await asyncio.wait_for(msg_received.wait(), timeout=5)

        required = ["id", "senderId", "recipientId", "encryptedContent", "timestamp"]
        for f in required:
            assert f in received_data, f"Missing field '{f}' in received message"
        assert received_data["senderId"] == user1["userId"]
        assert received_data["recipientId"] == user2["userId"]
        print(f"  PASS: Message delivered from {user1['username']} to {user2['username']}")

    # ------------------------------------------------------------------ #
    #  12. message_sent includes clientId (BUG-8)
    # ------------------------------------------------------------------ #
    async def test_message_sent_client_id(self):
        print("\n--- Test: message_sent includes clientId (BUG-8) ---")
        assert len(self.test_users) >= 2, "Need >= 2 users"

        user1, user2 = self.test_users[0], self.test_users[1]
        sio1 = socketio.AsyncClient()
        sio2 = socketio.AsyncClient()

        sent_event = asyncio.Event()
        sent_data = {}

        @sio1.on("message_sent")
        async def on_sent(data):
            sent_data.update(data)
            sent_event.set()

        await sio1.connect(BASE_URL, auth={"userId": user1["userId"], "username": user1["username"]})
        await sio2.connect(BASE_URL, auth={"userId": user2["userId"], "username": user2["username"]})
        self.socket_clients.extend([sio1, sio2])

        await asyncio.sleep(1)

        test_client_id = f"cid_{int(time.time())}"
        await sio1.emit("private_message", {
            "recipientId": user2["userId"],
            "encryptedContent": "clientid_test",
            "ephemeralPublicKey": "eph_key",
            "clientId": test_client_id,
        })

        await asyncio.wait_for(sent_event.wait(), timeout=5)

        assert "clientId" in sent_data, f"clientId missing from message_sent: {sent_data}"
        assert sent_data["clientId"] == test_client_id, f"clientId mismatch: {sent_data['clientId']} != {test_client_id}"
        assert "id" in sent_data, "Server-assigned id missing from message_sent"
        print(f"  PASS: message_sent contains clientId={test_client_id}")

    # ------------------------------------------------------------------ #
    #  13. Offline Message Delivery (FI-2)
    # ------------------------------------------------------------------ #
    async def test_offline_message_delivery(self):
        print("\n--- Test: Offline Message Delivery (FI-2) ---")
        assert len(self.test_users) >= 2, "Need >= 2 users"

        sender, recipient = self.test_users[0], self.test_users[1]

        # Connect sender only (recipient is offline)
        sio_sender = socketio.AsyncClient()
        await sio_sender.connect(BASE_URL, auth={"userId": sender["userId"], "username": sender["username"]})
        self.socket_clients.append(sio_sender)
        await asyncio.sleep(1)

        offline_marker = f"offline_{int(time.time())}"
        await sio_sender.emit("private_message", {
            "recipientId": recipient["userId"],
            "encryptedContent": offline_marker,
            "ephemeralPublicKey": "offline_eph",
            "clientId": f"off_{int(time.time())}",
        })
        await asyncio.sleep(1)

        # Now connect recipient — should receive offline message on connect
        sio_recipient = socketio.AsyncClient()
        delivered_msgs = []
        delivery_event = asyncio.Event()

        @sio_recipient.on("private_message")
        async def on_offline_msg(data):
            delivered_msgs.append(data)
            if data.get("encryptedContent") == offline_marker:
                delivery_event.set()

        await sio_recipient.connect(BASE_URL, auth={"userId": recipient["userId"], "username": recipient["username"]})
        self.socket_clients.append(sio_recipient)

        try:
            await asyncio.wait_for(delivery_event.wait(), timeout=5)
        except asyncio.TimeoutError:
            pass  # Check below

        matched = [m for m in delivered_msgs if m.get("encryptedContent") == offline_marker]
        assert len(matched) >= 1, f"Expected offline message delivery, got {len(matched)} matches out of {len(delivered_msgs)} total messages"
        print(f"  PASS: {len(matched)} offline message(s) delivered on connect")

    # ------------------------------------------------------------------ #
    #  Test Runner
    # ------------------------------------------------------------------ #
    async def run_all_tests(self):
        print(f"Starting TerminalChat Backend Tests")
        print(f"Target: {BASE_URL}")
        print("=" * 60)

        await self.setup()

        try:
            # Phase 1 — REST API tests (create users first)
            await self._run_test("user_registration",          self.test_user_registration)
            await self._run_test("duplicate_username_rejected", self.test_duplicate_username_rejected)
            await self._run_test("login",                      self.test_login)
            await self._run_test("password_validation",        self.test_password_validation)
            await self._run_test("username_validation",        self.test_username_validation)
            await self._run_test("get_users_list",             self.test_get_users_list)
            await self._run_test("get_public_key",             self.test_get_public_key)
            await self._run_test("invalid_object_id",          self.test_invalid_object_id)
            await self._run_test("cors_headers",               self.test_cors_headers)

            # Phase 2 — Socket.IO tests (need registered users)
            await self._run_test("socket_connection",          self.test_socket_connection)

            # Disconnect phase-2 sockets before phase-3 tests
            await self._disconnect_all_sockets()

            await self._run_test("private_messaging",          self.test_private_messaging)
            await self._disconnect_all_sockets()

            await self._run_test("message_sent_client_id",     self.test_message_sent_client_id)
            await self._disconnect_all_sockets()

            await self._run_test("offline_message_delivery",   self.test_offline_message_delivery)

        finally:
            await self.cleanup()

        # Summary
        print("\n" + "=" * 60)
        print("Test Results Summary")
        print("=" * 60)
        total = self.passed + self.failed
        for name, result in self.test_results.items():
            status = "PASS" if result else "FAIL"
            print(f"  [{status}] {name}")
        print(f"\nOverall: {self.passed}/{total} passed, {self.failed} failed")
        return self.failed == 0

    async def _disconnect_all_sockets(self):
        """Disconnect all tracked socket clients between tests."""
        for client in self.socket_clients:
            try:
                if client.connected:
                    await client.disconnect()
            except Exception:
                pass
        self.socket_clients.clear()
        await asyncio.sleep(0.5)


async def main():
    tester = TerminalChatTester()
    success = await tester.run_all_tests()
    return 0 if success else 1


if __name__ == "__main__":
    exit_code = asyncio.run(main())
    sys.exit(exit_code)
