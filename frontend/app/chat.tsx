import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useAuth } from '../src/context/AuthContext';
// import { useSocket } from '../src/context/SocketContext'; // Temporarily disabled
import { Ionicons } from '@expo/vector-icons';
import { encryptMessage, decryptMessage } from '../src/utils/crypto';
import ChatStorageService from '../src/services/ChatStorageService';

export default function ChatScreen() {
  const { userId, username } = useLocalSearchParams();
  const [message, setMessage] = useState('');
  const [messages, setMessages] = useState<any[]>([]);
  const [cursorVisible, setCursorVisible] = useState(true);
  const { user } = useAuth();
  // const { socket, sendMessage: socketSendMessage } = useSocket(); // Temporarily disabled
  const socket = null; // Temporary placeholder
  const router = useRouter();
  const flatListRef = useRef<FlatList>(null);

  // Load chat history from local storage on mount
  useEffect(() => {
    loadChatHistory();
  }, [userId, user]);

  const loadChatHistory = async () => {
    if (!user || !userId) return;
    
    try {
      const storedMessages = await ChatStorageService.loadMessages(user.userId, userId as string);
      if (storedMessages.length > 0) {
        setMessages(storedMessages);
        console.log(`Loaded ${storedMessages.length} messages from storage`);
      }
    } catch (error) {
      console.error('Failed to load chat history:', error);
    }
  };

  // Blinking cursor
  useEffect(() => {
    const interval = setInterval(() => {
      setCursorVisible((prev) => !prev);
    }, 530);
    return () => clearInterval(interval);
  }, []);

  // Listen for incoming messages
  useEffect(() => {
    if (!socket) return;

    const handleMessage = async (data: any) => {
      // Check if message is for this conversation
      if (data.senderId === userId || data.recipientId === userId) {
        try {
          // Decrypt message if it's from the other user
          let decryptedText = data.text;
          if (data.senderId === userId && data.encrypted) {
            decryptedText = await decryptMessage(
              data.encryptedContent,
              data.ephemeralPublicKey,
              data.senderId
            );
          }

          const newMessage = {
            id: data.id || Date.now().toString(),
            text: decryptedText,
            senderId: data.senderId,
            timestamp: data.timestamp || Date.now(),
            delivered: true,
          };

          setMessages((prev) => [...prev, newMessage]);
        } catch (error) {
          console.error('Failed to decrypt message:', error);
        }
      }
    };

    socket.on('private_message', handleMessage);

    return () => {
      socket.off('private_message', handleMessage);
    };
  }, [socket, userId]);

  const handleSend = async () => {
    if (!message.trim() || !user) return;

    const messageText = message.trim();
    setMessage('');

    try {
      // Encrypt the message
      const { encryptedContent, ephemeralPublicKey } = await encryptMessage(
        messageText,
        userId as string
      );

      const newMessage = {
        id: Date.now().toString(),
        text: messageText,
        senderId: user.userId,
        recipientId: userId as string,
        timestamp: Date.now(),
        delivered: false,
        encryptedContent,
        ephemeralPublicKey,
      };

      // Add to local messages immediately
      setMessages((prev) => [...prev, newMessage]);

      // Save to local storage
      await ChatStorageService.addMessage(user.userId, userId as string, newMessage);
      console.log('Message saved to local storage');

      // Send via socket (temporarily disabled - will implement HTTP polling)
      // socketSendMessage({
      //   recipientId: userId,
      //   encryptedContent,
      //   ephemeralPublicKey,
      //   encrypted: true,
      // });

      console.log('Message queued (Socket.IO temporarily disabled)');

      // Mark as delivered after a short delay (simulate)
      setTimeout(async () => {
        setMessages((prev) =>
          prev.map((msg) => (msg.id === newMessage.id ? { ...msg, delivered: true } : msg))
        );
        // Update in storage
        await ChatStorageService.updateMessage(user.userId, userId as string, newMessage.id, {
          delivered: true,
        });
      }, 500);
    } catch (error) {
      console.error('Failed to send message:', error);
      Alert.alert('Error', 'Failed to send message. Please try again.');
    }
  };

  const handleClearChat = () => {
    Alert.alert(
      'Clear Chat History',
      'Are you sure you want to delete all messages in this conversation? This cannot be undone.',
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: async () => {
            if (!user) return;
            try {
              await ChatStorageService.clearConversation(user.userId, userId as string);
              setMessages([]);
              console.log('Chat history cleared');
            } catch (error) {
              console.error('Failed to clear chat:', error);
              Alert.alert('Error', 'Failed to clear chat history');
            }
          },
        },
      ]
    );
  };

  const formatTimestamp = (timestamp: number) => {
    const date = new Date(timestamp);
    return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  };

  const renderMessage = ({ item }: any) => {
    const isOwn = item.senderId === user?.userId;
    const displayName = isOwn ? user?.username : username;

    return (
      <View style={styles.messageContainer}>
        <Text style={styles.messageHeader}>
          <Text style={styles.messageUser}>{displayName}@terminal</Text>
          <Text style={styles.messageTime}> [{formatTimestamp(item.timestamp)}]</Text>
          {isOwn && (
            <Text style={styles.deliveryStatus}>
              {item.delivered ? ' ✓✓' : ' ✓'}
            </Text>
          )}
        </Text>
        <Text style={styles.messageText}>$ {item.text}</Text>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardView}
        keyboardVerticalOffset={0}
      >
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
            <Ionicons name="arrow-back" size={24} color="#00FF00" />
          </TouchableOpacity>
          <View style={styles.headerInfo}>
            <Text style={styles.headerTitle}>{username}@terminal</Text>
            <Text style={styles.headerSubtitle}>End-to-end encrypted</Text>
          </View>
          <TouchableOpacity onPress={handleClearChat} style={styles.clearButton}>
            <Ionicons name="trash-outline" size={20} color="#FF5F56" />
          </TouchableOpacity>
        </View>

        {/* Messages */}
        <FlatList
          ref={flatListRef}
          data={messages}
          renderItem={renderMessage}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.messagesContainer}
          onContentSizeChange={() => flatListRef.current?.scrollToEnd()}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>
                <Text style={styles.prompt}>system@terminal:~$ </Text>
                Session initialized
              </Text>
              <Text style={styles.emptyText}>
                <Text style={styles.prompt}>system@terminal:~$ </Text>
                Encryption: ChaCha20-Poly1305
              </Text>
              <Text style={styles.emptyText}>
                <Text style={styles.prompt}>system@terminal:~$ </Text>
                Key exchange: X25519
              </Text>
              <Text style={styles.emptySubtext}>Start typing to send a message...</Text>
            </View>
          }
        />

        {/* Input */}
        <View style={styles.inputContainer}>
          <View style={styles.inputRow}>
            <Text style={styles.inputPrompt}>{user?.username}@terminal:~$ </Text>
            <TextInput
              style={styles.input}
              value={message}
              onChangeText={setMessage}
              placeholder="type_message"
              placeholderTextColor="#006400"
              multiline
              maxLength={500}
              onSubmitEditing={handleSend}
            />
            {!message && (
              <Text style={[styles.cursor, { opacity: cursorVisible ? 1 : 0 }]}>▊</Text>
            )}
          </View>
          <TouchableOpacity
            style={[styles.sendButton, !message.trim() && styles.sendButtonDisabled]}
            onPress={handleSend}
            disabled={!message.trim()}
          >
            <Ionicons name="send" size={20} color="#00FF00" />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  keyboardView: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#00FF00',
    gap: 12,
  },
  backButton: {
    padding: 4,
  },
  clearButton: {
    padding: 8,
  },
  headerInfo: {
    flex: 1,
  },
  headerTitle: {
    fontFamily: 'SpaceMono',
    fontSize: 14,
    color: '#00FF00',
    fontWeight: 'bold',
  },
  headerSubtitle: {
    fontFamily: 'SpaceMono',
    fontSize: 10,
    color: '#FFFFFF',
    marginTop: 2,
  },
  clearButton: {
    padding: 4,
  },
  messagesContainer: {
    padding: 16,
    gap: 12,
  },
  messageContainer: {
    marginBottom: 8,
  },
  messageHeader: {
    fontFamily: 'SpaceMono',
    fontSize: 11,
    marginBottom: 4,
  },
  messageUser: {
    color: '#00FF00',
  },
  messageTime: {
    color: '#666666',
  },
  deliveryStatus: {
    color: '#00FF00',
    fontSize: 10,
  },
  messageText: {
    fontFamily: 'SpaceMono',
    fontSize: 13,
    color: '#FFFFFF',
    lineHeight: 20,
  },
  emptyContainer: {
    paddingVertical: 48,
    gap: 8,
  },
  emptyText: {
    fontFamily: 'SpaceMono',
    fontSize: 12,
    color: '#FFFFFF',
  },
  prompt: {
    color: '#00FF00',
  },
  emptySubtext: {
    fontFamily: 'SpaceMono',
    fontSize: 11,
    color: '#666666',
    marginTop: 16,
  },
  inputContainer: {
    flexDirection: 'row',
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#00FF00',
    gap: 8,
  },
  inputRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#00FF00',
    padding: 12,
    backgroundColor: '#001100',
  },
  inputPrompt: {
    fontFamily: 'SpaceMono',
    fontSize: 12,
    color: '#00FF00',
  },
  input: {
    flex: 1,
    fontFamily: 'SpaceMono',
    fontSize: 12,
    color: '#00FF00',
    marginLeft: 8,
    maxHeight: 100,
  },
  cursor: {
    fontFamily: 'SpaceMono',
    fontSize: 12,
    color: '#00FF00',
    marginLeft: 4,
  },
  sendButton: {
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#00FF00',
    padding: 12,
    backgroundColor: '#001100',
  },
  sendButtonDisabled: {
    opacity: 0.3,
  },
});
