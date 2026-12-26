import { hasMessage } from '../../i18n/translate.js';

// Seller sign-up helpers (client feedback, Phase 6).

/** The four things sign-up needs. */
export const REQUIRED_SIGN_UP = ['fullName', 'phone', 'regionId', 'districtId'];

/** An API error as text in the seller's language: field errors and known codes are translated, the rest falls back. */
export function joinError(t, error) {
  if (!error) return { problem: '', fields: {} };
  const raw = error.details && typeof error.details === 'object' ? error.details : {};
  const fields = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, hasMessage(`sellerJoin.errors.fields.${k}`) ? t(`sellerJoin.errors.fields.${k}`) : v]));
  if (Object.keys(fields).length) return { problem: Object.values(fields).join(' '), fields };
  if (error.code && hasMessage(`sellerJoin.errors.${error.code}`)) return { problem: t(`sellerJoin.errors.${error.code}`), fields: {} };
  return { problem: error.message || t('sellerJoin.errors.generic'), fields: {} };
}

/**
 * A failed seller sign-in (password or one-time code) as text in the seller's language (Phase 7.2, D-06). Field
 * problems and every code the sign-in endpoints return are translated; anything else gets the translated generic
 * sentence rather than English text from the server. Only the wording changes: what the server decided is unchanged.
 */
export function signInError(t, error) {
  const raw = error?.details && typeof error.details === 'object' ? Object.keys(error.details) : [];
  const fields = raw.filter((k) => hasMessage(`sellerJoin.signIn.errors.fields.${k}`)).map((k) => t(`sellerJoin.signIn.errors.fields.${k}`));
  if (fields.length) return [...new Set(fields)].join(' ');
  if (error?.code && hasMessage(`sellerJoin.signIn.errors.${error.code}`)) return t(`sellerJoin.signIn.errors.${error.code}`);
  return t('sellerJoin.signIn.errors.generic');
}

/** The sign-up body: the four required fields, plus each optional field only when filled in. */
export function signUpBody(form) {
  const body = { fullName: form.fullName.trim(), phone: form.phone.trim(), regionId: form.regionId, districtId: form.districtId };
  for (const key of ['displayName', 'email']) if (form[key]?.trim()) body[key] = form[key].trim();
  if (form.sellerType) body.sellerType = form.sellerType;
  if (form.password) body.password = form.password;
  return body;
}

/** True when the four required fields are filled in (the server checks them properly). */
export const signUpReady = (form) => REQUIRED_SIGN_UP.every((k) => String(form[k] ?? '').trim().length > 0);

/** The states sign-up offers, in the visitor's language, for a sentence ("Rajasthan" or "Rajasthan, Gujarat"). */
export const openStatesText = (t, locations) => locations.map((s) => t.taxonomy('region', s.slug, s.name)).join(', ');

/** Where the district list changes the location: the next value, clearing a district that is not in a newly chosen state. */
export function nextLocation(locations, current, change) {
  const next = { ...current, ...change };
  if ('regionId' in change && change.regionId !== current.regionId) {
    const state = locations.find((s) => s.id === next.regionId);
    if (!state?.districts.some((d) => d.id === next.districtId)) next.districtId = '';
  }
  return next;
}

/**
 * Whether the seller picks the state and district from the masters (client feedback, Phase 6): when the master covers
 * their state, or no state is set yet. Sellers in a state the district master does not cover yet keep the typed fields.
 */
export function usesMasterLocation(profile, locations = []) {
  if (!locations.length) return false;
  if (profile.districtId) return true;
  return !profile.state || locations.some((s) => s.name === profile.state);
}

/**
 * The typed district of a seller that is not linked to the district master (sellers from before the master, whose
 * spelling did not match). Kept as typed until the seller chooses from the list or an administrator links it.
 */
export const unlinkedDistrict = (profile) => (profile.district && !profile.districtId ? profile.district : null);

/** A checklist item's label in the visitor's language (the API sends English; the key picks the translation). */
export const completionLabel = (t, item) => (hasMessage(`sellerJoin.completion.items.${item.key}`) ? t(`sellerJoin.completion.items.${item.key}`) : item.label);
