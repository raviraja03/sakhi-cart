import request from 'supertest';
import { models } from '../../src/db/models/index.js';
import { lastOtpFor } from '../../src/integrations/notifier.js';
import { PASSWORD, bearer, makeAccount, signIn, uniqueEmail, uniquePhone } from './auth.js';

export const PDF = (extra = '') => Buffer.from(`%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n${extra}\ntrailer << /Root 1 0 R >>\n%%EOF\n`);
export const PNG = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
export const JPG = () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 2)]);

export const FILES = {
  pdf: { buffer: PDF, filename: 'proof.pdf', contentType: 'application/pdf' },
  png: { buffer: PNG, filename: 'proof.png', contentType: 'image/png' },
  jpg: { buffer: JPG, filename: 'proof.jpg', contentType: 'image/jpeg' },
};

export async function rootCategories(n = 2) {
  const rows = await models.Category.findAll({ where: { parentId: null, isActive: true }, order: [['sortOrder', 'ASC']], limit: n });
  return rows.map((r) => r.id);
}

/** A state and district from the district master (Phase 6 sign-up needs both): Jaipur, Rajasthan unless named. */
export async function masterLocation(slug = 'jaipur') {
  const district = await models.District.findOne({ where: { slug }, include: [{ model: models.Region, as: 'region', where: { slug: 'rajasthan' } }] });
  return { regionId: district.regionId, districtId: district.id, district };
}

/**
 * Registers a seller account through the real endpoints and returns a signed-in applicant. Since Phase 6 sign-up needs
 * the seller name, a mobile number (the code goes there), the state and the district; e-mail, password, group name and
 * type are optional and given here so the existing onboarding tests keep their meaning.
 */
export async function newApplicant(app, { sellerType = 'ARTISAN', displayName } = {}) {
  const email = uniqueEmail('applicant');
  const phone = uniquePhone();
  const { regionId, districtId } = await masterLocation();
  await request(app).post('/api/v1/auth/seller/register').send({
    fullName: 'Meena Devi', phone, regionId, districtId,
    email, password: PASSWORD, displayName: displayName ?? `Meena Weavers ${Math.random().toString(36).slice(2, 8)}`, sellerType,
  }).expect(202);
  const res = await request(app).post('/api/v1/auth/otp/verify').send({ purpose: 'REGISTER', destination: phone, code: lastOtpFor(phone).code, audience: 'seller' }).expect(200);
  const token = res.body.data.accessToken;
  const sellerId = res.body.data.user.sellers[0].sellerId;
  const user = await models.User.findOne({ where: { phone } });
  return { app, email, phone, token, sellerId, user };
}

export const profileFields = async (extra = {}) => ({
  contactPerson: 'Meena Devi',
  contactPhone: uniquePhone(),
  contactEmail: uniqueEmail('contact'),
  addressLine1: '12 Weavers Colony',
  city: 'Jaipur',
  district: 'Jaipur',
  state: 'Rajasthan',
  pincode: '302001',
  categoryIds: await rootCategories(2),
  shortBio: 'Hand block printed textiles.',
  businessDescription: 'A women-led group of twelve block printers working from Sanganer, selling cotton textiles and home linen.',
  story: 'We learned the craft from our mothers and now teach the next generation of girls in our village to print by hand.',
  ...extra,
});

export const api = (app, token) => ({
  get: (path) => request(app).get(`/api/v1${path}`).set(bearer(token)),
  post: (path, body) => request(app).post(`/api/v1${path}`).set(bearer(token)).send(body),
  patch: (path, body) => request(app).patch(`/api/v1${path}`).set(bearer(token)).send(body),
  put: (path, body) => request(app).put(`/api/v1${path}`).set(bearer(token)).send(body),
  delete: (path) => request(app).delete(`/api/v1${path}`).set(bearer(token)),
  upload: (documentType, kind = 'pdf', { buffer, filename, contentType } = {}) => {
    const f = FILES[kind];
    return request(app).post('/api/v1/seller/application/documents').set(bearer(token))
      .field('documentType', documentType)
      .attach('file', buffer ?? f.buffer(), { filename: filename ?? f.filename, contentType: contentType ?? f.contentType });
  },
});

/** Fills in the profile and uploads the documents an ARTISAN needs (SHG also gets its certificate). */
export async function completeApplication(applicant, { sellerType = 'ARTISAN', bank = false } = {}) {
  const a = api(applicant.app, applicant.token);
  await a.patch('/seller/application', await profileFields({ sellerType })).expect(200);
  await a.upload('IDENTITY_PROOF', 'jpg').expect(201);
  await a.upload('ADDRESS_PROOF', 'pdf').expect(201);
  if (sellerType === 'SHG') await a.upload('SHG_CERTIFICATE', 'pdf').expect(201);
  if (bank) {
    await a.put('/seller/application/bank', { accountHolderName: 'Meena Devi', bankName: 'State Bank of India', ifsc: 'SBIN0001234', accountNumber: '123456789012', confirmAccountNumber: '123456789012' }).expect(200);
    await a.upload('BANK_PROOF', 'png').expect(201);
  }
  return a;
}

export async function verifierToken(app, role = 'SELLER_VERIFIER') {
  return (await signIn(app, 'admin', await makeAccount({ roles: [role] }))).token;
}
