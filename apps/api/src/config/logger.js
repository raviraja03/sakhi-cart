import pino from 'pino';
import { env } from './env.js';

// Secrets must never reach logs (TRD 7.1, 11).
export const redactPaths = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  '*.password',
  '*.password_hash',
  '*.passwordHash',
  '*.otp',
  '*.token',
  '*.refreshToken',
  '*.account_number_encrypted',
];

export const logger = pino({
  level: env.logLevel,
  base: { service: 'sakhi-cart-api', env: env.nodeEnv },
  timestamp: pino.stdTimeFunctions.isoTime, // UTC ISO-8601
  redact: { paths: redactPaths, censor: '[redacted]' },
  ...(env.nodeEnv === 'development'
    ? { transport: { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:HH:MM:ss' } } }
    : {}),
});
