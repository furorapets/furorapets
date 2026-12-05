import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const PREFIX = 'enc$v1$';

/**
 * Derive a deterministic 32-byte encryption key from the runtime secret.
 */
function getVaultKey(): Buffer {
  const secret =
    process.env.ENCRYPTION_KEY ||
    process.env.AUTH_SECRET ||
    process.env.JWT_SECRET ||
    'furora-phase2-enterprise-auth-secret-2026';
  return crypto.createHash('sha256').update(secret).digest();
}

/**
 * Encrypt sensitive strings (e.g. 2FA challenge payloads, sensitive tokens) using AES-256-GCM.
 */
export function encryptVaultValue(plainText: string): string {
  const key = getVaultKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString('hex')}$${authTag.toString('hex')}$${encrypted.toString('hex')}`;
}

/**
 * Decrypt an AES-256-GCM encrypted payload produced by encryptVaultValue.
 * Returns null if authentication tag verification fails or payload is malformed.
 */
export function decryptVaultValue(cipherText: string | null | undefined): string | null {
  if (!cipherText || typeof cipherText !== 'string') return null;
  if (!cipherText.startsWith(PREFIX)) return null;

  const rest = cipherText.slice(PREFIX.length);
  const parts = rest.split('$');
  if (parts.length !== 3) return null;

  try {
    const [ivHex, tagHex, encHex] = parts;
    const key = getVaultKey();
    const iv = Buffer.from(ivHex, 'hex');
    const authTag = Buffer.from(tagHex, 'hex');
    const encrypted = Buffer.from(encHex, 'hex');
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

/**
 * Return a safely masked representation of an email address for UI prompts (e.g. "a***n@furora.com").
 */
export function maskEmailAddress(email: string): string {
  const trimmed = (email || '').trim();
  const atIdx = trimmed.indexOf('@');
  if (atIdx <= 1) return trimmed;
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx);
  if (local.length <= 2) {
    return `${local[0]}***${domain}`;
  }
  return `${local[0]}${'*'.repeat(Math.min(5, local.length - 2))}${local[local.length - 1]}${domain}`;
}
