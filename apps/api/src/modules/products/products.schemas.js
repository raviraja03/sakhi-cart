import { z } from 'zod';
import { paginationQuery } from '../../utils/pagination.js';

const slug = z.string().min(1).max(160).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lowercase letters, digits and hyphens.');

export const listProductsQuery = z
  .object({
  ...paginationQuery(24),
  q: z.string().trim().min(1).max(100).optional(),
  category: slug.optional(), // matches the category or any of its direct children
  seller: slug.optional(),
  minPrice: z.coerce.number().int().min(0).optional(), // paise
  maxPrice: z.coerce.number().int().min(0).optional(),
  handmade: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  sort: z.enum(['newest', 'price_asc', 'price_desc']).default('newest'),
  })
  .strict()
  .refine((q) => q.minPrice == null || q.maxPrice == null || q.minPrice <= q.maxPrice, {
    message: 'minPrice must not be greater than maxPrice.',
    path: ['minPrice'],
  });

export const productParams = { slug };
