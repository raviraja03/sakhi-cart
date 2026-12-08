// DEVELOPMENT ONLY sample data (skipped in test and production): an admin, one sample seller with an owner
// login, and a few sample products with variants, media records and stock. Everything is clearly fictional.
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { models } from '../../src/db/models/index.js';

export const environments = ['development'];

const PRODUCTS = [
  { slug: 'sample-block-print-cushion-cover', title: 'Block-print cushion cover (sample)', category: 'home-decor-cushions-throws', craft: 'block-printing', price: 79900, compareAt: 99900, handmade: true, materials: ['cotton'], variants: [['SAMPLE-CUSH-IND', 'Indigo', 79900, 25], ['SAMPLE-CUSH-RUST', 'Rust', 79900, 12]] },
  { slug: 'sample-blue-pottery-vase', title: 'Blue pottery vase (sample)', category: 'home-decor-planters-vases', craft: 'blue-pottery', price: 189900, handmade: true, materials: ['quartz', 'glaze'], variants: [['SAMPLE-VASE-M', 'Medium', 189900, 6]] },
  { slug: 'sample-handwoven-cotton-stole', title: 'Handwoven cotton stole (sample)', category: 'clothing-apparel-stoles-dupattas', craft: 'handloom', price: 129900, handmade: true, materials: ['cotton'], variants: [['SAMPLE-STOLE-1', 'One size', 129900, 0]] },
];

export async function up({ transaction, env, logger }) {
  const { User, Role, Seller, SellerUser, Category, Craft, Region, Product, ProductVariant, InventoryItem, ProductMedia } = models;

  const generated = !env.seed.adminPassword;
  const password = env.seed.adminPassword ?? randomBytes(12).toString('base64url');
  const passwordHash = await bcrypt.hash(password, 12);

  const roles = new Map((await Role.findAll({ transaction })).map((r) => [r.code, r]));
  const [admin] = await User.findOrCreate({
    where: { email: env.seed.adminEmail },
    defaults: { fullName: 'Sample Admin', email: env.seed.adminEmail, passwordHash, status: 'ACTIVE', emailVerifiedAt: new Date() },
    transaction,
  });
  await admin.addRole(roles.get('SUPER_ADMIN'), { transaction });

  const [owner] = await User.findOrCreate({
    where: { email: 'seller@sakhicart.example' },
    defaults: { fullName: 'Sample Seller Owner', email: 'seller@sakhicart.example', passwordHash, status: 'ACTIVE', emailVerifiedAt: new Date() },
    transaction,
  });
  await owner.addRole(roles.get('SELLER_OWNER'), { transaction });

  const region = await Region.findOne({ where: { slug: 'rajasthan' }, transaction });
  const [seller] = await Seller.findOrCreate({
    where: { slug: 'sample-artisan-collective' },
    defaults: {
      displayName: 'Sample Artisan Collective (demo data)', slug: 'sample-artisan-collective', sellerType: 'SHG',
      shortBio: 'A fictional seller used only for development.', regionId: region?.id, state: 'Rajasthan', city: 'Jaipur',
      verificationStatus: 'APPROVED', status: 'ACTIVE', approvedAt: new Date(), approvedBy: admin.id,
    },
    transaction,
  });
  await SellerUser.findOrCreate({ where: { sellerId: seller.id, userId: owner.id }, defaults: { role: 'OWNER' }, transaction });

  for (const p of PRODUCTS) {
    const category = await Category.findOne({ where: { slug: p.category }, transaction });
    const craft = await Craft.findOne({ where: { slug: p.craft }, transaction });
    const now = new Date();
    const [product, isNew] = await Product.findOrCreate({
      where: { slug: p.slug },
      defaults: {
        sellerId: seller.id, categoryId: category.id, craftId: craft?.id, regionId: region?.id, title: p.title, slug: p.slug,
        shortDescription: 'Sample product for development. Not a real listing.', status: 'ACTIVE', basePriceMinor: p.price,
        compareAtPriceMinor: p.compareAt, isHandmade: p.handmade, materials: p.materials, originState: 'Rajasthan',
        submittedAt: now, approvedAt: now, approvedBy: admin.id, publishedAt: now,
      },
      transaction,
    });
    if (!isNew) continue;
    await ProductMedia.create({ productId: product.id, objectKey: `samples/${p.slug}.webp`, altText: p.title, isPrimary: true, credit: 'Sample placeholder' }, { transaction });
    for (const [index, [sku, title, price, stock]] of p.variants.entries()) {
      const variant = await ProductVariant.create({ productId: product.id, sku, title, optionValues: { Option: title }, priceMinor: price, isDefault: index === 0, sortOrder: index }, { transaction });
      await InventoryItem.create({ variantId: variant.id, onHand: stock, lowStockThreshold: 5 }, { transaction });
    }
  }

  logger.info({ adminEmail: env.seed.adminEmail, sellerEmail: 'seller@sakhicart.example' }, 'development sample users created');
  if (generated) console.log(`\n  Development login password (shown once): ${password}\n  Users: ${env.seed.adminEmail}, seller@sakhicart.example\n`);
}

export async function down({ transaction }) {
  const { User, Seller, Product, ProductVariant, InventoryItem, ProductMedia, SellerUser } = models;
  const seller = await Seller.findOne({ where: { slug: 'sample-artisan-collective' }, transaction });
  if (seller) {
    const products = await Product.findAll({ where: { sellerId: seller.id }, transaction });
    const productIds = products.map((p) => p.id);
    const variants = await ProductVariant.findAll({ where: { productId: productIds }, transaction });
    await InventoryItem.destroy({ where: { variantId: variants.map((v) => v.id) }, transaction });
    await ProductVariant.destroy({ where: { productId: productIds }, transaction });
    await ProductMedia.destroy({ where: { productId: productIds }, transaction });
    await Product.destroy({ where: { sellerId: seller.id }, transaction });
    await SellerUser.destroy({ where: { sellerId: seller.id }, transaction });
    await Seller.destroy({ where: { id: seller.id }, transaction });
  }
  await User.destroy({ where: { email: ['admin@sakhicart.example', 'seller@sakhicart.example'] }, transaction });
}
