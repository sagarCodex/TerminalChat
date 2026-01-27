import React, { createContext, useContext, useEffect, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { useAuth } from './AuthContext';
import ConnectionManager, { ConnectionMode, ConnectionStatus } from '../services/ConnectionManager';
import P2PManager, { P2PPeer, P2PMessage } from '../services/P2PManager';
import OfflineQueue from '../services/OfflineQueue';

const EXPO_PUBLIC_BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

interface HybridMessagingContextType {
  socket: Socket | null;
  connected: boolean;
  connectionStatus: ConnectionStatus;
  onlineUsers: string[];
  nearbyPeers: P2PPeer[];
  sendMessage: (data: any) => Promise<void>;
  queueSize: number;
}

const HybridMessagingContext = createContext<HybridMessagingContextType | undefined>(undefined);

export const HybridMessagingProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>({
    mode: ConnectionMode.OFFLINE,
    isConnected: false,
    hasInternet: false,
    canUseP2P: false,
  });
  const [onlineUsers, setOnlineUsers] = useState<string[]>([]);
  const [nearbyPeers, setNearbyPeers] = useState<P2PPeer[]>([]);
  const [queueSize, setQueueSize] = useState(0);
  const { user } = useAuth();

  // Initialize connection management
  useEffect(() => {
    ConnectionManager.initialize();
    OfflineQueue.initialize();

    // Listen for connection changes
    const handleConnectionChange = (status: ConnectionStatus) => {
      console.log('Connection mode changed:', status.mode);
      setConnectionStatus(status);

      if (status.mode === ConnectionMode.ONLINE && user) {
        // Switch to online mode - establish socket connection
        if (!socket) {
          initializeSocket();
        }
      } else if (status.mode === ConnectionMode.P2P && user) {
        // Switch to P2P mode
        initializeP2P();
      } else {
        // Offline mode - disconnect everything
        if (socket) {
          socket.disconnect();
        }
        P2PManager.stopAdvertising();
        P2PManager.stopDiscovery();
      }
    };

    ConnectionManager.addListener(handleConnectionChange);

    return () => {
      ConnectionManager.removeListener(handleConnectionChange);
      ConnectionManager.cleanup();
    };
  }, [user]);

  const initializeSocket = () => {
    if (!user) return;

    const socketUrl = EXPO_PUBLIC_BACKEND_URL?.replace('/api', '') || 'http://localhost:8001';
    const newSocket = io(socketUrl, {
      transports: ['websocket'],
      reconnection: true,
      reconnectionAttempts: 5,
      auth: {
        userId: user.userId,
        username: user.username,
      },
    });

    newSocket.on('connect', () => {
      console.log('Socket connected (online mode)');
      setConnected(true);
      processOfflineQueue('online');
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
      console.error('Socket connection error:', error);
      // Fall back to P2P if available
      if (connectionStatus.canUseP2P) {
        ConnectionManager.switchToP2P();
      }
    });

    setSocket(newSocket);
  };

  const initializeP2P = async () => {
    if (!user) return;

    try {
      await P2PManager.initialize(user.username);
      await P2PManager.startAdvertising();
      await P2PManager.startDiscovery();

      // Listen for P2P messages
      P2PManager.onMessage((message: P2PMessage) => {
        console.log('Received P2P message:', message);
        // Handle incoming P2P messages
      });

      // Listen for peer changes
      P2PManager.onPeersChanged((peers: P2PPeer[]) => {
        console.log('Nearby peers updated:', peers);
        setNearbyPeers(peers);
      });

      processOfflineQueue('p2p');
    } catch (error) {
      console.error('Failed to initialize P2P:', error);
    }
  };

  const processOfflineQueue = async (mode: 'online' | 'p2p') => {
    const queuedMessages = OfflineQueue.getMessages(mode);
    console.log(`Processing ${queuedMessages.length} queued messages for ${mode} mode`);

    for (const queuedMsg of queuedMessages) {
      try {
        if (mode === 'online' && socket && connected) {
          // Send via socket
          socket.emit('private_message', {
            recipientId: queuedMsg.recipientId,
            encryptedContent: queuedMsg.encryptedContent,
            ephemeralPublicKey: queuedMsg.ephemeralPublicKey,
            encrypted: true,
          });
          await OfflineQueue.removeMessage(queuedMsg.id);
        } else if (mode === 'p2p') {
          // Send via P2P
          await P2PManager.sendMessage(
            queuedMsg.recipientId,
            '',
            queuedMsg.encryptedContent
          );
          await OfflineQueue.removeMessage(queuedMsg.id);
        }
      } catch (error) {
        console.error('Failed to process queued message:', error);
        await OfflineQueue.incrementRetry(queuedMsg.id);
      }
    }

    setQueueSize(OfflineQueue.getQueueSize());
  };

  const sendMessage = async (data: any) => {
    const messageData = {
      recipientId: data.recipientId,
      encryptedContent: data.encryptedContent,
      ephemeralPublicKey: data.ephemeralPublicKey,
      encrypted: data.encrypted || false,
      senderId: user?.userId,
      timestamp: Date.now(),
    };

    if (connectionStatus.mode === ConnectionMode.ONLINE && socket && connected) {
      // Send via socket (online mode)
      socket.emit('private_message', messageData);
    } else if (connectionStatus.mode === ConnectionMode.P2P) {
      // Send via P2P
      const connectedPeers = P2PManager.getConnectedPeers();
      const targetPeer = connectedPeers.find((p) => p.id === data.recipientId);

      if (targetPeer) {
        await P2PManager.sendMessage(data.recipientId, '', data.encryptedContent);
      } else {
        // Queue message for later
        await OfflineQueue.addMessage({
          recipientId: data.recipientId,
          encryptedContent: data.encryptedContent,
          ephemeralPublicKey: data.ephemeralPublicKey,
          timestamp: Date.now(),
          mode: 'p2p',
        });
        setQueueSize(OfflineQueue.getQueueSize());
      }
    } else {
      // Offline - queue message
      await OfflineQueue.addMessage({
        recipientId: data.recipientId,
        encryptedContent: data.encryptedContent,
        ephemeralPublicKey: data.ephemeralPublicKey,
        timestamp: Date.now(),
        mode: connectionStatus.canUseP2P ? 'p2p' : 'online',
      });
      setQueueSize(OfflineQueue.getQueueSize());
      console.log('Message queued for offline delivery');
    }
  };

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (socket) {
        socket.disconnect();
      }
      P2PManager.cleanup();
    };
  }, [socket]);

  return (
    <HybridMessagingContext.Provider
      value={{
        socket,
        connected,
        connectionStatus,
        onlineUsers,
        nearbyPeers,
        sendMessage,
        queueSize,
      }}
    >
      {children}
    </HybridMessagingContext.Provider>
  );
};

export const useHybridMessaging = () => {
  const context = useContext(HybridMessagingContext);
  if (context === undefined) {
    throw new Error('useHybridMessaging must be used within a HybridMessagingProvider');
  }
  return context;
};
