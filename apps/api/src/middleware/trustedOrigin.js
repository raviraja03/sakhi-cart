import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

/**
 * CSRF defence for endpoints that authenticate with a cookie (refresh, logout). Browsers always attach Origin to
 * cross-site POSTs, so a request whose Origin is not on the allowlist is refused. Requests without an Origin header
 * (non-browser clients) cannot be driven by a victim's browser, so they pass.
 */
export function requireTrustedOrigin(req, _res, next) {
  const origin = req.get('origin');
  if (origin && !env.http.corsOrigins.includes(origin)) {
    return next(new ApiError(403, 'UNTRUSTED_ORIGIN', 'This request did not come from a trusted site.'));
  }
  next();
}
