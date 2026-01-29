import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Animated,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useAuth } from '../src/context/AuthContext';
import { Ionicons } from '@expo/vector-icons';

export default function LoginScreen() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [isRegisterMode, setIsRegisterMode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [cursorVisible, setCursorVisible] = useState(true);
  const { user, login } = useAuth();
  const router = useRouter();

  // Blinking cursor effect
  useEffect(() => {
    const interval = setInterval(() => {
      setCursorVisible((prev) => !prev);
    }, 530);
    return () => clearInterval(interval);
  }, []);

  // Navigate to contacts if already logged in
  useEffect(() => {
    if (user) {
      router.replace('/contacts');
    }
  }, [user]);

  const handleLogin = async () => {
    if (!username.trim() || !password.trim()) {
      Alert.alert('Error', 'Please enter both username and password');
      return;
    }

    setLoading(true);
    try {
      await login(username.trim(), password.trim(), isRegisterMode);
      // Navigation will happen via useEffect above
    } catch (error: any) {
      // Only show user-friendly alert, don't log to console in production
      Alert.alert('Error', error.message || 'Authentication failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardView}
      >
        <View style={styles.content}>
          {/* Terminal Header */}
          <View style={styles.header}>
            <View style={styles.headerDots}>
              <View style={[styles.dot, { backgroundColor: '#FF5F56' }]} />
              <View style={[styles.dot, { backgroundColor: '#FFBD2E' }]} />
              <View style={[styles.dot, { backgroundColor: '#27C93F' }]} />
            </View>
            <Text style={styles.headerText}>TerminalChat v1.0</Text>
          </View>

          {/* ASCII Art Banner */}
          <View style={styles.banner}>
            <Text style={styles.ascii}>
              {`╔════════════════════════════╗
║   TERMINAL CHAT SYSTEM   ║
║    Secure • Private      ║
╚════════════════════════════╝`}
            </Text>
          </View>

          {/* Welcome Message */}
          <View style={styles.terminalSection}>
            <Text style={styles.systemText}>
              <Text style={styles.prompt}>system@terminal:~$ </Text>
              {isRegisterMode ? 'Create new account' : 'Login to TerminalChat'}
            </Text>
            <Text style={styles.systemText}>
              <Text style={styles.prompt}>system@terminal:~$ </Text>
              E2E encrypted • Password protected
            </Text>
          </View>

          {/* Login Form */}
          <View style={styles.inputSection}>
            <View style={styles.inputRow}>
              <Text style={styles.inputPrompt}>username@terminal:~$ </Text>
              <TextInput
                style={styles.input}
                value={username}
                onChangeText={setUsername}
                placeholder="enter_username"
                placeholderTextColor="#006400"
                autoCapitalize="none"
                autoCorrect={false}
                editable={!loading}
              />
            </View>
            <View style={[styles.inputRow, { marginTop: 12 }]}>
              <Text style={styles.inputPrompt}>password@terminal:~$ </Text>
              <TextInput
                style={styles.input}
                value={password}
                onChangeText={setPassword}
                placeholder="enter_password"
                placeholderTextColor="#006400"
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                onSubmitEditing={handleLogin}
                editable={!loading}
              />
              {!loading && !password && (
                <Text style={[styles.cursor, { opacity: cursorVisible ? 1 : 0 }]}>▊</Text>
              )}
            </View>
          </View>

          {/* Login/Register Button */}
          <TouchableOpacity
            style={[styles.button, loading && styles.buttonDisabled]}
            onPress={handleLogin}
            disabled={loading || !username.trim() || !password.trim()}
          >
            {loading ? (
              <ActivityIndicator color="#00FF00" />
            ) : (
              <>
                <Ionicons name="log-in-outline" size={20} color="#00FF00" />
                <Text style={styles.buttonText}> [{isRegisterMode ? 'REGISTER' : 'LOGIN'}]</Text>
              </>
            )}
          </TouchableOpacity>

          {/* Toggle Mode Link */}
          <TouchableOpacity 
            style={styles.toggleButton}
            onPress={() => setIsRegisterMode(!isRegisterMode)}
            disabled={loading}
          >
            <Text style={styles.toggleText}>
              {isRegisterMode 
                ? '> Already have an account? Login' 
                : '> New user? Create account'}
            </Text>
          </TouchableOpacity>

          {/* Footer */}
          <View style={styles.footer}>
            <Text style={styles.footerText}>
              {isRegisterMode ? 'Create account with username + password' : 'Enter your credentials to login'}
            </Text>
            <Text style={styles.footerText}>Passwords are securely hashed with bcrypt</Text>
          </View>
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
  content: {
    flex: 1,
    padding: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#00FF00',
    marginBottom: 24,
  },
  headerDots: {
    flexDirection: 'row',
    gap: 8,
    marginRight: 16,
  },
  dot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  headerText: {
    fontFamily: 'SpaceMono',
    fontSize: 14,
    color: '#00FF00',
  },
  banner: {
    marginBottom: 24,
  },
  ascii: {
    fontFamily: 'SpaceMono',
    fontSize: 12,
    color: '#00FF00',
    lineHeight: 18,
  },
  terminalSection: {
    marginBottom: 32,
  },
  systemText: {
    fontFamily: 'SpaceMono',
    fontSize: 13,
    color: '#FFFFFF',
    marginBottom: 8,
  },
  prompt: {
    color: '#00FF00',
  },
  inputSection: {
    marginBottom: 24,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#00FF00',
    padding: 12,
    backgroundColor: '#001100',
  },
  inputPrompt: {
    fontFamily: 'SpaceMono',
    fontSize: 13,
    color: '#00FF00',
  },
  input: {
    flex: 1,
    fontFamily: 'SpaceMono',
    fontSize: 13,
    color: '#00FF00',
    paddingVertical: 0,
    marginLeft: 8,
  },
  cursor: {
    fontFamily: 'SpaceMono',
    fontSize: 13,
    color: '#00FF00',
    marginLeft: 4,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#00FF00',
    padding: 16,
    backgroundColor: '#001100',
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  buttonText: {
    fontFamily: 'SpaceMono',
    fontSize: 14,
    color: '#00FF00',
    fontWeight: 'bold',
  },
  toggleButton: {
    marginTop: 16,
    padding: 12,
    alignItems: 'center',
  },
  toggleText: {
    fontFamily: 'SpaceMono',
    fontSize: 12,
    color: '#00FF00',
    textDecorationLine: 'underline',
  },
  footer: {
    marginTop: 32,
    gap: 8,
  },
  footerText: {
    fontFamily: 'SpaceMono',
    fontSize: 11,
    color: '#666666',
    textAlign: 'center',
  },
});
