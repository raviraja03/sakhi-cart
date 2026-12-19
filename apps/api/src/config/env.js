import './load-env.js';
import { randomBytes } from 'node:crypto';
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
  // Tighter limits per client on catalogue search (per minute) and per customer on checkout and payment calls (per 10 minutes).
  SEARCH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(120),
  CHECKOUT_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(30),
  SWAGGER_ENABLED: bool.optional(),

  // Product photographs (public). Stored under MEDIA_DIR and served at /media by this API (or by Nginx / a CDN). Media URLs
  // are MEDIA_BASE_URL + '/' + key; when unset: http://localhost:PORT/media in development and test, '/media' in production
  // (same origin behind Nginx).
  MEDIA_BASE_URL: z.string().refine((v) => v.startsWith('/') || /^https?:\/\//.test(v), 'must be an http(s) URL or an absolute path').optional(),
  MEDIA_DIR: z.string().default('./media'),
  IMAGE_UPLOAD_MAX_BYTES: z.coerce.number().int().min(100_000).max(20_000_000).default(8_000_000),
  // How long a checkout stock hold lasts before the sweeper releases it.
  RESERVATION_TTL_MINUTES: z.coerce.number().int().min(1).max(120).default(15),

  // Authentication. Secrets are required in production; in development and test a random per-process secret is used
  // (tokens then stop working when the process restarts).
  JWT_ACCESS_SECRET: z.string().min(32, 'must be at least 32 characters').optional(),
  OTP_HMAC_SECRET: z.string().min(32, 'must be at least 32 characters').optional(),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  BCRYPT_COST: z.coerce.number().int().min(4).max(15).default(12),
  // One-time codes go through the e-mail and SMS providers below ('channels'; 'log' is the older name for the same thing).
  // 'disabled' refuses to send any code (sign-in by code and sign-up then answer 503).
  OTP_DELIVERY: z.enum(['channels', 'log', 'disabled']).optional(),
  // Set to true once MFA enrolment exists. Until then admin routes cannot be gated on it.
  ADMIN_MFA_REQUIRED: bool.default(false),

  // Field encryption (bank account numbers). 32 random bytes, base64 encoded: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
  // Required in production. Losing it makes stored account numbers unreadable; rotating it needs a re-encryption job.
  DATA_ENCRYPTION_KEY: z.string().refine((v) => Buffer.from(v, 'base64').length === 32, 'must be 32 random bytes, base64 encoded').optional(),

  // Private document storage (seller verification documents). Files are never served from a public URL.
  STORAGE_DIR: z.string().default('./storage'),
  UPLOAD_MAX_BYTES: z.coerce.number().int().min(100_000).max(20_000_000).default(5_000_000),

  // Storefront page rendering for search engines and link previews (src/modules/seo). PUBLIC_SITE_URL is the storefront's
  // public origin (canonical links, sitemap); STOREFRONT_INDEX_FILE is the built storefront index.html (apps/storefront/dist);
  // SEO_ALLOW_INDEXING must match the storefront build's VITE_ALLOW_INDEXING.
  PUBLIC_SITE_URL: z.string().url().optional(),
  STOREFRONT_INDEX_FILE: z.string().optional(),
  SEO_ALLOW_INDEXING: bool.default(false),

  // Payments (src/integrations/payments). Razorpay is the gateway. Keys come from the Razorpay dashboard (Settings > API keys,
  // Webhooks). Outside production only TEST keys (rzp_test_...) are accepted, so a live secret can never be used by mistake.
  // Without keys, checkout answers 503 PAYMENTS_NOT_CONFIGURED.
  RAZORPAY_KEY_ID: z.string().regex(/^rzp_(test|live)_[A-Za-z0-9]+$/, 'must look like rzp_test_... or rzp_live_...').optional(),
  RAZORPAY_KEY_SECRET: z.string().min(8).optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().min(8).optional(),
  RAZORPAY_API_BASE: z.string().url().default('https://api.razorpay.com/v1'),
  // Going live with real money is a business decision, not a configuration slip: live keys (rzp_live_) are refused in
  // production too unless this is set to true by the person who approved going live.
  PAYMENTS_LIVE_APPROVED: bool.default(false),
  PAYMENT_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60_000).default(10_000),

  // Customer communication (src/integrations/messaging). One provider per channel:
  //   log       development and test ONLY: messages go to an in-memory outbox (tests read it) and the log. Refused in production.
  //   disabled  nothing is sent; messages for the channel are logged as SKIPPED (CHANNEL_NOT_CONFIGURED).
  //   smtp | msg91 | meta   the real providers. Their credentials live here, on the server, and are never sent to a browser.
  // Production defaults to disabled for every channel until the business approves a provider and its credentials are set.
  NOTIFY_EMAIL_PROVIDER: z.enum(['log', 'smtp', 'disabled']).optional(),
  NOTIFY_SMS_PROVIDER: z.enum(['log', 'msg91', 'disabled']).optional(),
  NOTIFY_WHATSAPP_PROVIDER: z.enum(['log', 'meta', 'disabled']).optional(),
  NOTIFY_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60_000).default(10_000),
  // Turn the background sender off (for example on a second API instance used only for reports). Default on.
  NOTIFY_WORKER: bool.default(true),
  // Background jobs (stock holds, payment sweep, ledger, notifications, reminders) run inside the API process by default.
  // Set RUN_JOBS=false on the API when a separate worker process runs them (npm run worker; see docs/PRODUCTION_DEPLOYMENT.md).
  RUN_JOBS: bool.default(true),
  EMAIL_FROM: z.string().min(3).optional(), // "Sakhi Cart <no-reply@example.com>"
  EMAIL_REPLY_TO: z.string().email().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_SECURE: bool.default(false), // true for port 465 (TLS from the start); 587 upgrades with STARTTLS
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  // MSG91 (India, DLT-registered templates). Each SMS template's "provider template id" is its MSG91 template id.
  MSG91_AUTH_KEY: z.string().min(8).optional(),
  MSG91_SENDER_ID: z.string().regex(/^[A-Z]{6}$/, 'must be the 6-letter DLT sender id').optional(),
  MSG91_API_BASE: z.string().url().default('https://control.msg91.com/api/v5'),
  // WhatsApp Business (Meta Cloud API). Each WhatsApp template's "provider template id" is its approved template name.
  WHATSAPP_ACCESS_TOKEN: z.string().min(16).optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().regex(/^\d{6,20}$/, 'must be the numeric phone number id').optional(),
  WHATSAPP_API_BASE: z.string().url().default('https://graph.facebook.com/v21.0'),
  // Where staff open the admin panel (links in staff e-mails). Optional.
  ADMIN_SITE_URL: z.string().url().optional(),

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
    if (!env.JWT_ACCESS_SECRET) missing.push('JWT_ACCESS_SECRET');
    if (!env.OTP_HMAC_SECRET) missing.push('OTP_HMAC_SECRET');
    if (!env.DATA_ENCRYPTION_KEY) missing.push('DATA_ENCRYPTION_KEY');
    if (env.OTP_DELIVERY === 'log') throw new Error('OTP_DELIVERY=log is for development only and would expose one-time codes in logs.');
    for (const key of ['NOTIFY_EMAIL_PROVIDER', 'NOTIFY_SMS_PROVIDER', 'NOTIFY_WHATSAPP_PROVIDER']) {
      if (env[key] === 'log') throw new Error(`${key}=log is for development only: messages would not be delivered and would appear in logs.`);
    }
    if (env.CORS_ORIGINS.split(',').some((o) => o.trim() === '*')) {
      throw new Error('CORS_ORIGINS must list explicit origins in production; "*" is not allowed.');
    }
    if (missing.length) throw new Error(`Missing required production settings: ${missing.join(', ')}`);
  }

  // Live payment keys are for production only; a half-configured gateway is refused rather than half-working.
  if (env.NODE_ENV === 'production' && env.RAZORPAY_KEY_ID?.startsWith('rzp_live_') && !env.PAYMENTS_LIVE_APPROVED) {
    throw new Error('RAZORPAY_KEY_ID is a LIVE key but PAYMENTS_LIVE_APPROVED is not true. Live payments need explicit approval (docs/PRODUCTION_DEPLOYMENT.md).');
  }
  if (env.NODE_ENV !== 'production' && env.RAZORPAY_KEY_ID?.startsWith('rzp_live_')) {
    throw new Error('RAZORPAY_KEY_ID is a LIVE key. Outside production use test keys (rzp_test_...).');
  }
  const razorpayParts = [env.RAZORPAY_KEY_ID, env.RAZORPAY_KEY_SECRET, env.RAZORPAY_WEBHOOK_SECRET].filter(Boolean).length;
  if (razorpayParts > 0 && razorpayParts < 3) throw new Error('Set all of RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET, or none of them.');

  // A chosen provider must be fully configured: a half-configured channel is refused rather than half-working.
  const need = (provider, keys) => {
    const missing = keys.filter((k) => !env[k]);
    if (missing.length) throw new Error(`${provider} is selected but ${missing.join(', ')} ${missing.length > 1 ? 'are' : 'is'} not set.`);
  };
  if (env.NOTIFY_EMAIL_PROVIDER === 'smtp') need('NOTIFY_EMAIL_PROVIDER=smtp', ['SMTP_HOST', 'EMAIL_FROM']);
  if (env.NOTIFY_SMS_PROVIDER === 'msg91') need('NOTIFY_SMS_PROVIDER=msg91', ['MSG91_AUTH_KEY', 'MSG91_SENDER_ID']);
  if (env.NOTIFY_WHATSAPP_PROVIDER === 'meta') need('NOTIFY_WHATSAPP_PROVIDER=meta', ['WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID']);

  const isProduction = env.NODE_ENV === 'production';
  const devDefault = isProduction ? 'disabled' : 'log';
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
      searchRateLimitMax: env.SEARCH_RATE_LIMIT_MAX,
      checkoutRateLimitMax: env.CHECKOUT_RATE_LIMIT_MAX,
    },
    mediaBaseUrl: (env.MEDIA_BASE_URL ?? (isProduction ? '/media' : `http://localhost:${env.PORT}/media`)).replace(/\/$/, ''),
    media: { dir: env.MEDIA_DIR, maxUploadBytes: env.IMAGE_UPLOAD_MAX_BYTES },
    inventory: { reservationTtlMinutes: env.RESERVATION_TTL_MINUTES },
    auth: {
      accessSecret: env.JWT_ACCESS_SECRET ?? randomBytes(48).toString('base64url'),
      otpSecret: env.OTP_HMAC_SECRET ?? randomBytes(48).toString('base64url'),
      accessTtlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
      bcryptCost: env.BCRYPT_COST,
      otpDelivery: env.OTP_DELIVERY === 'disabled' ? 'disabled' : 'channels',
      adminMfaRequired: env.ADMIN_MFA_REQUIRED,
    },
    security: { dataKey: env.DATA_ENCRYPTION_KEY ? Buffer.from(env.DATA_ENCRYPTION_KEY, 'base64') : randomBytes(32) },
    storage: { dir: env.STORAGE_DIR, maxUploadBytes: env.UPLOAD_MAX_BYTES },
    swaggerEnabled: env.SWAGGER_ENABLED ?? !isProduction,
    seo: { siteUrl: env.PUBLIC_SITE_URL?.replace(/\/+$/, '') ?? null, indexFile: env.STOREFRONT_INDEX_FILE ?? null, allowIndexing: env.SEO_ALLOW_INDEXING },
    payments: {
      razorpay: env.RAZORPAY_KEY_ID ? { keyId: env.RAZORPAY_KEY_ID, keySecret: env.RAZORPAY_KEY_SECRET, webhookSecret: env.RAZORPAY_WEBHOOK_SECRET, apiBase: env.RAZORPAY_API_BASE.replace(/\/+$/, ''), live: env.RAZORPAY_KEY_ID.startsWith('rzp_live_') } : null,
      timeoutMs: env.PAYMENT_TIMEOUT_MS,
    },
    jobs: { inline: env.RUN_JOBS },
    messaging: {
      email: env.NOTIFY_EMAIL_PROVIDER ?? devDefault,
      sms: env.NOTIFY_SMS_PROVIDER ?? devDefault,
      whatsapp: env.NOTIFY_WHATSAPP_PROVIDER ?? devDefault,
      timeoutMs: env.NOTIFY_TIMEOUT_MS,
      worker: env.NOTIFY_WORKER,
      from: env.EMAIL_FROM ?? 'Sakhi Cart <no-reply@sakhicart.example>',
      replyTo: env.EMAIL_REPLY_TO ?? null,
      smtp: env.SMTP_HOST ? { host: env.SMTP_HOST, port: env.SMTP_PORT, secure: env.SMTP_SECURE, user: env.SMTP_USER ?? null, password: env.SMTP_PASSWORD ?? null } : null,
      msg91: env.MSG91_AUTH_KEY ? { authKey: env.MSG91_AUTH_KEY, senderId: env.MSG91_SENDER_ID, apiBase: env.MSG91_API_BASE.replace(/\/+$/, '') } : null,
      meta: env.WHATSAPP_ACCESS_TOKEN ? { token: env.WHATSAPP_ACCESS_TOKEN, phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID, apiBase: env.WHATSAPP_API_BASE.replace(/\/+$/, '') } : null,
      siteUrl: (env.PUBLIC_SITE_URL ?? (isProduction ? '' : 'http://localhost:5173')).replace(/\/+$/, ''),
      adminUrl: (env.ADMIN_SITE_URL ?? (isProduction ? '' : 'http://localhost:5175')).replace(/\/+$/, ''),
    },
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
