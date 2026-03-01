import React, { createContext, useContext, useState, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { generateKeyPair } from '../utils/crypto';

const EXPO_PUBLIC_BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL || 'http://localhost:8001';

interface User {
  userId: string;
  username: string;
  publicKey: string;
  signingKey: string;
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

  const loadUser = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      if (userData) {
        setUser(JSON.parse(userData));
      }
    } catch (error) {
      // Failed to load user - continue with null user
    } finally {
      setLoading(false);
    }
  };

  const login = async (username: string, password: string, isRegister: boolean = false) => {
    try {
      // Generate keypair if not exists
      let keys = await AsyncStorage.getItem('keys');
      if (!keys) {
        const newKeys = await generateKeyPair();
        await AsyncStorage.setItem('keys', JSON.stringify(newKeys));
        keys = JSON.stringify(newKeys);
      }

      const parsedKeys = JSON.parse(keys);

      // Choose endpoint based on mode
      const endpoint = isRegister ? '/api/auth/register' : '/api/auth/login';
      const payload = isRegister 
        ? {
            username,
            password,
            publicKey: parsedKeys.publicKey,
            signingKey: parsedKeys.signingPublicKey,
          }
        : {
            username,
            password,
          };

      const response = await axios.post(`${EXPO_PUBLIC_BACKEND_URL}${endpoint}`, payload);

      const userData: User = {
        userId: response.data.userId,
        username,
        publicKey: parsedKeys.publicKey,
        signingKey: parsedKeys.signingPublicKey,
      };

      await AsyncStorage.setItem('user', JSON.stringify(userData));
      setUser(userData);
    } catch (error: any) {
      // Clean error handling without console logs
      if (error.response?.status === 401) {
        throw new Error('Invalid username or password');
      } else if (error.response?.status === 400) {
        throw new Error(error.response?.data?.detail || 'Username already exists');
      }
      throw new Error(error.response?.data?.detail || 'Authentication failed');
    }
  };

  const logout = async () => {
    try {
      await AsyncStorage.removeItem('user');
      // Keep keys for next login
      setUser(null);
    } catch (error) {
      // Logout failed - continue anyway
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
