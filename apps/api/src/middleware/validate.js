import { z } from 'zod';
import { ApiError } from '../utils/ApiError.js';

/**
 * validate({ params, query, body }) parses each part with its Zod schema before the handler runs.
 * Parsed (coerced, defaulted, stripped) values are on req.valid.{params,query,body}; handlers must read
 * from there and never from the raw req.query / req.body. Unknown keys are rejected (strict).
 */
export function validate(schemas) {
  const compiled = Object.fromEntries(
    Object.entries(schemas).map(([part, shape]) => [part, shape instanceof z.ZodType ? shape : z.object(shape).strict()]),
  );
  return (req, _res, next) => {
    const fields = {};
    req.valid = req.valid ?? {};
    for (const [part, schema] of Object.entries(compiled)) {
      const result = schema.safeParse(req[part] ?? {});
      if (result.success) {
        req.valid[part] = result.data;
      } else {
        for (const issue of result.error.issues) {
          const key = [...(part === 'body' ? [] : [part]), ...issue.path].join('.') || part;
          fields[key] ??= issue.code === 'unrecognized_keys' ? `Unknown field: ${issue.keys.join(', ')}` : issue.message;
        }
      }
    }
    if (Object.keys(fields).length) return next(ApiError.validation(fields));
    next();
  };
}
