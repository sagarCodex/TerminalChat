import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';

const EXPO_PUBLIC_BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

// Simplified crypto utils for MVP
// Using basic AES encryption (will be replaced with libsodium in next iteration)

interface KeyPair {
  publicKey: string;
  privateKey: string;
  signingPublicKey: string;
  signingPrivateKey: string;
}

// Generate a simple keypair (mock for now - will implement libsodium later)
export const generateKeyPair = async (): Promise<KeyPair> => {
  // For MVP, generate random keys (will be replaced with real crypto)
  const randomKey = () => {
    const array = new Uint8Array(32);
    for (let i = 0; i < array.length; i++) {
      array[i] = Math.floor(Math.random() * 256);
    }
    return Buffer.from(array).toString('base64');
  };

  return {
    publicKey: randomKey(),
    privateKey: randomKey(),
    signingPublicKey: randomKey(),
    signingPrivateKey: randomKey(),
  };
};

// Encrypt message (simplified for MVP)
export const encryptMessage = async (
  message: string,
  recipientId: string
): Promise<{ encryptedContent: string; ephemeralPublicKey: string }> => {
  try {
    // Get recipient's public key
    const response = await axios.get(
      `${EXPO_PUBLIC_BACKEND_URL}/api/users/${recipientId}/public-key`
    );
    const recipientPublicKey = response.data.publicKey;

    // For MVP: Simple base64 encoding (will implement real encryption next)
    // This is just to test the flow - NOT SECURE
    const encryptedContent = Buffer.from(message).toString('base64');
    const ephemeralPublicKey = Buffer.from('ephemeral-key').toString('base64');

    return { encryptedContent, ephemeralPublicKey };
  } catch (error) {
    console.error('Encryption failed:', error);
    throw error;
  }
};

// Decrypt message (simplified for MVP)
export const decryptMessage = async (
  encryptedContent: string,
  ephemeralPublicKey: string,
  senderId: string
): Promise<string> => {
  try {
    // For MVP: Simple base64 decoding (will implement real decryption next)
    const decryptedMessage = Buffer.from(encryptedContent, 'base64').toString('utf-8');
    return decryptedMessage;
  } catch (error) {
    console.error('Decryption failed:', error);
    throw error;
  }
};
