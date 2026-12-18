export const CHANNEL = { EMAIL: 'E-mail', SMS: 'SMS', WHATSAPP: 'WhatsApp', IN_APP: 'In-app' };
export const AUDIENCE = { CUSTOMER: 'Customers', SELLER: 'Sellers', STAFF: 'Staff', CONTACT: 'Enquirers' };
export const SKIP_REASON = {
  NO_ADDRESS: 'No e-mail address or mobile number',
  NO_CONSENT: 'Has not opted in (WhatsApp)',
  OPTED_OUT: 'Opted out of updates on this channel',
  NO_APPROVED_TEMPLATE: 'No approved wording for this channel',
  CHANNEL_NOT_CONFIGURED: 'Channel switched off on the server',
};
