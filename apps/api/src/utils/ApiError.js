/** An error whose message is safe to show to API clients. Anything else becomes a generic 500. */
export class ApiError extends Error {
  constructor(status, code, message, { fields, details, cause } = {}) {
    super(message, { cause });
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.details = details;
  }

  static badRequest(message = 'The request is malformed.', opts) {
    return new ApiError(400, 'BAD_REQUEST', message, opts);
  }
  static validation(fields, message = 'Please correct the highlighted fields.') {
    return new ApiError(400, 'VALIDATION_ERROR', message, { fields });
  }
  static unauthorized(message = 'Authentication is required.') {
    return new ApiError(401, 'UNAUTHORIZED', message);
  }
  static forbidden(message = 'You do not have permission to do this.') {
    return new ApiError(403, 'FORBIDDEN', message);
  }
  static notFound(message = 'The requested resource was not found.') {
    return new ApiError(404, 'NOT_FOUND', message);
  }
  static conflict(message = 'The request conflicts with the current state.', opts) {
    return new ApiError(409, 'CONFLICT', message, opts);
  }
  static unprocessable(message, opts) {
    return new ApiError(422, 'UNPROCESSABLE', message, opts);
  }
  static tooMany(message = 'Too many requests. Please try again shortly.') {
    return new ApiError(429, 'RATE_LIMITED', message);
  }
}
