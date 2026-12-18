/**
 * Plain-language names, colours and icons for the seller dashboard. Every status is shown as words with an icon, never
 * by colour alone. Kept short and simple for sellers who are new to online selling.
 */
import {
  Banknote, Bell, CircleCheck, CircleX, Clock, Hammer, Hourglass, Package, PackageCheck, RotateCcw, Truck, TriangleAlert, Undo2,
} from 'lucide-react';

export const ORDER_STATUS = {
  PENDING: { label: 'New', tone: 'pink', icon: Bell, text: 'The customer has paid. Confirm the order to start preparing it.' },
  ACCEPTED: { label: 'Confirmed', tone: 'gold', icon: Hammer, text: 'You are preparing this order. Mark it ready when it is packed.' },
  PACKED: { label: 'Ready to ship', tone: 'orange', icon: Package, text: 'Packed. Hand it to the courier and add the tracking number.' },
  SHIPPED: { label: 'Dispatched', tone: 'green', icon: Truck, text: 'On its way to the customer. Update the delivery status when it changes.' },
  DELIVERED: { label: 'Delivered', tone: 'green', icon: CircleCheck, text: 'The customer has received this order.' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral', icon: CircleX, text: 'This order was cancelled. The customer was refunded for the cancelled items.' },
};

// Tabs on the orders page, in the order work happens.
export const ORDER_TABS = [
  ['OPEN', 'To do'], ['PENDING', 'New'], ['ACCEPTED', 'Confirmed'], ['PACKED', 'Ready to ship'], ['SHIPPED', 'Dispatched'], ['DELIVERED', 'Delivered'], ['CANCELLED', 'Cancelled'], ['', 'All'],
];

export const SHIPMENT_STATUS = {
  PENDING: { label: 'Not dispatched', tone: 'neutral', icon: Clock },
  LABEL_CREATED: { label: 'Label created', tone: 'neutral', icon: Clock },
  PICKED_UP: { label: 'With the courier', tone: 'gold', icon: Truck },
  IN_TRANSIT: { label: 'On the way', tone: 'gold', icon: Truck },
  OUT_FOR_DELIVERY: { label: 'Out for delivery', tone: 'orange', icon: Truck },
  DELIVERED: { label: 'Delivered', tone: 'green', icon: CircleCheck },
  DELIVERY_FAILED: { label: 'Delivery failed', tone: 'pink', icon: TriangleAlert },
  RTO_INITIATED: { label: 'Coming back to you', tone: 'pink', icon: Undo2 },
  RTO_DELIVERED: { label: 'Returned to you', tone: 'neutral', icon: Undo2 },
  CANCELLED: { label: 'Cancelled', tone: 'neutral', icon: CircleX },
};

// What a seller can record after hand-over, in order.
export const SHIPMENT_UPDATES = [
  ['IN_TRANSIT', 'On the way'],
  ['OUT_FOR_DELIVERY', 'Out for delivery'],
  ['DELIVERED', 'Delivered to the customer'],
  ['DELIVERY_FAILED', 'Delivery failed (customer not available, wrong address)'],
];

export const COURIERS = ['India Post', 'Delhivery', 'DTDC', 'Blue Dart', 'Ekart', 'Xpressbees', 'Shadowfax', 'Professional Couriers'];

export const CANCEL_REASONS = [
  ['OUT_OF_STOCK', 'Out of stock'],
  ['CANNOT_MAKE_IN_TIME', 'Cannot be made in time'],
  ['CANNOT_DELIVER', 'Cannot deliver to this address'],
  ['OTHER', 'Another reason'],
];

export const RETURN_STATUS = {
  REQUESTED: { label: 'Needs your answer', tone: 'pink', icon: Bell, text: 'Accept the return if the reason is fair, or explain why not.' },
  APPROVED: { label: 'Accepted', tone: 'gold', icon: Hourglass, text: 'Waiting for the item to come back to you.' },
  RECEIVED: { label: 'Item received', tone: 'gold', icon: PackageCheck, text: 'You have the item back. Our finance team will refund the customer.' },
  REFUNDED: { label: 'Refunded', tone: 'green', icon: CircleCheck, text: 'The customer has been refunded.' },
  REJECTED: { label: 'Not accepted', tone: 'neutral', icon: CircleX, text: 'You did not accept this return.' },
  CLOSED: { label: 'Closed', tone: 'neutral', icon: CircleCheck, text: 'Resolved without a refund.' },
};
export const RETURN_TABS = [['OPEN', 'Open'], ['REQUESTED', 'Needs your answer'], ['APPROVED', 'Accepted'], ['RECEIVED', 'Received'], ['REFUNDED', 'Refunded'], ['REJECTED', 'Not accepted'], ['', 'All']];
export const RETURN_REASONS = {
  DAMAGED: 'Arrived damaged', WRONG_ITEM: 'Wrong item sent', NOT_AS_DESCRIBED: 'Not as described', SIZE_OR_FIT: 'Size or fit', CHANGED_MIND: 'Changed their mind', OTHER: 'Other reason',
};
export const RETURN_ICON = RotateCcw;

export const REFUND_STATUS = {
  REQUESTED: { label: 'Refund requested', tone: 'gold', icon: Hourglass },
  APPROVED: { label: 'Refund being sent', tone: 'gold', icon: Hourglass },
  PROCESSING: { label: 'Refund being sent', tone: 'gold', icon: Hourglass },
  COMPLETED: { label: 'Refunded', tone: 'green', icon: CircleCheck },
  FAILED: { label: 'Refund failed (finance will retry)', tone: 'pink', icon: TriangleAlert },
  REJECTED: { label: 'Not refunded', tone: 'neutral', icon: CircleX },
};

export const ENTRY_STATUS = {
  PENDING: { label: 'In the return window', tone: 'gold', icon: Hourglass },
  ELIGIBLE: { label: 'Ready for payout', tone: 'green', icon: Banknote },
  SETTLED: { label: 'Paid out', tone: 'green', icon: CircleCheck },
  VOID: { label: 'Not payable (cancelled or returned)', tone: 'neutral', icon: CircleX },
};

export const SETTLEMENT_STATUS = {
  DRAFT: { label: 'Being prepared', tone: 'gold', icon: Hourglass },
  PENDING_APPROVAL: { label: 'Being checked', tone: 'gold', icon: Hourglass },
  APPROVED: { label: 'Approved, payment soon', tone: 'gold', icon: Clock },
  PROCESSING: { label: 'Being paid', tone: 'gold', icon: Clock },
  PAID: { label: 'Paid', tone: 'green', icon: CircleCheck },
  FAILED: { label: 'Payment failed, we will retry', tone: 'pink', icon: TriangleAlert },
  REJECTED: { label: 'Withdrawn', tone: 'neutral', icon: CircleX },
  CANCELLED: { label: 'Cancelled', tone: 'neutral', icon: CircleX },
};

export const ENTRY_TYPE = { EARNING: 'Sale', SHIPPING: 'Delivery charge', REFUND: 'Refund', ADJUSTMENT: 'Adjustment', REVERSAL: 'Adjustment reversed' };
export const ADJUSTMENT_KIND = { CORRECTION: 'Correction', REFUND_RECOVERY: 'Refund recovery', SHIPPING: 'Shipping', PENALTY: 'Penalty', GOODWILL: 'Goodwill', OTHER: 'Other' };
export const COMMISSION_BASIS = { ITEM_PRICE_AFTER_DISCOUNT: 'price the customer paid', ITEM_PRICE: 'list price', ITEM_PRICE_EXCL_GST: 'price paid without GST' };

export const PAYOUT_STATUS = {
  INITIATED: { label: 'Started', tone: 'gold', icon: Clock },
  PROCESSING: { label: 'In progress', tone: 'gold', icon: Hourglass },
  COMPLETED: { label: 'Paid', tone: 'green', icon: CircleCheck },
  FAILED: { label: 'Failed', tone: 'pink', icon: TriangleAlert },
  REVERSED: { label: 'Reversed', tone: 'pink', icon: Undo2 },
};

/** Dashboard to-do items: what needs attention, written as an instruction. */
export const TODO_TEXT = {
  'new-orders': (n) => `${n} new ${n === 1 ? 'order' : 'orders'} to confirm`,
  returns: (n) => `${n} ${n === 1 ? 'return needs' : 'returns need'} your answer`,
  'ready-to-ship': (n) => `${n} ${n === 1 ? 'order is' : 'orders are'} packed and waiting for the courier`,
  'changes-needed': (n) => `${n} ${n === 1 ? 'product needs' : 'products need'} changes before going on sale`,
  'low-stock': (n) => `${n} ${n === 1 ? 'item is' : 'items are'} low on stock`,
  bank: () => 'Your bank account is being checked. Payouts start once it is verified.',
  'bank-missing': () => 'Add your bank account so we can pay you',
};
