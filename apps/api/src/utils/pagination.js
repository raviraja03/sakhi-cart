import { z } from 'zod';

export const MAX_PAGE_SIZE = 100;

/** Reusable query fragment. Page size is capped so no endpoint can be asked for an unbounded list (TRD 6.1). */
export const paginationQuery = (defaultPageSize = 24) => ({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(defaultPageSize),
});

export const toLimitOffset = ({ page, pageSize }) => ({ limit: pageSize, offset: (page - 1) * pageSize });
