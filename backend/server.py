from fastapi import FastAPI, APIRouter, HTTPException
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel
from typing import List, Optional
from datetime import datetime
from bson import ObjectId
from bson.errors import InvalidId
import socketio
import bcrypt
import re

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# Socket.IO setup
sio = socketio.AsyncServer(
    async_mode='asgi',
    cors_allowed_origins='*',
    logger=False,
    engineio_logger=False
)

# Create the main app
app = FastAPI()

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")

# Pydantic Models
class UserRegister(BaseModel):
    username: str
    password: str
    publicKey: str
    signingKey: str

class UserLogin(BaseModel):
    username: str
    password: str

class UserResponse(BaseModel):
    userId: str
    username: str
    createdAt: datetime

class PublicKeyResponse(BaseModel):
    publicKey: str
    signingKey: str

class MessageSend(BaseModel):
    recipientId: str
    encryptedContent: str
    ephemeralPublicKey: str

# Store online users
online_users = {}

# Socket.IO events
@sio.event
async def connect(sid, environ, auth):
    """Handle socket connection"""
    try:
        user_id = auth.get('userId')
        username = auth.get('username')
        
        if not user_id:
            await sio.disconnect(sid)
            return False
        
        # Store user session
        online_users[sid] = {'userId': user_id, 'username': username}

        # Get all online user IDs
        online_user_ids = [user['userId'] for user in online_users.values()]

        # Broadcast updated online users list
        await sio.emit('online_users', online_user_ids)

        # Deliver any stored offline messages
        try:
            pending_messages = await db.messages.find({
                'recipientId': user_id,
                'delivered': False
            }).sort('timestamp', 1).to_list(100)

            for msg in pending_messages:
                message_data = {
                    'id': msg.get('id', str(msg['_id'])),
                    'senderId': msg['senderId'],
                    'recipientId': msg['recipientId'],
                    'encryptedContent': msg['encryptedContent'],
                    'ephemeralPublicKey': msg['ephemeralPublicKey'],
                    'timestamp': msg['timestamp'],
                    'encrypted': True
                }
                await sio.emit('private_message', message_data, room=sid)
                await db.messages.update_one(
                    {'_id': msg['_id']},
                    {'$set': {'delivered': True}}
                )

            if pending_messages:
                logging.info(f"Delivered {len(pending_messages)} offline messages to {username}")
        except Exception as e:
            logging.error(f"Offline message delivery error: {e}")

        logging.info(f"User {username} ({user_id}) connected. Online: {len(online_users)}")
        return True
    except Exception as e:
        logging.error(f"Connection error: {e}")
        return False

@sio.event
async def disconnect(sid):
    """Handle socket disconnection"""
    try:
        user_info = online_users.pop(sid, None)
        if user_info:
            # Get all online user IDs
            online_user_ids = [user['userId'] for user in online_users.values()]
            
            # Broadcast updated online users list
            await sio.emit('online_users', online_user_ids)
            
            logging.info(f"User {user_info['username']} disconnected. Online: {len(online_users)}")
    except Exception as e:
        logging.error(f"Disconnect error: {e}")

@sio.event
async def private_message(sid, data):
    """Handle private message"""
    try:
        sender_info = online_users.get(sid)
        if not sender_info:
            return
        
        recipient_id = data.get('recipientId')
        encrypted_content = data.get('encryptedContent')
        ephemeral_public_key = data.get('ephemeralPublicKey')
        client_id = data.get('clientId')  # Client-provided ID for delivery tracking
        
        # Find recipient's socket ID
        recipient_sid = None
        for sock_id, user_info in online_users.items():
            if user_info['userId'] == recipient_id:
                recipient_sid = sock_id
                break
        
        # Prepare message
        message_data = {
            'id': str(ObjectId()),
            'senderId': sender_info['userId'],
            'recipientId': recipient_id,
            'encryptedContent': encrypted_content,
            'ephemeralPublicKey': ephemeral_public_key,
            'timestamp': datetime.now().timestamp() * 1000,
            'encrypted': True
        }
        
        # Store message in database
        await db.messages.insert_one({
            **message_data,
            'delivered': recipient_sid is not None,
            'createdAt': datetime.now()
        })
        
        # Send to recipient if online
        if recipient_sid:
            await sio.emit('private_message', message_data, room=recipient_sid)
            logging.info(f"Message delivered to {recipient_id}")
        else:
            logging.info(f"Message stored for offline user {recipient_id}")
        
        # Send confirmation back to sender (include clientId so client can match)
        await sio.emit('message_sent', {'id': message_data['id'], 'clientId': client_id}, room=sid)
        
    except Exception as e:
        logging.error(f"Message error: {e}")
        await sio.emit('message_error', {'error': str(e)}, room=sid)

# REST API Routes
@api_router.post("/auth/register", response_model=UserResponse)
async def register_user(user_data: UserRegister):
    """Register new user with password"""
    try:
        # Validate username
        username = user_data.username.strip()
        if not username or len(username) < 3:
            raise HTTPException(status_code=400, detail="Username must be at least 3 characters")
        if len(username) > 30:
            raise HTTPException(status_code=400, detail="Username must be at most 30 characters")
        if not re.match(r'^[a-zA-Z0-9_]+$', username):
            raise HTTPException(status_code=400, detail="Username can only contain letters, numbers, and underscores")

        # Validate password
        if len(user_data.password) < 6:
            raise HTTPException(status_code=400, detail="Password must be at least 6 characters")

        # Check if user exists
        existing_user = await db.users.find_one({'username': username})

        if existing_user:
            raise HTTPException(status_code=400, detail="Username already exists")

        # Hash password
        password_hash = bcrypt.hashpw(user_data.password.encode('utf-8'), bcrypt.gensalt())
        
        # Create new user
        user_doc = {
            'username': username,
            'passwordHash': password_hash.decode('utf-8'),
            'publicKey': user_data.publicKey,
            'signingKey': user_data.signingKey,
            'createdAt': datetime.now(),
            'lastSeen': datetime.now()
        }
        result = await db.users.insert_one(user_doc)
        
        return UserResponse(
            userId=str(result.inserted_id),
            username=username,
            createdAt=user_doc['createdAt']
        )
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Registration error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.post("/auth/login", response_model=UserResponse)
async def login_user(login_data: UserLogin):
    """Login existing user"""
    try:
        # Find user
        user = await db.users.find_one({'username': login_data.username})
        
        if not user:
            raise HTTPException(status_code=401, detail="Invalid username or password")
        
        # Check if user has password (for users created before password feature)
        if 'passwordHash' not in user:
            raise HTTPException(
                status_code=400, 
                detail="This account was created before passwords were required. Please create a new account."
            )
        
        # Verify password
        password_match = bcrypt.checkpw(
            login_data.password.encode('utf-8'),
            user['passwordHash'].encode('utf-8')
        )
        
        if not password_match:
            raise HTTPException(status_code=401, detail="Invalid username or password")
        
        # Update last seen
        await db.users.update_one(
            {'_id': user['_id']},
            {'$set': {'lastSeen': datetime.now()}}
        )
        
        return UserResponse(
            userId=str(user['_id']),
            username=user['username'],
            createdAt=user['createdAt']
        )
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Login error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.get("/users", response_model=List[dict])
async def get_users():
    """Get all users"""
    try:
        users = await db.users.find().to_list(1000)
        return [
            {
                'userId': str(user['_id']),
                '_id': str(user['_id']),
                'username': user['username'],
                'lastSeen': user.get('lastSeen', user['createdAt'])
            }
            for user in users
        ]
    except Exception as e:
        logging.error(f"Get users error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.get("/users/{user_id}/public-key", response_model=PublicKeyResponse)
async def get_public_key(user_id: str):
    """Get user's public key"""
    try:
        obj_id = ObjectId(user_id)
    except (InvalidId, Exception):
        raise HTTPException(status_code=400, detail="Invalid user ID format")

    try:
        user = await db.users.find_one({'_id': obj_id})
        if not user:
            raise HTTPException(status_code=404, detail="User not found")

        return PublicKeyResponse(
            publicKey=user['publicKey'],
            signingKey=user['signingKey']
        )
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Get public key error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.get("/messages/{user_id}", response_model=List[dict])
async def get_messages(user_id: str, other_user_id: str):
    """Get messages between two users"""
    try:
        messages = await db.messages.find({
            '$or': [
                {'senderId': user_id, 'recipientId': other_user_id},
                {'senderId': other_user_id, 'recipientId': user_id}
            ]
        }).sort('timestamp', 1).to_list(1000)
        
        return [
            {
                'id': msg.get('id', str(msg['_id'])),
                'senderId': msg['senderId'],
                'recipientId': msg['recipientId'],
                'encryptedContent': msg['encryptedContent'],
                'ephemeralPublicKey': msg['ephemeralPublicKey'],
                'timestamp': msg['timestamp'],
                'delivered': msg.get('delivered', False)
            }
            for msg in messages
        ]
    except Exception as e:
        logging.error(f"Get messages error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

# Health check
@api_router.get("/")
async def root():
    return {"message": "TerminalChat API", "online_users": len(online_users)}

@api_router.post("/auth/migrate-user")
async def migrate_old_user(username: str, password: str):
    """Add password to existing user without passwordHash"""
    try:
        user = await db.users.find_one({'username': username})
        if not user:
            raise HTTPException(status_code=404, detail="User not found")
        
        if 'passwordHash' in user:
            raise HTTPException(status_code=400, detail="User already has a password")
        
        # Hash and add password
        password_hash = bcrypt.hashpw(password.encode('utf-8'), bcrypt.gensalt())
        await db.users.update_one(
            {'_id': user['_id']},
            {'$set': {'passwordHash': password_hash.decode('utf-8')}}
        )
        
        return {"message": "Password added successfully"}
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Migration error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

# CORS middleware (must be added before Socket.IO mount)
app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include the router in the main app
app.include_router(api_router)

# Mount Socket.IO
socket_app = socketio.ASGIApp(sio, other_asgi_app=app)

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()

# Export socket_app for uvicorn
# For supervisord compatibility, keep app as the main export
# but mount socket.io on it
app = socket_app
