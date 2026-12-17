import { settingValue } from '../backoffice/settings.service.js';

/** The shipping rule from the settings: one charge per order, free from a threshold (after discounts) when one is set. */
export const shippingSettings = async () => ({
  flatMinor: await settingValue('checkout.shipping_flat_minor', 9900),
  freeFromMinor: await settingValue('checkout.free_shipping_threshold_minor', null),
});
