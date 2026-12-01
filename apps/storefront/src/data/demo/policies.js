/**
 * DRAFT POLICY CONTENT for the Milestone 1 demo. It is NOT legal text and it is NOT a commitment by anyone.
 *
 * Rules these drafts follow (PRD section 11 says delivery, return, refund and cancellation rules are not approved):
 *  - no delivery timelines, charges, return windows, refund periods or percentages are stated;
 *  - where the live rule is undecided, the page says so and lists the decision under `decisions`;
 *  - statements about what the DEMO does (for example, that no payment is taken) are factual and match the code.
 * Final wording needs the client's approval and legal review before launch.
 */
export const policyMeta = {
  status: 'Draft, demo content',
  updated: '1 December 2026',
  notice: 'This policy is a draft written for the demonstration site. It is not legal advice and it does not create any promise to customers or sellers. Final wording will be added after approval and legal review.',
};

export const policies = [
  {
    slug: 'shipping-policy',
    title: 'Shipping & Delivery Policy',
    summary: 'How delivery is intended to work on the live marketplace, and what is still to be decided.',
    sections: [
      { id: 'demo', heading: 'In this demo', paragraphs: ['No order placed on this demo site is real, so nothing is packed or shipped. The cart shows a sample shipping estimate (a flat sample charge, free above a sample amount) only so you can see how totals are calculated.'] },
      { id: 'sellers', heading: 'Who ships your order', paragraphs: ['Products are made by individual sellers and groups in different parts of India. How orders are collected, packed and handed to a courier has not been finalised, and may differ between sellers.'] },
      { id: 'info', heading: 'What you will see before you order', paragraphs: ['The live checkout is intended to show delivery charges and an estimated delivery period before you confirm an order, with no charge added afterwards.'], items: ['The delivery charge for your order', 'An estimated delivery period for your PIN code', 'Whether a product is made to order and may take longer'] },
      { id: 'pin', heading: 'Delivery PIN code check', paragraphs: ['The PIN code checker on product pages is a demo estimate and does not use a real courier service.'] },
      { id: 'tracking', heading: 'Tracking', paragraphs: ['Order tracking will be offered on the live site once shipping partners are confirmed. The Track Order page in this demo can look up demo orders recorded in your own browser.'] },
    ],
    decisions: ['Delivery partners and coverage', 'Delivery charges and any free-delivery threshold', 'Delivery timelines by region and by product type', 'Handling of made-to-order and perishable items', 'Delivery attempts, address errors and undelivered parcels'],
  },
  {
    slug: 'cancellation-policy',
    title: 'Cancellation Policy',
    summary: 'When and how an order may be cancelled on the live marketplace.',
    sections: [
      { id: 'demo', heading: 'In this demo', paragraphs: ['Demo orders are not real, so there is nothing to cancel. You can remove a demo order from your browser with “Clear demo data” on the order confirmation page.'] },
      { id: 'principle', heading: 'Intended approach', paragraphs: ['Customers should be able to cancel an order before it has been packed or dispatched. Once a handmade or made-to-order item is in production, cancellation may not be possible. The exact points at which cancellation stops being available are to be decided.'] },
      { id: 'how', heading: 'How to ask for a cancellation', paragraphs: ['On the live site you will be able to request a cancellation from your order, or through the Contact page. The steps will be described here once the order system exists.'] },
      { id: 'seller', heading: 'Cancellation by a seller', paragraphs: ['A seller may be unable to fulfil an order, for example when an item is out of stock. The intended approach is to tell the customer promptly and to refund any payment, subject to the Refund Policy.'] },
    ],
    decisions: ['Cancellation window and cut-off points', 'Rules for made-to-order, customised and perishable products', 'Who can cancel and how a request is made', 'Treatment of cancellations after dispatch'],
  },
  {
    slug: 'returns-and-exchange',
    title: 'Returns & Exchange Policy',
    summary: 'The draft approach to returns and exchanges, and the decisions still open.',
    sections: [
      { id: 'demo', heading: 'In this demo', paragraphs: ['No real purchase is made on this demo site, so nothing can be returned or exchanged.'] },
      { id: 'principle', heading: 'Intended approach', paragraphs: ['Customers should be able to ask for a return or exchange when a product arrives damaged, defective or different from its listing. Handmade items vary slightly by nature, and the listing explains this where it matters.'] },
      { id: 'categories', heading: 'Items that may be treated differently', paragraphs: ['Some products may not be returnable for reasons of hygiene, safety or because they were made to order. Examples likely to need special rules:'], items: ['Food and pantry items', 'Soaps and personal care products', 'Customised or made-to-order products', 'Jewellery'] },
      { id: 'evidence', heading: 'What you may be asked for', paragraphs: ['To assess a request, the live site may ask for your order number and photographs of the product and packaging.'] },
    ],
    decisions: ['Return and exchange window', 'Eligible and non-returnable categories', 'Who pays return shipping', 'Condition in which items must be returned', 'Exchange availability when stock is limited'],
  },
  {
    slug: 'refund-policy',
    title: 'Refund Policy',
    summary: 'How refunds are intended to work, and the decisions that are not final.',
    sections: [
      { id: 'demo', heading: 'In this demo', paragraphs: ['This demo takes no payment of any kind, so no refund is ever due. Demo orders are marked “Payment not collected”.'] },
      { id: 'principle', heading: 'Intended approach', paragraphs: ['When a refund is due, for example after an approved return or a cancelled order, it is intended to go back to the original payment method.'] },
      { id: 'timing', heading: 'Timing', paragraphs: ['Refund timelines depend on the payment provider and the bank, and have not been set. The live site will state them here before launch.'] },
      { id: 'partial', heading: 'Partial refunds and discounts', paragraphs: ['How refunds are calculated when a coupon was used, or when only part of an order is returned, is to be decided.'] },
    ],
    decisions: ['Refund timelines', 'Refund method, including cash on delivery orders', 'Treatment of coupons and delivery charges in refunds', 'Partial refunds', 'Payment provider terms'],
  },
  {
    slug: 'privacy-policy',
    title: 'Privacy Policy',
    summary: 'What this demo does with information, and the draft approach for the live site.',
    sections: [
      { id: 'demo-collects', heading: 'What this demo stores', paragraphs: ['This demo has no server that receives your information. The following stay in your own browser storage on this device:'], items: ['Your cart and any coupon code you applied', 'Your wishlist', 'Recently viewed products', 'Up to five demo orders, including any contact and address details you typed at the demo checkout'] },
      { id: 'demo-forms', heading: 'Forms in this demo', paragraphs: ['The Contact, Corporate Enquiry, Become a Seller and newsletter forms check what you type and then show a confirmation. They do not send, email or store your message anywhere. Please do not enter real personal details.'] },
      { id: 'demo-tracking', heading: 'Cookies and tracking', paragraphs: ['This demo does not use advertising or analytics trackers. It uses browser storage only to remember your cart, wishlist and demo orders.'] },
      { id: 'control', heading: 'Clearing your data', paragraphs: ['You can clear demo orders from the order confirmation page, or clear all site data from your browser settings at any time.'] },
      { id: 'live', heading: 'The live marketplace', paragraphs: ['A live marketplace will collect personal information such as names, contact details, addresses and order history. The final policy is intended to explain what is collected, why, who it is shared with (for example couriers and payment providers), how long it is kept, and how you can access or correct it. It will be reviewed against applicable Indian law, including the Digital Personal Data Protection Act, 2023.'] },
    ],
    decisions: ['Categories of data collected and purposes', 'Data retention periods', 'Third parties receiving data (couriers, payment providers, analytics)', 'Cookie and consent approach', 'Data protection contact and request process', 'Review by legal counsel'],
  },
  {
    slug: 'terms',
    title: 'Terms & Conditions',
    summary: 'Draft terms for using this demo site, and the outline of terms for the live marketplace.',
    sections: [
      { id: 'demo', heading: 'Using this demo site', paragraphs: ['This website is a demonstration. Products, sellers, prices, reviews, coupons and policies are sample content. Nothing here is an offer to sell, and no contract of sale is formed by anything you do on this site.'] },
      { id: 'content', heading: 'Content and images', paragraphs: ['Product photographs are openly licensed images that illustrate each craft. They are credited on the Image Credits page and remain under their original licences.'] },
      { id: 'conduct', heading: 'Acceptable use', paragraphs: ['Please use the demo fairly. Do not try to disrupt it, and do not submit other people’s personal information.'] },
      { id: 'live', heading: 'Live marketplace terms', paragraphs: ['Terms for the live site are expected to cover accounts, orders and payment, seller responsibilities, product listings, intellectual property, liability, and how disputes are handled. They have not been written yet.'] },
    ],
    decisions: ['Operating entity and registered address', 'Account, order and payment terms', 'Seller and customer responsibilities', 'Limitation of liability', 'Governing law and dispute resolution', 'Review by legal counsel'],
  },
  {
    slug: 'grievance-redressal',
    title: 'Grievance Redressal',
    summary: 'How customers and sellers will be able to raise a complaint, and what the demo does today.',
    sections: [
      { id: 'demo', heading: 'In this demo', paragraphs: ['There is no live service behind this site, so complaints cannot be received. The Contact page shows how a message form works; it sends nothing.'] },
      { id: 'intended', heading: 'Intended approach', paragraphs: ['The live marketplace is expected to publish a named grievance contact, a way to raise a complaint, an acknowledgement of each complaint and a response period, in line with applicable consumer protection rules for e-commerce in India.'] },
      { id: 'escalation', heading: 'If you are not satisfied', paragraphs: ['The live page will describe how to escalate a complaint and which external consumer forums are available.'] },
    ],
    decisions: ['Name and contact details of the grievance officer', 'Acknowledgement and resolution periods', 'Escalation route', 'Applicable legal requirements, to be confirmed by counsel'],
  },
  {
    slug: 'seller-agreement',
    title: 'Seller Agreement',
    summary: 'The headings a seller agreement is expected to cover. Terms are not final.',
    sections: [
      { id: 'demo', heading: 'In this demo', paragraphs: ['No seller can sign up through this demo. The Become a Seller page records an interest form in demonstration mode only.'] },
      { id: 'status', heading: 'What this page is', paragraphs: ['This page lists topics only. It is not an agreement, it cannot be accepted or signed, and it creates no rights or obligations for sellers or for Sakhi Cart.'] },
      { id: 'covers', heading: 'What the live agreement is expected to cover', paragraphs: ['The agreement has not been written. It is expected to address the following topics:'], items: ['Who is eligible to sell, and the documents used to verify them', 'Product listing standards and the review before products go live', 'How provenance claims such as ODOP, GI Tag and SHG are verified', 'Pricing, commission and payout arrangements', 'Packing, dispatch and who bears shipping responsibilities', 'Returns, refunds and how disputes between sellers and customers are handled', 'Photography, stories and consent to publish them', 'Ending the relationship'] },
    ],
    decisions: ['Commission and payout model (PRD section 17)', 'Fulfilment model', 'Eligibility and verification documents', 'Dispute handling', 'Review by legal counsel'],
  },
];
