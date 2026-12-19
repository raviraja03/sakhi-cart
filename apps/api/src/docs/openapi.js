import { createRequire } from 'node:module';
import { authPaths, authSecuritySchemes, authTags } from './openapi.auth.js';
import { backofficePaths, backofficeTags } from './openapi.backoffice.js';
import { shopPaths, shopTags } from './openapi.shop.js';
import { checkoutPaths, checkoutTags } from './openapi.checkout.js';
import { sellerPaths, sellerTags } from './openapi.seller.js';
import { cataloguePaths, catalogueTags } from './openapi.catalogue.js';

const pkg = createRequire(import.meta.url)('../../package.json');

const envelope = (data) => ({
  type: 'object',
  required: ['success', 'data', 'meta'],
  properties: {
    success: { type: 'boolean', example: true },
    data,
    meta: { $ref: '#/components/schemas/Meta' },
  },
});

const errorResponse = (description) => ({
  description,
  content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
});

const requestIdHeader = {
  description: 'Echoed or generated request ID; quote it when reporting a problem.',
  schema: { type: 'string' },
};

/** OpenAPI 3.0.3 description of the API. tests/openapi.test.js checks every documented path really responds. */
export function buildOpenApiSpec({ serverUrl = '/api/v1' } = {}) {
  return {
    openapi: '3.0.3',
    info: {
      title: 'Sakhi Cart API',
      version: pkg.version,
      description:
        'REST API for the Sakhi Cart marketplace. All money is in integer paise (`*Minor` fields, currency INR). ' +
        'All timestamps are ISO-8601 UTC. Every response carries an `X-Request-Id` header and `meta.requestId`.',
    },
    servers: [{ url: serverUrl }],
    tags: [
      { name: 'Health', description: 'Liveness and readiness probes' },
      { name: 'Catalogue', description: 'Public catalogue (no authentication)' },
      ...authTags,
      ...catalogueTags,
      ...backofficeTags,
      ...shopTags,
      ...checkoutTags,
      ...sellerTags,
    ],
    paths: {
      ...authPaths,
      ...cataloguePaths,
      ...backofficePaths,
      ...shopPaths,
      ...checkoutPaths,
      ...sellerPaths,
      '/health': {
        get: {
          tags: ['Health'],
          summary: 'Liveness probe',
          description: 'Returns 200 while the process is running. Does not check dependencies.',
          responses: {
            200: {
              description: 'Alive',
              content: {
                'application/json': {
                  schema: envelope({
                    type: 'object',
                    properties: {
                      status: { type: 'string', example: 'ok' },
                      uptimeSeconds: { type: 'integer' },
                      time: { type: 'string', format: 'date-time' },
                    },
                  }),
                },
              },
            },
          },
        },
      },
      '/health/ready': {
        get: {
          tags: ['Health'],
          summary: 'Readiness probe',
          description: 'Returns 200 when PostgreSQL is reachable and every migration is applied; otherwise 503.',
          responses: {
            200: { description: 'Ready' },
            503: { description: 'Not ready (database down, migrations pending or shutting down)' },
          },
        },
      },
      '/health/jobs': {
        get: {
          tags: ['Health'],
          summary: 'Background jobs',
          description: 'Status of each background job from its last recorded run: ok, stale (no run for three intervals), failing (last run failed), never (has not run) or disabled. Returns 503 unless every job is ok or disabled. Error details are never included; they are in the worker log.',
          responses: {
            200: {
              description: 'All jobs healthy',
              content: {
                'application/json': {
                  schema: envelope({
                    type: 'object',
                    properties: {
                      status: { type: 'string', example: 'ok' },
                      jobs: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            job: { type: 'string', example: 'payments' },
                            status: { type: 'string', enum: ['ok', 'stale', 'failing', 'never', 'disabled'] },
                            everySeconds: { type: 'integer' },
                            lastFinishedAt: { type: 'string', format: 'date-time', nullable: true },
                            lastSuccessAt: { type: 'string', format: 'date-time', nullable: true },
                          },
                        },
                      },
                    },
                  }),
                },
              },
            },
            503: { description: 'At least one job is stale, failing or has never run' },
          },
        },
      },
      '/categories': {
        get: {
          tags: ['Catalogue'],
          summary: 'Category tree',
          description: 'Active top-level categories with their active children.',
          responses: {
            200: {
              description: 'Category tree',
              headers: { 'X-Request-Id': requestIdHeader },
              content: {
                'application/json': {
                  schema: envelope({ type: 'array', items: { $ref: '#/components/schemas/Category' } }),
                },
              },
            },
          },
        },
      },
      '/products': {
        get: {
          tags: ['Catalogue'],
          summary: 'List products',
          description: 'Only ACTIVE products from ACTIVE sellers are listed. Page size is capped at 100.',
          parameters: [
            { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
            { name: 'pageSize', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 24 } },
            { name: 'q', in: 'query', description: 'Full-text search', schema: { type: 'string', maxLength: 100 } },
            { name: 'category', in: 'query', description: 'Category slug (includes its children)', schema: { type: 'string' } },
            { name: 'seller', in: 'query', description: 'Seller slug', schema: { type: 'string' } },
            { name: 'minPrice', in: 'query', description: 'Paise', schema: { type: 'integer', minimum: 0 } },
            { name: 'maxPrice', in: 'query', description: 'Paise', schema: { type: 'integer', minimum: 0 } },
            { name: 'handmade', in: 'query', schema: { type: 'boolean' } },
            { name: 'sort', in: 'query', schema: { type: 'string', enum: ['newest', 'price_asc', 'price_desc'], default: 'newest' } },
          ],
          responses: {
            200: {
              description: 'A page of products',
              content: {
                'application/json': {
                  schema: envelope({ type: 'array', items: { $ref: '#/components/schemas/ProductSummary' } }),
                },
              },
            },
            400: errorResponse('Invalid query parameters (`VALIDATION_ERROR` with `fields`)'),
            429: errorResponse('Rate limit exceeded'),
          },
        },
      },
      '/products/{slug}': {
        get: {
          tags: ['Catalogue'],
          summary: 'Product detail',
          parameters: [{ name: 'slug', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            200: {
              description: 'The product with variants, media and verified provenance',
              content: { 'application/json': { schema: envelope({ $ref: '#/components/schemas/ProductDetail' }) } },
            },
            404: errorResponse('Not found, or not publicly visible'),
          },
        },
      },
    },
    components: {
      securitySchemes: authSecuritySchemes,
      schemas: {
        Meta: {
          type: 'object',
          properties: {
            requestId: { type: 'string' },
            pagination: {
              type: 'object',
              properties: {
                page: { type: 'integer' },
                pageSize: { type: 'integer' },
                total: { type: 'integer' },
                totalPages: { type: 'integer' },
              },
            },
          },
        },
        ErrorResponse: {
          type: 'object',
          required: ['success', 'error', 'meta'],
          properties: {
            success: { type: 'boolean', example: false },
            error: {
              type: 'object',
              required: ['code', 'message'],
              properties: {
                code: { type: 'string', example: 'VALIDATION_ERROR' },
                message: { type: 'string' },
                fields: { type: 'object', additionalProperties: { type: 'string' } },
              },
            },
            meta: { $ref: '#/components/schemas/Meta' },
          },
        },
        Category: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            slug: { type: 'string' },
            name: { type: 'string' },
            description: { type: 'string', nullable: true },
            imageKey: { type: 'string', nullable: true },
            sortOrder: { type: 'integer' },
            children: { type: 'array', items: { $ref: '#/components/schemas/Category' } },
          },
        },
        Media: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            type: { type: 'string', enum: ['IMAGE', 'VIDEO'] },
            url: { type: 'string', nullable: true },
            altText: { type: 'string', nullable: true },
            credit: { type: 'string', nullable: true },
            licence: { type: 'string', nullable: true },
            isPrimary: { type: 'boolean' },
          },
        },
        SellerSummary: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            slug: { type: 'string' },
            displayName: { type: 'string' },
            sellerType: { type: 'string', enum: ['SHG', 'ARTISAN', 'HOME_ENTREPRENEUR', 'COOPERATIVE', 'OTHER'] },
            state: { type: 'string', nullable: true },
            city: { type: 'string', nullable: true },
          },
        },
        ProductSummary: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            slug: { type: 'string' },
            title: { type: 'string' },
            shortDescription: { type: 'string', nullable: true },
            priceMinor: { type: 'integer', description: 'Paise', example: 129900 },
            compareAtPriceMinor: { type: 'integer', nullable: true },
            currency: { type: 'string', example: 'INR' },
            isHandmade: { type: 'boolean', description: "The seller's declaration. Not a verified claim." },
            ratingAverage: { type: 'number' },
            ratingCount: { type: 'integer' },
            seller: { $ref: '#/components/schemas/SellerSummary' },
            image: { allOf: [{ $ref: '#/components/schemas/Media' }], nullable: true },
          },
        },
        ProductDetail: {
          allOf: [
            { $ref: '#/components/schemas/ProductSummary' },
            {
              type: 'object',
              properties: {
                description: { type: 'string', nullable: true },
                materials: { type: 'array', items: { type: 'string' } },
                verifiedProvenance: {
                  type: 'array',
                  description: 'Only administrator-verified ODOP / GI / SHG / handmade claims.',
                  items: {
                    type: 'object',
                    properties: { type: { type: 'string', enum: ['ODOP', 'GI', 'SHG', 'HANDMADE'] }, referenceCode: { type: 'string', nullable: true } },
                  },
                },
                media: { type: 'array', items: { $ref: '#/components/schemas/Media' } },
                variants: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      id: { type: 'string', format: 'uuid' },
                      sku: { type: 'string' },
                      title: { type: 'string', nullable: true },
                      options: { type: 'object', additionalProperties: { type: 'string' } },
                      priceMinor: { type: 'integer' },
                      inStock: { type: 'boolean' },
                      lowStock: { type: 'boolean' },
                    },
                  },
                },
              },
            },
          ],
        },
      },
    },
  };
}
