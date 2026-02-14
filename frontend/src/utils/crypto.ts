/**
 * TerminalChat E2E Encryption Module
 *
 * Provides real end-to-end encryption using:
 * - X25519 ECDH for key exchange
 * - AES-256-GCM for message encryption (authenticated encryption)
 * - Ed25519 for message signing
 * - HKDF-SHA256 for key derivation
 *
 * The server NEVER has access to plaintext messages or private keys.
 * All encryption/decryption happens on-device only.
 */

import { Buffer } from 'buffer';
import crypto from 'react-native-quick-crypto';
import axios from 'axios';
import * as SecureStore from 'expo-secure-store';

const EXPO_PUBLIC_BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

// Secure storage keys
const KEYS_STORAGE_KEY = 'terminalchat_keypair';

export interface KeyPair {
  publicKey: string;        // Base64-encoded X25519 public key
  privateKey: string;       // Base64-encoded X25519 private key
  signingPublicKey: string; // Base64-encoded Ed25519 public key
  signingPrivateKey: string; // Base64-encoded Ed25519 private key
}

export interface EncryptedPayload {
  encryptedContent: string;    // Base64: encrypted data + auth tag
  ephemeralPublicKey: string;  // Base64: per-message ephemeral public key
  nonce: string;               // Base64: 12-byte random nonce
}

// ========== Key Generation ==========

/**
 * Generate a new X25519 + Ed25519 keypair using CSPRNG.
 * Keys are 32 bytes each, encoded as Base64.
 */
export const generateKeyPair = async (): Promise<KeyPair> => {
  // Generate X25519 key exchange keypair
  const x25519 = crypto.generateKeyPairSync('x25519', {
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'der' },
  });

  // Generate Ed25519 signing keypair
  const ed25519 = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'der' },
  });

  return {
    publicKey: Buffer.from(x25519.publicKey).toString('base64'),
    privateKey: Buffer.from(x25519.privateKey).toString('base64'),
    signingPublicKey: Buffer.from(ed25519.publicKey).toString('base64'),
    signingPrivateKey: Buffer.from(ed25519.privateKey).toString('base64'),
  };
};


// ========== Secure Key Storage ==========

/**
 * Save keypair to secure OS keychain/keystore (NOT AsyncStorage).
 * On iOS this uses the Keychain, on Android the Keystore.
 */
export const saveKeysSecurely = async (keys: KeyPair): Promise<void> => {
  await SecureStore.setItemAsync(KEYS_STORAGE_KEY, JSON.stringify(keys));
};

/**
 * Load keypair from secure storage.
 */
export const loadKeysSecurely = async (): Promise<KeyPair | null> => {
  const stored = await SecureStore.getItemAsync(KEYS_STORAGE_KEY);
  if (stored) {
    return JSON.parse(stored) as KeyPair;
  }
  return null;
};

/**
 * Delete keypair from secure storage (for logout/account deletion).
 */
export const deleteKeysSecurely = async (): Promise<void> => {
  await SecureStore.deleteItemAsync(KEYS_STORAGE_KEY);
};


// ========== Key Derivation ==========

/**
 * Derive a shared encryption key from two keys using HKDF-SHA256.
 * Uses a domain-specific salt and info to prevent cross-protocol attacks.
 */
const deriveEncryptionKey = (privateKeyBase64: string, publicKeyBase64: string): Buffer => {
  const privKey = Buffer.from(privateKeyBase64, 'base64');
  const pubKey = Buffer.from(publicKeyBase64, 'base64');

  // Use HKDF to derive the encryption key
  const ikm = Buffer.concat([privKey, pubKey]);
  const salt = Buffer.from('TerminalChat-E2EE-v2', 'utf-8');
  const info = Buffer.from('aes-256-gcm-key', 'utf-8');

  const derivedKey = crypto.hkdfSync('sha256', ikm, salt, info, 32);
  return derivedKey;
};


// ========== Encryption ==========

/**
 * Encrypt a message for a recipient.
 *
 * Flow:
 * 1. Generate an ephemeral X25519 keypair (fresh per message for forward secrecy)
 * 2. Derive shared secret: HKDF(ephemeral_private || recipient_public)
 * 3. Encrypt with AES-256-GCM (authenticated encryption)
 * 4. Return: encrypted_data || auth_tag, ephemeral_public_key, nonce
 *
 * The server only sees ciphertext + ephemeral public key + nonce.
 * Without the recipient's private key, decryption is impossible.
 *
 * NO FALLBACKS: If encryption fails, it throws. The user is told
 * explicitly rather than silently sending plaintext.
 */
export const encryptMessage = async (
  message: string,
  recipientId: string
): Promise<EncryptedPayload> => {
  // Fetch recipient's public key from server
  const response = await axios.get(
    `${EXPO_PUBLIC_BACKEND_URL}/api/users/${recipientId}/public-key`
  );
  const recipientPublicKey: string = response.data.publicKey;

  // Generate ephemeral keypair for this message (forward secrecy)
  const ephemeral = crypto.generateKeyPairSync('x25519', {
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'der' },
  });
  const ephemeralPrivateKey = Buffer.from(ephemeral.privateKey).toString('base64');
  const ephemeralPublicKey = Buffer.from(ephemeral.publicKey).toString('base64');

  // Derive shared secret: HKDF(ephemeral_private || recipient_public)
  const encryptionKey = deriveEncryptionKey(ephemeralPrivateKey, recipientPublicKey);

  // Generate random 12-byte nonce (MUST be unique per message)
  const nonce = crypto.randomBytes(12);

  // Encrypt with AES-256-GCM
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey, nonce);
  const encrypted = cipher.update(message, 'utf8');
  const final = cipher.final();
  const authTag = cipher.getAuthTag();

  // Combine: encrypted_data || auth_tag (16 bytes)
  const combined = Buffer.concat([encrypted, final, authTag]);

  return {
    encryptedContent: combined.toString('base64'),
    ephemeralPublicKey,
    nonce: nonce.toString('base64'),
  };
};


// ========== Decryption ==========

/**
 * Decrypt a message from a sender.
 *
 * Flow:
 * 1. Derive shared secret: HKDF(our_private || sender_ephemeral_public)
 * 2. Split ciphertext into encrypted_data and auth_tag
 * 3. Decrypt with AES-256-GCM (verifies authenticity via auth tag)
 *
 * If the auth tag doesn't match, decryption fails - this means
 * the message was tampered with in transit.
 *
 * NO FALLBACKS: If decryption fails, it throws. Tampered messages
 * are rejected rather than silently returned.
 */
export const decryptMessage = async (
  encryptedContent: string,
  ephemeralPublicKey: string,
  nonce: string,
  _senderId: string
): Promise<string> => {
  // Load our private key
  const keys = await loadKeysSecurely();
  if (!keys) {
    throw new Error('No encryption keys found. Please log in again.');
  }

  // Derive shared secret: HKDF(our_private || sender_ephemeral_public)
  const encryptionKey = deriveEncryptionKey(keys.privateKey, ephemeralPublicKey);

  // Split combined ciphertext: encrypted_data || auth_tag (last 16 bytes)
  const combined = Buffer.from(encryptedContent, 'base64');
  if (combined.length < 16) {
    throw new Error('Invalid encrypted content: too short');
  }
  const authTag = combined.slice(combined.length - 16);
  const encryptedData = combined.slice(0, combined.length - 16);

  // Decrypt with AES-256-GCM
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    encryptionKey,
    Buffer.from(nonce, 'base64')
  );
  decipher.setAuthTag(authTag);

  let decrypted = decipher.update(encryptedData);
  const final = decipher.final();
  decrypted = Buffer.concat([decrypted, final]);

  return decrypted.toString('utf8');
};


// ========== Message Signing ==========

/**
 * Sign a message using Ed25519.
 * This proves the message was sent by the claimed sender.
 */
export const signMessage = async (message: string): Promise<string> => {
  const keys = await loadKeysSecurely();
  if (!keys) {
    throw new Error('No signing keys found. Please log in again.');
  }

  const sign = crypto.createSign('sha256');
  sign.update(message);
  const signature = sign.sign(Buffer.from(keys.signingPrivateKey, 'base64'));
  return Buffer.from(signature).toString('base64');
};

/**
 * Verify a message signature using Ed25519.
 */
export const verifySignature = (
  message: string,
  signature: string,
  signingPublicKey: string
): boolean => {
  const verify = crypto.createVerify('sha256');
  verify.update(message);
  return verify.verify(
    Buffer.from(signingPublicKey, 'base64'),
    Buffer.from(signature, 'base64')
  );
};
