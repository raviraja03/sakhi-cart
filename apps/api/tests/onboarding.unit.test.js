import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { decryptField, encryptField } from '../src/utils/fieldCrypto.js';
import { detectType, inspectUpload, safeFilename } from '../src/modules/onboarding/fileCheck.js';
import { applicationStatus, completion, isEditableByApplicant, requiredDocuments } from '../src/modules/onboarding/rules.js';
import { resolveKey } from '../src/integrations/storage.js';
import { PDF, PNG, JPG } from './helpers/onboarding.js';

describe('field encryption', () => {
  const key = randomBytes(32);
  it('round-trips, never repeats a ciphertext, and is bound to its context', () => {
    const a = encryptField('123456789012', 'seller-1', key);
    const b = encryptField('123456789012', 'seller-1', key);
    assert.notEqual(a, b, 'fresh nonce each time');
    assert.ok(!a.includes('123456789012'));
    assert.equal(decryptField(a, 'seller-1', key), '123456789012');
    assert.throws(() => decryptField(a, 'seller-2', key));
    assert.throws(() => decryptField(a, 'seller-1', randomBytes(32)));
    const parts = a.split('.');
    parts[3] = Buffer.from('tampered').toString('base64url');
    assert.throws(() => decryptField(parts.join('.'), 'seller-1', key));
    assert.throws(() => decryptField('not-a-ciphertext', 'seller-1', key));
  });
});

describe('upload inspection', () => {
  it('detects the type from the bytes', () => {
    assert.equal(detectType(PDF()), 'pdf');
    assert.equal(detectType(PNG()), 'png');
    assert.equal(detectType(JPG()), 'jpg');
    assert.equal(detectType(Buffer.from('hello')), null);
    assert.equal(detectType(Buffer.alloc(0)), null);
  });
  it('requires the name and declared type to agree with the bytes', () => {
    assert.equal(inspectUpload({ buffer: PNG(), originalname: 'a.png', mimetype: 'image/png' }).extension, 'png');
    assert.equal(inspectUpload({ buffer: JPG(), originalname: 'a.JPEG', mimetype: 'image/jpeg' }).extension, 'jpg');
    assert.throws(() => inspectUpload({ buffer: PNG(), originalname: 'a.pdf', mimetype: 'application/pdf' }), /does not match/);
    assert.throws(() => inspectUpload({ buffer: Buffer.from('<script>'), originalname: 'a.pdf', mimetype: 'application/pdf' }), /PDF, JPG or PNG/);
  });
  it('cleans file names', () => {
    assert.equal(safeFilename('../../etc/passwd'), 'passwd');
    assert.equal(safeFilename('C:\\Users\\x\\id card.pdf'), 'id card.pdf');
    assert.equal(safeFilename('a\u0000b\nc.pdf'), 'abc.pdf');
    assert.equal(safeFilename(''), 'document');
    assert.ok(safeFilename('x'.repeat(500)).length <= 100);
  });
});

describe('storage keys', () => {
  it('only accepts server-made keys and cannot escape the storage directory', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    assert.ok(resolveKey(`sellers/${id}/${id}.pdf`));
    for (const bad of ['../x.pdf', `sellers/${id}/../../x.pdf`, `sellers/${id}/${id}.exe`, '/etc/passwd', `sellers/${id}/${id}.pdf/..`]) {
      assert.throws(() => resolveKey(bad), /Invalid storage key/);
    }
  });
});

describe('application rules', () => {
  const base = { displayName: 'Sakhi', sellerType: 'ARTISAN', contactPerson: 'Meena', contactPhone: '+919800000000', contactEmail: 'm@e.co', addressLine1: '1 Road', city: 'Jaipur', district: 'Jaipur', state: 'Rajasthan', pincode: '302001', businessDescription: 'x'.repeat(60), story: 'y'.repeat(60) };
  const docs = (...types) => types.map((documentType) => ({ documentType, reviewStatus: 'PENDING', deletedAt: null }));
  it('combines the two stored columns into one status', () => {
    assert.equal(applicationStatus({ status: 'SUSPENDED', verificationStatus: 'APPROVED' }), 'SUSPENDED');
    assert.equal(applicationStatus({ status: 'PENDING', verificationStatus: 'UNDER_REVIEW' }), 'UNDER_REVIEW');
    assert.equal(isEditableByApplicant({ status: 'PENDING', verificationStatus: 'DRAFT' }), true);
    assert.equal(isEditableByApplicant({ status: 'PENDING', verificationStatus: 'MORE_INFO_REQUIRED' }), true);
    for (const v of ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED']) assert.equal(isEditableByApplicant({ status: 'PENDING', verificationStatus: v }), false);
    assert.equal(isEditableByApplicant({ status: 'ACTIVE', verificationStatus: 'APPROVED' }), false);
  });
  it('lists the documents each seller type needs', () => {
    assert.deepEqual(requiredDocuments('ARTISAN'), ['IDENTITY_PROOF', 'ADDRESS_PROOF']);
    assert.ok(requiredDocuments('SHG').includes('SHG_CERTIFICATE'));
    assert.ok(requiredDocuments('COOPERATIVE').includes('GROUP_REGISTRATION'));
    assert.ok(requiredDocuments('ARTISAN', { hasBank: true }).includes('BANK_PROOF'));
    assert.ok(requiredDocuments('ARTISAN', { hasGstin: true }).includes('GST_CERTIFICATE'));
  });
  it('computes completion and blocks submission on gaps, short texts and rejected documents', () => {
    const full = completion(base, { categoryCount: 1, documents: docs('IDENTITY_PROOF', 'ADDRESS_PROOF'), hasBank: false });
    assert.equal(full.canSubmit, true);
    assert.equal(full.items.find((i) => i.key === 'bank').required, false, 'bank does not block submission');
    assert.equal(completion({ ...base, story: 'short' }, { categoryCount: 1, documents: docs('IDENTITY_PROOF', 'ADDRESS_PROOF'), hasBank: false }).canSubmit, false);
    assert.equal(completion(base, { categoryCount: 0, documents: docs('IDENTITY_PROOF', 'ADDRESS_PROOF'), hasBank: false }).canSubmit, false);
    assert.equal(completion(base, { categoryCount: 1, documents: docs('IDENTITY_PROOF'), hasBank: false }).canSubmit, false);
    const rejected = [{ documentType: 'IDENTITY_PROOF', reviewStatus: 'REJECTED', deletedAt: null }, ...docs('ADDRESS_PROOF')];
    assert.equal(completion(base, { categoryCount: 1, documents: rejected, hasBank: false }).canSubmit, false);
    const removed = [{ documentType: 'IDENTITY_PROOF', reviewStatus: 'PENDING', deletedAt: new Date() }, ...docs('ADDRESS_PROOF')];
    assert.equal(completion(base, { categoryCount: 1, documents: removed, hasBank: false }).canSubmit, false);
  });
});
