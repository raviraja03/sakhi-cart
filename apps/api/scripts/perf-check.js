#!/usr/bin/env node
// Performance check (Milestone 2, phase 10): fills a throwaway database with a realistic volume, then measures the
// API's common read endpoints and reports any large table read by a sequential scan while serving them.
//
//   DATABASE_URL=postgres://sakhi:...@127.0.0.1:55432/sakhi_cart_perf node scripts/perf-check.js
//
// The database name must end in _perf: it is DROPPED and recreated. Volume (override with PERF_PRODUCTS, PERF_ORDERS,
// PERF_CUSTOMERS): 300 sellers, 30 000 products, 30 000 customers, 60 000 orders. Prints a Markdown report.
// Numbers are from one laptop with the API in-process (no network, no Nginx): use them to compare, and to catch a
// missing index (a sequential scan on a large table), not as a production SLA.
import { performance } from 'node:perf_hooks';
import http from 'node:http';
import pg from 'pg';

const url = new URL(process.env.DATABASE_URL ?? '');
if (!/_perf$/.test(url.pathname)) throw new Error('Set DATABASE_URL to a database whose name ends in _perf (it is dropped and recreated).');
process.env.NODE_ENV = 'development';
process.env.API_ENV_FILE = 'none';
process.env.LOG_LEVEL = 'silent';
process.env.RATE_LIMIT_MAX = '1000000';
process.env.SEARCH_RATE_LIMIT_MAX = '1000000';
process.env.CORS_ORIGINS = 'http://localhost';
process.env.OTP_DELIVERY = 'log';
process.env.SEED_ADMIN_PASSWORD ??= 'Perf-Check-Password-9!';
const N = { products: Number(process.env.PERF_PRODUCTS ?? 30_000), orders: Number(process.env.PERF_ORDERS ?? 60_000), customers: Number(process.env.PERF_CUSTOMERS ?? 30_000), sellers: 300 };
const PASSWORD = process.env.SEED_ADMIN_PASSWORD;

const dbName = url.pathname.slice(1);
const admin = new URL(url); admin.pathname = '/postgres';
{
  const c = new pg.Client({ connectionString: admin.toString() });
  await c.connect();
  await c.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()', [dbName]);
  await c.query(`DROP DATABASE IF EXISTS ${dbName}`);
  await c.query(`CREATE DATABASE ${dbName} ENCODING 'UTF8' TEMPLATE template0`);
  await c.end();
}

const { createMigrator, createSeeder } = await import('../database/migrator.js');
const { sequelize, createSequelize } = await import('../src/db/sequelize.js');
const { env } = await import('../src/config/env.js');
const { createApp } = await import('../src/app.js');
const log = (...a) => console.error(`[perf ${new Date().toISOString().slice(11, 19)}]`, ...a);

log('migrating and seeding');
await createMigrator().up();
await createSeeder().up();
// Generating the data: one connection (the temporary tables live on it) and no statement timeout (bulk inserts fire the
// catalogue triggers row by row). The timed requests below use the API's own pool and settings.
const gen = createSequelize({ ...env.db, poolMax: 1, poolMin: 1 }, { statementTimeoutMs: 0 });
const q = (sql, replacements) => gen.query(sql, { replacements, type: 'RAW' });

const t0 = performance.now();
log(`generating ${N.sellers} sellers, ${N.products} products, ${N.customers} customers, ${N.orders} orders`);
await q(`INSERT INTO sellers (display_name, slug, seller_type, status, verification_status, approved_at)
         SELECT 'Perf Seller ' || g, 'perf-seller-' || g, 'ARTISAN', 'ACTIVE', 'APPROVED', now() FROM generate_series(1, :n) g`, { n: N.sellers });
await q(`CREATE TEMP TABLE perf_cats AS SELECT id, row_number() OVER (ORDER BY id) AS rn FROM categories c WHERE NOT EXISTS (SELECT 1 FROM categories k WHERE k.parent_id = c.id)`);
await q(`CREATE TEMP TABLE perf_sellers AS SELECT id, row_number() OVER (ORDER BY id) AS rn FROM sellers WHERE slug LIKE 'perf-seller-%'`);
const words = ['cotton', 'silk', 'brass', 'terracotta', 'bamboo', 'jute', 'block-printed', 'embroidered', 'handwoven', 'lacquer', 'madhubani', 'pashmina'];
const things = ['saree', 'stole', 'cushion cover', 'lamp', 'basket', 'tray', 'bag', 'bowl', 'dupatta', 'wall hanging', 'coaster set', 'pickle jar'];
await q(`INSERT INTO products (seller_id, category_id, title, slug, base_price_minor, status, approved_at, published_at, submitted_at, created_at)
         SELECT s.id, c.id,
                initcap((ARRAY[:words])[1 + g % ${words.length}]) || ' ' || (ARRAY[:things])[1 + (g / 7) % ${things.length}] || ' no. ' || g,
                'perf-product-' || g, 20000 + (g * 7919) % 480000,
                CASE WHEN g % 10 = 0 THEN 'PENDING_REVIEW' ELSE 'ACTIVE' END,
                CASE WHEN g % 10 = 0 THEN NULL ELSE now() END, CASE WHEN g % 10 = 0 THEN NULL ELSE now() END, now(),
                now() - (g % 400) * interval '1 day'
           FROM generate_series(1, :n) g
           JOIN perf_sellers s ON s.rn = 1 + g % (SELECT count(*) FROM perf_sellers)
           JOIN perf_cats c ON c.rn = 1 + (g * 13) % (SELECT count(*) FROM perf_cats)`, { n: N.products, words, things });
await q(`INSERT INTO product_variants (product_id, sku, price_minor, is_active)
         SELECT p.id, 'PERF-' || substr(p.slug, 14), p.base_price_minor, true FROM products p WHERE p.slug LIKE 'perf-product-%'`);
await q(`INSERT INTO inventory_items (variant_id, on_hand) SELECT v.id, 25 FROM product_variants v WHERE v.sku LIKE 'PERF-%' ON CONFLICT DO NOTHING`);
const bcrypt = (await import('bcryptjs')).default;
const hash = await bcrypt.hash(PASSWORD, 10);
await q(`INSERT INTO users (full_name, email, status, email_verified_at, password_hash)
         SELECT 'Perf Customer ' || g, 'perf.customer' || g || '@example.test', 'ACTIVE', now(), :hash FROM generate_series(1, :n) g`, { n: N.customers, hash });
await q(`INSERT INTO user_roles (user_id, role_id) SELECT u.id, r.id FROM users u, roles r WHERE u.email LIKE 'perf.customer%' AND r.code = 'CUSTOMER'`);
await q(`INSERT INTO customer_profiles (user_id) SELECT id FROM users WHERE email LIKE 'perf.customer%' ON CONFLICT DO NOTHING`);
await q(`CREATE TEMP TABLE perf_customers AS SELECT id, row_number() OVER (ORDER BY email) AS rn FROM users WHERE email LIKE 'perf.customer%'`);
await q(`CREATE TEMP TABLE perf_variants AS SELECT v.id AS variant_id, p.id AS product_id, p.seller_id, p.title, v.sku, v.price_minor, row_number() OVER (ORDER BY v.id) AS rn
           FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.sku LIKE 'PERF-%' AND p.status = 'ACTIVE'`);
// Customer 1 and seller 1 are heavy users (many orders), to measure their lists at their worst.
await q(`CREATE TEMP TABLE perf_orders AS
         SELECT gen_random_uuid() AS order_id, gen_random_uuid() AS seller_order_id,
                CASE WHEN g % 50 = 0 THEN (SELECT id FROM perf_customers WHERE rn = 1) ELSE c.id END AS customer_id,
                v.variant_id, v.product_id, v.seller_id, v.title, v.sku, v.price_minor, 1 + g % 3 AS qty,
                now() - ((g * 37) % 525600) * interval '1 minute' AS placed_at,
                (ARRAY['DELIVERED','DELIVERED','DELIVERED','SHIPPED','CONFIRMED','CANCELLED'])[1 + g % 6] AS status
           FROM generate_series(1, :n) g
           JOIN perf_customers c ON c.rn = 1 + (g * 7) % (SELECT count(*) FROM perf_customers)
           JOIN perf_variants v ON v.rn = 1 + (g * 11) % (SELECT count(*) FROM perf_variants)`, { n: N.orders });
await q(`INSERT INTO orders (id, customer_id, status, payment_status, payment_method, subtotal_minor, total_minor, placed_at, created_at)
         SELECT order_id, customer_id, status, 'PAID', 'ONLINE', price_minor * qty, price_minor * qty, placed_at, placed_at FROM perf_orders`);
await q(`INSERT INTO seller_orders (id, order_id, seller_id, status, subtotal_minor, total_minor, created_at)
         SELECT seller_order_id, order_id, seller_id,
                CASE status WHEN 'CONFIRMED' THEN 'ACCEPTED' ELSE status END, price_minor * qty, price_minor * qty, placed_at FROM perf_orders`);
await q(`INSERT INTO order_items (order_id, seller_order_id, seller_id, product_id, variant_id, title_snapshot, sku_snapshot, unit_price_minor, quantity, line_total_minor, created_at)
         SELECT order_id, seller_order_id, seller_id, product_id, variant_id, title, sku, price_minor, qty, price_minor * qty, placed_at FROM perf_orders`);
await q('ANALYZE');
const [[counts]] = await gen.query(`SELECT (SELECT count(*) FROM products) AS products, (SELECT count(*) FROM orders) AS orders,
  (SELECT count(*) FROM order_items) AS order_items, (SELECT count(*) FROM users) AS users, pg_size_pretty(pg_database_size(current_database())) AS size`);
log(`data ready in ${Math.round((performance.now() - t0) / 1000)}s`, counts);

// ---- Measure ------------------------------------------------------------------------------------------------------
const server = http.createServer(createApp());
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/api/v1`;
const login = async (path, identifier) => {
  const res = await fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier, password: PASSWORD }) });
  if (!res.ok) throw new Error(`login ${identifier}: ${res.status} ${await res.text()}`);
  return (await res.json()).data.accessToken;
};
const [[heavyCustomer]] = await gen.query("SELECT u.email FROM perf_customers c JOIN users u ON u.id = c.id WHERE c.rn = 1");
const [[heavySeller]] = await gen.query(`SELECT s.id, count(*)::int AS orders FROM seller_orders so JOIN sellers s ON s.id = so.seller_id GROUP BY s.id ORDER BY 2 DESC LIMIT 1`);
// The busiest seller gets an owner account to sign in with.
const [[owner]] = await gen.query(`INSERT INTO users (full_name, email, status, email_verified_at, password_hash) VALUES ('Perf Owner', 'perf.owner@example.test', 'ACTIVE', now(), :hash) RETURNING id`, { replacements: { hash } });
await q(`INSERT INTO user_roles (user_id, role_id) SELECT :u, id FROM roles WHERE code = 'SELLER_OWNER'`, { u: owner.id });
await q(`INSERT INTO seller_users (seller_id, user_id, role) VALUES (:s, :u, 'OWNER')`, { s: heavySeller.id, u: owner.id });
const [[customerOrders]] = await gen.query('SELECT count(*)::int AS n FROM orders WHERE customer_id = (SELECT id FROM perf_customers WHERE rn = 1)');
const tokens = {
  customer: await login('/auth/login', heavyCustomer.email),
  seller: await login('/auth/seller/login', 'perf.owner@example.test'),
  admin: await login('/auth/admin/login', process.env.SEED_ADMIN_EMAIL ?? 'admin@sakhicart.example'),
};
const [[cat]] = await gen.query("SELECT c.slug FROM categories c JOIN products p ON p.category_id = c.id GROUP BY c.slug ORDER BY count(*) DESC LIMIT 1");
const [[prod]] = await gen.query("SELECT slug FROM products WHERE slug = 'perf-product-12345' OR status = 'ACTIVE' ORDER BY slug = 'perf-product-12345' DESC LIMIT 1");
const today = new Date().toISOString().slice(0, 10);
const yearAgo = new Date(Date.now() - 364 * 86_400_000).toISOString().slice(0, 10);

const ENDPOINTS = [
  ['Home page data (categories)', '/categories'],
  ['Product page', `/products/${prod.slug}`],
  ['Category listing, with facets', `/catalogue/search?category=${cat.slug}`],
  ['Category listing, price low to high, page 5', `/catalogue/search?category=${cat.slug}&sort=price_asc&page=5`],
  ['Full-text search "cotton saree"', '/catalogue/search?q=cotton%20saree'],
  ['Misspelt search "cotton sare"', '/catalogue/search?q=cottn%20sare'],
  ['Search suggestions', '/search/suggestions?q=bras'],
  ['Sitemap (all public URLs)', '/seo/sitemap.xml'],
  [`Customer: my orders (${customerOrders.n} orders)`, '/me/orders', 'customer'],
  [`Seller: orders list (${heavySeller.orders} orders)`, '/seller/orders', 'seller'],
  ['Seller: dashboard summary', '/seller/dashboard', 'seller'],
  ['Admin: orders, delivered, page 1', '/admin/orders?status=DELIVERED', 'admin'],
  ['Admin: order search by customer e-mail', '/admin/orders?q=perf.customer777', 'admin'],
  ['Admin: dashboard (30 days)', '/admin/dashboard?days=30', 'admin'],
  ['Admin: sales report (one year)', `/admin/reports/sales?from=${yearAgo}&to=${today}`, 'admin'],
  ['Admin: products pending review', '/admin/products?status=PENDING_REVIEW', 'admin'],
];

const BIG = ['products', 'product_variants', 'inventory_items', 'orders', 'seller_orders', 'order_items', 'users', 'customer_profiles', 'user_roles'];
const scans = async () => Object.fromEntries((await sequelize.query(
  'SELECT relname, seq_scan, seq_tup_read FROM pg_stat_user_tables WHERE relname IN (:big)', { replacements: { big: BIG }, type: 'SELECT' },
)).map((r) => [r.relname, { scans: Number(r.seq_scan), rows: Number(r.seq_tup_read) }]));
const pause = () => new Promise((r) => setTimeout(r, 700)); // statistics are flushed asynchronously

const results = [];
const RUNS = Number(process.env.PERF_RUNS ?? 40);
for (const [name, path, who] of ENDPOINTS) {
  const headers = who ? { Authorization: `Bearer ${tokens[who]}` } : {};
  const warm = await fetch(`${base}${path}`, { headers });
  if (!warm.ok) { results.push({ name, error: `${warm.status} ${(await warm.text()).slice(0, 120)}` }); continue; }
  await warm.arrayBuffer();
  await pause();
  const before = await scans();
  const times = [];
  for (let i = 0; i < RUNS; i++) {
    const start = performance.now();
    const res = await fetch(`${base}${path}`, { headers });
    await res.arrayBuffer();
    times.push(performance.now() - start);
  }
  await pause();
  const after = await scans();
  const seq = BIG.map((t) => ({ t, rows: (after[t]?.rows ?? 0) - (before[t]?.rows ?? 0) }))
    .filter((x) => x.rows / RUNS > 5000).map((x) => `${x.t} (${Math.round(x.rows / RUNS).toLocaleString('en-IN')} rows/request)`);
  times.sort((a, b) => a - b);
  const pct = (p) => times[Math.min(times.length - 1, Math.floor(p * times.length))];
  results.push({ name, p50: pct(0.5), p95: pct(0.95), max: times.at(-1), seq });
}
server.close();

console.log(`\n## Performance check: ${new Date().toISOString().slice(0, 10)}\n`);
console.log(`Data: ${counts.products} products, ${counts.orders} orders (${counts.order_items} items), ${counts.users} users; database ${counts.size}. ${RUNS} sequential requests per endpoint after one warm-up, API in-process, no HTTP cache.\n`);
console.log('| Endpoint | p50 ms | p95 ms | max ms | Large tables read by sequential scan |');
console.log('|---|---:|---:|---:|---|');
for (const r of results) {
  if (r.error) console.log(`| ${r.name} | | | | ERROR ${r.error} |`);
  else console.log(`| ${r.name} | ${r.p50.toFixed(1)} | ${r.p95.toFixed(1)} | ${r.max.toFixed(1)} | ${r.seq.join(', ') || 'none'} |`);
}
await gen.close();
await sequelize.close();
