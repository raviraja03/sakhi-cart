import { ZodError } from 'zod';
import {
  ConnectionError,
  DatabaseError,
  ForeignKeyConstraintError,
  UniqueConstraintError,
  ValidationError as SequelizeValidationError,
} from 'sequelize';
import { logger } from '../config/logger.js';
import { ApiError } from '../utils/ApiError.js';

export function notFoundHandler(req, _res, next) {
  next(new ApiError(404, 'NOT_FOUND', `No route for ${req.method} ${req.path}`));
}

/** Maps any thrown value to the standard error envelope (TRD 10.1). Internal details never reach the client. */
export function toApiError(err) {
  if (err instanceof ApiError) return err;

  if (err instanceof ZodError) {
    const fields = {};
    for (const issue of err.issues) fields[issue.path.join('.') || 'body'] ??= issue.message;
    return ApiError.validation(fields);
  }
  // body-parser / http-errors
  if (err?.type === 'entity.too.large') return new ApiError(413, 'PAYLOAD_TOO_LARGE', 'The request body is too large.');
  if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    return new ApiError(400, 'INVALID_JSON', 'The request body is not valid JSON.');
  }
  if (err?.code === 'CORS_ORIGIN_DENIED') return new ApiError(403, 'CORS_ORIGIN_DENIED', 'This origin is not allowed.');

  // Database constraint violations are client-visible conflicts, but the SQL is not.
  if (err instanceof UniqueConstraintError) return ApiError.conflict('A record with these details already exists.');
  if (err instanceof ForeignKeyConstraintError) {
    return ApiError.conflict('The request refers to a record that does not exist, or that is still in use.');
  }
  if (err instanceof SequelizeValidationError) return ApiError.unprocessable('The data could not be saved.');
  if (err instanceof DatabaseError && err.original?.code === '23514') {
    return ApiError.unprocessable('The data violates a business rule.');
  }
  if (err instanceof ConnectionError || ['ECONNREFUSED', '57P01', '53300'].includes(err?.original?.code ?? err?.code)) {
    return new ApiError(503, 'SERVICE_UNAVAILABLE', 'The service is temporarily unavailable. Please try again.');
  }
  return new ApiError(500, 'INTERNAL_ERROR', 'Something went wrong on our side. Please try again.');
}

export function errorHandler(err, req, res, _next) {
  const apiError = toApiError(err);
  const log = req.log ?? logger;
  if (apiError.status >= 500) log.error({ err, requestId: req.id }, 'request failed');
  else log.warn({ code: apiError.code, status: apiError.status, requestId: req.id }, apiError.message);

  if (res.headersSent) return res.destroy(err);
  res.status(apiError.status).json({
    success: false,
    error: {
      code: apiError.code,
      message: apiError.message,
      ...(apiError.fields ? { fields: apiError.fields } : {}),
      ...(apiError.details ? { details: apiError.details } : {}),
    },
    meta: { requestId: req.id },
  });
}
