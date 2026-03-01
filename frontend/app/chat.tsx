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
  Image,
  Modal,
  Dimensions,
  Pressable,
  Animated,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useAuth } from '../src/context/AuthContext';
import { useSocket } from '../src/context/SocketContext';
import { Ionicons } from '@expo/vector-icons';
import { encryptMessage, decryptMessage } from '../src/utils/crypto';
import ChatStorageService, { MessageType } from '../src/services/ChatStorageService';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

export default function ChatScreen() {
  const params = useLocalSearchParams();
  const { userId, username } = params;
  const [message, setMessage] = useState('');
  const [messages, setMessages] = useState<any[]>([]);
  const [cursorVisible, setCursorVisible] = useState(true);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [pendingAttachment, setPendingAttachment] = useState<any>(null);
  const [inputFocused, setInputFocused] = useState(false);
  const { user } = useAuth();
  const { socket, connected, sendMessage: socketSendMessage } = useSocket();
  const router = useRouter();
  const flatListRef = useRef<FlatList>(null);

  // Animated values for attachment menu
  const menuSlide = useRef(new Animated.Value(0)).current;

  // Check if we're returning with a shared contact
  useEffect(() => {
    if (params.shareContact === 'true' && params.contactUserId) {
      setPendingAttachment({
        type: 'contact',
        data: {
          text: `\u{1F464} ${params.contactUsername}`,
          contactUserId: params.contactUserId,
          contactUsername: params.contactUsername,
          contactPublicKey: params.contactPublicKey || '',
        },
      });
      router.setParams({
        shareContact: undefined,
        contactUserId: undefined,
        contactUsername: undefined,
        contactPublicKey: undefined,
      });
    }
  }, [params.shareContact]);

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

  // Animate attachment menu
  useEffect(() => {
    Animated.timing(menuSlide, {
      toValue: showAttachMenu ? 1 : 0,
      duration: 200,
      useNativeDriver: true,
    }).start();
  }, [showAttachMenu]);

  // Listen for incoming messages and delivery confirmations via Socket.IO
  useEffect(() => {
    if (!socket || !user) return;

    const handleIncomingMessage = async (data: any) => {
      if (data.senderId === userId || data.recipientId === userId) {
        let plainText = data.encryptedContent || '';
        try {
          plainText = await decryptMessage(
            data.encryptedContent,
            data.ephemeralPublicKey,
            data.senderId
          );
        } catch {
          // Fallback to raw content if decryption fails
        }

        const incomingMsg = {
          id: data.id,
          text: plainText,
          senderId: data.senderId,
          recipientId: data.recipientId,
          timestamp: data.timestamp,
          delivered: true,
          encryptedContent: data.encryptedContent,
          ephemeralPublicKey: data.ephemeralPublicKey,
          messageType: 'text' as MessageType,
        };
        setMessages((prev) => {
          if (prev.some((m) => m.id === incomingMsg.id)) return prev;
          return [...prev, incomingMsg];
        });
        await ChatStorageService.addMessage(user.userId, userId as string, incomingMsg);
      }
    };

    const handleMessageSent = async (data: { id: string; clientId?: string }) => {
      const matchId = data.clientId || data.id;
      setMessages((prev) =>
        prev.map((msg) => (msg.id === matchId ? { ...msg, delivered: true } : msg))
      );
      await ChatStorageService.updateMessage(user.userId, userId as string, matchId, {
        delivered: true,
      });
    };

    socket.on('private_message', handleIncomingMessage);
    socket.on('message_sent', handleMessageSent);

    return () => {
      socket.off('private_message', handleIncomingMessage);
      socket.off('message_sent', handleMessageSent);
    };
  }, [socket, user, userId]);

  const handleSend = async () => {
    if (!user) return;
    if (pendingAttachment) {
      const { type, data } = pendingAttachment;
      await sendMessage(type, data);
      setPendingAttachment(null);
      return;
    }
    if (!message.trim()) return;
    await sendMessage('text');
  };

  const sendMessage = async (messageType: MessageType = 'text', additionalData?: any) => {
    try {
      const messageText = messageType === 'text' ? message.trim() : '';
      const contentToEncrypt = messageType === 'text' ? messageText : JSON.stringify(additionalData);
      const { encryptedContent, ephemeralPublicKey } = await encryptMessage(
        contentToEncrypt,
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
        messageType,
        ...additionalData,
      };

      setMessages((prev) => [...prev, newMessage]);
      setMessage('');
      await ChatStorageService.addMessage(user.userId, userId as string, newMessage);

      if (connected) {
        socketSendMessage({
          clientId: newMessage.id,
          recipientId: userId as string,
          encryptedContent,
          ephemeralPublicKey,
        });
      }
    } catch (error) {
      console.error('Failed to send message:', error);
      Alert.alert('Error', 'Failed to send message. Please try again.');
    }
  };

  const handleImagePick = async (fromCamera: boolean) => {
    setShowAttachMenu(false);
    try {
      const permission = fromCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!permission.granted) {
        Alert.alert('Permission Required', 'Please allow access to continue');
        return;
      }

      const result = fromCamera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7, base64: true })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7, base64: true });

      if (!result.canceled && result.assets[0].base64) {
        setPendingAttachment({
          type: 'image',
          data: {
            text: '\u{1F4F7} Image',
            imageBase64: result.assets[0].base64,
            imageUri: result.assets[0].uri,
          },
        });
      }
    } catch (error) {
      console.error('Image picker error:', error);
      Alert.alert('Error', 'Failed to pick image');
    }
  };

  const handleFilePick = async () => {
    setShowAttachMenu(false);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
      });

      if (!result.canceled && result.assets[0]) {
        const file = result.assets[0];
        try {
          const response = await fetch(file.uri);
          const blob = await response.blob();
          const reader = new FileReader();
          reader.readAsDataURL(blob);
          reader.onloadend = () => {
            const base64data = reader.result as string;
            const fileBase64 = base64data.split(',')[1];
            setPendingAttachment({
              type: 'file',
              data: {
                text: `\u{1F4C4} ${file.name}`,
                fileName: file.name,
                fileSize: file.size || 0,
                fileType: file.mimeType,
                fileBase64,
              },
            });
          };
          reader.onerror = () => { throw new Error('Failed to read file'); };
        } catch (readError) {
          console.error('Failed to read file:', readError);
          Alert.alert('Error', 'Failed to read file content');
        }
      }
    } catch (error) {
      console.error('File picker error:', error);
      Alert.alert('Error', 'Failed to pick file');
    }
  };

  const handleClearChat = () => {
    Alert.alert(
      'Clear Chat History',
      'Are you sure you want to delete all messages? This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: async () => {
            if (!user) return;
            try {
              await ChatStorageService.clearConversation(user.userId, userId as string);
              setMessages([]);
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

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  };

  const isSendDisabled = !message.trim() && !pendingAttachment;

  const renderMessage = ({ item }: any) => {
    const isOwn = item.senderId === user?.userId;
    const displayName = isOwn ? user?.username : username;

    return (
      <View style={[styles.messageContainer, isOwn && styles.messageOwn]}>
        {/* Message header */}
        <View style={styles.messageHeaderRow}>
          <Text style={styles.messageUser}>{displayName}</Text>
          <Text style={styles.messageTime}>{formatTimestamp(item.timestamp)}</Text>
          {isOwn && (
            <View style={[
              styles.deliveryBadge,
              item.delivered && styles.deliveryBadgeDelivered,
            ]}>
              <Text style={[
                styles.deliveryText,
                item.delivered && styles.deliveryTextDelivered,
              ]}>
                {item.delivered ? 'delivered' : 'sending'}
              </Text>
            </View>
          )}
        </View>

        {/* Text Message */}
        {item.messageType === 'text' || !item.messageType ? (
          <Text style={styles.messageText}>{item.text}</Text>
        ) : null}

        {/* Image Message */}
        {item.messageType === 'image' && item.imageBase64 ? (
          <TouchableOpacity
            onPress={() => setSelectedImage(`data:image/jpeg;base64,${item.imageBase64}`)}
            activeOpacity={0.8}
          >
            <Image
              source={{ uri: `data:image/jpeg;base64,${item.imageBase64}` }}
              style={styles.imagePreview}
              resizeMode="cover"
            />
          </TouchableOpacity>
        ) : null}

        {/* File Message */}
        {item.messageType === 'file' ? (
          <View style={styles.fileContainer}>
            <View style={styles.fileIconWrap}>
              <Ionicons name="document-outline" size={20} color="#00FF00" />
            </View>
            <View style={styles.fileInfo}>
              <Text style={styles.fileName} numberOfLines={1}>{item.fileName}</Text>
              <Text style={styles.fileSize}>{formatFileSize(item.fileSize || 0)}</Text>
            </View>
          </View>
        ) : null}

        {/* Contact Message */}
        {item.messageType === 'contact' ? (
          <View style={styles.contactCard}>
            <View style={styles.contactAvatar}>
              <Ionicons name="person" size={20} color="#00FF00" />
            </View>
            <View style={styles.contactInfo}>
              <Text style={styles.contactName}>{item.contactUsername}</Text>
              <Text style={styles.contactLabel}>Terminal User</Text>
            </View>
          </View>
        ) : null}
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
          <Pressable
            onPress={() => router.back()}
            style={({ pressed }) => [styles.backButton, pressed && styles.backButtonPressed]}
          >
            <Ionicons name="arrow-back" size={22} color="#00FF00" />
          </Pressable>
          <View style={styles.headerInfo}>
            <Text style={styles.headerTitle}>{username}</Text>
            <View style={styles.headerMeta}>
              <Ionicons name="lock-closed" size={10} color={connected ? '#00AA00' : '#444444'} />
              <Text style={[styles.headerSubtitle, !connected && styles.headerDisconnected]}>
                {connected ? 'encrypted' : 'reconnecting...'}
              </Text>
            </View>
          </View>
          <Pressable
            onPress={handleClearChat}
            style={({ pressed }) => [styles.clearButton, pressed && styles.clearButtonPressed]}
          >
            <Ionicons name="trash-outline" size={18} color="#FF5F56" />
          </Pressable>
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
              <View style={styles.emptyIconRow}>
                <Ionicons name="chatbubbles-outline" size={32} color="#1a1a1a" />
              </View>
              <Text style={styles.emptyText}>
                <Text style={styles.prompt}>~$ </Text>
                Session with {username} initialized
              </Text>
              <Text style={styles.emptySubtext}>Send a message to start chatting</Text>
            </View>
          }
        />

        {/* Input Area */}
        <View style={styles.inputContainer}>
          {/* Attachment Preview */}
          {pendingAttachment && (
            <View style={styles.attachmentPreview}>
              {pendingAttachment.type === 'image' && (
                <View style={styles.previewRow}>
                  <Image
                    source={{ uri: `data:image/jpeg;base64,${pendingAttachment.data.imageBase64}` }}
                    style={styles.previewImage}
                    resizeMode="cover"
                  />
                  <View style={styles.previewMeta}>
                    <Text style={styles.previewLabel}>Image ready to send</Text>
                  </View>
                  <Pressable onPress={() => setPendingAttachment(null)} style={styles.previewRemove}>
                    <Ionicons name="close-circle" size={22} color="#FF5F56" />
                  </Pressable>
                </View>
              )}
              {pendingAttachment.type === 'file' && (
                <View style={styles.previewRow}>
                  <Ionicons name="document-outline" size={28} color="#00FF00" />
                  <View style={styles.previewMeta}>
                    <Text style={styles.previewLabel} numberOfLines={1}>{pendingAttachment.data.fileName}</Text>
                    <Text style={styles.previewSize}>{formatFileSize(pendingAttachment.data.fileSize || 0)}</Text>
                  </View>
                  <Pressable onPress={() => setPendingAttachment(null)} style={styles.previewRemove}>
                    <Ionicons name="close-circle" size={22} color="#FF5F56" />
                  </Pressable>
                </View>
              )}
              {pendingAttachment.type === 'contact' && (
                <View style={styles.previewRow}>
                  <Ionicons name="person-outline" size={28} color="#00FF00" />
                  <View style={styles.previewMeta}>
                    <Text style={styles.previewLabel}>{pendingAttachment.data.contactUsername}</Text>
                    <Text style={styles.previewSize}>Contact card</Text>
                  </View>
                  <Pressable onPress={() => setPendingAttachment(null)} style={styles.previewRemove}>
                    <Ionicons name="close-circle" size={22} color="#FF5F56" />
                  </Pressable>
                </View>
              )}
            </View>
          )}

          {/* Text Input Row */}
          <View style={[styles.inputRow, inputFocused && styles.inputRowFocused]}>
            <Text style={styles.inputPrompt}>{'>'} </Text>
            <TextInput
              style={styles.input}
              value={message}
              onChangeText={setMessage}
              placeholder="type a message..."
              placeholderTextColor="#333333"
              multiline
              maxLength={500}
              onSubmitEditing={handleSend}
              editable={!pendingAttachment}
              onFocus={() => setInputFocused(true)}
              onBlur={() => setInputFocused(false)}
            />
            {!message && !pendingAttachment && !inputFocused && (
              <Text style={[styles.cursor, { opacity: cursorVisible ? 1 : 0 }]}>{'\u2588'}</Text>
            )}
          </View>

          {/* Action Buttons */}
          <View style={styles.buttonRow}>
            <Pressable
              style={({ pressed }) => [
                styles.attachButton,
                pressed && styles.attachButtonPressed,
                !!pendingAttachment && styles.attachButtonDisabled,
              ]}
              onPress={() => setShowAttachMenu(!showAttachMenu)}
              disabled={!!pendingAttachment}
            >
              <Ionicons
                name="add-circle-outline"
                size={20}
                color={pendingAttachment ? '#222222' : '#00AA00'}
              />
              <Text style={[
                styles.attachButtonText,
                !!pendingAttachment && styles.attachButtonTextDisabled,
              ]}>
                Attach
              </Text>
            </Pressable>

            <Pressable
              style={({ pressed }) => [
                styles.sendButton,
                isSendDisabled && styles.sendButtonDisabled,
                pressed && !isSendDisabled && styles.sendButtonPressed,
              ]}
              onPress={handleSend}
              disabled={isSendDisabled}
            >
              <Ionicons
                name="arrow-up"
                size={18}
                color={isSendDisabled ? '#222222' : '#000000'}
              />
              <Text style={[
                styles.sendButtonText,
                isSendDisabled && styles.sendButtonTextDisabled,
              ]}>
                Send
              </Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>

      {/* Attachment Menu Overlay */}
      {showAttachMenu && (
        <Pressable style={styles.attachOverlay} onPress={() => setShowAttachMenu(false)}>
          <Animated.View
            style={[
              styles.attachMenu,
              {
                transform: [{
                  translateY: menuSlide.interpolate({
                    inputRange: [0, 1],
                    outputRange: [100, 0],
                  }),
                }],
                opacity: menuSlide,
              },
            ]}
          >
            <Text style={styles.attachMenuTitle}>Attach</Text>
            <View style={styles.attachGrid}>
              <Pressable
                style={({ pressed }) => [styles.attachOption, pressed && styles.attachOptionPressed]}
                onPress={() => handleImagePick(false)}
              >
                <View style={styles.attachIconWrap}>
                  <Ionicons name="image-outline" size={24} color="#00FF00" />
                </View>
                <Text style={styles.attachText}>Gallery</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.attachOption, pressed && styles.attachOptionPressed]}
                onPress={() => handleImagePick(true)}
              >
                <View style={styles.attachIconWrap}>
                  <Ionicons name="camera-outline" size={24} color="#00FF00" />
                </View>
                <Text style={styles.attachText}>Camera</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.attachOption, pressed && styles.attachOptionPressed]}
                onPress={handleFilePick}
              >
                <View style={styles.attachIconWrap}>
                  <Ionicons name="document-outline" size={24} color="#00FF00" />
                </View>
                <Text style={styles.attachText}>File</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.attachOption, pressed && styles.attachOptionPressed]}
                onPress={() => {
                  setShowAttachMenu(false);
                  router.push({ pathname: '/contacts', params: { shareMode: 'true', chatUserId: userId } });
                }}
              >
                <View style={styles.attachIconWrap}>
                  <Ionicons name="person-outline" size={24} color="#00FF00" />
                </View>
                <Text style={styles.attachText}>Contact</Text>
              </Pressable>
            </View>
          </Animated.View>
        </Pressable>
      )}

      {/* Image Viewer Modal */}
      <Modal visible={!!selectedImage} transparent onRequestClose={() => setSelectedImage(null)}>
        <Pressable style={styles.modalContainer} onPress={() => setSelectedImage(null)}>
          <Pressable style={styles.modalClose} onPress={() => setSelectedImage(null)}>
            <Ionicons name="close" size={28} color="#FFFFFF" />
          </Pressable>
          {selectedImage && (
            <Image source={{ uri: selectedImage }} style={styles.fullImage} resizeMode="contain" />
          )}
        </Pressable>
      </Modal>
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
  // --- Header ---
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#1a1a1a',
    gap: 10,
  },
  backButton: {
    padding: 8,
    borderRadius: 4,
  },
  backButtonPressed: {
    backgroundColor: 'rgba(0, 255, 0, 0.1)',
  },
  clearButton: {
    padding: 8,
    borderRadius: 4,
  },
  clearButtonPressed: {
    backgroundColor: 'rgba(255, 95, 86, 0.1)',
  },
  headerInfo: {
    flex: 1,
  },
  headerTitle: {
    fontFamily: 'SpaceMono',
    fontSize: 15,
    color: '#00FF00',
    fontWeight: 'bold',
  },
  headerMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  headerSubtitle: {
    fontFamily: 'SpaceMono',
    fontSize: 11,
    color: '#00AA00',
  },
  headerDisconnected: {
    color: '#666666',
  },

  // --- Messages ---
  messagesContainer: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  messageContainer: {
    marginBottom: 16,
    paddingLeft: 12,
    borderLeftWidth: 2,
    borderLeftColor: '#1a1a1a',
  },
  messageOwn: {
    borderLeftColor: '#003300',
  },
  messageHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  messageUser: {
    fontFamily: 'SpaceMono',
    fontSize: 12,
    color: '#00CC00',
    fontWeight: 'bold',
  },
  messageTime: {
    fontFamily: 'SpaceMono',
    fontSize: 10,
    color: '#444444',
  },
  deliveryBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  deliveryBadgeDelivered: {
    backgroundColor: 'rgba(0, 255, 0, 0.08)',
  },
  deliveryText: {
    fontFamily: 'SpaceMono',
    fontSize: 9,
    color: '#555555',
  },
  deliveryTextDelivered: {
    color: '#00AA00',
  },
  messageText: {
    fontFamily: 'SpaceMono',
    fontSize: 13,
    color: '#DDDDDD',
    lineHeight: 20,
  },
  imagePreview: {
    width: SCREEN_WIDTH * 0.55,
    height: SCREEN_WIDTH * 0.55,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#1a1a1a',
    marginTop: 6,
  },
  fileContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: '#0a0a0a',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#1a1a1a',
    marginTop: 6,
  },
  fileIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0, 255, 0, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileInfo: {
    flex: 1,
  },
  fileName: {
    fontFamily: 'SpaceMono',
    fontSize: 12,
    color: '#00FF00',
  },
  fileSize: {
    fontFamily: 'SpaceMono',
    fontSize: 10,
    color: '#555555',
    marginTop: 2,
  },
  contactCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: '#0a0a0a',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#1a1a1a',
    marginTop: 6,
  },
  contactAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0, 255, 0, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  contactInfo: {
    flex: 1,
  },
  contactName: {
    fontFamily: 'SpaceMono',
    fontSize: 13,
    color: '#00FF00',
    fontWeight: 'bold',
  },
  contactLabel: {
    fontFamily: 'SpaceMono',
    fontSize: 10,
    color: '#555555',
    marginTop: 2,
  },

  // --- Empty State ---
  emptyContainer: {
    paddingVertical: 64,
    alignItems: 'center',
    gap: 12,
  },
  emptyIconRow: {
    marginBottom: 8,
  },
  emptyText: {
    fontFamily: 'SpaceMono',
    fontSize: 12,
    color: '#666666',
  },
  prompt: {
    color: '#00AA00',
    fontWeight: 'bold',
  },
  emptySubtext: {
    fontFamily: 'SpaceMono',
    fontSize: 11,
    color: '#333333',
    marginTop: 4,
  },

  // --- Input Area ---
  inputContainer: {
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 12,
    borderTopWidth: 1,
    borderTopColor: '#1a1a1a',
  },
  attachmentPreview: {
    marginBottom: 8,
    backgroundColor: '#0a0a0a',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#1a1a1a',
    padding: 10,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  previewImage: {
    width: 48,
    height: 48,
    borderRadius: 4,
  },
  previewMeta: {
    flex: 1,
  },
  previewLabel: {
    fontFamily: 'SpaceMono',
    fontSize: 12,
    color: '#00FF00',
  },
  previewSize: {
    fontFamily: 'SpaceMono',
    fontSize: 10,
    color: '#555555',
    marginTop: 2,
  },
  previewRemove: {
    padding: 4,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#1a1a1a',
    borderRadius: 6,
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: '#0a0a0a',
    marginBottom: 8,
  },
  inputRowFocused: {
    borderColor: '#003300',
    backgroundColor: '#001100',
  },
  inputPrompt: {
    fontFamily: 'SpaceMono',
    fontSize: 13,
    color: '#00AA00',
  },
  input: {
    flex: 1,
    fontFamily: 'SpaceMono',
    fontSize: 13,
    color: '#00FF00',
    marginLeft: 4,
    maxHeight: 100,
    paddingVertical: 0,
  },
  cursor: {
    fontFamily: 'SpaceMono',
    fontSize: 13,
    color: '#00FF00',
    marginLeft: 2,
  },

  // --- Action Buttons ---
  buttonRow: {
    flexDirection: 'row',
    gap: 8,
  },
  attachButton: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: '#1a1a1a',
    borderRadius: 6,
    paddingVertical: 12,
    backgroundColor: '#0a0a0a',
  },
  attachButtonPressed: {
    backgroundColor: '#001a00',
    borderColor: '#003300',
  },
  attachButtonDisabled: {
    opacity: 0.3,
  },
  attachButtonText: {
    fontFamily: 'SpaceMono',
    fontSize: 12,
    color: '#00AA00',
  },
  attachButtonTextDisabled: {
    color: '#222222',
  },
  sendButton: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    borderRadius: 6,
    paddingVertical: 12,
    backgroundColor: '#00FF00',
  },
  sendButtonPressed: {
    backgroundColor: '#00CC00',
  },
  sendButtonDisabled: {
    backgroundColor: '#111111',
  },
  sendButtonText: {
    fontFamily: 'SpaceMono',
    fontSize: 12,
    color: '#000000',
    fontWeight: 'bold',
  },
  sendButtonTextDisabled: {
    color: '#222222',
  },

  // --- Attachment Menu ---
  attachOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'flex-end',
  },
  attachMenu: {
    backgroundColor: '#0a0a0a',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderTopWidth: 1,
    borderColor: '#1a1a1a',
    paddingTop: 16,
    paddingBottom: 32,
    paddingHorizontal: 16,
  },
  attachMenuTitle: {
    fontFamily: 'SpaceMono',
    fontSize: 13,
    color: '#666666',
    marginBottom: 16,
    textAlign: 'center',
    letterSpacing: 1,
  },
  attachGrid: {
    flexDirection: 'row',
    justifyContent: 'space-around',
  },
  attachOption: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
  },
  attachOptionPressed: {
    backgroundColor: 'rgba(0, 255, 0, 0.08)',
  },
  attachIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: '#003300',
    backgroundColor: 'rgba(0, 255, 0, 0.04)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  attachText: {
    fontFamily: 'SpaceMono',
    fontSize: 11,
    color: '#00AA00',
  },

  // --- Image Modal ---
  modalContainer: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.97)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalClose: {
    position: 'absolute',
    top: 50,
    right: 20,
    zIndex: 10,
    padding: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 20,
  },
  fullImage: {
    width: SCREEN_WIDTH,
    height: SCREEN_WIDTH,
  },
});
