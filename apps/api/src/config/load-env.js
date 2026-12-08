// Loads apps/api/.env into process.env without overriding variables that are already set, so real environment
// variables (Docker, CI, hosting) always win. A missing file is fine. Skipped entirely when NODE_ENV=test:
// the test suite gets its configuration from tests/setup.js and must never inherit a developer's database URL.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

if (process.env.NODE_ENV !== 'test') {
  try {
    process.loadEnvFile(path.join(root, '.env'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}
