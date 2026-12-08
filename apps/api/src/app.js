import express from 'express';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env.js';
import { buildOpenApiSpec } from './docs/openapi.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { requestId } from './middleware/requestId.js';
import { requestLogger } from './middleware/requestLogger.js';
import {
  apiHelmet,
  compressionMiddleware,
  corsMiddleware,
  createRateLimiter,
  docsHelmet,
  noStore,
  requireJsonBody,
} from './middleware/security.js';
import { categoriesRouter } from './modules/categories/categories.routes.js';
import { healthRouter } from './modules/health/health.routes.js';
import { productsRouter } from './modules/products/products.routes.js';

export const API_PREFIX = '/api/v1';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.http.trustProxy); // needed so rate limits and logs see the real client IP behind Nginx
  app.set('etag', 'strong');

  app.use(requestId);
  app.use(requestLogger);
  app.use(compressionMiddleware);
  app.use(corsMiddleware);

  // Probes live outside the versioned prefix too, because load balancers and Docker call them directly.
  app.use(apiHelmet, noStore, healthRouter);

  const v1 = express.Router();
  v1.use(createRateLimiter());
  v1.use(requireJsonBody);
  v1.use(express.json({ limit: env.http.bodyLimit, strict: true }));
  v1.use(healthRouter);
  v1.use(categoriesRouter);
  v1.use(productsRouter);

  if (env.swaggerEnabled) {
    const spec = buildOpenApiSpec({ serverUrl: API_PREFIX });
    app.get(`${API_PREFIX}/openapi.json`, apiHelmet, (_req, res) => res.json(spec));
    app.use(`${API_PREFIX}/docs`, docsHelmet, swaggerUi.serve, swaggerUi.setup(spec, { customSiteTitle: 'Sakhi Cart API' }));
  }

  app.use(API_PREFIX, apiHelmet, noStore, v1);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
