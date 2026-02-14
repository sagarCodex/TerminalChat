#!/usr/bin/env python3
"""
TerminalChat Backend API and Socket.IO Testing
Tests all backend functionality including REST APIs and Socket.IO messaging
"""

import asyncio
import aiohttp
import socketio
import json
import time
from datetime import datetime
import sys
import os

# Get backend URL from frontend .env file
def get_backend_url():
    try:
        with open('/app/frontend/.env', 'r') as f:
            for line in f:
                if line.startswith('EXPO_PUBLIC_BACKEND_URL='):
                    return line.split('=', 1)[1].strip().strip('"')
        return "http://localhost:8001"  # fallback
    except:
        return "http://localhost:8001"  # fallback

# For Socket.IO, we need to use the local backend URL since we're testing from inside the container
BASE_URL = "http://localhost:8001"
API_URL = f"{BASE_URL}/api"

print(f"Testing backend at: {BASE_URL}")
print(f"API endpoints at: {API_URL}")

class TerminalChatTester:
    def __init__(self):
        self.session = None
        self.test_users = []
        self.socket_clients = []
        
    async def setup(self):
        """Setup test session"""
        self.session = aiohttp.ClientSession()
        
    async def cleanup(self):
        """Cleanup resources"""
        if self.session:
            await self.session.close()
        
        # Disconnect all socket clients
        for client in self.socket_clients:
            try:
                await client.disconnect()
            except:
                pass
    
    async def test_user_registration(self):
        """Test user registration API"""
        print("\n=== Testing User Registration API ===")
        
        test_users_data = [
            {
                "username": "alice_crypto",
                "password": "SecurePass123!",
                "publicKey": "alice_public_key_base64_encoded_data_here",
                "signingKey": "alice_signing_key_base64_encoded_data_here"
            },
            {
                "username": "bob_secure",
                "password": "SecurePass456!",
                "publicKey": "bob_public_key_base64_encoded_data_here",
                "signingKey": "bob_signing_key_base64_encoded_data_here"
            },
            {
                "username": "charlie_terminal",
                "password": "SecurePass789!",
                "publicKey": "charlie_public_key_base64_encoded_data_here",
                "signingKey": "charlie_signing_key_base64_encoded_data_here"
            }
        ]
        
        success_count = 0
        
        for user_data in test_users_data:
            try:
                async with self.session.post(
                    f"{API_URL}/auth/register",
                    json=user_data,
                    headers={"Content-Type": "application/json"}
                ) as response:
                    
                    if response.status == 200:
                        result = await response.json()
                        
                        # Verify response structure (now includes token)
                        required_fields = ['userId', 'username', 'createdAt', 'token']
                        if all(field in result for field in required_fields):
                            print(f"✅ User '{user_data['username']}' registered successfully")
                            print(f"   - User ID: {result['userId']}")
                            print(f"   - Username: {result['username']}")
                            print(f"   - Created: {result['createdAt']}")
                            print(f"   - Token: {result['token'][:20]}...")

                            self.test_users.append({
                                'userId': result['userId'],
                                'username': result['username'],
                                'publicKey': user_data['publicKey'],
                                'signingKey': user_data['signingKey'],
                                'token': result['token'],
                                'password': user_data['password']
                            })
                            success_count += 1
                        else:
                            print(f"❌ User '{user_data['username']}' - Invalid response structure")
                            print(f"   Response: {result}")
                    else:
                        error_text = await response.text()
                        print(f"❌ User '{user_data['username']}' registration failed")
                        print(f"   Status: {response.status}")
                        print(f"   Error: {error_text}")
                        
            except Exception as e:
                print(f"❌ User '{user_data['username']}' registration error: {str(e)}")
        
        # Test duplicate username (should be rejected with 400)
        if self.test_users:
            duplicate_user = {
                "username": self.test_users[0]['username'],
                "password": "AnotherPass123!",
                "publicKey": "updated_public_key_data",
                "signingKey": "updated_signing_key_data"
            }

            try:
                async with self.session.post(
                    f"{API_URL}/auth/register",
                    json=duplicate_user,
                    headers={"Content-Type": "application/json"}
                ) as response:

                    if response.status == 400:
                        print(f"✅ Duplicate username correctly rejected with 400")
                        success_count += 1
                    else:
                        print(f"❌ Duplicate username test failed - Expected 400, got: {response.status}")

            except Exception as e:
                print(f"❌ Duplicate username test error: {str(e)}")

        print(f"\nUser Registration Summary: {success_count}/{len(test_users_data) + 1} tests passed")
        return success_count == len(test_users_data) + 1
    
    async def test_get_users_list(self):
        """Test get users list API (authenticated)"""
        print("\n=== Testing Get Users List API ===")

        if not self.test_users:
            print("❌ No test users available - cannot get auth token")
            return False

        token = self.test_users[0].get('token', '')
        auth_headers = {"Authorization": f"Bearer {token}"}

        try:
            async with self.session.get(f"{API_URL}/users", headers=auth_headers) as response:
                if response.status == 200:
                    users = await response.json()
                    
                    if isinstance(users, list):
                        print(f"✅ Users list retrieved successfully")
                        print(f"   - Total users: {len(users)}")
                        
                        # Verify user structure
                        for user in users[:3]:  # Check first 3 users
                            required_fields = ['_id', 'username', 'lastSeen']
                            if all(field in user for field in required_fields):
                                print(f"   - User: {user['username']} (ID: {user['_id']})")
                            else:
                                print(f"❌ Invalid user structure: {user}")
                                return False
                        
                        return True
                    else:
                        print(f"❌ Invalid response format - expected list, got: {type(users)}")
                        return False
                else:
                    error_text = await response.text()
                    print(f"❌ Get users failed - Status: {response.status}")
                    print(f"   Error: {error_text}")
                    return False
                    
        except Exception as e:
            print(f"❌ Get users list error: {str(e)}")
            return False
    
    async def test_get_public_key(self):
        """Test get public key API (authenticated)"""
        print("\n=== Testing Get Public Key API ===")

        if not self.test_users:
            print("❌ No test users available for public key testing")
            return False

        test_user = self.test_users[0]
        user_id = test_user['userId']
        token = test_user.get('token', '')
        auth_headers = {"Authorization": f"Bearer {token}"}

        try:
            async with self.session.get(f"{API_URL}/users/{user_id}/public-key", headers=auth_headers) as response:
                if response.status == 200:
                    key_data = await response.json()
                    
                    required_fields = ['publicKey', 'signingKey']
                    if all(field in key_data for field in required_fields):
                        print(f"✅ Public key retrieved successfully")
                        print(f"   - User ID: {user_id}")
                        print(f"   - Public Key: {key_data['publicKey'][:50]}...")
                        print(f"   - Signing Key: {key_data['signingKey'][:50]}...")
                        return True
                    else:
                        print(f"❌ Invalid key response structure: {key_data}")
                        return False
                else:
                    error_text = await response.text()
                    print(f"❌ Get public key failed - Status: {response.status}")
                    print(f"   Error: {error_text}")
                    return False
                    
        except Exception as e:
            print(f"❌ Get public key error: {str(e)}")
            return False
    
    async def test_socket_connection(self):
        """Test Socket.IO connection"""
        print("\n=== Testing Socket.IO Connection ===")
        
        if len(self.test_users) < 2:
            print("❌ Need at least 2 users for socket testing")
            return False
        
        try:
            # Create socket client for user1
            user1 = self.test_users[0]
            sio1 = socketio.AsyncClient()
            
            connection_success = False
            online_users_received = False
            
            @sio1.event
            async def connect():
                nonlocal connection_success
                connection_success = True
                print(f"✅ Socket connected for user: {user1['username']}")
            
            @sio1.event
            async def online_users(data):
                nonlocal online_users_received
                online_users_received = True
                print(f"✅ Online users event received: {data}")
            
            @sio1.event
            async def connect_error(data):
                print(f"❌ Socket connection error: {data}")
            
            # Connect with JWT authentication
            auth_data = {
                'userId': user1['userId'],
                'username': user1['username'],
                'token': user1.get('token', '')
            }

            await sio1.connect(BASE_URL, auth=auth_data)
            self.socket_clients.append(sio1)
            
            # Wait for connection
            await asyncio.sleep(2)
            
            if connection_success and online_users_received:
                print("✅ Socket.IO connection test passed")
                return True
            else:
                print(f"❌ Socket.IO connection test failed - Connected: {connection_success}, Online users: {online_users_received}")
                return False
                
        except Exception as e:
            print(f"❌ Socket.IO connection error: {str(e)}")
            return False
    
    async def test_private_messaging(self):
        """Test private messaging via Socket.IO"""
        print("\n=== Testing Private Messaging ===")
        
        if len(self.test_users) < 2:
            print("❌ Need at least 2 users for messaging test")
            return False
        
        try:
            user1 = self.test_users[0]
            user2 = self.test_users[1]
            
            # Create socket clients
            sio1 = socketio.AsyncClient()
            sio2 = socketio.AsyncClient()
            
            message_received = False
            received_message = None
            
            @sio2.event
            async def private_message(data):
                nonlocal message_received, received_message
                message_received = True
                received_message = data
                print(f"✅ Message received by {user2['username']}: {data}")
            
            # Connect both users with JWT tokens
            auth1 = {'userId': user1['userId'], 'username': user1['username'], 'token': user1.get('token', '')}
            auth2 = {'userId': user2['userId'], 'username': user2['username'], 'token': user2.get('token', '')}
            
            await sio1.connect(BASE_URL, auth=auth1)
            await sio2.connect(BASE_URL, auth=auth2)
            
            self.socket_clients.extend([sio1, sio2])
            
            # Wait for connections
            await asyncio.sleep(2)
            
            # Send message from user1 to user2
            test_message = {
                'recipientId': user2['userId'],
                'encryptedContent': 'encrypted_hello_world_message_content',
                'ephemeralPublicKey': 'ephemeral_key_for_this_message',
                'nonce': 'dGVzdF9ub25jZQ=='
            }
            
            await sio1.emit('private_message', test_message)
            
            # Wait for message delivery
            await asyncio.sleep(3)
            
            if message_received and received_message:
                # Verify message structure
                required_fields = ['id', 'senderId', 'recipientId', 'encryptedContent', 'timestamp']
                if all(field in received_message for field in required_fields):
                    print("✅ Private messaging test passed")
                    print(f"   - Message ID: {received_message['id']}")
                    print(f"   - Sender: {received_message['senderId']}")
                    print(f"   - Recipient: {received_message['recipientId']}")
                    print(f"   - Content: {received_message['encryptedContent']}")
                    return True
                else:
                    print(f"❌ Invalid message structure: {received_message}")
                    return False
            else:
                print("❌ Private messaging test failed - message not received")
                return False
                
        except Exception as e:
            print(f"❌ Private messaging error: {str(e)}")
            return False
    
    async def run_all_tests(self):
        """Run all backend tests"""
        print("🚀 Starting TerminalChat Backend Tests")
        print("=" * 50)
        
        await self.setup()
        
        test_results = {}
        
        try:
            # Test REST APIs
            test_results['user_registration'] = await self.test_user_registration()
            test_results['get_users_list'] = await self.test_get_users_list()
            test_results['get_public_key'] = await self.test_get_public_key()
            
            # Test Socket.IO
            test_results['socket_connection'] = await self.test_socket_connection()
            test_results['private_messaging'] = await self.test_private_messaging()
            
        finally:
            await self.cleanup()
        
        # Print summary
        print("\n" + "=" * 50)
        print("🏁 Test Results Summary")
        print("=" * 50)
        
        passed = 0
        total = len(test_results)
        
        for test_name, result in test_results.items():
            status = "✅ PASS" if result else "❌ FAIL"
            print(f"{test_name.replace('_', ' ').title()}: {status}")
            if result:
                passed += 1
        
        print(f"\nOverall: {passed}/{total} tests passed")
        
        if passed == total:
            print("🎉 All backend tests passed!")
            return True
        else:
            print("⚠️  Some backend tests failed")
            return False

async def main():
    """Main test runner"""
    tester = TerminalChatTester()
    success = await tester.run_all_tests()
    return 0 if success else 1

if __name__ == "__main__":
    exit_code = asyncio.run(main())
    sys.exit(exit_code)