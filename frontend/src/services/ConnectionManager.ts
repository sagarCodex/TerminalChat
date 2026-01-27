import NetInfo from '@react-native-community/netinfo';
import { Platform } from 'react-native';

export enum ConnectionMode {
  ONLINE = 'online',
  P2P = 'p2p',
  OFFLINE = 'offline',
}

export interface ConnectionStatus {
  mode: ConnectionMode;
  isConnected: boolean;
  hasInternet: boolean;
  canUseP2P: boolean;
}

class ConnectionManager {
  private currentMode: ConnectionMode = ConnectionMode.OFFLINE;
  private listeners: Array<(status: ConnectionStatus) => void> = [];
  private unsubscribeNetInfo: (() => void) | null = null;

  initialize() {
    // Listen for network changes
    this.unsubscribeNetInfo = NetInfo.addEventListener((state) => {
      this.handleNetworkChange(state.isConnected || false, state.isInternetReachable || false);
    });

    // Check initial state
    NetInfo.fetch().then((state) => {
      this.handleNetworkChange(state.isConnected || false, state.isInternetReachable || false);
    });
  }

  private handleNetworkChange(isConnected: boolean, hasInternet: boolean) {
    let newMode: ConnectionMode;

    if (hasInternet && isConnected) {
      // Full internet connectivity - use online mode
      newMode = ConnectionMode.ONLINE;
    } else if (isConnected && !hasInternet) {
      // Local network only - try P2P
      newMode = ConnectionMode.P2P;
    } else {
      // No connection - offline mode
      newMode = ConnectionMode.OFFLINE;
    }

    if (newMode !== this.currentMode) {
      this.currentMode = newMode;
      this.notifyListeners();
    }
  }

  getStatus(): ConnectionStatus {
    return {
      mode: this.currentMode,
      isConnected: this.currentMode !== ConnectionMode.OFFLINE,
      hasInternet: this.currentMode === ConnectionMode.ONLINE,
      canUseP2P: Platform.OS === 'android' || Platform.OS === 'ios',
    };
  }

  switchToP2P() {
    this.currentMode = ConnectionMode.P2P;
    this.notifyListeners();
  }

  switchToOnline() {
    this.currentMode = ConnectionMode.ONLINE;
    this.notifyListeners();
  }

  addListener(callback: (status: ConnectionStatus) => void) {
    this.listeners.push(callback);
  }

  removeListener(callback: (status: ConnectionStatus) => void) {
    this.listeners = this.listeners.filter((listener) => listener !== callback);
  }

  private notifyListeners() {
    const status = this.getStatus();
    this.listeners.forEach((listener) => listener(status));
  }

  cleanup() {
    if (this.unsubscribeNetInfo) {
      this.unsubscribeNetInfo();
    }
    this.listeners = [];
  }
}

export default new ConnectionManager();
