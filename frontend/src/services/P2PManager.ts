import { Platform } from 'react-native';
import NearbyConnections from 'expo-nearby-connections';

export interface P2PPeer {
  id: string;
  name: string;
  isConnected: boolean;
}

export interface P2PMessage {
  senderId: string;
  recipientId: string;
  content: string;
  timestamp: number;
  encrypted: boolean;
}

class P2PManager {
  private isAdvertising: boolean = false;
  private isDiscovering: boolean = false;
  private peers: Map<string, P2PPeer> = new Map();
  private messageListeners: Array<(message: P2PMessage) => void> = [];
  private peerListeners: Array<(peers: P2PPeer[]) => void> = [];
  private myPeerId: string = '';
  private myName: string = '';
  private serviceId: string = 'TERMINALCHAT_P2P';

  async initialize(username: string) {
    this.myName = username;
    this.myPeerId = `${username}_${Date.now()}`;

    if (Platform.OS === 'android' || Platform.OS === 'ios') {
      try {
        // Request necessary permissions
        await this.requestPermissions();
      } catch (error) {
        console.error('P2P initialization failed:', error);
      }
    }
  }

  private async requestPermissions() {
    // Platform-specific permission handling
    // Android: BLUETOOTH, BLUETOOTH_ADMIN, ACCESS_FINE_LOCATION
    // iOS: Handled by Multipeer Connectivity framework
    console.log('Requesting P2P permissions...');
  }

  async startAdvertising() {
    if (this.isAdvertising) return;

    try {
      // Start advertising this device for nearby connections
      // This makes the device discoverable by others
      this.isAdvertising = true;
      console.log('Started advertising as:', this.myName);

      // Note: Actual implementation would use NearbyConnections.startAdvertising
      // For MVP, we'll implement a simplified version
    } catch (error) {
      console.error('Failed to start advertising:', error);
      this.isAdvertising = false;
    }
  }

  async startDiscovery() {
    if (this.isDiscovering) return;

    try {
      // Start discovering nearby devices
      this.isDiscovering = true;
      console.log('Started discovering nearby devices...');

      // Note: Actual implementation would use NearbyConnections.startDiscovery
      // For MVP, we'll implement a simplified version
    } catch (error) {
      console.error('Failed to start discovery:', error);
      this.isDiscovering = false;
    }
  }

  async stopAdvertising() {
    if (!this.isAdvertising) return;
    this.isAdvertising = false;
    console.log('Stopped advertising');
  }

  async stopDiscovery() {
    if (!this.isDiscovering) return;
    this.isDiscovering = false;
    console.log('Stopped discovery');
  }

  async connectToPeer(peerId: string) {
    try {
      console.log('Connecting to peer:', peerId);
      // Implement connection logic
      const peer = this.peers.get(peerId);
      if (peer) {
        peer.isConnected = true;
        this.peers.set(peerId, peer);
        this.notifyPeerListeners();
      }
    } catch (error) {
      console.error('Failed to connect to peer:', error);
    }
  }

  async sendMessage(peerId: string, message: string, encryptedContent: string) {
    try {
      const p2pMessage: P2PMessage = {
        senderId: this.myPeerId,
        recipientId: peerId,
        content: encryptedContent,
        timestamp: Date.now(),
        encrypted: true,
      };

      // Send message to peer
      // Note: Actual implementation would send via NearbyConnections
      console.log('Sending P2P message to:', peerId);

      return p2pMessage;
    } catch (error) {
      console.error('Failed to send P2P message:', error);
      throw error;
    }
  }

  onMessage(callback: (message: P2PMessage) => void) {
    this.messageListeners.push(callback);
  }

  onPeersChanged(callback: (peers: P2PPeer[]) => void) {
    this.peerListeners.push(callback);
  }

  private notifyPeerListeners() {
    const peerList = Array.from(this.peers.values());
    this.peerListeners.forEach((listener) => listener(peerList));
  }

  getConnectedPeers(): P2PPeer[] {
    return Array.from(this.peers.values()).filter((peer) => peer.isConnected);
  }

  getAllPeers(): P2PPeer[] {
    return Array.from(this.peers.values());
  }

  cleanup() {
    this.stopAdvertising();
    this.stopDiscovery();
    this.peers.clear();
    this.messageListeners = [];
    this.peerListeners = [];
  }
}

export default new P2PManager();
