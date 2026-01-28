import React, { createContext, useContext, useEffect, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { useAuth } from './AuthContext';

const EXPO_PUBLIC_BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

interface SocketContextType {
  socket: Socket | null;
  connected: boolean;
  onlineUsers: string[];
  sendMessage: (data: any) => void;
}

const SocketContext = createContext<SocketContextType | undefined>(undefined);

export const SocketProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [onlineUsers, setOnlineUsers] = useState<string[]>([]);
  const { user } = useAuth();

  useEffect(() => {
    if (!user) {
      // Disconnect if user logs out
      if (socket) {
        socket.disconnect();
        setSocket(null);
        setConnected(false);
      }
      return;
    }

    // Initialize socket connection with error handling
    try {
      initializeSocket();
    } catch (error) {
      console.error('Failed to initialize socket:', error);
      // App continues without socket
    }

    return () => {
      if (socket) {
        socket.disconnect();
      }
    };
  }, [user]);

  const initializeSocket = () => {
    if (!user) return;

    try {
      const socketUrl = EXPO_PUBLIC_BACKEND_URL || 'http://localhost:8001';
      console.log('Attempting socket connection to:', socketUrl);
      
      const newSocket = io(socketUrl, {
        path: '/socket.io/',
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionAttempts: 3,
        reconnectionDelay: 2000,
        timeout: 10000,
        auth: {
          userId: user.userId,
          username: user.username,
        },
      });

      newSocket.on('connect', () => {
        console.log('Socket connected');
        setConnected(true);
      });

      newSocket.on('disconnect', () => {
        console.log('Socket disconnected');
        setConnected(false);
      });

      newSocket.on('online_users', (users: string[]) => {
        console.log('Online users:', users);
        setOnlineUsers(users);
      });

      newSocket.on('connect_error', (error) => {
        console.warn('Socket connection failed - app will work in offline mode');
        // Don't block app loading
        setConnected(false);
      });

      newSocket.on('error', (error) => {
        console.warn('Socket error:', error);
      });

      setSocket(newSocket);
    } catch (error) {
      console.error('Socket initialization error:', error);
      // App continues without socket
      setConnected(false);
    }
  };

  const sendMessage = (data: any) => {
    if (socket && connected) {
      socket.emit('private_message', {
        ...data,
        senderId: user?.userId,
        timestamp: Date.now(),
      });
    } else {
      console.error('Socket not connected');
    }
  };

  return (
    <SocketContext.Provider value={{ socket, connected, onlineUsers, sendMessage }}>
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
