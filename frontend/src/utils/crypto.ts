import axios from 'axios';
import { Buffer } from 'buffer';

const EXPO_PUBLIC_BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL || 'http://localhost:8001';

// Simplified crypto utils for MVP
// Using basic base64 encoding (will be replaced with libsodium in next iteration)

interface KeyPair {
  publicKey: string;
  privateKey: string;
  signingPublicKey: string;
  signingPrivateKey: string;
}

// Base64 encode helper
const base64Encode = (str: string): string => {
  return Buffer.from(str, 'utf-8').toString('base64');
};

// Base64 decode helper
const base64Decode = (str: string): string => {
  return Buffer.from(str, 'base64').toString('utf-8');
};

// Generate random base64 string
const randomBase64String = (length: number = 32): string => {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return base64Encode(result);
};

// Generate a simple keypair (mock for now - will implement libsodium later)
export const generateKeyPair = async (): Promise<KeyPair> => {
  return {
    publicKey: randomBase64String(32),
    privateKey: randomBase64String(32),
    signingPublicKey: randomBase64String(32),
    signingPrivateKey: randomBase64String(32),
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
    const encryptedContent = base64Encode(message);
    const ephemeralPublicKey = base64Encode('ephemeral-key-' + Date.now());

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
    const decryptedMessage = base64Decode(encryptedContent);
    return decryptedMessage;
  } catch (error) {
    console.error('Decryption failed:', error);
    throw error;
  }
};
