/**
 * Where the development servers (storefront and admin Vite proxies, scripts/dev.mjs) find the API.
 *
 * Order: VITE_DEV_API_TARGET in the environment, then in the app's own .env files (passed in by the Vite
 * config, which reads them with loadEnv: Vite does not put .env values into process.env for its config), then
 * http://localhost:<PORT> with PORT from apps/api/.env, then http://localhost:4000.
 *
 * Only the PORT line of apps/api/.env is read; nothing else in that file is touched.
 */
import { readFileSync } from 'node:fs';

/** The API's port: PORT from the environment, else from apps/api/.env, else 4000. */
export function apiPort() {
  if (process.env.PORT && /^\d+$/.test(process.env.PORT)) return Number(process.env.PORT);
  try {
    const text = readFileSync(new URL('../apps/api/.env', import.meta.url), 'utf8');
    const match = text.match(/^\s*PORT\s*=\s*["']?(\d+)["']?\s*$/m);
    if (match) return Number(match[1]);
  } catch {
    // no apps/api/.env: the API uses its default
  }
  return 4000;
}

/** @param {Record<string, string>} [appEnv] values from the app's .env files (Vite loadEnv) */
export function devApiTarget(appEnv = {}) {
  return process.env.VITE_DEV_API_TARGET || appEnv.VITE_DEV_API_TARGET || `http://localhost:${apiPort()}`;
}
