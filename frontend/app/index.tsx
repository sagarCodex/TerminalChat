import React, { useState, useEffect, useRef } from 'react';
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
  Pressable,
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
  const [focusedField, setFocusedField] = useState<'username' | 'password' | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const { user, login } = useAuth();
  const router = useRouter();

  // Refs for input navigation
  const passwordRef = useRef<TextInput>(null);

  // Animated values
  const errorOpacity = useRef(new Animated.Value(0)).current;
  const buttonScale = useRef(new Animated.Value(1)).current;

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

  // Animate error message in/out
  useEffect(() => {
    if (errorMessage) {
      Animated.timing(errorOpacity, {
        toValue: 1,
        duration: 200,
        useNativeDriver: true,
      }).start();
      // Auto-dismiss after 5 seconds
      const timer = setTimeout(() => setErrorMessage(''), 5000);
      return () => clearTimeout(timer);
    } else {
      Animated.timing(errorOpacity, {
        toValue: 0,
        duration: 150,
        useNativeDriver: true,
      }).start();
    }
  }, [errorMessage]);

  const handleLogin = async () => {
    if (!username.trim() || !password.trim()) {
      setErrorMessage('Please enter both username and password');
      return;
    }

    setLoading(true);
    setErrorMessage('');
    try {
      await login(username.trim(), password.trim(), isRegisterMode);
    } catch (error: any) {
      setErrorMessage(error.message || 'Authentication failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const animateButtonPress = () => {
    Animated.sequence([
      Animated.timing(buttonScale, { toValue: 0.96, duration: 80, useNativeDriver: true }),
      Animated.timing(buttonScale, { toValue: 1, duration: 80, useNativeDriver: true }),
    ]).start();
  };

  const isButtonDisabled = loading || !username.trim() || !password.trim();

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
              {`╔══════════════════════════════╗
║   TERMINAL CHAT SYSTEM       ║
║   Secure • Private           ║
╚══════════════════════════════╝`}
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
              E2E encrypted {'\u2022'} Password protected
            </Text>
          </View>

          {/* Error Message */}
          {errorMessage ? (
            <Animated.View style={[styles.errorContainer, { opacity: errorOpacity }]}>
              <Text style={styles.errorPrefix}>[ERROR] </Text>
              <Text style={styles.errorText}>{errorMessage}</Text>
            </Animated.View>
          ) : null}

          {/* Login Form */}
          <View style={styles.inputSection}>
            <View style={[
              styles.inputRow,
              focusedField === 'username' && styles.inputRowFocused,
            ]}>
              <Text style={styles.inputPrompt}>user:~$ </Text>
              <TextInput
                style={styles.input}
                value={username}
                onChangeText={(text) => { setUsername(text); setErrorMessage(''); }}
                placeholder="enter_username"
                placeholderTextColor="#004400"
                autoCapitalize="none"
                autoCorrect={false}
                editable={!loading}
                onFocus={() => setFocusedField('username')}
                onBlur={() => setFocusedField(null)}
                returnKeyType="next"
                onSubmitEditing={() => passwordRef.current?.focus()}
              />
            </View>
            <View style={[
              styles.inputRow,
              { marginTop: 12 },
              focusedField === 'password' && styles.inputRowFocused,
            ]}>
              <Text style={styles.inputPrompt}>pass:~$ </Text>
              <TextInput
                ref={passwordRef}
                style={styles.input}
                value={password}
                onChangeText={(text) => { setPassword(text); setErrorMessage(''); }}
                placeholder="enter_password"
                placeholderTextColor="#004400"
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                onSubmitEditing={handleLogin}
                editable={!loading}
                onFocus={() => setFocusedField('password')}
                onBlur={() => setFocusedField(null)}
              />
              {!loading && !password && focusedField !== 'password' && (
                <Text style={[styles.cursor, { opacity: cursorVisible ? 1 : 0 }]}>{'\u2588'}</Text>
              )}
            </View>
          </View>

          {/* Login/Register Button */}
          <Animated.View style={{ transform: [{ scale: buttonScale }] }}>
            <Pressable
              style={({ pressed }) => [
                styles.button,
                isButtonDisabled && styles.buttonDisabled,
                pressed && !isButtonDisabled && styles.buttonPressed,
              ]}
              onPress={() => {
                animateButtonPress();
                handleLogin();
              }}
              disabled={isButtonDisabled}
            >
              {loading ? (
                <ActivityIndicator color="#00FF00" size="small" />
              ) : (
                <>
                  <Ionicons
                    name={isRegisterMode ? 'person-add-outline' : 'log-in-outline'}
                    size={18}
                    color={isButtonDisabled ? '#333333' : '#00FF00'}
                  />
                  <Text style={[
                    styles.buttonText,
                    isButtonDisabled && styles.buttonTextDisabled,
                  ]}>
                    {' '}[{isRegisterMode ? 'REGISTER' : 'LOGIN'}]
                  </Text>
                </>
              )}
            </Pressable>
          </Animated.View>

          {/* Toggle Mode Link */}
          <Pressable
            style={({ pressed }) => [
              styles.toggleButton,
              pressed && styles.toggleButtonPressed,
            ]}
            onPress={() => {
              setIsRegisterMode(!isRegisterMode);
              setErrorMessage('');
            }}
            disabled={loading}
          >
            <Text style={styles.toggleText}>
              {isRegisterMode
                ? '> Already have an account? Login'
                : '> New user? Create account'}
            </Text>
          </Pressable>

          {/* Footer */}
          <View style={styles.footer}>
            <Text style={styles.footerText}>
              {isRegisterMode
                ? 'Username: 3-30 chars (letters, numbers, _)'
                : 'Enter your credentials to login'}
            </Text>
            <Text style={styles.footerText}>
              <Ionicons name="lock-closed" size={10} color="#444444" /> Passwords hashed with bcrypt
            </Text>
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
    padding: 20,
    justifyContent: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#003300',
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
    letterSpacing: 1,
  },
  banner: {
    marginBottom: 24,
    alignItems: 'center',
  },
  ascii: {
    fontFamily: 'SpaceMono',
    fontSize: 13,
    color: '#00FF00',
    lineHeight: 20,
    textShadowColor: 'rgba(0, 255, 0, 0.3)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 8,
  },
  terminalSection: {
    marginBottom: 24,
    paddingLeft: 4,
  },
  systemText: {
    fontFamily: 'SpaceMono',
    fontSize: 13,
    color: '#CCCCCC',
    marginBottom: 6,
    lineHeight: 20,
  },
  prompt: {
    color: '#00FF00',
    fontWeight: 'bold',
  },
  errorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 50, 50, 0.1)',
    borderLeftWidth: 3,
    borderLeftColor: '#FF3333',
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginBottom: 16,
  },
  errorPrefix: {
    fontFamily: 'SpaceMono',
    fontSize: 12,
    color: '#FF3333',
    fontWeight: 'bold',
  },
  errorText: {
    fontFamily: 'SpaceMono',
    fontSize: 12,
    color: '#FF6666',
    flex: 1,
  },
  inputSection: {
    marginBottom: 24,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#003300',
    borderRadius: 4,
    padding: 14,
    backgroundColor: '#001100',
  },
  inputRowFocused: {
    borderColor: '#00FF00',
    backgroundColor: '#001a00',
    shadowColor: '#00FF00',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 4,
  },
  inputPrompt: {
    fontFamily: 'SpaceMono',
    fontSize: 13,
    color: '#00AA00',
  },
  input: {
    flex: 1,
    fontFamily: 'SpaceMono',
    fontSize: 14,
    color: '#00FF00',
    paddingVertical: 0,
    marginLeft: 4,
  },
  cursor: {
    fontFamily: 'SpaceMono',
    fontSize: 14,
    color: '#00FF00',
    marginLeft: 2,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#00FF00',
    borderRadius: 4,
    paddingVertical: 16,
    paddingHorizontal: 24,
    backgroundColor: 'rgba(0, 255, 0, 0.05)',
    minHeight: 52,
  },
  buttonPressed: {
    backgroundColor: 'rgba(0, 255, 0, 0.15)',
    borderColor: '#00CC00',
  },
  buttonDisabled: {
    borderColor: '#222222',
    backgroundColor: '#0a0a0a',
    opacity: 0.6,
  },
  buttonText: {
    fontFamily: 'SpaceMono',
    fontSize: 15,
    color: '#00FF00',
    fontWeight: 'bold',
    letterSpacing: 1,
  },
  buttonTextDisabled: {
    color: '#333333',
  },
  toggleButton: {
    marginTop: 16,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  toggleButtonPressed: {
    backgroundColor: 'rgba(0, 255, 0, 0.05)',
  },
  toggleText: {
    fontFamily: 'SpaceMono',
    fontSize: 12,
    color: '#00AA00',
    textDecorationLine: 'underline',
  },
  footer: {
    marginTop: 32,
    gap: 6,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: '#111111',
  },
  footerText: {
    fontFamily: 'SpaceMono',
    fontSize: 11,
    color: '#444444',
    textAlign: 'center',
    lineHeight: 16,
  },
});
