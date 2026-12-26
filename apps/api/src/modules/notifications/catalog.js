/**
 * Every event the platform tells people about: who hears about it, on which channels it may go, the variables its
 * templates can use (with sample values for previews), and the built-in first version of its wording.
 *
 * The database (notification_events, notification_templates) holds what the business has switched on and the approved
 * wording; this file only seeds them. Template wording uses {{variable}} placeholders; a template may use only its event's
 * variables. Essential events (marked below) go to e-mail and SMS even when someone has opted out of updates there.
 */

const ALL = ['EMAIL', 'SMS', 'WHATSAPP', 'IN_APP'];
const shop = { siteUrl: 'https://sakhicart.example' };

export const EVENTS = [
  {
    code: 'account.registered', name: 'Welcome to a new account', audience: 'CUSTOMER', essential: false, allowed: ['EMAIL', 'WHATSAPP', 'IN_APP'], channels: ['EMAIL', 'IN_APP'],
    description: 'Sent once, when someone finishes signing up.',
    variables: { name: 'Asha', accountUrl: `${shop.siteUrl}/account` },
    templates: {
      EMAIL: { subject: 'Welcome to Sakhi Cart, {{name}}', body: 'Hello {{name}},\n\nThank you for joining Sakhi Cart. Every piece here is made by women artisans, self-help groups and entrepreneurs across India.\n\nYour account: {{accountUrl}}\n\nWith warm regards,\nTeam Sakhi Cart' },
      WHATSAPP: { body: 'Hello {{name}}, welcome to Sakhi Cart! Your account is ready: {{accountUrl}}' },
      IN_APP: { subject: 'Welcome to Sakhi Cart', body: 'Your account is ready. Explore handmade pieces from women artisans across India.' },
    },
  },
  {
    code: 'auth.otp', name: 'One-time sign-in code', audience: 'CUSTOMER', essential: true, locked: true, allowed: ['EMAIL', 'SMS'], channels: ['EMAIL', 'SMS'],
    description: 'The code someone asked for to sign up or sign in. Sent at once and never retried (a new code can be requested). The code itself is never stored in the log.',
    variables: { code: '482913', minutes: '10' },
    templates: {
      EMAIL: { subject: 'Your Sakhi Cart code: {{code}}', body: 'Your Sakhi Cart one-time code is {{code}}. It expires in {{minutes}} minutes.\n\nIf you did not ask for it, you can ignore this e-mail. Never share this code with anyone.' },
      SMS: { body: '{{code}} is your Sakhi Cart one-time code. It expires in {{minutes}} minutes. Do not share it with anyone.' },
    },
  },
  {
    code: 'seller.application_received', name: 'Seller application received', audience: 'SELLER', essential: true, allowed: ALL, channels: ['EMAIL', 'IN_APP'],
    description: 'When a seller submits their application for review.',
    variables: { name: 'Meena', storeName: 'Meena Handlooms', applicationUrl: `${shop.siteUrl}/seller/application` },
    templates: {
      EMAIL: { subject: 'We have received your application, {{storeName}}', body: 'Hello {{name}},\n\nThank you for applying to sell on Sakhi Cart as {{storeName}}. Our team will review your application and documents and write to you with the outcome.\n\nYou can check its status at any time: {{applicationUrl}}\n\nTeam Sakhi Cart' },
      SMS: { body: 'Sakhi Cart: we have received the seller application for {{storeName}}. We will update you after review.' },
      WHATSAPP: { body: 'Hello {{name}}, we have received the seller application for {{storeName}}. We will update you after review: {{applicationUrl}}' },
      IN_APP: { subject: 'Application received', body: 'We have received the application for {{storeName}} and will review it soon.' },
    },
  },
  {
    code: 'seller.information_requested', name: 'More information needed from a seller', audience: 'SELLER', essential: true, allowed: ALL, channels: ['EMAIL', 'IN_APP'],
    description: 'When a reviewer asks an applicant for changes or more documents.',
    variables: { name: 'Meena', storeName: 'Meena Handlooms', note: 'Please upload a clearer photo of the PAN card.', applicationUrl: `${shop.siteUrl}/seller/application` },
    templates: {
      EMAIL: { subject: 'Your application needs a few changes', body: 'Hello {{name}},\n\nWe reviewed the application for {{storeName}} and need a little more from you:\n\n{{note}}\n\nPlease update your application here: {{applicationUrl}}\n\nTeam Sakhi Cart' },
      SMS: { body: 'Sakhi Cart: your seller application for {{storeName}} needs changes. Please sign in to see what is needed.' },
      WHATSAPP: { body: 'Hello {{name}}, your Sakhi Cart application for {{storeName}} needs changes: {{note}} Update it here: {{applicationUrl}}' },
      IN_APP: { subject: 'Changes needed', body: '{{note}}' },
    },
  },
  {
    code: 'seller.approved', name: 'Seller approved', audience: 'SELLER', essential: true, allowed: ALL, channels: ['EMAIL', 'SMS', 'IN_APP'],
    description: 'When a seller application is approved.',
    variables: { name: 'Meena', storeName: 'Meena Handlooms', dashboardUrl: `${shop.siteUrl}/seller` },
    templates: {
      EMAIL: { subject: 'Welcome aboard: {{storeName}} is approved', body: 'Hello {{name}},\n\nGood news: {{storeName}} is approved to sell on Sakhi Cart. You can now add your products and manage orders from your seller dashboard:\n\n{{dashboardUrl}}\n\nTeam Sakhi Cart' },
      SMS: { body: 'Sakhi Cart: {{storeName}} is approved. Sign in to your seller dashboard to add products.' },
      WHATSAPP: { body: 'Congratulations {{name}}! {{storeName}} is approved on Sakhi Cart. Your dashboard: {{dashboardUrl}}' },
      IN_APP: { subject: 'You are approved', body: '{{storeName}} can now sell on Sakhi Cart. Add your first products.' },
    },
  },
  {
    code: 'seller.rejected', name: 'Seller application not approved', audience: 'SELLER', essential: true, allowed: ALL, channels: ['EMAIL', 'IN_APP'],
    description: 'When a seller application is rejected, with the reason.',
    variables: { name: 'Meena', storeName: 'Meena Handlooms', reason: 'We could not verify the GST registration.' },
    templates: {
      EMAIL: { subject: 'About your application for {{storeName}}', body: 'Hello {{name}},\n\nThank you for your interest in selling on Sakhi Cart. We are unable to approve the application for {{storeName}} at this time.\n\nReason: {{reason}}\n\nIf you have questions, reply to this e-mail or contact us through the website.\n\nTeam Sakhi Cart' },
      SMS: { body: 'Sakhi Cart: the seller application for {{storeName}} was not approved. Please check your e-mail for the reason.' },
      WHATSAPP: { body: 'Hello {{name}}, the Sakhi Cart application for {{storeName}} was not approved. Reason: {{reason}}' },
      IN_APP: { subject: 'Application not approved', body: 'Reason: {{reason}}' },
    },
  },
  {
    code: 'product.approved', name: 'Product approved', audience: 'SELLER', essential: false, allowed: ['EMAIL', 'IN_APP'], channels: ['EMAIL', 'IN_APP'],
    description: 'When the catalogue team approves a seller\'s product.',
    variables: { name: 'Meena', productTitle: 'Handwoven Kantha Stole', productUrl: `${shop.siteUrl}/products/handwoven-kantha-stole` },
    templates: {
      EMAIL: { subject: 'Approved: {{productTitle}}', body: 'Hello {{name}},\n\n"{{productTitle}}" has been approved and is ready for customers:\n\n{{productUrl}}\n\nTeam Sakhi Cart' },
      IN_APP: { subject: 'Product approved', body: '"{{productTitle}}" has been approved.' },
    },
  },
  {
    code: 'product.rejected', name: 'Product needs changes', audience: 'SELLER', essential: false, allowed: ['EMAIL', 'IN_APP'], channels: ['EMAIL', 'IN_APP'],
    description: 'When the catalogue team sends a product back, with the reason.',
    variables: { name: 'Meena', productTitle: 'Handwoven Kantha Stole', reason: 'Please add a photo of the full stole.', editUrl: `${shop.siteUrl}/seller/products` },
    templates: {
      EMAIL: { subject: 'Changes needed: {{productTitle}}', body: 'Hello {{name}},\n\n"{{productTitle}}" was not approved yet.\n\nReason: {{reason}}\n\nPlease update it and submit it again: {{editUrl}}\n\nTeam Sakhi Cart' },
      IN_APP: { subject: 'Product needs changes', body: '"{{productTitle}}": {{reason}}' },
    },
  },
  // GI tag verification (client feedback, Phase 5). Migration 0023 registers the events; this is their first wording.
  {
    code: 'gi_verification.submitted', name: 'GI verification submitted', audience: 'SELLER', essential: false, allowed: ['EMAIL', 'IN_APP'], channels: ['IN_APP'],
    description: 'When a seller submits a product for GI tag verification.',
    variables: { name: 'Meena', productTitle: 'Blue pottery surahi', giUrl: `${shop.siteUrl}/seller/gi-verification` },
    templates: {
      EMAIL: { subject: 'GI verification received: {{productTitle}}', body: 'Hello {{name}},\n\nWe have received the GI tag verification for "{{productTitle}}". Our team will check the documents and update you.\n\nTrack it here: {{giUrl}}\n\nTeam Sakhi Cart' },
      IN_APP: { subject: 'GI verification submitted', body: '"{{productTitle}}" was submitted for GI tag verification. We will update you after review.' },
    },
  },
  {
    code: 'gi_verification.approved', name: 'GI verification approved', audience: 'SELLER', essential: false, allowed: ['EMAIL', 'IN_APP'], channels: ['EMAIL', 'IN_APP'],
    description: 'When the catalogue team approves a GI tag verification. The badge then shows on the product.',
    variables: { name: 'Meena', productTitle: 'Blue pottery surahi', giName: 'Jaipur Blue Pottery', productUrl: `${shop.siteUrl}/products/blue-pottery-surahi` },
    templates: {
      EMAIL: { subject: 'GI verification approved: {{productTitle}}', body: 'Hello {{name}},\n\nThe GI tag verification for "{{productTitle}}" ({{giName}}) is approved. Customers now see the verified GI badge:\n\n{{productUrl}}\n\nTeam Sakhi Cart' },
      IN_APP: { subject: 'GI verification approved', body: '"{{productTitle}}" now shows the verified GI badge ({{giName}}).' },
    },
  },
  {
    code: 'gi_verification.rejected', name: 'GI verification rejected', audience: 'SELLER', essential: false, allowed: ['EMAIL', 'IN_APP'], channels: ['EMAIL', 'IN_APP'],
    description: 'When the catalogue team rejects a GI tag verification, with the reason.',
    variables: { name: 'Meena', productTitle: 'Blue pottery surahi', reason: 'The certificate does not name your group as an authorised user.', giUrl: `${shop.siteUrl}/seller/gi-verification` },
    templates: {
      EMAIL: { subject: 'GI verification not approved: {{productTitle}}', body: 'Hello {{name}},\n\nThe GI tag verification for "{{productTitle}}" was not approved.\n\nReason: {{reason}}\n\nYou can start a new application with current documents: {{giUrl}}\n\nTeam Sakhi Cart' },
      IN_APP: { subject: 'GI verification not approved', body: '"{{productTitle}}": {{reason}}' },
    },
  },
  {
    code: 'gi_verification.correction_requested', name: 'GI verification needs corrections', audience: 'SELLER', essential: false, allowed: ['EMAIL', 'IN_APP'], channels: ['EMAIL', 'IN_APP'],
    description: 'When the catalogue team asks the seller to correct a GI tag verification, with remarks.',
    variables: { name: 'Meena', productTitle: 'Blue pottery surahi', remarks: 'Please upload the full authorised-user certificate, both pages.', giUrl: `${shop.siteUrl}/seller/gi-verification` },
    templates: {
      EMAIL: { subject: 'GI verification needs changes: {{productTitle}}', body: 'Hello {{name}},\n\nWe reviewed the GI tag verification for "{{productTitle}}" and need a few corrections:\n\n{{remarks}}\n\nPlease correct it and submit it again: {{giUrl}}\n\nTeam Sakhi Cart' },
      IN_APP: { subject: 'GI verification needs changes', body: '"{{productTitle}}": {{remarks}}' },
    },
  },
  {
    code: 'order.new_for_seller', name: 'New order for a seller', audience: 'SELLER', essential: true, allowed: ALL, channels: ['EMAIL', 'SMS', 'IN_APP'],
    description: 'When a paid order includes a seller\'s products. One message per seller.',
    variables: { name: 'Meena', storeName: 'Meena Handlooms', orderNumber: 'SC2412000123', itemCount: '2', amount: '₹2,450.00', ordersUrl: `${shop.siteUrl}/seller/orders` },
    templates: {
      EMAIL: { subject: 'New order {{orderNumber}} for {{storeName}}', body: 'Hello {{name}},\n\nYou have a new order, {{orderNumber}}: {{itemCount}} item(s) worth {{amount}}.\n\nPlease accept and pack it from your dashboard: {{ordersUrl}}\n\nTeam Sakhi Cart' },
      SMS: { body: 'Sakhi Cart: new order {{orderNumber}} for {{storeName}}, {{itemCount}} item(s), {{amount}}. Please accept it in your seller dashboard.' },
      WHATSAPP: { body: 'New order {{orderNumber}} for {{storeName}}: {{itemCount}} item(s), {{amount}}. Open your orders: {{ordersUrl}}' },
      IN_APP: { subject: 'New order {{orderNumber}}', body: '{{itemCount}} item(s) worth {{amount}}. Accept it to start packing.' },
    },
  },
  {
    code: 'order.confirmed', name: 'Order confirmation', audience: 'CUSTOMER', essential: true, allowed: ALL, channels: ['EMAIL', 'SMS', 'IN_APP'],
    description: 'When an order is paid and confirmed.',
    variables: { name: 'Asha', orderNumber: 'SC2412000123', itemCount: '2', amount: '₹2,450.00', orderUrl: `${shop.siteUrl}/account/orders/123` },
    templates: {
      EMAIL: { subject: 'Your order {{orderNumber}} is confirmed', body: 'Hello {{name}},\n\nThank you for shopping with Sakhi Cart. Your order {{orderNumber}} ({{itemCount}} item(s), {{amount}}) is confirmed. The makers will now pack your pieces with care.\n\nTrack your order: {{orderUrl}}\n\nTeam Sakhi Cart' },
      SMS: { body: 'Sakhi Cart: your order {{orderNumber}} of {{amount}} is confirmed. We will tell you when it ships.' },
      WHATSAPP: { body: 'Hello {{name}}, your Sakhi Cart order {{orderNumber}} ({{amount}}) is confirmed. Track it here: {{orderUrl}}' },
      IN_APP: { subject: 'Order {{orderNumber}} confirmed', body: '{{itemCount}} item(s), {{amount}}. We will tell you when it ships.' },
    },
  },
  {
    code: 'payment.confirmed', name: 'Payment confirmation', audience: 'CUSTOMER', essential: true, allowed: ALL, channels: ['EMAIL', 'IN_APP'],
    description: 'When a payment is received for an order.',
    variables: { name: 'Asha', orderNumber: 'SC2412000123', amount: '₹2,450.00', paymentMethod: 'UPI', orderUrl: `${shop.siteUrl}/account/orders/123` },
    templates: {
      EMAIL: { subject: 'Payment received for order {{orderNumber}}', body: 'Hello {{name}},\n\nWe have received your payment of {{amount}} ({{paymentMethod}}) for order {{orderNumber}}.\n\nOrder details: {{orderUrl}}\n\nTeam Sakhi Cart' },
      SMS: { body: 'Sakhi Cart: payment of {{amount}} received for order {{orderNumber}}. Thank you.' },
      WHATSAPP: { body: 'Payment of {{amount}} received for your Sakhi Cart order {{orderNumber}}. Thank you!' },
      IN_APP: { subject: 'Payment received', body: '{{amount}} received for order {{orderNumber}}.' },
    },
  },
  {
    code: 'shipment.dispatched', name: 'Shipment dispatched', audience: 'CUSTOMER', essential: false, allowed: ALL, channels: ['EMAIL', 'SMS', 'IN_APP'],
    description: 'When a parcel of an order leaves the seller.',
    variables: { name: 'Asha', orderNumber: 'SC2412000123', carrier: 'India Post', trackingNumber: 'EE123456789IN', trackingUrl: 'https://www.indiapost.gov.in', orderUrl: `${shop.siteUrl}/account/orders/123` },
    templates: {
      EMAIL: { subject: 'Your order {{orderNumber}} is on its way', body: 'Hello {{name}},\n\nA parcel from your order {{orderNumber}} has been dispatched with {{carrier}}. Tracking number: {{trackingNumber}}.\n\nTrack it: {{trackingUrl}}\nYour order: {{orderUrl}}\n\nTeam Sakhi Cart' },
      SMS: { body: 'Sakhi Cart: order {{orderNumber}} has shipped with {{carrier}}, tracking {{trackingNumber}}.' },
      WHATSAPP: { body: 'Your Sakhi Cart order {{orderNumber}} has shipped with {{carrier}}. Tracking number {{trackingNumber}}: {{trackingUrl}}' },
      IN_APP: { subject: 'Order {{orderNumber}} shipped', body: 'Dispatched with {{carrier}}, tracking number {{trackingNumber}}.' },
    },
  },
  {
    code: 'shipment.delivery_update', name: 'Delivery update', audience: 'CUSTOMER', essential: false, allowed: ALL, channels: ['EMAIL', 'SMS', 'IN_APP'],
    description: 'When a parcel is out for delivery, delivered, could not be delivered, or is coming back.',
    variables: { name: 'Asha', orderNumber: 'SC2412000123', status: 'delivered', carrier: 'India Post', trackingNumber: 'EE123456789IN', orderUrl: `${shop.siteUrl}/account/orders/123` },
    templates: {
      EMAIL: { subject: 'Order {{orderNumber}}: {{status}}', body: 'Hello {{name}},\n\nUpdate on your order {{orderNumber}} ({{carrier}}, {{trackingNumber}}): {{status}}.\n\nYour order: {{orderUrl}}\n\nTeam Sakhi Cart' },
      SMS: { body: 'Sakhi Cart: order {{orderNumber}} is {{status}}. Tracking {{trackingNumber}}.' },
      WHATSAPP: { body: 'Your Sakhi Cart order {{orderNumber}} is {{status}}. Details: {{orderUrl}}' },
      IN_APP: { subject: 'Order {{orderNumber}}: {{status}}', body: '{{carrier}}, tracking number {{trackingNumber}}.' },
    },
  },
  {
    code: 'order.cancelled', name: 'Order cancellation', audience: 'CUSTOMER', essential: true, allowed: ALL, channels: ['EMAIL', 'SMS', 'IN_APP'],
    description: 'When an order or some of its items are cancelled, by the customer, a seller, the team or the system.',
    variables: { name: 'Asha', orderNumber: 'SC2412000123', items: 'Handwoven Kantha Stole', reason: 'Cancelled at your request', refundNote: 'Your refund of ₹1,250.00 has been started.', orderUrl: `${shop.siteUrl}/account/orders/123` },
    templates: {
      EMAIL: { subject: 'Cancelled: order {{orderNumber}}', body: 'Hello {{name}},\n\nThe following from your order {{orderNumber}} has been cancelled: {{items}}.\n\nReason: {{reason}}\n\n{{refundNote}}\n\nYour order: {{orderUrl}}\n\nTeam Sakhi Cart' },
      SMS: { body: 'Sakhi Cart: items in order {{orderNumber}} were cancelled. {{refundNote}}' },
      WHATSAPP: { body: 'Items in your Sakhi Cart order {{orderNumber}} were cancelled: {{items}}. {{refundNote}}' },
      IN_APP: { subject: 'Order {{orderNumber}}: cancelled', body: '{{items}}. {{refundNote}}' },
    },
  },
  {
    code: 'order.cancelled_for_seller', name: 'Order cancelled (seller)', audience: 'SELLER', essential: true, allowed: ALL, channels: ['EMAIL', 'IN_APP'],
    description: 'When a customer, the team or the system cancels items a seller was to ship, so they do not send them.',
    variables: { name: 'Meena', storeName: 'Meena Handlooms', orderNumber: 'SC2412000123', items: 'Handwoven Kantha Stole', reason: 'Cancelled by the customer', ordersUrl: `${shop.siteUrl}/seller/orders` },
    templates: {
      EMAIL: { subject: 'Do not ship: items cancelled in order {{orderNumber}}', body: 'Hello {{name}},\n\nThese items in order {{orderNumber}} for {{storeName}} have been cancelled: {{items}}.\n\nReason: {{reason}}\n\nPlease do not ship them. Your orders: {{ordersUrl}}\n\nTeam Sakhi Cart' },
      SMS: { body: 'Sakhi Cart: items in order {{orderNumber}} were cancelled. Please do not ship them.' },
      WHATSAPP: { body: 'Items in order {{orderNumber}} for {{storeName}} were cancelled: {{items}}. Please do not ship them.' },
      IN_APP: { subject: 'Order {{orderNumber}}: items cancelled', body: '{{items}}. Do not ship these.' },
    },
  },
  {
    code: 'return.updated', name: 'Return update', audience: 'CUSTOMER', essential: false, allowed: ALL, channels: ['EMAIL', 'IN_APP'],
    description: 'When a return is opened, approved, rejected, received, refunded or closed.',
    variables: { name: 'Asha', orderNumber: 'SC2412000123', returnNumber: 'RT100045', item: 'Handwoven Kantha Stole', status: 'approved', note: 'Please hand the parcel to the courier on Friday.', orderUrl: `${shop.siteUrl}/account/orders/123` },
    templates: {
      EMAIL: { subject: 'Return {{returnNumber}}: {{status}}', body: 'Hello {{name}},\n\nYour return {{returnNumber}} for "{{item}}" (order {{orderNumber}}) is now {{status}}.\n\n{{note}}\n\nYour order: {{orderUrl}}\n\nTeam Sakhi Cart' },
      SMS: { body: 'Sakhi Cart: return {{returnNumber}} for order {{orderNumber}} is {{status}}.' },
      WHATSAPP: { body: 'Your Sakhi Cart return {{returnNumber}} for "{{item}}" is {{status}}. {{note}}' },
      IN_APP: { subject: 'Return {{returnNumber}}: {{status}}', body: '"{{item}}". {{note}}' },
    },
  },
  {
    code: 'return.requested_for_seller', name: 'Return opened (seller)', audience: 'SELLER', essential: false, allowed: ALL, channels: ['EMAIL', 'IN_APP'],
    description: 'When a return is opened on a seller\'s item.',
    variables: { name: 'Meena', storeName: 'Meena Handlooms', returnNumber: 'RT100045', orderNumber: 'SC2412000123', item: 'Handwoven Kantha Stole', reason: 'Damaged', returnsUrl: `${shop.siteUrl}/seller/returns` },
    templates: {
      EMAIL: { subject: 'Return {{returnNumber}} opened on order {{orderNumber}}', body: 'Hello {{name}},\n\nA return has been opened for "{{item}}" in order {{orderNumber}} ({{storeName}}). Reason: {{reason}}.\n\nSee your returns: {{returnsUrl}}\n\nTeam Sakhi Cart' },
      SMS: { body: 'Sakhi Cart: return {{returnNumber}} opened on order {{orderNumber}}. Please check your seller dashboard.' },
      WHATSAPP: { body: 'Return {{returnNumber}} opened for "{{item}}" in order {{orderNumber}}. Reason: {{reason}}.' },
      IN_APP: { subject: 'Return {{returnNumber}} opened', body: '"{{item}}", order {{orderNumber}}. Reason: {{reason}}.' },
    },
  },
  {
    code: 'refund.updated', name: 'Refund update', audience: 'CUSTOMER', essential: true, allowed: ALL, channels: ['EMAIL', 'SMS', 'IN_APP'],
    description: 'When a refund is started, completed, or cannot be completed.',
    variables: { name: 'Asha', orderNumber: 'SC2412000123', amount: '₹1,250.00', status: 'completed', note: 'It can take 5 to 7 working days to reach your account.', orderUrl: `${shop.siteUrl}/account/orders/123` },
    templates: {
      EMAIL: { subject: 'Refund of {{amount}} {{status}}', body: 'Hello {{name}},\n\nYour refund of {{amount}} for order {{orderNumber}} is {{status}}.\n\n{{note}}\n\nYour order: {{orderUrl}}\n\nTeam Sakhi Cart' },
      SMS: { body: 'Sakhi Cart: refund of {{amount}} for order {{orderNumber}} is {{status}}.' },
      WHATSAPP: { body: 'Your refund of {{amount}} for Sakhi Cart order {{orderNumber}} is {{status}}. {{note}}' },
      IN_APP: { subject: 'Refund {{status}}', body: '{{amount}} for order {{orderNumber}}. {{note}}' },
    },
  },
  {
    code: 'settlement.updated', name: 'Seller settlement update', audience: 'SELLER', essential: true, allowed: ALL, channels: ['EMAIL', 'IN_APP'],
    description: 'When a seller\'s settlement is approved, paid (with the bank reference), or its payout fails.',
    variables: { name: 'Meena', storeName: 'Meena Handlooms', settlementNumber: 'ST100021', amount: '₹18,240.00', status: 'paid', period: '1 Dec 2026 to 7 Dec 2026', reference: 'UTR SBIN324501234567', earningsUrl: `${shop.siteUrl}/seller/earnings` },
    templates: {
      EMAIL: { subject: 'Settlement {{settlementNumber}}: {{status}}', body: 'Hello {{name}},\n\nYour settlement {{settlementNumber}} for {{storeName}} ({{period}}), {{amount}}, is {{status}}. {{reference}}\n\nSee the statement: {{earningsUrl}}\n\nTeam Sakhi Cart' },
      SMS: { body: 'Sakhi Cart: settlement {{settlementNumber}} of {{amount}} is {{status}}. {{reference}}' },
      WHATSAPP: { body: 'Settlement {{settlementNumber}} for {{storeName}}, {{amount}}, is {{status}}. {{reference}}' },
      IN_APP: { subject: 'Settlement {{settlementNumber}}: {{status}}', body: '{{amount}} for {{period}}. {{reference}}' },
    },
  },
  {
    code: 'support.ticket_created', name: 'Support request received', audience: 'CUSTOMER', essential: true, allowed: ['EMAIL', 'SMS', 'IN_APP'], channels: ['EMAIL', 'IN_APP'],
    description: 'When someone opens a support ticket (from the website or the contact form).',
    variables: { name: 'Asha', ticketNumber: 'TKT10042', subject: 'An order I placed', ticketUrl: `${shop.siteUrl}/account/support` },
    templates: {
      EMAIL: { subject: 'We have your request [{{ticketNumber}}]', body: 'Hello {{name}},\n\nThank you for writing to us about "{{subject}}". Your reference is {{ticketNumber}}. Our team will reply as soon as they can.\n\n{{ticketUrl}}\n\nTeam Sakhi Cart' },
      SMS: { body: 'Sakhi Cart: we have your request {{ticketNumber}} and will reply soon.' },
      IN_APP: { subject: 'Request {{ticketNumber}} received', body: '"{{subject}}". We will reply soon.' },
    },
  },
  {
    code: 'support.agent_replied', name: 'Support reply', audience: 'CUSTOMER', essential: true, allowed: ['EMAIL', 'SMS', 'IN_APP'], channels: ['EMAIL', 'IN_APP'],
    description: 'When the support team replies to a ticket (not for internal notes).',
    variables: { name: 'Asha', ticketNumber: 'TKT10042', subject: 'An order I placed', reply: 'Your parcel left the seller today; here is the tracking number.', ticketUrl: `${shop.siteUrl}/account/support` },
    templates: {
      EMAIL: { subject: 'Re: {{subject}} [{{ticketNumber}}]', body: 'Hello {{name}},\n\n{{reply}}\n\nReply or see the whole conversation: {{ticketUrl}}\n\nTeam Sakhi Cart' },
      SMS: { body: 'Sakhi Cart: we have replied to your request {{ticketNumber}}. Please check your e-mail or account.' },
      IN_APP: { subject: 'Reply on {{ticketNumber}}', body: '{{reply}}' },
    },
  },
  {
    code: 'enquiry.received', name: 'Corporate enquiry received', audience: 'CONTACT', essential: true, allowed: ['EMAIL'], channels: ['EMAIL'],
    description: 'Acknowledges a corporate or bulk enquiry to the person who sent it.',
    variables: { name: 'Ravi', reference: 'ENQ-1A2B3C4D', company: 'Acme Pvt Ltd' },
    templates: {
      EMAIL: { subject: 'Your enquiry {{reference}}', body: 'Hello {{name}},\n\nThank you for your enquiry on behalf of {{company}}. Our corporate gifting team will contact you shortly. Your reference is {{reference}}.\n\nTeam Sakhi Cart' },
    },
  },
  {
    code: 'enquiry.follow_up_due', name: 'Enquiry follow-up reminder', audience: 'STAFF', essential: true, allowed: ['EMAIL', 'IN_APP'], channels: ['EMAIL', 'IN_APP'],
    description: 'Reminds the person an enquiry is assigned to that its follow-up date has arrived.',
    variables: { name: 'Priya', reference: 'ENQ-1A2B3C4D', company: 'Acme Pvt Ltd', contactName: 'Ravi', followUpAt: '18 Dec 2026, 11:00 am', enquiryUrl: 'https://admin.sakhicart.example/enquiries/1' },
    templates: {
      EMAIL: { subject: 'Follow up today: {{company}} ({{reference}})', body: 'Hello {{name}},\n\nThe follow-up for the enquiry from {{contactName}} at {{company}} ({{reference}}) was due {{followUpAt}}.\n\nOpen the enquiry: {{enquiryUrl}}' },
      IN_APP: { subject: 'Follow up: {{company}}', body: 'Enquiry {{reference}} from {{contactName}} was due {{followUpAt}}.' },
    },
  },
];

export const EVENT_BY_CODE = new Map(EVENTS.map((e) => [e.code, e]));
export const CHANNELS = ['EMAIL', 'SMS', 'WHATSAPP', 'IN_APP'];

/** Length limits per channel (an SMS over ~3 parts costs more and DLT registration has its own cap). */
export const LIMITS = { EMAIL: { subject: 150, body: 10_000 }, SMS: { body: 480 }, WHATSAPP: { body: 1024 }, IN_APP: { subject: 120, body: 500 } };
