/**
 * DRAFT FAQ for the Milestone 1 demo. Answers describe how this DEMO behaves and how the live marketplace is
 * intended to work. They make no promise about delivery times, charges or refund periods: those are not decided
 * (PRD section 11) and each answer that touches them says so and points to the draft policy.
 */
export const faqGroups = [
  {
    id: 'about',
    title: 'About Sakhi Cart',
    items: [
      { id: 'what-is-sakhi-cart', q: 'What is Sakhi Cart?', a: ['Sakhi Cart is a marketplace for products made by women entrepreneurs, Self Help Groups and artisan collectives across India. Each product shows its craft, its region and the group that made it.'] },
      { id: 'is-this-live', q: 'Is this website a live shop?', a: ['No. This is a demonstration build. The products, sellers, prices, reviews and policies are sample content, and no order placed here is real. Nothing is charged, packed or shipped.'] },
      { id: 'who-sells', q: 'Who can sell on Sakhi Cart?', a: ['Women-led Self Help Groups, cooperatives, artisan collectives and individual women entrepreneurs. Sellers apply and are reviewed before they go live. The detailed criteria will be published with the seller terms.'] },
    ],
  },
  {
    id: 'ordering',
    title: 'Ordering and payment',
    items: [
      { id: 'how-to-order', q: 'How do I place an order in this demo?', a: ['Add products to your cart, apply a sample coupon if you like, and continue to the demo checkout. The demo order is recorded in your browser only, so the confirmation page can show it.'] },
      { id: 'payment-demo', q: 'Will I be charged?', a: ['No. This demo never asks for card, UPI or bank details and takes no payment. Your demo order is marked "Payment not collected".'] },
      { id: 'payment-live', q: 'Which payment methods will the live site accept?', a: ['That has not been decided. The live marketplace will list its accepted methods at checkout once a payment provider is confirmed.'] },
      { id: 'coupons', q: 'Are the coupon codes real?', a: ['No. SAKHI10, WELCOME100, FESTIVE15 and FREESHIP are sample codes that exist only to show how discounts work in the cart.'] },
    ],
  },
  {
    id: 'delivery',
    title: 'Delivery, returns and refunds',
    items: [
      { id: 'delivery-time', q: 'How long will delivery take?', a: ['Delivery times and charges have not been finalised. The demo shows an estimate only so you can see how the cart behaves. See the draft Shipping & Delivery Policy for what is still to be confirmed.'] },
      { id: 'returns', q: 'Can I return or exchange a product?', a: ['The live return and exchange rules are still being decided, and some handmade or food items may be treated differently. The draft Returns & Exchange Policy explains what will be settled.'] },
      { id: 'refunds', q: 'How do refunds work?', a: ['Refund rules and timelines are not final. The draft Refund Policy lists the decisions still to be made. In this demo there is nothing to refund because no payment is taken.'] },
      { id: 'cancel', q: 'Can I cancel an order?', a: ['The live cancellation window is not decided yet. See the draft Cancellation Policy.'] },
    ],
  },
  {
    id: 'products',
    title: 'Products and makers',
    items: [
      { id: 'handmade-meaning', q: 'What does “Handmade” mean here?', a: ['A product is marked Handmade only when its listing says it is made by hand. Products that are not handmade say so plainly rather than being left unmarked.'] },
      { id: 'odop-gi', q: 'What are ODOP and GI Tag?', a: ['ODOP (One District One Product) and GI (Geographical Indication) are government classifications linked to a place. Sakhi Cart shows these labels only where the claim has been verified. In this demo the flags on sample products are examples, not statements about real products.'] },
      { id: 'photos', q: 'Are the photographs of the sellers’ real products?', a: ['In this demo, no. The photographs are openly licensed images that illustrate each craft, credited on the Image Credits page. Real maker photography will replace them.'] },
      { id: 'sellers-real', q: 'Are the sellers real?', a: ['No. Every seller in this demo is fictional, and their stories are sample text. The live marketplace will show real, verified sellers with their consent.'] },
    ],
  },
  {
    id: 'data',
    title: 'Your information',
    items: [
      { id: 'data-stored', q: 'What happens to what I type into the forms?', a: ['Nothing is sent or stored on a server. Your cart, wishlist and demo orders stay in this browser, and you can clear demo orders from the order confirmation page. Please do not enter real personal details in this demo.'] },
      { id: 'account', q: 'Do I need an account?', a: ['Not in this demo. Customer accounts and order history are planned for the live marketplace.'] },
    ],
  },
];

/** Short list shown on the Contact page. Every id must exist in faqGroups (checked by a test). */
export const faqShortcutIds = ['delivery-time', 'returns', 'refunds', 'cancel', 'payment-demo', 'sellers-real'];
