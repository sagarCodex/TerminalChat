import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { io, Socket } from 'socket.io-client';
import { useAuth } from './AuthContext';

const EXPO_PUBLIC_BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

interface IncomingMessage {
  id: string;
  senderId: string;
  recipientId: string;
  encryptedContent: string;
  ephemeralPublicKey: string;
  nonce: string;
  timestamp: number;
  encrypted: boolean;
}

interface MessageSentConfirmation {
  id: string;
  timestamp: number;
}

interface SocketContextType {
  socket: Socket | null;
  connected: boolean;
  onlineUsers: string[];
  sendMessage: (data: {
    recipientId: string;
    encryptedContent: string;
    ephemeralPublicKey: string;
    nonce: string;
  }) => void;
  onPrivateMessage: (callback: (msg: IncomingMessage) => void) => void;
  offPrivateMessage: (callback: (msg: IncomingMessage) => void) => void;
  onMessageSent: (callback: (data: MessageSentConfirmation) => void) => void;
  offMessageSent: (callback: (data: MessageSentConfirmation) => void) => void;
}

const SocketContext = createContext<SocketContextType | undefined>(undefined);

export const SocketProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [onlineUsers, setOnlineUsers] = useState<string[]>([]);
  const { user } = useAuth();
  const messageListeners = useRef<Set<(msg: IncomingMessage) => void>>(new Set());
  const sentListeners = useRef<Set<(data: MessageSentConfirmation) => void>>(new Set());

  useEffect(() => {
    if (!user) {
      // Disconnect if user logs out
      if (socket) {
        socket.disconnect();
        setSocket(null);
        setConnected(false);
        setOnlineUsers([]);
      }
      return;
    }

    // Initialize socket connection
    const socketUrl = EXPO_PUBLIC_BACKEND_URL || 'http://localhost:8001';

    const newSocket = io(socketUrl, {
      path: '/socket.io/',
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 5,
      reconnectionDelay: 2000,
      timeout: 10000,
      auth: {
        userId: user.userId,
        username: user.username,
        token: user.token,
      },
    });

    newSocket.on('connect', () => {
      setConnected(true);
    });

    newSocket.on('disconnect', () => {
      setConnected(false);
    });

    newSocket.on('online_users', (users: string[]) => {
      setOnlineUsers(users);
    });

    newSocket.on('private_message', (msg: IncomingMessage) => {
      messageListeners.current.forEach((cb) => cb(msg));
    });

    newSocket.on('message_sent', (data: MessageSentConfirmation) => {
      sentListeners.current.forEach((cb) => cb(data));
    });

    newSocket.on('connect_error', () => {
      setConnected(false);
    });

    setSocket(newSocket);

    return () => {
      newSocket.disconnect();
    };
  }, [user]);

  const sendMessage = useCallback(
    (data: {
      recipientId: string;
      encryptedContent: string;
      ephemeralPublicKey: string;
      nonce: string;
    }) => {
      if (socket && connected) {
        socket.emit('private_message', {
          ...data,
          senderId: user?.userId,
          timestamp: Date.now(),
        });
      }
    },
    [socket, connected, user?.userId]
  );

  const onPrivateMessage = useCallback((callback: (msg: IncomingMessage) => void) => {
    messageListeners.current.add(callback);
  }, []);

  const offPrivateMessage = useCallback((callback: (msg: IncomingMessage) => void) => {
    messageListeners.current.delete(callback);
  }, []);

  const onMessageSent = useCallback((callback: (data: MessageSentConfirmation) => void) => {
    sentListeners.current.add(callback);
  }, []);

  const offMessageSent = useCallback((callback: (data: MessageSentConfirmation) => void) => {
    sentListeners.current.delete(callback);
  }, []);

  return (
    <SocketContext.Provider
      value={{
        socket,
        connected,
        onlineUsers,
        sendMessage,
        onPrivateMessage,
        offPrivateMessage,
        onMessageSent,
        offMessageSent,
      }}
    >
      {children}
    </SocketContext.Provider>
  );
};

export const useSocket = () => {
  const context = useContext(SocketContext);
  if (context === undefined) {
    throw new Error('useSocket must be used within a SocketProvider');
  }
  return context;
};
