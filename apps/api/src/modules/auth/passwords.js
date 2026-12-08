import bcrypt from 'bcryptjs';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { PASSWORD_RULES } from './policy.js';

export const hashPassword = (password) => bcrypt.hash(password, env.auth.bcryptCost);

// Compared against when the account does not exist, so response time does not reveal whether it does.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', env.auth.bcryptCost);

export async function verifyPassword(password, hash) {
  return bcrypt.compare(password, hash ?? DUMMY_HASH).then((ok) => ok && Boolean(hash));
}

/** Returns an error message, or null when the password is acceptable. */
export function passwordProblem(password, { kind = 'customer', identifiers = [] } = {}) {
  const rules = PASSWORD_RULES[kind];
  if (password.length < rules.min) return `Use at least ${rules.min} characters.`;
  if (Buffer.byteLength(password, 'utf8') > rules.maxBytes) return `Use at most ${rules.maxBytes} bytes (about ${rules.maxBytes} characters).`;
  if (/^(.)\1+$/.test(password)) return 'Do not repeat a single character.';
  const lower = password.toLowerCase();
  if (identifiers.some((id) => id && lower.includes(String(id).toLowerCase().split('@')[0]) && String(id).length >= 4)) {
    return 'Do not include your name, e-mail or phone number in the password.';
  }
  return null;
}

export function assertPassword(password, options) {
  const problem = passwordProblem(password, options);
  if (problem) throw ApiError.validation({ password: problem });
}
