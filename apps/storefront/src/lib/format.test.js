import { describe, expect, it } from 'vitest';
import { discountPercent, formatINR } from './format.js';

describe('formatINR', () => {
  it('formats whole rupees without decimals and keeps paise precision', () => {
    expect(formatINR(129900)).toBe('₹1,299');
    expect(formatINR(49950)).toBe('₹499.50');
  });

  it('returns an empty string for invalid input', () => {
    expect(formatINR(undefined)).toBe('');
    expect(formatINR(Number.NaN)).toBe('');
  });
});

describe('discountPercent', () => {
  it('computes a rounded percentage for real discounts only', () => {
    expect(discountPercent(80000, 100000)).toBe(20);
    expect(discountPercent(100000, 100000)).toBe(0);
    expect(discountPercent(100000, undefined)).toBe(0);
    expect(discountPercent(120000, 100000)).toBe(0);
  });
});
