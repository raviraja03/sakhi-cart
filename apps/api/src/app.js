import cookieParser from 'cookie-parser';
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
import { adminOnboardingRouter, applicationRouter, onboardingPublicRouter } from './modules/onboarding/onboarding.routes.js';
import { adminRouter } from './modules/admin/admin.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { meRouter } from './modules/me/me.routes.js';
import { shopRouter } from './modules/shop/shop.routes.js';
import { checkoutRouter, webhookRoute } from './modules/checkout/checkout.routes.js';
import { seoRouter } from './modules/seo/seo.routes.js';
import { sellerRouter } from './modules/seller/seller.routes.js';
import { publicCatalogueRouter } from './modules/catalogue/catalogue.routes.js';
import { publicCmsRouter } from './modules/backoffice/cms.routes.js';
import { meSupportRouter, publicServiceRouter } from './modules/backoffice/service.routes.js';
import { publicSettingsRouter } from './modules/backoffice/settings.routes.js';
import { healthRouter } from './modules/health/health.routes.js';
import { meNotificationsRouter } from './modules/notifications/notifications.routes.js';
import { mediaStatic } from './middleware/media.js';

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
  // Public product photographs (in production Nginx or a CDN usually serves this directory instead). Mounted before the
  // API's no-store headers so the files can be cached.
  app.use('/media', mediaStatic());
  app.use(apiHelmet, noStore, healthRouter);

  // Payment gateway webhooks: before the JSON parser and the rate limiter (the signature covers the raw body; the gateway
  // retries in bursts).
  app.post(`${API_PREFIX}/webhooks/razorpay`, apiHelmet, noStore, ...webhookRoute);

  const v1 = express.Router();
  v1.use(createRateLimiter());
  v1.use(requireJsonBody);
  v1.use(express.json({ limit: env.http.bodyLimit, strict: true }));
  v1.use(cookieParser());
  v1.use(healthRouter);
  v1.use(publicCatalogueRouter);
  v1.use(seoRouter);
  v1.use(publicCmsRouter);
  v1.use(publicServiceRouter);
  v1.use(publicSettingsRouter);
  v1.use(authRouter);
  v1.use(shopRouter); // before meRouter: it authenticates /me/wishlist itself
  v1.use(checkoutRouter); // before meRouter: it authenticates /me/orders/:id/details and /cancel itself
  v1.use(meNotificationsRouter);
  v1.use(meSupportRouter);
  v1.use(meRouter);
  v1.use(onboardingPublicRouter);
  v1.use(applicationRouter);
  v1.use(sellerRouter);
  v1.use(adminOnboardingRouter);
  v1.use(adminRouter);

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
