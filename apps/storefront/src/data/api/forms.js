import { ApiError, respond } from './client.js';
import { authEnabled, customerClient } from '../auth/authClient.js';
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

const demoCorporate = demoSubmission('DEMO-ENQ', corporateSchema);
const demoContact = demoSubmission('DEMO-MSG', contactMessageSchema);
export const submitCorporateEnquiry = (v) => (formsLive ? submitCorporateEnquiryLive(v) : demoCorporate(v));
export const submitContactMessage = (v) => (formsLive ? submitContactMessageLive(v) : demoContact(v));
export const submitSellerInterest = demoSubmission('DEMO-SELL', sellerInterestSchema);

// ---- Live submission (VITE_API_BASE_URL set) ---------------------------------------------------------------------
/**
 * With an API configured, the corporate enquiry and contact forms are stored and reach the staff queues (admin panel:
 * Corporate enquiries, Support). VITE_FORMS_SOURCE=demo keeps the demo behaviour. Seller interest and the newsletter
 * stay demo (seller sign-up replaces the first; the newsletter needs an e-mail provider).
 */
export const formsLive = authEnabled && import.meta.env.VITE_FORMS_SOURCE !== 'demo';

async function live(path, body) {
  try {
    const data = await customerClient.publicRequest(path, { method: 'POST', body });
    return { ok: true, demo: false, stored: true, reference: data.reference, submittedAt: data.submittedAt };
  } catch (error) {
    // The forms read server field errors from details.fields.
    if (error.code === 'VALIDATION_ERROR') throw new ApiError('VALIDATION_ERROR', error.message, 422, { fields: error.details ?? {} });
    throw error;
  }
}
const omitEmpty = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined && v !== null));

export const submitCorporateEnquiryLive = (v) => live('/enquiries', omitEmpty({ type: 'CORPORATE', ...v, quantity: Number(v.quantity) }));
export const submitContactMessageLive = (v) => live('/support/messages', omitEmpty(v));
