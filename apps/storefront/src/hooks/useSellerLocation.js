import { useLanguage, useT } from '../i18n/useT.js';
import { sellerLocationLabel } from '../lib/districtText.js';

/** The seller's location for a product, in the active language (linked district first, the seller's text otherwise). */
export function useSellerLocation(product) {
  const t = useT();
  const { lang } = useLanguage();
  return product ? sellerLocationLabel(product, lang, t) : '';
}
