import AsyncStorage from '@react-native-async-storage/async-storage';

const QUEUE_KEY = '@terminal_chat_offline_queue';

export interface QueuedMessage {
  id: string;
  recipientId: string;
  encryptedContent: string;
  ephemeralPublicKey: string;
  timestamp: number;
  retryCount: number;
  mode: 'online' | 'p2p';
}

class OfflineQueue {
  private queue: QueuedMessage[] = [];

  async initialize() {
    try {
      const storedQueue = await AsyncStorage.getItem(QUEUE_KEY);
      if (storedQueue) {
        this.queue = JSON.parse(storedQueue);
      }
    } catch (error) {
      console.error('Failed to load offline queue:', error);
    }
  }

  async addMessage(message: Omit<QueuedMessage, 'id' | 'retryCount'>) {
    const queuedMessage: QueuedMessage = {
      ...message,
      id: `queued_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      retryCount: 0,
    };

    this.queue.push(queuedMessage);
    await this.saveQueue();
    return queuedMessage;
  }

  async removeMessage(messageId: string) {
    this.queue = this.queue.filter((msg) => msg.id !== messageId);
    await this.saveQueue();
  }

  async incrementRetry(messageId: string) {
    const message = this.queue.find((msg) => msg.id === messageId);
    if (message) {
      message.retryCount++;
      await this.saveQueue();
    }
  }

  getMessages(mode?: 'online' | 'p2p'): QueuedMessage[] {
    if (mode) {
      return this.queue.filter((msg) => msg.mode === mode);
    }
    return [...this.queue];
  }

  async clearQueue() {
    this.queue = [];
    await this.saveQueue();
  }

  private async saveQueue() {
    try {
      await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(this.queue));
    } catch (error) {
      console.error('Failed to save offline queue:', error);
    }
  }

  getQueueSize(): number {
    return this.queue.length;
  }
}

export default new OfflineQueue();
