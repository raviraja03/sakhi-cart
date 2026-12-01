import { ApiError, respond } from './client.js';
import { contactMessageSchema, corporateSchema, sellerInterestSchema } from '../../features/enquiries/schemas.js';

/**
 * Demo form endpoints. They re-validate what the browser sent (never trusting it, as a real server must) and they
 * DO NOT send, store or transmit anything: the result says so, and the UI repeats it to the user.
 * Replaced by real endpoints in Milestone 2 (POST /api/v1/newsletter, /enquiries, /contact, /seller-applications).
 */
export const subscribeNewsletter = ({ email }) =>
  respond(() => ({ ok: true, demo: true, stored: false, email }), { delay: 700 });

function reference(prefix) {
  const time = Date.now().toString(36).toUpperCase().slice(-5);
  const rand = Math.random().toString(36).toUpperCase().slice(2, 5);
  return `${prefix}-${time}${rand}`;
}

function demoSubmission(prefix, schema) {
  return (payload) =>
    respond(
      () => {
        const parsed = schema.safeParse(payload);
        if (!parsed.success) {
          const fields = {};
          parsed.error.issues.forEach((i) => { fields[i.path[0]] ??= i.message; });
          throw new ApiError('VALIDATION_ERROR', 'Please correct the highlighted fields.', 422, { fields });
        }
        return { ok: true, demo: true, stored: false, reference: reference(prefix), submittedAt: new Date().toISOString() };
      },
      { delay: 800 },
    );
}

export const submitCorporateEnquiry = demoSubmission('DEMO-ENQ', corporateSchema);
export const submitContactMessage = demoSubmission('DEMO-MSG', contactMessageSchema);
export const submitSellerInterest = demoSubmission('DEMO-SELL', sellerInterestSchema);
