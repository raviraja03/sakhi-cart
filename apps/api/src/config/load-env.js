// Loads apps/api/.env into process.env without overriding variables that are already set, so real environment
// variables (Docker, CI, hosting) always win. A missing file is fine. Skipped entirely when NODE_ENV=test:
// the test suite gets its configuration from tests/setup.js and must never inherit a developer's database URL.
//
// API_ENV_FILE points at a different file (for example /etc/sakhicart/api.env on a server), or is "none" to load no
// file at all (the end-to-end tests use this so a developer's own settings, such as payment keys, never leak in).
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const chosen = process.env.API_ENV_FILE;

if (process.env.NODE_ENV !== 'test' && chosen !== 'none') {
  const file = chosen ? path.resolve(chosen) : path.join(root, '.env');
  try {
    process.loadEnvFile(file);
  } catch (error) {
    // The default file is optional; a file named explicitly must exist.
    if (error.code !== 'ENOENT' || chosen) throw error;
  }
}
