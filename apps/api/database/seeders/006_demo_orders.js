// DEVELOPMENT ONLY sample orders (skipped in test and production) so the admin panel has something to show before
// checkout exists: sample customers, orders over the last 30 days in several states, payments, a shipment, a return, a
// refund request, a corporate enquiry and a support ticket. Everything is labelled "sample" and uses example.test addresses.
import { models } from '../../src/db/models/index.js';

export const environments = ['development'];
const DAY = 86_400_000;
const STATES = [
  ['CONFIRMED', 'PAID'], ['PROCESSING', 'PAID'], ['SHIPPED', 'PAID'], ['DELIVERED', 'PAID'], ['DELIVERED', 'PAID'], ['DELIVERED', 'PAID'],
  ['CANCELLED', 'REFUNDED'], ['CONFIRMED', 'COD_PENDING'], ['DELIVERED', 'PAID'], ['SHIPPED', 'PAID'], ['DELIVERED', 'PAID'], ['PENDING_PAYMENT', 'PENDING'],
];

export async function up({ transaction, logger }) {
  if (await models.Order.count({ where: { customerNote: 'SAMPLE ORDER (development seed)' }, transaction })) {
    if (!(await models.Enquiry.count({ where: { email: 'buyer@example.test' }, transaction }))) await seedService(transaction, await sampleCustomer(transaction));
    return;
  }
  const variants = await models.ProductVariant.findAll({
    where: { sku: ['SAMPLE-CUSH-IND', 'SAMPLE-CUSH-RUST', 'SAMPLE-VASE-M'] },
    include: [{ model: models.Product, as: 'product' }],
    transaction,
  });
  if (!variants.length) {
    logger.warn('006_demo_orders: sample products from 003 not found; skipped');
    return;
  }
  const role = await models.Role.findOne({ where: { code: 'CUSTOMER' }, transaction });
  const customers = [];
  for (let i = 1; i <= 4; i += 1) {
    const [u] = await models.User.findOrCreate({
      where: { email: `sample.customer${i}@example.test` },
      defaults: { fullName: `Sample Customer ${i}`, email: `sample.customer${i}@example.test`, status: 'ACTIVE', emailVerifiedAt: new Date() },
      transaction,
    });
    await models.UserRole.findOrCreate({ where: { userId: u.id, roleId: role.id }, transaction });
    await models.CustomerProfile.findOrCreate({ where: { userId: u.id }, transaction });
    customers.push(u);
  }

  for (const [n, [status, paymentStatus]] of STATES.entries()) {
    const customer = customers[n % customers.length];
    const variant = variants[n % variants.length];
    const quantity = (n % 3) + 1;
    const subtotal = variant.priceMinor * quantity;
    const placedAt = new Date(Date.now() - (n * 2 + 1) * DAY);
    const order = await models.Order.create({
      customerId: customer.id, paymentMethod: paymentStatus === 'COD_PENDING' ? 'COD' : 'ONLINE', status, paymentStatus,
      subtotalMinor: subtotal, totalMinor: subtotal, placedAt: status === 'PENDING_PAYMENT' ? null : placedAt, customerNote: 'SAMPLE ORDER (development seed)',
      ...(status === 'CANCELLED' && { cancelledAt: placedAt, cancellationReason: 'Sample cancellation' }),
    }, { transaction });
    await models.OrderAddress.create({ orderId: order.id, addressType: 'SHIPPING', fullName: customer.fullName, phone: '+919800000000', line1: 'Sample address', city: 'Pune', state: 'Maharashtra', pincode: '411001' }, { transaction });
    const soStatus = { DELIVERED: 'DELIVERED', SHIPPED: 'SHIPPED', CANCELLED: 'CANCELLED', PROCESSING: 'ACCEPTED' }[status] ?? 'PENDING';
    const so = await models.SellerOrder.create({ orderId: order.id, sellerId: variant.product.sellerId, status: soStatus, subtotalMinor: subtotal, totalMinor: subtotal }, { transaction });
    const item = await models.OrderItem.create({
      orderId: order.id, sellerOrderId: so.id, sellerId: variant.product.sellerId, productId: variant.productId, variantId: variant.id,
      titleSnapshot: variant.product.title, variantTitleSnapshot: variant.title, skuSnapshot: variant.sku, unitPriceMinor: variant.priceMinor, quantity, lineTotalMinor: subtotal,
      status: status === 'CANCELLED' ? 'CANCELLED' : 'ACTIVE',
    }, { transaction });
    let payment = null;
    if (['PAID', 'REFUNDED'].includes(paymentStatus)) {
      payment = await models.Payment.create({ orderId: order.id, provider: 'sample', method: 'UPI', amountMinor: subtotal, status: 'CAPTURED', capturedAt: placedAt, providerPaymentId: `SAMPLE-${n}` }, { transaction });
    }
    if (['SHIPPED', 'DELIVERED'].includes(status)) {
      const shipment = await models.Shipment.create({
        orderId: order.id, sellerOrderId: so.id, sellerId: so.sellerId, carrier: 'India Post (sample)', trackingNumber: `EK${100000000 + n}IN`, status: status === 'DELIVERED' ? 'DELIVERED' : 'IN_TRANSIT',
        shippedAt: new Date(placedAt.getTime() + DAY), ...(status === 'DELIVERED' && { deliveredAt: new Date(placedAt.getTime() + 4 * DAY) }),
      }, { transaction });
      await models.ShipmentEvent.create({ shipmentId: shipment.id, status: shipment.status, description: 'Sample tracking event', occurredAt: shipment.deliveredAt ?? shipment.shippedAt }, { transaction });
    }
    if (status === 'CANCELLED' && payment) {
      await models.Refund.create({ paymentId: payment.id, orderId: order.id, amountMinor: subtotal, reason: 'Sample cancellation refund', status: 'COMPLETED', completedAt: placedAt, providerRefundId: `SAMPLE-RF-${n}`, decidedAt: placedAt }, { transaction });
    }
    if (n === 4) await models.ReturnRequest.create({ orderId: order.id, orderItemId: item.id, sellerId: so.sellerId, customerId: customer.id, quantity: 1, reasonCode: 'DAMAGED', reasonText: 'Sample: arrived chipped' }, { transaction });
    if (n === 5 && payment) await models.Refund.create({ paymentId: payment.id, orderId: order.id, amountMinor: variant.priceMinor, reason: 'Sample goodwill refund', status: 'REQUESTED' }, { transaction });
  }

  await seedService(transaction, customers[0]);
  logger.info('development sample orders created');
}

const sampleCustomer = (transaction) => models.User.findOne({ where: { email: 'sample.customer1@example.test' }, transaction });

async function seedService(transaction, customer) {
  await models.Enquiry.create({
    enquiryType: 'CORPORATE', name: 'Sample Buyer', company: 'Sample Corp (example)', email: 'buyer@example.test', phone: '+919811111111', productInterest: 'Festive and wedding gift boxes',
    quantity: 150, budgetRange: '1l-5l', requiredBy: new Date(Date.now() + 30 * DAY), deliveryLocation: 'Bengaluru', message: 'Sample enquiry', consentGiven: true,
  }, { transaction });
  const ticket = await models.SupportTicket.create({ userId: customer?.id ?? null, requesterName: customer?.fullName ?? 'Sample Customer', requesterEmail: customer?.email ?? 'sample.customer1@example.test', subject: 'Sample: when will my order arrive?', category: 'SHIPPING' }, { transaction });
  await models.SupportMessage.create({ ticketId: ticket.id, authorType: 'CUSTOMER', authorUserId: customer?.id ?? null, body: 'Sample message from a customer.' }, { transaction });
}

// Orders carry append-only history (shipment events are protected by a trigger), so undo removes only the sample
// enquiry and ticket. To remove the sample orders as well, recreate the development database.
export async function down({ transaction, logger }) {
  await models.Enquiry.destroy({ where: { email: 'buyer@example.test' }, transaction });
  await models.SupportTicket.destroy({ where: { subject: 'Sample: when will my order arrive?' }, transaction });
  logger.warn('006_demo_orders: sample orders are kept (append-only history); recreate the dev database to remove them');
}
