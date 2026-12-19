// Run by e2e/run.mjs (cwd apps/api, with the e2e database settings): creates the accounts the browser tests sign in
// with, all using the password generated for this run (E2E_PASSWORD). The seeded admin and seller owner already use it.
//   e2e.customer@example.test     a customer
//   e2e.operations@example.test   an admin with only the ORDER_OPERATIONS role (for the permission test)
import bcrypt from 'bcryptjs';
import { models, sequelize } from '../apps/api/src/db/models/index.js';

const password = process.env.E2E_PASSWORD;
if (!password || !/_e2e$/.test(new URL(process.env.DATABASE_URL).pathname)) throw new Error('Run through e2e/run.mjs only.');
const passwordHash = await bcrypt.hash(password, 10);

async function account(email, fullName, roleCode) {
  const role = await models.Role.findOne({ where: { code: roleCode } });
  const [user] = await models.User.findOrCreate({
    where: { email },
    defaults: { email, fullName, passwordHash, status: 'ACTIVE', emailVerifiedAt: new Date() },
  });
  await models.UserRole.findOrCreate({ where: { userId: user.id, roleId: role.id } });
  if (roleCode === 'CUSTOMER') await models.CustomerProfile.findOrCreate({ where: { userId: user.id } });
  return user;
}

await account('e2e.customer@example.test', 'Asha E2E', 'CUSTOMER');
await account('e2e.operations@example.test', 'Ops E2E', 'ORDER_OPERATIONS');
console.log('e2e accounts ready');
await sequelize.close();
