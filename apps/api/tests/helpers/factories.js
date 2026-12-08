import { randomUUID } from 'node:crypto';
import { models } from '../../src/db/models/index.js';

const unique = () => randomUUID().slice(0, 8);

export async function makeUser(overrides = {}) {
  const id = unique();
  return models.User.create({ fullName: `User ${id}`, email: `user-${id}@example.test`, ...overrides });
}

export async function makeSeller(overrides = {}) {
  const id = unique();
  return models.Seller.create({
    displayName: `Seller ${id}`,
    slug: `seller-${id}`,
    sellerType: 'SHG',
    verificationStatus: 'APPROVED',
    status: 'ACTIVE',
    approvedAt: new Date(),
    ...overrides,
  });
}

export async function makeCategory(overrides = {}) {
  const id = unique();
  return models.Category.create({ name: `Category ${id}`, slug: `category-${id}`, ...overrides });
}

export async function makeProduct({ seller, category, status = 'ACTIVE', price = 50000, variants = 1, stock = 5, ...overrides } = {}) {
  const id = unique();
  const owner = seller ?? (await makeSeller());
  const cat = category ?? (await makeCategory());
  const now = new Date();
  const product = await models.Product.create({
    sellerId: owner.id,
    categoryId: cat.id,
    title: `Product ${id}`,
    slug: `product-${id}`,
    status,
    basePriceMinor: price,
    ...(status === 'ACTIVE' ? { approvedAt: now, publishedAt: now } : {}),
    ...overrides,
  });
  const created = [];
  for (let i = 0; i < variants; i += 1) {
    const variant = await models.ProductVariant.create({
      productId: product.id,
      sku: `SKU-${id}-${i}`,
      priceMinor: price,
      isDefault: i === 0,
      sortOrder: i,
    });
    await models.InventoryItem.create({ variantId: variant.id, onHand: stock });
    created.push(variant);
  }
  return { product, variants: created, seller: owner, category: cat };
}
