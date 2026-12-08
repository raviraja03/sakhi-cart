import pinoHttp from 'pino-http';
import { logger } from '../config/logger.js';

const QUIET_PATHS = new Set(['/health', '/health/ready', '/api/v1/health', '/api/v1/health/ready']);

export const requestLogger = pinoHttp({
  logger,
  genReqId: (req) => req.id,
  autoLogging: { ignore: (req) => QUIET_PATHS.has(req.url) },
  customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
  // Log the path without the query string (queries can carry search terms and tokens) and a small header subset.
  serializers: {
    req: (req) => ({ id: req.id, method: req.method, path: String(req.url).split('?')[0], remoteAddress: req.remoteAddress }),
    res: (res) => ({ statusCode: res.statusCode }),
  },
});
