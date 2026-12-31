import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';

export interface Argon2Params {
  memory?: number | undefined;
  passes?: number | undefined;
  parallelism?: number | undefined;
  tagLength?: number | undefined;
}

const DEFAULT_MEMORY_KIB = 19_456;
const DEFAULT_PASSES = 2;
const DEFAULT_PARALLELISM = 1;
const DEFAULT_TAG_LENGTH = 32;

function toUnpaddedBase64(buf: Buffer): string {
  return buf.toString('base64').replace(/=+$/g, '');
}

function fromBase64(b64: string): Buffer {
  const normalized = b64.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64');
}

function deriveArgon2id(
  password: string,
  salt: Buffer,
  memory: number,
  passes: number,
  parallelism: number,
  tagLength: number
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2(
      'argon2id',
      {
        message: password,
        nonce: salt,
        memory,
        passes,
        parallelism,
        tagLength
      },
      (err, derivedKey) => {
        if (err) {
          reject(err);
          return;
        }
        resolve(derivedKey);
      }
    );
  });
}

/**
 * Hashes a plaintext password using Argon2id into a standard PHC string:
 * `$argon2id$v=19$m=<mem>,t=<passes>,p=<parallelism>$<salt>$<hash>`.
 */
export async function hashPassword(plain: string, params: Argon2Params = {}): Promise<string> {
  if (typeof plain !== 'string' || plain.length === 0) {
    throw new Error('Password tidak boleh kosong.');
  }

  const memory = params.memory ?? DEFAULT_MEMORY_KIB;
  const passes = params.passes ?? DEFAULT_PASSES;
  const parallelism = params.parallelism ?? DEFAULT_PARALLELISM;
  const tagLength = params.tagLength ?? DEFAULT_TAG_LENGTH;
  const salt = randomBytes(16);

  const hash = await deriveArgon2id(plain, salt, memory, passes, parallelism, tagLength);
  return `$argon2id$v=19$m=${memory},t=${passes},p=${parallelism}$${toUnpaddedBase64(salt)}$${toUnpaddedBase64(hash)}`;
}

/**
 * Verifies a plaintext password against a stored Argon2id PHC hash.
 * Plaintext or non-Argon2id strings are always rejected (BLUEPRINT S6).
 */
export async function verifyPassword(plain: string, storedHash: string): Promise<boolean> {
  if (typeof plain !== 'string' || plain.length === 0) return false;
  if (typeof storedHash !== 'string' || !storedHash.startsWith('$argon2id$')) return false;

  const parts = storedHash.split('$');
  // Expected: ['', 'argon2id', 'v=19', 'm=...,t=...,p=...', '<salt>', '<hash>']
  if (parts.length !== 6) return false;
  if (parts[1] !== 'argon2id' || parts[2] !== 'v=19') return false;

  const paramMatch = (parts[3] ?? '').match(/^m=(\d+),t=(\d+),p=(\d+)$/);
  if (!paramMatch) return false;

  const memory = Number(paramMatch[1]);
  const passes = Number(paramMatch[2]);
  const parallelism = Number(paramMatch[3]);
  if (
    !Number.isInteger(memory) ||
    memory < 1024 ||
    !Number.isInteger(passes) ||
    passes < 1 ||
    !Number.isInteger(parallelism) ||
    parallelism < 1
  ) {
    return false;
  }

  const saltB64 = parts[4] ?? '';
  const hashB64 = parts[5] ?? '';
  if (!saltB64 || !hashB64) return false;

  const salt = fromBase64(saltB64);
  const expectedHash = fromBase64(hashB64);
  if (salt.length < 8 || expectedHash.length < 16) return false;

  try {
    const derived = await deriveArgon2id(
      plain,
      salt,
      memory,
      passes,
      parallelism,
      expectedHash.length
    );
    if (derived.length !== expectedHash.length) return false;
    return timingSafeEqual(derived, expectedHash);
  } catch {
    return false;
  }
}
