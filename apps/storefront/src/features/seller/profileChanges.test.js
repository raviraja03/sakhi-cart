import { describe, expect, it } from 'vitest';
import { changesBetween } from './profileChanges.js';

const profile = { displayName: 'Sakhi', legalName: null, addressLine2: null, gstin: null, memberCount: 12, categoryIds: ['a', 'b'], state: 'Goa', story: 'x' };

describe('changesBetween', () => {
  it('sends only what changed', () => {
    expect(changesBetween(profile, { displayName: 'Sakhi', state: 'Goa' })).toEqual({});
    expect(changesBetween(profile, { displayName: 'New', state: 'Goa' })).toEqual({ displayName: 'New' });
  });
  it('sends null for a cleared optional field, and never for an untouched empty one', () => {
    expect(changesBetween({ ...profile, legalName: 'Old Ltd' }, { legalName: '' })).toEqual({ legalName: null });
    expect(changesBetween(profile, { legalName: '', addressLine2: '', gstin: '' })).toEqual({});
  });
  it('converts the member count to a number and null when blank', () => {
    expect(changesBetween(profile, { memberCount: '15' })).toEqual({ memberCount: 15 });
    expect(changesBetween(profile, { memberCount: '' })).toEqual({ memberCount: null });
    expect(changesBetween(profile, { memberCount: '12' })).toEqual({});
  });
  it('compares category lists regardless of order', () => {
    expect(changesBetween(profile, { categoryIds: ['b', 'a'] })).toEqual({});
    expect(changesBetween(profile, { categoryIds: ['a'] })).toEqual({ categoryIds: ['a'] });
  });
});
