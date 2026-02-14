from fastapi import FastAPI, APIRouter, HTTPException, Depends, Request
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, field_validator
from typing import List, Optional
from datetime import datetime, timedelta, timezone
from bson import ObjectId
from bson.errors import InvalidId
import socketio
import bcrypt
from jose import jwt, JWTError
import time
from collections import defaultdict

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# Configure logging first
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# JWT Configuration
JWT_SECRET = os.environ.get('JWT_SECRET', os.urandom(32).hex())
JWT_ALGORITHM = "HS256"
JWT_EXPIRATION_HOURS = 24

# CORS Configuration - restrict to actual frontend origins
ALLOWED_ORIGINS = os.environ.get('ALLOWED_ORIGINS', 'http://localhost:8081,http://localhost:19006').split(',')

# Create the main app
app = FastAPI()

# CORS middleware - MUST be added before Socket.IO mount
app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["*"],
)

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")

# Security
security = HTTPBearer(auto_error=False)

# ========== Rate Limiting ==========
class RateLimiter:
    """Simple in-memory rate limiter"""
    def __init__(self, max_requests: int, window_seconds: int):
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self.requests = defaultdict(list)

    def is_allowed(self, key: str) -> bool:
        now = time.time()
        window_start = now - self.window_seconds
        # Clean old entries
        self.requests[key] = [t for t in self.requests[key] if t > window_start]
        if len(self.requests[key]) >= self.max_requests:
            return False
        self.requests[key].append(now)
        return True

# 5 login attempts per minute per IP, 10 registrations per hour per IP
auth_limiter = RateLimiter(max_requests=5, window_seconds=60)
register_limiter = RateLimiter(max_requests=10, window_seconds=3600)

def get_client_ip(request: Request) -> str:
    """Extract client IP from request"""
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


# ========== JWT Helpers ==========
def create_access_token(user_id: str, username: str) -> str:
    """Create a JWT access token"""
    payload = {
        "sub": user_id,
        "username": username,
        "exp": datetime.now(timezone.utc) + timedelta(hours=JWT_EXPIRATION_HOURS),
        "iat": datetime.now(timezone.utc),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def verify_token(token: str) -> dict:
    """Verify and decode a JWT token"""
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        return payload
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid or expired token")


async def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(security)):
    """Dependency to get the authenticated user from JWT"""
    if credentials is None:
        raise HTTPException(status_code=401, detail="Authentication required")
    payload = verify_token(credentials.credentials)
    user_id = payload.get("sub")
    username = payload.get("username")
    if not user_id:
        raise HTTPException(status_code=401, detail="Invalid token payload")
    return {"userId": user_id, "username": username}


# ========== ObjectId Validator ==========
def validate_object_id(id_str: str) -> ObjectId:
    """Validate and convert string to ObjectId, raising 400 on invalid format"""
    try:
        return ObjectId(id_str)
    except (InvalidId, TypeError):
        raise HTTPException(status_code=400, detail="Invalid ID format")


# ========== Pydantic Models ==========
class UserRegister(BaseModel):
    username: str
    password: str
    publicKey: str
    signingKey: str

    @field_validator('username')
    @classmethod
    def validate_username(cls, v):
        v = v.strip()
        if len(v) < 3 or len(v) > 30:
            raise ValueError('Username must be between 3 and 30 characters')
        if not v.isalnum() and '_' not in v and '-' not in v:
            raise ValueError('Username can only contain letters, numbers, underscores, and hyphens')
        return v

    @field_validator('password')
    @classmethod
    def validate_password(cls, v):
        if len(v) < 8:
            raise ValueError('Password must be at least 8 characters')
        return v


class UserLogin(BaseModel):
    username: str
    password: str


class UserMigrate(BaseModel):
    """Request body for migrating legacy users (replaces query params)"""
    username: str
    password: str

    @field_validator('password')
    @classmethod
    def validate_password(cls, v):
        if len(v) < 8:
            raise ValueError('Password must be at least 8 characters')
        return v


class LoginResponse(BaseModel):
    userId: str
    username: str
    createdAt: datetime
    token: str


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


# ========== Socket.IO Setup ==========
sio = socketio.AsyncServer(
    async_mode='asgi',
    cors_allowed_origins=ALLOWED_ORIGINS,
    logger=False,
    engineio_logger=False
)

# Store online users
online_users = {}


@sio.event
async def connect(sid, environ, auth):
    """Handle socket connection with JWT validation"""
    try:
        if not auth:
            logger.warning(f"Socket connection rejected: no auth data")
            await sio.disconnect(sid)
            return False

        token = auth.get('token')
        user_id = auth.get('userId')
        username = auth.get('username')

        # Validate JWT token if provided
        if token:
            try:
                payload = verify_token(token)
                user_id = payload.get('sub')
                username = payload.get('username')
            except HTTPException:
                logger.warning(f"Socket connection rejected: invalid token")
                await sio.disconnect(sid)
                return False

        if not user_id or not username:
            logger.warning(f"Socket connection rejected: missing userId or username")
            await sio.disconnect(sid)
            return False

        # Validate user exists in database
        try:
            user = await db.users.find_one({'_id': ObjectId(user_id)})
            if not user:
                logger.warning(f"Socket connection rejected: user {user_id} not found in database")
                await sio.disconnect(sid)
                return False
        except (InvalidId, TypeError):
            logger.warning(f"Socket connection rejected: invalid userId format")
            await sio.disconnect(sid)
            return False

        # Store user session
        online_users[sid] = {'userId': user_id, 'username': username}

        # Get all online user IDs
        online_user_ids = [user['userId'] for user in online_users.values()]

        # Broadcast updated online users list
        await sio.emit('online_users', online_user_ids)

        logger.info(f"User {username} ({user_id}) connected. Online: {len(online_users)}")
        return True
    except Exception as e:
        logger.error(f"Connection error: {e}")
        return False


@sio.event
async def disconnect(sid):
    """Handle socket disconnection"""
    try:
        user_info = online_users.pop(sid, None)
        if user_info:
            online_user_ids = [user['userId'] for user in online_users.values()]
            await sio.emit('online_users', online_user_ids)
            logger.info(f"User {user_info['username']} disconnected. Online: {len(online_users)}")
    except Exception as e:
        logger.error(f"Disconnect error: {e}")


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
        nonce = data.get('nonce')

        if not recipient_id or not encrypted_content:
            await sio.emit('message_error', {'error': 'Missing required fields'}, room=sid)
            return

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
            'nonce': nonce,
            'timestamp': datetime.now(timezone.utc).timestamp() * 1000,
            'encrypted': True
        }

        # Store message in database
        await db.messages.insert_one({
            **message_data,
            'delivered': recipient_sid is not None,
            'createdAt': datetime.now(timezone.utc)
        })

        # Send to recipient if online
        if recipient_sid:
            await sio.emit('private_message', message_data, room=recipient_sid)
            logger.info(f"Message delivered from {sender_info['userId']} to {recipient_id}")
        else:
            logger.info(f"Message stored for offline user {recipient_id}")

        # Send confirmation back to sender
        await sio.emit('message_sent', {
            'id': message_data['id'],
            'timestamp': message_data['timestamp']
        }, room=sid)

    except Exception as e:
        logger.error(f"Message error: {e}")
        await sio.emit('message_error', {'error': 'Failed to send message'}, room=sid)


# ========== Auth Routes (Public) ==========
@api_router.post("/auth/register", response_model=LoginResponse)
async def register_user(user_data: UserRegister, request: Request):
    """Register new user with password"""
    # Rate limit
    client_ip = get_client_ip(request)
    if not register_limiter.is_allowed(client_ip):
        raise HTTPException(status_code=429, detail="Too many registration attempts. Please try again later.")

    try:
        # Check if user exists
        existing_user = await db.users.find_one({'username': user_data.username})
        if existing_user:
            raise HTTPException(status_code=400, detail="Username already exists")

        # Hash password
        password_hash = bcrypt.hashpw(user_data.password.encode('utf-8'), bcrypt.gensalt())

        # Create new user
        user_doc = {
            'username': user_data.username,
            'passwordHash': password_hash.decode('utf-8'),
            'publicKey': user_data.publicKey,
            'signingKey': user_data.signingKey,
            'createdAt': datetime.now(timezone.utc),
            'lastSeen': datetime.now(timezone.utc)
        }
        result = await db.users.insert_one(user_doc)
        user_id = str(result.inserted_id)

        # Generate JWT token
        token = create_access_token(user_id, user_data.username)

        return LoginResponse(
            userId=user_id,
            username=user_data.username,
            createdAt=user_doc['createdAt'],
            token=token
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Registration error: {e}")
        raise HTTPException(status_code=500, detail="Registration failed. Please try again.")


@api_router.post("/auth/login", response_model=LoginResponse)
async def login_user(login_data: UserLogin, request: Request):
    """Login existing user"""
    # Rate limit
    client_ip = get_client_ip(request)
    if not auth_limiter.is_allowed(client_ip):
        raise HTTPException(status_code=429, detail="Too many login attempts. Please try again later.")

    try:
        user = await db.users.find_one({'username': login_data.username})
        if not user:
            raise HTTPException(status_code=401, detail="Invalid username or password")

        # Check if user has password
        if 'passwordHash' not in user:
            raise HTTPException(
                status_code=400,
                detail="This account was created before passwords were required. Please use the migrate endpoint."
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
            {'$set': {'lastSeen': datetime.now(timezone.utc)}}
        )

        user_id = str(user['_id'])
        token = create_access_token(user_id, user['username'])

        return LoginResponse(
            userId=user_id,
            username=user['username'],
            createdAt=user['createdAt'],
            token=token
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Login error: {e}")
        raise HTTPException(status_code=500, detail="Login failed. Please try again.")


@api_router.post("/auth/migrate-user")
async def migrate_old_user(migrate_data: UserMigrate, request: Request):
    """Add password to existing user without passwordHash - uses request body, not query params"""
    client_ip = get_client_ip(request)
    if not auth_limiter.is_allowed(client_ip):
        raise HTTPException(status_code=429, detail="Too many attempts. Please try again later.")

    try:
        user = await db.users.find_one({'username': migrate_data.username})
        if not user:
            raise HTTPException(status_code=404, detail="User not found")

        if 'passwordHash' in user:
            raise HTTPException(status_code=400, detail="User already has a password")

        # Hash and add password
        password_hash = bcrypt.hashpw(migrate_data.password.encode('utf-8'), bcrypt.gensalt())
        await db.users.update_one(
            {'_id': user['_id']},
            {'$set': {'passwordHash': password_hash.decode('utf-8')}}
        )

        return {"message": "Password added successfully"}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Migration error: {e}")
        raise HTTPException(status_code=500, detail="Migration failed. Please try again.")


# ========== Protected Routes (Require JWT) ==========
@api_router.get("/users", response_model=List[dict])
async def get_users(
    skip: int = 0,
    limit: int = 50,
    current_user: dict = Depends(get_current_user)
):
    """Get all users with pagination (authenticated)"""
    # Clamp limit to prevent abuse
    limit = min(limit, 100)
    try:
        total = await db.users.count_documents({})
        users = await db.users.find().skip(skip).limit(limit).to_list(limit)
        return [
            {
                '_id': str(user['_id']),
                'username': user['username'],
                'lastSeen': user.get('lastSeen', user['createdAt'])
            }
            for user in users
        ]
    except Exception as e:
        logger.error(f"Get users error: {e}")
        raise HTTPException(status_code=500, detail="Failed to retrieve users.")


@api_router.get("/users/{user_id}/public-key", response_model=PublicKeyResponse)
async def get_public_key(user_id: str, current_user: dict = Depends(get_current_user)):
    """Get user's public key (authenticated)"""
    try:
        oid = validate_object_id(user_id)
        user = await db.users.find_one({'_id': oid})
        if not user:
            raise HTTPException(status_code=404, detail="User not found")

        return PublicKeyResponse(
            publicKey=user['publicKey'],
            signingKey=user['signingKey']
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Get public key error: {e}")
        raise HTTPException(status_code=500, detail="Failed to retrieve public key.")


@api_router.get("/messages/{user_id}", response_model=List[dict])
async def get_messages(
    user_id: str,
    other_user_id: str,
    skip: int = 0,
    limit: int = 100,
    current_user: dict = Depends(get_current_user)
):
    """Get messages between two users (authenticated, must be one of the participants)"""
    # Ensure the requester is one of the conversation participants
    if current_user['userId'] != user_id and current_user['userId'] != other_user_id:
        raise HTTPException(status_code=403, detail="You can only access your own conversations")

    limit = min(limit, 500)
    try:
        messages = await db.messages.find({
            '$or': [
                {'senderId': user_id, 'recipientId': other_user_id},
                {'senderId': other_user_id, 'recipientId': user_id}
            ]
        }).sort('timestamp', 1).skip(skip).limit(limit).to_list(limit)

        return [
            {
                'id': msg.get('id', str(msg['_id'])),
                'senderId': msg['senderId'],
                'recipientId': msg['recipientId'],
                'encryptedContent': msg['encryptedContent'],
                'ephemeralPublicKey': msg.get('ephemeralPublicKey', ''),
                'nonce': msg.get('nonce', ''),
                'timestamp': msg['timestamp'],
                'delivered': msg.get('delivered', False)
            }
            for msg in messages
        ]
    except Exception as e:
        logger.error(f"Get messages error: {e}")
        raise HTTPException(status_code=500, detail="Failed to retrieve messages.")


# Health check (public)
@api_router.get("/")
async def root():
    return {"message": "TerminalChat API", "online_users": len(online_users)}


# Include the router in the main app
app.include_router(api_router)

# Mount Socket.IO AFTER CORS middleware is already applied to app
socket_app = socketio.ASGIApp(sio, other_asgi_app=app)


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()


# Export socket_app for uvicorn
app = socket_app
