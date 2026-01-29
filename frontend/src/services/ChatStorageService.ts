import AsyncStorage from '@react-native-async-storage/async-storage';

const MESSAGES_KEY_PREFIX = '@terminal_chat_messages_';

export type MessageType = 'text' | 'image' | 'file' | 'contact';

export interface StoredMessage {
  id: string;
  text: string;
  senderId: string;
  recipientId: string;
  timestamp: number;
  delivered: boolean;
  encryptedContent?: string;
  ephemeralPublicKey?: string;
  messageType?: MessageType;
  // For images
  imageUri?: string;
  imageBase64?: string;
  // For files
  fileName?: string;
  fileSize?: number;
  fileType?: string;
  fileBase64?: string;
  // For contacts
  contactUserId?: string;
  contactUsername?: string;
  contactPublicKey?: string;
}

class ChatStorageService {
  // Get conversation key for two users
  private getConversationKey(userId1: string, userId2: string): string {
    // Sort IDs to ensure same key regardless of order
    const sortedIds = [userId1, userId2].sort();
    return `${MESSAGES_KEY_PREFIX}${sortedIds[0]}_${sortedIds[1]}`;
  }

  // Save messages for a conversation
  async saveMessages(userId1: string, userId2: string, messages: StoredMessage[]): Promise<void> {
    try {
      const key = this.getConversationKey(userId1, userId2);
      await AsyncStorage.setItem(key, JSON.stringify(messages));
    } catch (error) {
      console.error('Failed to save messages:', error);
    }
  }

  // Load messages for a conversation
  async loadMessages(userId1: string, userId2: string): Promise<StoredMessage[]> {
    try {
      const key = this.getConversationKey(userId1, userId2);
      const data = await AsyncStorage.getItem(key);
      if (data) {
        return JSON.parse(data);
      }
      return [];
    } catch (error) {
      console.error('Failed to load messages:', error);
      return [];
    }
  }

  // Add a single message to a conversation
  async addMessage(userId1: string, userId2: string, message: StoredMessage): Promise<void> {
    try {
      const existingMessages = await this.loadMessages(userId1, userId2);
      // Check if message already exists (avoid duplicates)
      const messageExists = existingMessages.some(msg => msg.id === message.id);
      if (!messageExists) {
        existingMessages.push(message);
        await this.saveMessages(userId1, userId2, existingMessages);
      }
    } catch (error) {
      console.error('Failed to add message:', error);
    }
  }

  // Update a message (e.g., delivery status)
  async updateMessage(
    userId1: string,
    userId2: string,
    messageId: string,
    updates: Partial<StoredMessage>
  ): Promise<void> {
    try {
      const messages = await this.loadMessages(userId1, userId2);
      const index = messages.findIndex(msg => msg.id === messageId);
      if (index !== -1) {
        messages[index] = { ...messages[index], ...updates };
        await this.saveMessages(userId1, userId2, messages);
      }
    } catch (error) {
      console.error('Failed to update message:', error);
    }
  }

  // Clear all messages for a conversation
  async clearConversation(userId1: string, userId2: string): Promise<void> {
    try {
      const key = this.getConversationKey(userId1, userId2);
      await AsyncStorage.removeItem(key);
    } catch (error) {
      console.error('Failed to clear conversation:', error);
    }
  }

  // Get all conversation keys (for future use - list all chats)
  async getAllConversations(): Promise<string[]> {
    try {
      const allKeys = await AsyncStorage.getAllKeys();
      return allKeys.filter(key => key.startsWith(MESSAGES_KEY_PREFIX));
    } catch (error) {
      console.error('Failed to get conversations:', error);
      return [];
    }
  }

  // Clear all conversations (for logout or reset)
  async clearAllConversations(): Promise<void> {
    try {
      const conversationKeys = await this.getAllConversations();
      await AsyncStorage.multiRemove(conversationKeys);
    } catch (error) {
      console.error('Failed to clear all conversations:', error);
    }
  }

  // Get message count for a conversation
  async getMessageCount(userId1: string, userId2: string): Promise<number> {
    try {
      const messages = await this.loadMessages(userId1, userId2);
      return messages.length;
    } catch (error) {
      console.error('Failed to get message count:', error);
      return 0;
    }
  }
}

export default new ChatStorageService();
