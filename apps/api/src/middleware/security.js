import compression from 'compression';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

/** Security headers for a JSON API: nothing may be loaded or framed from a response. */
export const apiHelmet = helmet({
  contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
  crossOriginResourcePolicy: { policy: 'same-site' },
  hsts: env.isProduction ? { maxAge: 31_536_000, includeSubDomains: true } : false, // HSTS is also set at Nginx
  referrerPolicy: { policy: 'no-referrer' },
});

/** Swagger UI needs inline styles/scripts of its own; applied to the docs routes only. */
export const docsHelmet = helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:'],
      frameAncestors: ["'none'"],
    },
  },
});

/** Strict allowlist (TRD 12). Requests with no Origin header (server-to-server, curl, health checks) pass through. */
export const corsMiddleware = cors({
  origin(origin, callback) {
    if (!origin || env.http.corsOrigins.includes(origin)) return callback(null, true);
    const error = new Error('Origin not allowed');
    error.code = 'CORS_ORIGIN_DENIED';
    callback(error);
  },
  credentials: true, // refresh-token cookie flow
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id', 'Idempotency-Key', 'X-Seller-Id'],
  exposedHeaders: ['X-Request-Id', 'RateLimit', 'RateLimit-Policy', 'Retry-After'],
  maxAge: 600,
});

export const compressionMiddleware = compression();

export function createRateLimiter({ windowMs = env.http.rateLimitWindowMs, limit = env.http.rateLimitMax, keyGenerator } = {}) {
  return rateLimit({
    windowMs,
    limit,
    ...(keyGenerator && { keyGenerator, validate: { keyGeneratorIpFallback: false } }),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: (req) => req.path.startsWith('/health'),
    handler: (_req, _res, next) => next(ApiError.tooMany()),
  });
}

// The only endpoints that accept a file upload. Everything else must send JSON.
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const MULTIPART_ROUTES = [
  /^\/seller\/application\/documents$/,
  /^\/seller\/profile\/images\/(logo|cover)$/,
  new RegExp(`^/seller/products/${UUID}/media$`),
  new RegExp(`^/admin/(categories|banners|cms/pages)/${UUID}/image$`),
  new RegExp(`^/seller/products/${UUID}/claims/(GI|ODOP|SHG|HANDMADE)/evidence$`),
  // Support messages with attachments (JSON is accepted on the same routes when there are no files).
  /^\/me\/support\/tickets$/,
  new RegExp(`^/(me|admin)/support/tickets/${UUID}/messages$`),
];

/** State-changing requests with a body must be JSON (TRD 12: content-type validation). */
export function requireJsonBody(req, _res, next) {
  const hasBody = Number(req.get('content-length') ?? 0) > 0 || req.get('transfer-encoding');
  if (req.method === 'POST' && MULTIPART_ROUTES.some((r) => r.test(req.path)) && req.is('multipart/form-data')) return next();
  if (['POST', 'PUT', 'PATCH'].includes(req.method) && hasBody && !req.is('application/json')) {
    return next(new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json.'));
  }
  next();
}

/** API responses are private and uncacheable unless a route opts in. */
export function noStore(_req, res, next) {
  res.setHeader('Cache-Control', 'no-store');
  next();
}
