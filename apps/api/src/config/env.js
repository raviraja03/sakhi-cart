import './load-env.js';
import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  HOST: z.string().default('0.0.0.0'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),

  // Database. DATABASE_URL wins; otherwise the DB_* parts are used. Never log either.
  DATABASE_URL: z.string().url().optional(),
  DB_HOST: z.string().default('localhost'),
  DB_PORT: z.coerce.number().int().default(5432),
  DB_NAME: z.string().default('sakhi_cart'),
  DB_USER: z.string().default('sakhi'),
  DB_PASSWORD: z.string().optional(),
  DB_SSL: bool.default(false),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  DB_POOL_MIN: z.coerce.number().int().min(0).default(0),
  DB_LOG_QUERIES: bool.default(false),

  // HTTP
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  TRUST_PROXY: z.string().default('false'), // 'false' | 'true' | hop count | CIDR list
  BODY_LIMIT: z.string().default('100kb'),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  SWAGGER_ENABLED: bool.optional(),

  // Public base URL of the media bucket/CDN. Product media is stored as object keys and exposed as URLs built from this.
  MEDIA_BASE_URL: z.string().url().optional(),

  // Seeding (development and test only)
  SEED_ADMIN_EMAIL: z.string().email().default('admin@sakhicart.example'),
  SEED_ADMIN_PASSWORD: z.string().min(12).optional(),
});

export function parseEnv(source = process.env) {
  // An empty value (KEY=) means "not set".
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== ''));
  const result = schema.safeParse(cleaned);
  if (!result.success) {
    const problems = result.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  const env = result.data;

  if (env.NODE_ENV === 'production') {
    const missing = [];
    if (!env.DATABASE_URL && !env.DB_PASSWORD) missing.push('DATABASE_URL (or DB_PASSWORD)');
    if (env.CORS_ORIGINS.split(',').some((o) => o.trim() === '*')) {
      throw new Error('CORS_ORIGINS must list explicit origins in production; "*" is not allowed.');
    }
    if (missing.length) throw new Error(`Missing required production settings: ${missing.join(', ')}`);
  }

  const isProduction = env.NODE_ENV === 'production';
  return {
    nodeEnv: env.NODE_ENV,
    isProduction,
    isTest: env.NODE_ENV === 'test',
    port: env.PORT,
    host: env.HOST,
    logLevel: env.LOG_LEVEL ?? (isProduction ? 'info' : env.NODE_ENV === 'test' ? 'silent' : 'debug'),
    db: {
      url: env.DATABASE_URL,
      host: env.DB_HOST,
      port: env.DB_PORT,
      name: env.DB_NAME,
      user: env.DB_USER,
      password: env.DB_PASSWORD,
      ssl: env.DB_SSL,
      poolMax: env.DB_POOL_MAX,
      poolMin: env.DB_POOL_MIN,
      logQueries: env.DB_LOG_QUERIES,
    },
    http: {
      corsOrigins: env.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean),
      trustProxy: parseTrustProxy(env.TRUST_PROXY),
      bodyLimit: env.BODY_LIMIT,
      rateLimitWindowMs: env.RATE_LIMIT_WINDOW_MS,
      rateLimitMax: env.RATE_LIMIT_MAX,
    },
    mediaBaseUrl: env.MEDIA_BASE_URL?.replace(/\/$/, ''),
    swaggerEnabled: env.SWAGGER_ENABLED ?? !isProduction,
    seed: { adminEmail: env.SEED_ADMIN_EMAIL, adminPassword: env.SEED_ADMIN_PASSWORD },
  };
}

function parseTrustProxy(value) {
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (/^\d+$/.test(value)) return Number(value);
  return value; // CIDR / named subnet list
}

export const env = parseEnv();
