import React, { createContext, useContext, useState, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import {
  generateKeyPair,
  saveKeysSecurely,
  loadKeysSecurely,
  KeyPair,
} from '../utils/crypto';

const EXPO_PUBLIC_BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

interface User {
  userId: string;
  username: string;
  publicKey: string;
  signingKey: string;
  token: string;
}

interface AuthContextType {
  user: User | null;
  login: (username: string, password: string, isRegister?: boolean) => Promise<void>;
  logout: () => void;
  loading: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  // Load user from AsyncStorage on mount
  useEffect(() => {
    loadUser();
  }, []);

  // Set up axios interceptor to include JWT token on all requests
  useEffect(() => {
    const interceptor = axios.interceptors.request.use((config) => {
      if (user?.token) {
        config.headers.Authorization = `Bearer ${user.token}`;
      }
      return config;
    });

    return () => {
      axios.interceptors.request.eject(interceptor);
    };
  }, [user?.token]);

  const loadUser = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      if (userData) {
        const parsed = JSON.parse(userData) as User;
        setUser(parsed);
      }
    } catch (_error) {
      // Failed to load user - continue with null user
    } finally {
      setLoading(false);
    }
  };

  const login = async (username: string, password: string, isRegister: boolean = false) => {
    try {
      // Generate or load keypair from secure storage (OS keychain)
      let keys: KeyPair | null = await loadKeysSecurely();
      if (!keys) {
        keys = await generateKeyPair();
        await saveKeysSecurely(keys);
      }

      // Choose endpoint based on mode
      const endpoint = isRegister ? '/api/auth/register' : '/api/auth/login';
      const payload = isRegister
        ? {
            username,
            password,
            publicKey: keys.publicKey,
            signingKey: keys.signingPublicKey,
          }
        : {
            username,
            password,
          };

      const response = await axios.post(`${EXPO_PUBLIC_BACKEND_URL}${endpoint}`, payload);

      const userData: User = {
        userId: response.data.userId,
        username,
        publicKey: keys.publicKey,
        signingKey: keys.signingPublicKey,
        token: response.data.token,
      };

      await AsyncStorage.setItem('user', JSON.stringify(userData));
      setUser(userData);
    } catch (error: unknown) {
      const axiosError = error as { response?: { status?: number; data?: { detail?: string } } };
      if (axiosError.response?.status === 401) {
        throw new Error('Invalid username or password');
      } else if (axiosError.response?.status === 400) {
        throw new Error(axiosError.response?.data?.detail || 'Username already exists');
      } else if (axiosError.response?.status === 429) {
        throw new Error('Too many attempts. Please try again later.');
      }
      throw new Error(axiosError.response?.data?.detail || 'Authentication failed');
    }
  };

  const logout = async () => {
    try {
      await AsyncStorage.removeItem('user');
      // Keep encryption keys in SecureStore so user can decrypt
      // old messages if they log back in on the same device.
      setUser(null);
    } catch (_error) {
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider value={{ user, login, logout, loading }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
