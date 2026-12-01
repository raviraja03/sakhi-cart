/**
 * DEMO CONFIG — contact details and form options for the Milestone 1 supporting pages.
 *
 * Nothing here is a real Sakhi Cart contact. The values use reserved example domains and an unassigned number
 * so nobody can be contacted by accident. Replace them without touching any page code, either by editing this
 * file or by setting the VITE_CONTACT_* variables (see .env.example). In Milestone 2 an admin settings screen
 * will own this content.
 */
const env = import.meta.env;

export const contactConfig = {
  isDemo: true,
  email: env.VITE_CONTACT_EMAIL || 'hello@sakhicart.example',
  corporateEmail: env.VITE_CONTACT_CORPORATE_EMAIL || 'gifting@sakhicart.example',
  phone: env.VITE_CONTACT_PHONE || '+91 00000 00000',
  phoneNote: 'Demo number, not in service',
  hours: env.VITE_CONTACT_HOURS || 'Monday to Saturday, 10:00 to 18:00 IST (sample hours)',
  address: [env.VITE_CONTACT_ADDRESS_1 || 'Sakhi Cart demo office', env.VITE_CONTACT_ADDRESS_2 || 'Sample Street, Sample City, India'],
  responseNote: 'In the live marketplace, the support team will publish how quickly it replies. This demo sends nothing.',
};
