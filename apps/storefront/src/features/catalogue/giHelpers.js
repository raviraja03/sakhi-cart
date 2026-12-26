import { hasMessage } from '../../i18n/translate.js';

// Helpers for the seller's GI verification page (client feedback, Phase 5).

export const MAX_MB = 5;

/** Today in India (YYYY-MM-DD), the calendar the API uses for validity dates. */
export const todayIST = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/**
 * The status shown to the seller. An approved claim without a badge is either past its validity date (EXPIRED) or an
 * approval from before GI details were collected, without a GI name or origin (INCOMPLETE): the seller completes it
 * and submits it again.
 */
export const giStatusKey = (claim) => {
  if (!claim) return 'NONE';
  if (claim.status === 'VERIFIED' && claim.badgeActive === false) {
    return claim.validUntil && claim.validUntil < todayIST() ? 'EXPIRED' : 'INCOMPLETE';
  }
  return claim.status;
};

/** An API error in the seller's language: known codes and field errors are translated, anything else falls back. */
export function giErrorText(t, error) {
  if (!error) return '';
  const fields = error.details && typeof error.details === 'object' ? Object.keys(error.details) : [];
  if (fields.length) return fields.map((k) => (hasMessage(`gi.errors.fields.${k}`) ? t(`gi.errors.fields.${k}`) : error.details[k])).join(' ');
  if (error.code && hasMessage(`gi.errors.${error.code}`)) return t(`gi.errors.${error.code}`);
  return error.message || t('gi.errors.generic');
}

/** Client-side checks for a draft, as message keys (FormField translates them). The API checks again. */
export function validateGiForm(form) {
  const errors = {};
  const tooShort = (v) => v.trim() && v.trim().length < 2;
  if (tooShort(form.giName)) errors.giName = 'gi.errors.fields.giName';
  if (tooShort(form.originPlace)) errors.originPlace = 'gi.errors.fields.originPlace';
  if (tooShort(form.giProprietor)) errors.giProprietor = 'gi.errors.fields.giProprietor';
  if (tooShort(form.giAuthorisedUser)) errors.giAuthorisedUser = 'gi.errors.fields.giAuthorisedUser';
  if (form.validUntil && form.validUntil < todayIST()) errors.validUntil = 'gi.errors.fields.validUntil';
  return errors;
}
