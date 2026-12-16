import crypto from 'node:crypto';
import argon2 from 'argon2';

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

/**
 * Argon2id parameters following OWASP Password Storage Cheat Sheet baseline:
 * - type: argon2id (hybrid resistance against GPU and side-channel attacks)
 * - memoryCost: 65536 KiB (64 MiB)
 * - timeCost: 3 iterations
 * - parallelism: 1 thread
 */
export const ARGON2_OPTIONS = Object.freeze({
  type: argon2.argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 1,
});

// Precomputed dummy hash using the same Argon2id parameters so unknown-email
// login attempts execute full verification work and match response timing.
const dummyHashPromise = argon2.hash(crypto.randomBytes(32).toString('hex'), ARGON2_OPTIONS);

/**
 * Validate password length constraints (no composition rules).
 * @param {string} password
 */
export function validateNewPassword(password) {
  if (typeof password !== 'string') {
    throw new Error('Password must be a string');
  }
  if (password.length < PASSWORD_MIN_LENGTH) {
    throw new Error(`Password must be at least ${PASSWORD_MIN_LENGTH} characters`);
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    throw new Error(`Password must be at most ${PASSWORD_MAX_LENGTH} characters`);
  }
}

/**
 * Hash a new password with Argon2id.
 * @param {string} plainPassword
 * @returns {Promise<string>}
 */
export async function hashPassword(plainPassword) {
  validateNewPassword(plainPassword);
  return argon2.hash(plainPassword, ARGON2_OPTIONS);
}

/**
 * Verify a plaintext password against a stored Argon2id hash.
 * @param {string} passwordHash
 * @param {string} plainPassword
 * @returns {Promise<boolean>}
 */
export async function verifyPassword(passwordHash, plainPassword) {
  if (typeof passwordHash !== 'string' || typeof plainPassword !== 'string' || plainPassword.length === 0) {
    return false;
  }
  try {
    return await argon2.verify(passwordHash, plainPassword);
  } catch {
    return false;
  }
}

/**
 * Run an Argon2id verification against the precomputed dummy hash when no user exists.
 * @param {string} plainPassword
 * @returns {Promise<false>}
 */
export async function verifyDummyPassword(plainPassword) {
  const dummyHash = await dummyHashPromise;
  await verifyPassword(dummyHash, plainPassword);
  return false;
}
