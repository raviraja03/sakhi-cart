import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contactMessageSchema, corporateDefaults, corporateSchema, localToday, sellerInterestSchema, trackOrderSchema } from './schemas.js';
import { getT } from '../../i18n/useT.js';

const NOW = new Date(2026, 11, 1, 10, 0, 0); // 1 December 2026, local time

const validCorporate = {
  ...corporateDefaults,
  companyName: 'Example Industries', contactPerson: 'Meera Nair', email: 'meera@example.com', phone: '9876543210',
  productInterest: 'Home & Living', quantity: '250', budgetRange: '1l-5l', deliveryDate: '2027-01-15',
  deliveryLocation: 'Pune, Maharashtra', customisation: 'Logo on the box', consent: true,
};
// Schemas emit message keys; read them as an English visitor would (FormField translates the same way).
const errorsOf = (schema, value) => {
  const r = schema.safeParse(value);
  return r.success ? {} : Object.fromEntries(r.error.issues.map((i) => [i.path[0], getT('en').maybe(i.message)]));
};

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW); });
afterEach(() => vi.useRealTimers());

describe('localToday', () => {
  it('uses the local calendar date, not UTC', () => {
    expect(localToday(new Date(2026, 11, 1, 0, 30))).toBe('2026-12-01');
    expect(localToday(new Date(2026, 0, 9))).toBe('2026-01-09');
    expect(localToday(new Date(2026, 11, 1), 2)).toBe('2028-12-01');
  });
});

describe('corporate enquiry schema', () => {
  it('accepts a complete enquiry, with customisation optional', () => {
    expect(errorsOf(corporateSchema, validCorporate)).toEqual({});
    expect(errorsOf(corporateSchema, { ...validCorporate, customisation: '' })).toEqual({});
  });

  it('requires every non-optional field, with a readable message', () => {
    const errs = errorsOf(corporateSchema, corporateDefaults);
    for (const f of ['companyName', 'contactPerson', 'email', 'phone', 'productInterest', 'quantity', 'budgetRange', 'deliveryDate', 'deliveryLocation', 'consent']) {
      expect(errs[f], f).toBeTruthy();
    }
    expect(errs.customisation).toBeUndefined();
  });

  it.each([
    ['email', 'not-an-email'], ['phone', '12345'], ['phone', '5876543210'], ['quantity', '0'], ['quantity', '-3'],
    ['quantity', '2.5'], ['quantity', 'lots'], ['productInterest', 'Cars'], ['budgetRange', 'free'],
  ])('rejects %s = %s', (field, value) => {
    expect(errorsOf(corporateSchema, { ...validCorporate, [field]: value })[field]).toBeTruthy();
  });

  it('rejects dates in the past, impossible dates, and dates more than two years away', () => {
    expect(errorsOf(corporateSchema, { ...validCorporate, deliveryDate: '2026-11-30' }).deliveryDate).toMatch(/today or a later/i);
    expect(errorsOf(corporateSchema, { ...validCorporate, deliveryDate: '2026-02-30' }).deliveryDate).toMatch(/valid date/i);
    expect(errorsOf(corporateSchema, { ...validCorporate, deliveryDate: '2029-01-01' }).deliveryDate).toMatch(/two years/i);
  });

  it('accepts today as the delivery date', () => {
    expect(errorsOf(corporateSchema, { ...validCorporate, deliveryDate: '2026-12-01' }).deliveryDate).toBeUndefined();
  });

  it('limits the customisation text', () => {
    expect(errorsOf(corporateSchema, { ...validCorporate, customisation: 'x'.repeat(1001) }).customisation).toBeTruthy();
  });

  it('requires the demo acknowledgement to be ticked', () => {
    expect(errorsOf(corporateSchema, { ...validCorporate, consent: false }).consent).toMatch(/demo/i);
  });
});

describe('contact message schema', () => {
  const valid = { fullName: 'Asha Rao', email: 'asha@example.com', phone: '', topic: 'A product question', orderNumber: '', message: 'Does this come in blue?', consent: true };

  it('accepts a message with the optional fields empty', () => {
    expect(errorsOf(contactMessageSchema, valid)).toEqual({});
  });
  it('validates the phone only when it is given', () => {
    expect(errorsOf(contactMessageSchema, { ...valid, phone: '98765' }).phone).toBeTruthy();
    expect(errorsOf(contactMessageSchema, { ...valid, phone: '9876543210' }).phone).toBeUndefined();
  });
  it('needs a real topic and a message of at least 10 characters', () => {
    expect(errorsOf(contactMessageSchema, { ...valid, topic: '' }).topic).toBeTruthy();
    expect(errorsOf(contactMessageSchema, { ...valid, message: 'Hi' }).message).toBeTruthy();
    expect(errorsOf(contactMessageSchema, { ...valid, message: 'x'.repeat(1001) }).message).toBeTruthy();
  });
});

describe('seller interest schema', () => {
  const valid = { fullName: 'Lata Devi', email: 'lata@example.com', phone: '9876543210', groupName: 'Example Group', groupType: 'shg', state: 'Bihar', craft: 'Madhubani painting', about: '', consent: true };
  it('accepts a complete form', () => expect(errorsOf(sellerInterestSchema, valid)).toEqual({}));
  it('rejects an unknown group type or state', () => {
    expect(errorsOf(sellerInterestSchema, { ...valid, groupType: 'company' }).groupType).toBeTruthy();
    expect(errorsOf(sellerInterestSchema, { ...valid, state: 'Atlantis' }).state).toBeTruthy();
  });
});

describe('track order schema', () => {
  it('accepts demo order numbers in any case', () => {
    expect(errorsOf(trackOrderSchema, { orderNumber: 'DEMO-B00JZJS3' })).toEqual({});
    expect(errorsOf(trackOrderSchema, { orderNumber: ' demo-b00jzjs3 ' })).toEqual({});
  });
  it('rejects anything else', () => {
    expect(errorsOf(trackOrderSchema, { orderNumber: '' }).orderNumber).toBeTruthy();
    expect(errorsOf(trackOrderSchema, { orderNumber: '12345' }).orderNumber).toMatch(/DEMO-/);
  });
});
