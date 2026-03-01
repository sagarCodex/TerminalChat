import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useAuth } from '../src/context/AuthContext';
import { useSocket } from '../src/context/SocketContext';
import { Ionicons } from '@expo/vector-icons';
import axios from 'axios';

const EXPO_PUBLIC_BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL || 'http://localhost:8001';

export default function ContactsScreen() {
  const [users, setUsers] = useState([]);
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
      const filteredUsers = response.data.filter((u: any) => u._id !== user?.userId);
      setUsers(filteredUsers);
    } catch (error) {
      console.error('Failed to fetch users:', error);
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

  const handleUserSelect = (selectedUser: any) => {
    if (shareMode && chatUserId) {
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
    } catch (error) {
      console.error('Logout error:', error);
    }
  };

  const onlineCount = onlineUsers.length;

  const renderUser = ({ item }: any) => {
    const isOnline = onlineUsers.includes(item._id);

    return (
      <Pressable
        style={({ pressed }) => [
          styles.userItem,
          pressed && styles.userItemPressed,
        ]}
        onPress={() => handleUserSelect(item)}
      >
        <View style={styles.userInfo}>
          <View style={[
            styles.statusDot,
            isOnline ? styles.statusOnline : styles.statusOffline,
          ]} />
          <View>
            <Text style={styles.username}>{item.username}</Text>
            <Text style={styles.userStatus}>
              {isOnline ? 'online' : 'offline'}
            </Text>
          </View>
        </View>
        <Ionicons name="chevron-forward" size={18} color="#004400" />
      </Pressable>
    );
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#00FF00" />
          <Text style={styles.loadingText}>Fetching contacts...</Text>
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
            <Pressable
              onPress={() => router.back()}
              style={({ pressed }) => [
                styles.backButton,
                pressed && styles.backButtonPressed,
              ]}
            >
              <Ionicons name="arrow-back" size={22} color="#00FF00" />
            </Pressable>
            <View style={styles.headerContent}>
              <Text style={styles.headerTitle}>SELECT CONTACT</Text>
              <Text style={styles.headerSubtitle}>Tap a contact to share</Text>
            </View>
          </>
        ) : (
          <>
            <View style={styles.headerContent}>
              <Text style={styles.headerTitle}>TERMINAL CHAT</Text>
              <Text style={styles.headerSubtitle}>
                {user?.username}@terminal
              </Text>
            </View>
            <View style={styles.headerRight}>
              <View style={styles.onlineBadge}>
                <View style={styles.onlineBadgeDot} />
                <Text style={styles.onlineBadgeText}>{onlineCount}</Text>
              </View>
              <Pressable
                onPress={handleLogout}
                style={({ pressed }) => [
                  styles.logoutButton,
                  pressed && styles.logoutButtonPressed,
                ]}
              >
                <Ionicons name="log-out-outline" size={20} color="#FF5F56" />
                <Text style={styles.logoutText}>exit</Text>
              </Pressable>
            </View>
          </>
        )}
      </View>

      {/* Contacts List */}
      <View style={styles.content}>
        <Text style={styles.sectionTitle}>
          <Text style={styles.prompt}>~$ </Text>
          ls /users ({users.length} found)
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
              <Ionicons name="people-outline" size={48} color="#222222" />
              <Text style={styles.emptyText}>No other users found</Text>
              <Text style={styles.emptySubtext}>
                {'>'} Pull down to refresh{'\n'}
                {'>'} Ask someone to register
              </Text>
            </View>
          }
        />
      </View>

      {/* Footer */}
      <View style={styles.footer}>
        <Text style={styles.footerText}>
          <Ionicons name="lock-closed" size={10} color="#333333" /> Tap user to start encrypted chat
        </Text>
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
    fontSize: 13,
    color: '#00AA00',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#003300',
  },
  headerContent: {
    flex: 1,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headerTitle: {
    fontFamily: 'SpaceMono',
    fontSize: 16,
    color: '#00FF00',
    fontWeight: 'bold',
    letterSpacing: 1,
  },
  headerSubtitle: {
    fontFamily: 'SpaceMono',
    fontSize: 11,
    color: '#888888',
    marginTop: 4,
  },
  onlineBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(0, 255, 0, 0.08)',
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#003300',
  },
  onlineBadgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#00FF00',
  },
  onlineBadgeText: {
    fontFamily: 'SpaceMono',
    fontSize: 12,
    color: '#00FF00',
    fontWeight: 'bold',
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#331111',
  },
  logoutButtonPressed: {
    backgroundColor: 'rgba(255, 95, 86, 0.1)',
  },
  logoutText: {
    fontFamily: 'SpaceMono',
    fontSize: 11,
    color: '#FF5F56',
  },
  backButton: {
    padding: 10,
    marginRight: 8,
    borderRadius: 4,
  },
  backButtonPressed: {
    backgroundColor: 'rgba(0, 255, 0, 0.1)',
  },
  content: {
    flex: 1,
    padding: 16,
  },
  sectionTitle: {
    fontFamily: 'SpaceMono',
    fontSize: 12,
    color: '#888888',
    marginBottom: 12,
  },
  prompt: {
    color: '#00FF00',
    fontWeight: 'bold',
  },
  listContainer: {
    gap: 6,
  },
  userItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderLeftWidth: 3,
    borderLeftColor: '#003300',
    paddingVertical: 14,
    paddingHorizontal: 16,
    backgroundColor: '#0a0a0a',
    borderRadius: 4,
  },
  userItemPressed: {
    backgroundColor: '#001a00',
    borderLeftColor: '#00FF00',
  },
  userInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  statusDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  statusOnline: {
    backgroundColor: '#00FF00',
    shadowColor: '#00FF00',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.6,
    shadowRadius: 4,
    elevation: 3,
  },
  statusOffline: {
    backgroundColor: '#333333',
  },
  username: {
    fontFamily: 'SpaceMono',
    fontSize: 14,
    color: '#00FF00',
  },
  userStatus: {
    fontFamily: 'SpaceMono',
    fontSize: 10,
    color: '#555555',
    marginTop: 2,
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: 56,
    gap: 12,
  },
  emptyText: {
    fontFamily: 'SpaceMono',
    fontSize: 14,
    color: '#444444',
  },
  emptySubtext: {
    fontFamily: 'SpaceMono',
    fontSize: 11,
    color: '#333333',
    textAlign: 'center',
    lineHeight: 18,
  },
  footer: {
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderTopWidth: 1,
    borderTopColor: '#111111',
  },
  footerText: {
    fontFamily: 'SpaceMono',
    fontSize: 11,
    color: '#333333',
    textAlign: 'center',
  },
});
