#!/usr/bin/env node
// Creates the first SUPER_ADMIN (production bootstrap) or any other platform admin.
//   ADMIN_PASSWORD='<12+ chars>' node scripts/create-admin.js --email you@example.com --name "Your Name" [--role SUPER_ADMIN]
// The password is read from the environment so it never lands in shell history or process listings.
import { sequelize } from '../src/db/sequelize.js';
import { models } from '../src/db/models/index.js';
import { hashPassword, passwordProblem } from '../src/modules/auth/passwords.js';
import { normalizeEmail } from '../src/modules/auth/normalize.js';

const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > -1 ? process.argv[i + 1] : undefined; };

try {
  const email = normalizeEmail(arg('email') ?? '');
  const fullName = arg('name');
  const roleCode = arg('role') ?? 'SUPER_ADMIN';
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !fullName || !password) throw new Error('Need --email, --name and the ADMIN_PASSWORD environment variable.');
  const problem = passwordProblem(password, { kind: 'staff', identifiers: [email, fullName] });
  if (problem) throw new Error(problem);
  const role = await models.Role.findOne({ where: { code: roleCode, scope: 'PLATFORM' } });
  if (!role) throw new Error(`Unknown platform role ${roleCode}. Did you run the seeders?`);
  if (await models.User.findOne({ where: sequelize.where(sequelize.fn('lower', sequelize.col('email')), email) })) throw new Error('A user with this e-mail already exists.');

  await sequelize.transaction(async (transaction) => {
    const user = await models.User.create(
      { email, fullName, status: 'ACTIVE', passwordHash: await hashPassword(password), emailVerifiedAt: new Date(), passwordChangedAt: new Date() },
      { transaction },
    );
    await models.UserRole.create({ userId: user.id, roleId: role.id }, { transaction });
    await models.AuditLog.create({ actorUserId: null, action: 'admin.bootstrap_user_created', entityType: 'user', entityId: user.id, after: { email, role: roleCode } }, { transaction });
  });
  console.log(`Created ${roleCode} ${email}. Sign in at the admin portal; MFA enrolment is not available yet (see docs/AUTH_SECURITY.md).`);
} catch (error) {
  console.error(`Failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  await sequelize.close();
}
