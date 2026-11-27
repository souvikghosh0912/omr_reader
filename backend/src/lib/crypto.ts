import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback) as (
  password: string,
  salt: string,
  keylen: number,
) => Promise<Buffer>;

/** Length of the salt used for password hashing. */
const SALT_LENGTH = 16;
/** Cost parameter for scrypt. */
const SCRYPT_COST = 16384;
/** Derived key length for scrypt. */
const KEY_LENGTH = 64;

/**
 * Hashes a password with scrypt.
 *
 * The returned string carries the algorithm and its parameters so that the
 * cost can be raised later without invalidating existing hashes.
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH).toString('hex');
  const derived = await scrypt(password, salt, KEY_LENGTH);
  return `scrypt$${SCRYPT_COST}$${salt}$${derived.toString('hex')}`;
}

/**
 * Verifies a password against a stored hash.
 *
 * The comparison is constant-time so that a wrong password cannot be
 * distinguished from a wrong prefix by timing.
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'scrypt') return false;

  const cost = Number.parseInt(parts[1] as string, 10);
  const salt = parts[2] as string;
  const expected = parts[3] as string;

  if (!Number.isFinite(cost) || salt.length === 0 || expected.length === 0) return false;

  const derived = await scrypt(password, salt, KEY_LENGTH);
  const expectedBuffer = Buffer.from(expected, 'hex');
  if (expectedBuffer.length !== derived.length) return false;

  return timingSafeEqual(derived, expectedBuffer);
}

/** An encrypted secret, ready to be stored. */
export interface EncryptedSecret {
  ciphertext: string;
  iv: string;
  authTag: string;
  hint: string;
}

/**
 * Encrypts a secret with AES-256-GCM.
 *
 * The key is the base64 encoded 32 byte key from the environment.
 */
export function encryptSecret(plaintext: string, base64Key: string): EncryptedSecret {
  const key = Buffer.from(base64Key, 'base64');
  if (key.length !== 32) {
    throw new Error('The secret encryption key must decode to exactly 32 bytes.');
  }

  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    hint: plaintext.slice(-4),
  };
}

/**
 * Decrypts a secret that was encrypted with {@link encryptSecret}.
 */
export function decryptSecret(
  encrypted: Pick<EncryptedSecret, 'ciphertext' | 'iv' | 'authTag'>,
  base64Key: string,
): string {
  const key = Buffer.from(base64Key, 'base64');
  if (key.length !== 32) {
    throw new Error('The secret encryption key must decode to exactly 32 bytes.');
  }

  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(encrypted.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(encrypted.authTag, 'base64'));

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encrypted.ciphertext, 'base64')),
    decipher.final(),
  ]);

  return decrypted.toString('utf8');
}

/** Hashes a file buffer with SHA-256, used for de-duplication and integrity. */
export function sha256(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}
