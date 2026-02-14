import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useAuth } from '../src/context/AuthContext';
import { useSocket } from '../src/context/SocketContext';
import { Ionicons } from '@expo/vector-icons';
import axios from 'axios';

const EXPO_PUBLIC_BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

interface ContactUser {
  _id: string;
  username: string;
  lastSeen: string;
  publicKey?: string;
}

export default function ContactsScreen() {
  const [users, setUsers] = useState<ContactUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const { user, logout } = useAuth();
  const { onlineUsers } = useSocket();
  const router = useRouter();
  const params = useLocalSearchParams();
  
  // Check if we're in share mode
  const shareMode = params.shareMode === 'true';
  const chatUserId = params.chatUserId as string;

  const fetchUsers = async () => {
    try {
      const response = await axios.get(`${EXPO_PUBLIC_BACKEND_URL}/api/users`);
      // Filter out current user
      const filteredUsers = response.data.filter((u: ContactUser) => u._id !== user?.userId);
      setUsers(filteredUsers);
    } catch (_error) {
      // Failed to fetch users - list stays empty
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (user) {
      fetchUsers();
    }
  }, [user]);

  const handleRefresh = () => {
    setRefreshing(true);
    fetchUsers();
  };

  const handleUserSelect = (selectedUser: ContactUser) => {
    if (shareMode && chatUserId) {
      // Share mode: send contact back to chat
      router.push({
        pathname: '/chat',
        params: {
          userId: chatUserId,
          username: params.username,
          shareContact: 'true',
          contactUserId: selectedUser._id,
          contactUsername: selectedUser.username,
          contactPublicKey: selectedUser.publicKey || '',
        },
      });
    } else {
      // Normal mode: open chat with selected user
      router.push({
        pathname: '/chat',
        params: {
          userId: selectedUser._id,
          username: selectedUser.username,
        },
      });
    }
  };

  const handleLogout = async () => {
    try {
      await logout();
      router.replace('/');
    } catch (_error) {
      // Logout error - navigate anyway
    }
  };

  const renderUser = ({ item }: { item: ContactUser }) => {
    const isOnline = onlineUsers.includes(item._id);

    return (
      <TouchableOpacity style={styles.userItem} onPress={() => handleUserSelect(item)}>
        <View style={styles.userInfo}>
          <View style={[styles.statusDot, { backgroundColor: isOnline ? '#00FF00' : '#666666' }]} />
          <Text style={styles.username}>{item.username}</Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color="#00FF00" />
      </TouchableOpacity>
    );
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#00FF00" />
          <Text style={styles.loadingText}>Loading contacts...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        {shareMode ? (
          <>
            <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
              <Ionicons name="arrow-back" size={24} color="#00FF00" />
            </TouchableOpacity>
            <View>
              <Text style={styles.headerTitle}>SELECT CONTACT TO SHARE</Text>
              <Text style={styles.headerSubtitle}>Tap a contact to share in chat</Text>
            </View>
          </>
        ) : (
          <>
            <View>
              <Text style={styles.headerTitle}>TERMINAL CHAT</Text>
              <Text style={styles.headerSubtitle}>
                {user?.username}@terminal ~ online: {onlineUsers.length}
              </Text>
            </View>
            <TouchableOpacity onPress={handleLogout} style={styles.logoutButton}>
              <Ionicons name="log-out-outline" size={24} color="#FF5F56" />
            </TouchableOpacity>
          </>
        )}
      </View>

      {/* Contacts List */}
      <View style={styles.content}>
        <Text style={styles.sectionTitle}>
          <Text style={styles.prompt}>system@terminal:~$ </Text>
          ls /users/online
        </Text>

        <FlatList
          data={users}
          renderItem={renderUser}
          keyExtractor={(item) => item._id}
          contentContainerStyle={styles.listContainer}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor="#00FF00"
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>No other users found</Text>
              <Text style={styles.emptySubtext}>Pull down to refresh</Text>
            </View>
          }
        />
      </View>

      {/* Footer */}
      <View style={styles.footer}>
        <Text style={styles.footerText}>Tap user to start encrypted chat</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 16,
  },
  loadingText: {
    fontFamily: 'SpaceMono',
    fontSize: 14,
    color: '#00FF00',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#00FF00',
  },
  headerTitle: {
    fontFamily: 'SpaceMono',
    fontSize: 16,
    color: '#00FF00',
    fontWeight: 'bold',
  },
  headerSubtitle: {
    fontFamily: 'SpaceMono',
    fontSize: 11,
    color: '#FFFFFF',
    marginTop: 4,
  },
  logoutButton: {
    padding: 8,
  },
  backButton: {
    padding: 4,
    marginRight: 12,
  },
  content: {
    flex: 1,
    padding: 16,
  },
  sectionTitle: {
    fontFamily: 'SpaceMono',
    fontSize: 13,
    color: '#FFFFFF',
    marginBottom: 16,
  },
  prompt: {
    color: '#00FF00',
  },
  listContainer: {
    gap: 8,
  },
  userItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#00FF00',
    padding: 16,
    backgroundColor: '#001100',
  },
  userInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  username: {
    fontFamily: 'SpaceMono',
    fontSize: 14,
    color: '#00FF00',
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: 48,
    gap: 8,
  },
  emptyText: {
    fontFamily: 'SpaceMono',
    fontSize: 14,
    color: '#666666',
  },
  emptySubtext: {
    fontFamily: 'SpaceMono',
    fontSize: 12,
    color: '#444444',
  },
  footer: {
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#00FF00',
  },
  footerText: {
    fontFamily: 'SpaceMono',
    fontSize: 11,
    color: '#666666',
    textAlign: 'center',
  },
});
