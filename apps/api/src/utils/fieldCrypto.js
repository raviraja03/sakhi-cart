import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { env } from '../config/env.js';

/**
 * Application-level encryption for sensitive fields at rest (bank account numbers). AES-256-GCM with a random 96-bit
 * nonce per value. `context` (for example the seller id) is bound as additional authenticated data, so a ciphertext
 * copied onto another row fails to decrypt. Format: v1.<nonce>.<tag>.<ciphertext>, all base64url.
 */
const b64 = (buf) => buf.toString('base64url');

export function encryptField(plain, context, key = env.security.dataKey) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(String(context)));
  const body = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return ['v1', b64(nonce), b64(cipher.getAuthTag()), b64(body)].join('.');
}

export function decryptField(value, context, key = env.security.dataKey) {
  const [version, nonce, tag, body] = String(value).split('.');
  if (version !== 'v1' || !nonce || !tag || !body) throw new Error('Unsupported ciphertext format.');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(nonce, 'base64url'));
  decipher.setAAD(Buffer.from(String(context)));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]).toString('utf8');
}
