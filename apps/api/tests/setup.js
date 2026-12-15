// Loaded with `node --import ./tests/setup.js` before any test file so config sees the test environment.
// Tests never read apps/api/.env (see config/load-env.js), so a developer's real database URL cannot leak in.
// The database name must end in _test (tests/helpers/db.js refuses anything else).
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ??= 'postgres://sakhi:sakhi_local_dev@127.0.0.1:55432/sakhi_cart_test';
process.env.LOG_LEVEL ??= 'silent';
process.env.RATE_LIMIT_MAX ??= '100000';
process.env.BCRYPT_COST ??= '4'; // fast hashing in tests only
process.env.OTP_DELIVERY ??= 'log';
import os from 'node:os';
import path from 'node:path';
process.env.STORAGE_DIR ??= path.join(os.tmpdir(), 'sakhi-cart-test-storage');
process.env.MEDIA_DIR ??= path.join(os.tmpdir(), 'sakhi-cart-test-media');
