#!/usr/bin/env node
// End-to-end browser tests: the real storefront and admin builds, the real API and a real PostgreSQL database, driven in
// Microsoft Edge (or Chrome) by Playwright. Nothing here touches your development database or reads apps/api/.env.
//
//   npm run test:e2e                     (from the repository root; the local PostgreSQL must be running: npm run db:local)
//   E2E_HEADED=1 npm run test:e2e        watch the browser
//   E2E_BROWSER=chrome npm run test:e2e  use Chrome instead of Edge
//   E2E_SERVE_ONLY=1 node e2e/run.mjs    set up and keep the servers running (Ctrl+C stops them); the settings for
//                                        `npx playwright test -c e2e/playwright.config.mjs` are written to
//                                        e2e-servers.env, the throwaway password of this run included (git-ignored;
//                                        not in e2e-results/, which Playwright clears on every run)
//
// What it sets up, and takes down again:
//   1. a throwaway database sakhi_cart_e2e (dropped and recreated each run; the name must end in _e2e), migrated and
//      seeded with the development sample data, plus test accounts with a password generated for this run only;
//   2. production builds of the storefront (against the API) and the admin panel, in a temporary folder;
//   3. a local fake Razorpay (e2e/fake-razorpay.mjs): no internet, no real keys, no real money;
//   4. the API on :4100 and the two builds under `vite preview` on :4273 (storefront) and :4275 (admin);
//   5. `playwright test`, then everything started here is stopped.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { FAKE_KEYS, startFakeRazorpay } from './fake-razorpay.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API_DIR = path.join(ROOT, 'apps', 'api');
const VITE = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
const PG_ADMIN_URL = process.env.E2E_PG_ADMIN_URL ?? 'postgres://sakhi:sakhi_local_dev@127.0.0.1:55432/postgres';
const DB_NAME = process.env.E2E_DB_NAME ?? 'sakhi_cart_e2e';
const PORTS = { api: 4100, shop: 4273, admin: 4275, gateway: 4199 };
const SHOP_URL = `http://localhost:${PORTS.shop}`;
const ADMIN_URL = `http://localhost:${PORTS.admin}`;

if (!/^[a-z0-9_]+_e2e$/.test(DB_NAME)) throw new Error(`Refusing to use database "${DB_NAME}": its name must end in _e2e.`);

const children = [];
const tmp = mkdtempSync(path.join(os.tmpdir(), 'sakhi-e2e-'));
const secret = () => randomBytes(32).toString('base64url');
const password = `E2e-${randomBytes(9).toString('base64url')}-9!`;
// The throwaway API's one-time-code key, shared with the browser tests so they can read a code the API stored (as an
// HMAC) in the throwaway database, as a phone would receive it. Nothing in the API changes for tests.
const otpSecret = secret();

const dbUrl = (() => { const u = new URL(PG_ADMIN_URL); u.pathname = `/${DB_NAME}`; return u.toString(); })();
const apiEnv = {
  ...process.env,
  NODE_ENV: 'development',
  API_ENV_FILE: 'none',
  DATABASE_URL: dbUrl,
  PORT: String(PORTS.api),
  HOST: '127.0.0.1',
  CORS_ORIGINS: `${SHOP_URL},${ADMIN_URL}`,
  JWT_ACCESS_SECRET: secret(),
  OTP_HMAC_SECRET: otpSecret,
  DATA_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  OTP_DELIVERY: 'log',
  NOTIFY_EMAIL_PROVIDER: 'log',
  NOTIFY_SMS_PROVIDER: 'log',
  NOTIFY_WHATSAPP_PROVIDER: 'log',
  RAZORPAY_KEY_ID: FAKE_KEYS.keyId,
  RAZORPAY_KEY_SECRET: FAKE_KEYS.keySecret,
  RAZORPAY_WEBHOOK_SECRET: FAKE_KEYS.webhookSecret,
  RAZORPAY_API_BASE: `http://127.0.0.1:${PORTS.gateway}/v1`,
  SEED_ADMIN_EMAIL: 'admin@sakhicart.example',
  SEED_ADMIN_PASSWORD: password,
  STORAGE_DIR: path.join(tmp, 'storage'),
  MEDIA_DIR: path.join(tmp, 'media'),
  MEDIA_BASE_URL: '/media',
  PUBLIC_SITE_URL: SHOP_URL,
  RATE_LIMIT_MAX: '100000',
  LOG_LEVEL: process.env.E2E_API_LOG_LEVEL ?? 'warn',
  SWAGGER_ENABLED: 'true',
};

function run(cmd, args, { cwd = ROOT, env = process.env, label } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, env, stdio: 'inherit' });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${label ?? args.join(' ')} exited with ${code}`))));
  });
}

function startService(name, cmd, args, { cwd = ROOT, env = process.env } = {}) {
  const child = spawn(cmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const prefix = (chunk) => chunk.toString().split('\n').filter(Boolean).map((l) => `  [${name}] ${l}`).join('\n');
  child.stdout.on('data', (c) => { if (process.env.E2E_VERBOSE) console.log(prefix(c)); });
  child.stderr.on('data', (c) => console.error(prefix(c)));
  child.on('exit', (code, signal) => { if (!child.stopping) console.error(`  [${name}] exited (${code ?? signal})`); });
  children.push(child);
  return child;
}

async function waitFor(url, label, timeoutMs = 60_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${label} did not answer at ${url} within ${timeoutMs / 1000}s`);
}

async function recreateDatabase() {
  const client = new pg.Client({ connectionString: PG_ADMIN_URL });
  await client.connect();
  try {
    await client.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()', [DB_NAME]);
    await client.query(`DROP DATABASE IF EXISTS ${DB_NAME}`);
    await client.query(`CREATE DATABASE ${DB_NAME} ENCODING 'UTF8' TEMPLATE template0`);
  } finally {
    await client.end();
  }
}

async function main() {
  const t0 = Date.now();
  console.log(`== database ${DB_NAME}`);
  await recreateDatabase();
  await run('node', ['database/cli.js', 'migrate'], { cwd: API_DIR, env: apiEnv, label: 'migrate' });
  await run('node', ['database/cli.js', 'seed'], { cwd: API_DIR, env: apiEnv, label: 'seed' });
  await run('node', [path.join(ROOT, 'e2e', 'make-accounts.mjs')], { cwd: API_DIR, env: { ...apiEnv, E2E_PASSWORD: password }, label: 'accounts' });

  const shopDist = path.join(tmp, 'storefront');
  const adminDist = path.join(tmp, 'admin');
  if (!process.env.E2E_SKIP_BUILD) {
    console.log('== building the storefront (live API) and the admin panel');
    const buildEnv = { ...process.env, VITE_API_BASE_URL: '/api/v1', VITE_SITE_URL: SHOP_URL };
    await run('node', [VITE, 'build', '--outDir', shopDist, '--emptyOutDir', '--logLevel', 'warn'], { cwd: path.join(ROOT, 'apps', 'storefront'), env: buildEnv, label: 'storefront build' });
    await run('node', [VITE, 'build', '--outDir', adminDist, '--emptyOutDir', '--logLevel', 'warn'], { cwd: path.join(ROOT, 'apps', 'admin'), env: buildEnv, label: 'admin build' });
  }

  console.log('== starting the fake gateway, the API and the two sites');
  const gateway = await startFakeRazorpay(PORTS.gateway);
  startService('api', 'node', ['src/server.js'], { cwd: API_DIR, env: apiEnv });
  const previewEnv = { ...process.env, VITE_DEV_API_TARGET: `http://127.0.0.1:${PORTS.api}` };
  startService('shop', 'node', [VITE, 'preview', '--outDir', shopDist, '--port', String(PORTS.shop), '--strictPort'], { cwd: path.join(ROOT, 'apps', 'storefront'), env: previewEnv });
  startService('admin', 'node', [VITE, 'preview', '--outDir', adminDist, '--port', String(PORTS.admin), '--strictPort'], { cwd: path.join(ROOT, 'apps', 'admin'), env: previewEnv });
  await waitFor(`http://127.0.0.1:${PORTS.api}/health/ready`, 'API');
  await waitFor(SHOP_URL, 'storefront');
  await waitFor(ADMIN_URL, 'admin panel');
  console.log(`== ready in ${Math.round((Date.now() - t0) / 1000)}s; running the browser tests`);

  const testEnv = {
    E2E_SHOP_URL: SHOP_URL, E2E_ADMIN_URL: ADMIN_URL, E2E_API_URL: `http://127.0.0.1:${PORTS.api}`,
    E2E_GATEWAY_URL: `http://127.0.0.1:${PORTS.gateway}`, E2E_PASSWORD: password, E2E_DATABASE_URL: dbUrl,
    E2E_OTP_SECRET: otpSecret,
  };
  if (process.env.E2E_SERVE_ONLY) {
    writeFileSync(path.join(ROOT, 'e2e-servers.env'), Object.entries(testEnv).map(([k, v]) => `${k}=${v}`).join('\n') + '\n');
    console.log('== serving; settings in e2e-servers.env. Stop with Ctrl+C.');
    await new Promise((resolve) => { process.once('SIGINT', resolve); process.once('SIGTERM', resolve); });
    gateway.close();
    return 0;
  }

  let failed = false;
  try {
    await run('node', [path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js'), 'test', '-c', path.join(ROOT, 'e2e', 'playwright.config.mjs'), ...process.argv.slice(2)], {
      env: { ...process.env, ...testEnv },
      label: 'playwright',
    });
  } catch (error) {
    failed = true;
    console.error(error.message);
  } finally {
    gateway.close();
  }
  return failed ? 1 : 0;
}

function stopAll() {
  for (const child of children) {
    child.stopping = true;
    if (child.exitCode === null) child.kill('SIGTERM');
  }
}

let code = 1;
try {
  code = await main();
} catch (error) {
  console.error(`E2E setup failed: ${error.message}`);
} finally {
  stopAll();
  await new Promise((r) => setTimeout(r, 1500));
  try { rmSync(tmp, { recursive: true, force: true }); } catch { /* Windows may still hold a file */ }
}
process.exit(code);
