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
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useAuth } from '../src/context/AuthContext';
import { Ionicons } from '@expo/vector-icons';
import { encryptMessage } from '../src/utils/crypto';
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
  const [pendingAttachment, setPendingAttachment] = useState<any>(null); // Store pending attachment
  const { user } = useAuth();
  const router = useRouter();
  const flatListRef = useRef<FlatList>(null);

  // Check if we're returning with a shared contact
  useEffect(() => {
    if (params.shareContact === 'true' && params.contactUserId) {
      // Set as pending attachment instead of auto-sending
      setPendingAttachment({
        type: 'contact',
        data: {
          text: `👤 ${params.contactUsername}`,
          contactUserId: params.contactUserId,
          contactUsername: params.contactUsername,
          contactPublicKey: params.contactPublicKey || '',
        },
      });
      // Clear the params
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

  const handleSend = async () => {
    if (!user) return;
    
    // Check if we have pending attachment
    if (pendingAttachment) {
      const { type, data } = pendingAttachment;
      await sendMessage(type, data);
      setPendingAttachment(null);
      return;
    }
    
    // Send text message
    if (!message.trim()) return;
    await sendMessage('text');
  };

  const sendMessage = async (messageType: MessageType = 'text', additionalData?: any) => {
    try {
      const messageText = messageType === 'text' ? message.trim() : '';
      
      // Encrypt the message content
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

      // Add to local messages immediately
      setMessages((prev) => [...prev, newMessage]);
      setMessage('');

      // Save to local storage
      await ChatStorageService.addMessage(user.userId, userId as string, newMessage);
      console.log('Message saved to local storage');

      // Mark as delivered
      setTimeout(async () => {
        setMessages((prev) =>
          prev.map((msg) => (msg.id === newMessage.id ? { ...msg, delivered: true } : msg))
        );
        await ChatStorageService.updateMessage(user.userId, userId as string, newMessage.id, {
          delivered: true,
        });
      }, 500);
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
        ? await ImagePicker.launchCameraAsync({
            mediaTypes: ['images'],
            quality: 0.7,
            base64: true,
          })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            quality: 0.7,
            base64: true,
          });

      if (!result.canceled && result.assets[0].base64) {
        // Set as pending attachment instead of auto-sending
        setPendingAttachment({
          type: 'image',
          data: {
            text: '📷 Image',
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
          // Use fetch to read file content as base64
          const response = await fetch(file.uri);
          const blob = await response.blob();
          
          // Convert blob to base64
          const reader = new FileReader();
          reader.readAsDataURL(blob);
          reader.onloadend = () => {
            const base64data = reader.result as string;
            // Remove the data URL prefix (e.g., "data:application/pdf;base64,")
            const fileBase64 = base64data.split(',')[1];

            // Set as pending attachment
            setPendingAttachment({
              type: 'file',
              data: {
                text: `📄 ${file.name}`,
                fileName: file.name,
                fileSize: file.size || 0,
                fileType: file.mimeType,
                fileBase64,
              },
            });
          };
          reader.onerror = () => {
            throw new Error('Failed to read file as base64');
          };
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
      'Are you sure you want to delete all messages in this conversation? This cannot be undone.',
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

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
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
        
        {/* Text Message */}
        {item.messageType === 'text' || !item.messageType ? (
          <Text style={styles.messageText}>$ {item.text}</Text>
        ) : null}

        {/* Image Message */}
        {item.messageType === 'image' && item.imageBase64 ? (
          <TouchableOpacity onPress={() => setSelectedImage(`data:image/jpeg;base64,${item.imageBase64}`)}>
            <View style={styles.imageContainer}>
              <Image
                source={{ uri: `data:image/jpeg;base64,${item.imageBase64}` }}
                style={styles.imagePreview}
                resizeMode="cover"
              />
              <View style={styles.imageBorder} />
            </View>
          </TouchableOpacity>
        ) : null}

        {/* File Message */}
        {item.messageType === 'file' ? (
          <View style={styles.fileContainer}>
            <Ionicons name="document-outline" size={24} color="#00FF00" />
            <View style={styles.fileInfo}>
              <Text style={styles.fileName}>{item.fileName}</Text>
              <Text style={styles.fileSize}>{formatFileSize(item.fileSize || 0)}</Text>
            </View>
          </View>
        ) : null}

        {/* Contact Message */}
        {item.messageType === 'contact' ? (
          <View style={styles.contactCard}>
            <Ionicons name="person-outline" size={32} color="#00FF00" />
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
                Share: Images 📷, Files 📄, Contacts 👤
              </Text>
              <Text style={styles.emptySubtext}>Start typing or attach files...</Text>
            </View>
          }
        />

        {/* Input */}
        <View style={styles.inputContainer}>
          {/* Attachment Preview */}
          {pendingAttachment && (
            <View style={styles.attachmentPreview}>
              {pendingAttachment.type === 'image' && (
                <View style={styles.previewImageContainer}>
                  <Image
                    source={{ uri: `data:image/jpeg;base64,${pendingAttachment.data.imageBase64}` }}
                    style={styles.previewImage}
                    resizeMode="cover"
                  />
                  <TouchableOpacity
                    style={styles.removeAttachment}
                    onPress={() => setPendingAttachment(null)}
                  >
                    <Ionicons name="close-circle" size={24} color="#FF5F56" />
                  </TouchableOpacity>
                </View>
              )}
              {pendingAttachment.type === 'file' && (
                <View style={styles.previewFileContainer}>
                  <Ionicons name="document-outline" size={32} color="#00FF00" />
                  <View style={styles.previewFileInfo}>
                    <Text style={styles.previewFileName}>{pendingAttachment.data.fileName}</Text>
                    <Text style={styles.previewFileSize}>{formatFileSize(pendingAttachment.data.fileSize || 0)}</Text>
                  </View>
                  <TouchableOpacity onPress={() => setPendingAttachment(null)}>
                    <Ionicons name="close-circle" size={24} color="#FF5F56" />
                  </TouchableOpacity>
                </View>
              )}
              {pendingAttachment.type === 'contact' && (
                <View style={styles.previewContactContainer}>
                  <Ionicons name="person-outline" size={32} color="#00FF00" />
                  <View style={styles.previewContactInfo}>
                    <Text style={styles.previewContactName}>{pendingAttachment.data.contactUsername}</Text>
                    <Text style={styles.previewContactLabel}>Terminal User</Text>
                  </View>
                  <TouchableOpacity onPress={() => setPendingAttachment(null)}>
                    <Ionicons name="close-circle" size={24} color="#FF5F56" />
                  </TouchableOpacity>
                </View>
              )}
            </View>
          )}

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
              editable={!pendingAttachment}
            />
            {!message && !pendingAttachment && (
              <Text style={[styles.cursor, { opacity: cursorVisible ? 1 : 0 }]}>▊</Text>
            )}
          </View>
          <View style={styles.buttonRow}>
            <TouchableOpacity
              style={styles.attachButton}
              onPress={() => setShowAttachMenu(!showAttachMenu)}
              disabled={!!pendingAttachment}
            >
              <Ionicons name="attach-outline" size={20} color={pendingAttachment ? '#666666' : '#00FF00'} />
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.sendButton, (!message.trim() && !pendingAttachment) && styles.sendButtonDisabled]}
              onPress={handleSend}
              disabled={!message.trim() && !pendingAttachment}
            >
              <Ionicons name="send" size={20} color="#00FF00" />
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>

      {/* Attachment Menu */}
      {showAttachMenu && (
        <View style={styles.attachMenu}>
          <TouchableOpacity style={styles.attachOption} onPress={() => handleImagePick(false)}>
            <Ionicons name="image-outline" size={24} color="#00FF00" />
            <Text style={styles.attachText}>Gallery</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.attachOption} onPress={() => handleImagePick(true)}>
            <Ionicons name="camera-outline" size={24} color="#00FF00" />
            <Text style={styles.attachText}>Camera</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.attachOption} onPress={handleFilePick}>
            <Ionicons name="document-outline" size={24} color="#00FF00" />
            <Text style={styles.attachText}>File</Text>
          </TouchableOpacity>
          <TouchableOpacity 
            style={styles.attachOption} 
            onPress={() => {
              setShowAttachMenu(false);
              router.push({ pathname: '/contacts', params: { shareMode: 'true', chatUserId: userId } });
            }}
          >
            <Ionicons name="person-outline" size={24} color="#00FF00" />
            <Text style={styles.attachText}>Contact</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Image Viewer Modal */}
      <Modal visible={!!selectedImage} transparent onRequestClose={() => setSelectedImage(null)}>
        <View style={styles.modalContainer}>
          <TouchableOpacity style={styles.modalClose} onPress={() => setSelectedImage(null)}>
            <Ionicons name="close" size={32} color="#00FF00" />
          </TouchableOpacity>
          {selectedImage && (
            <Image source={{ uri: selectedImage }} style={styles.fullImage} resizeMode="contain" />
          )}
        </View>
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
  imageContainer: {
    marginTop: 8,
    position: 'relative',
  },
  imagePreview: {
    width: SCREEN_WIDTH * 0.6,
    height: SCREEN_WIDTH * 0.6,
    borderRadius: 4,
  },
  imageBorder: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderWidth: 2,
    borderColor: '#00FF00',
    borderRadius: 4,
  },
  fileContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#00FF00',
    backgroundColor: '#001100',
    marginTop: 8,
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
    color: '#666666',
    marginTop: 2,
  },
  contactCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: '#00FF00',
    backgroundColor: '#001100',
    marginTop: 8,
  },
  contactInfo: {
    flex: 1,
  },
  contactName: {
    fontFamily: 'SpaceMono',
    fontSize: 14,
    color: '#00FF00',
    fontWeight: 'bold',
  },
  contactLabel: {
    fontFamily: 'SpaceMono',
    fontSize: 10,
    color: '#666666',
    marginTop: 2,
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
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#00FF00',
  },
  attachmentPreview: {
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#00FF00',
    backgroundColor: '#001100',
    padding: 12,
  },
  previewImageContainer: {
    position: 'relative',
  },
  previewImage: {
    width: 120,
    height: 120,
    borderRadius: 4,
  },
  removeAttachment: {
    position: 'absolute',
    top: 4,
    right: 4,
  },
  previewFileContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  previewFileInfo: {
    flex: 1,
  },
  previewFileName: {
    fontFamily: 'SpaceMono',
    fontSize: 12,
    color: '#00FF00',
  },
  previewFileSize: {
    fontFamily: 'SpaceMono',
    fontSize: 10,
    color: '#666666',
    marginTop: 2,
  },
  previewContactContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  previewContactInfo: {
    flex: 1,
  },
  previewContactName: {
    fontFamily: 'SpaceMono',
    fontSize: 13,
    color: '#00FF00',
    fontWeight: 'bold',
  },
  previewContactLabel: {
    fontFamily: 'SpaceMono',
    fontSize: 10,
    color: '#666666',
    marginTop: 2,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#00FF00',
    padding: 12,
    backgroundColor: '#001100',
    marginBottom: 8,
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
  buttonRow: {
    flexDirection: 'row',
    gap: 8,
  },
  attachButton: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#00FF00',
    padding: 12,
    backgroundColor: '#001100',
  },
  sendButton: {
    flex: 1,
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
  attachMenu: {
    position: 'absolute',
    bottom: 140,
    left: 16,
    right: 16,
    backgroundColor: '#000000',
    borderWidth: 2,
    borderColor: '#00FF00',
    padding: 8,
  },
  attachOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#003300',
  },
  attachText: {
    fontFamily: 'SpaceMono',
    fontSize: 14,
    color: '#00FF00',
  },
  modalContainer: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.95)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalClose: {
    position: 'absolute',
    top: 50,
    right: 20,
    zIndex: 10,
    padding: 8,
  },
  fullImage: {
    width: SCREEN_WIDTH,
    height: SCREEN_WIDTH,
  },
});
