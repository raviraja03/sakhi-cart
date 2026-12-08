import { describe, expect, it } from 'vitest';
import { contactKind, errorText, safeRedirect } from './helpers.js';

describe('safeRedirect', () => {
  it('follows only paths on this site', () => {
    expect(safeRedirect('/account/profile')).toBe('/account/profile');
    expect(safeRedirect('/shop?x=1')).toBe('/shop?x=1');
  });
  it.each(['//evil.example', 'https://evil.example', '/\\evil.example', 'javascript:alert(1)', '', undefined, null, 42])('rejects %s', (value) => {
    expect(safeRedirect(value)).toBe('/account/profile');
  });
});

describe('errorText', () => {
  it('prefers field messages, then the message, then a generic sentence', () => {
    expect(errorText({ details: { password: 'Use at least 10 characters.' }, message: 'x' })).toBe('Use at least 10 characters.');
    expect(errorText({ message: 'Invalid credentials.' })).toBe('Invalid credentials.');
    expect(errorText(null)).toMatch(/try again/i);
  });
});

describe('contactKind', () => {
  it('treats anything with @ as an e-mail', () => {
    expect(contactKind('a@b.co')).toBe('email');
    expect(contactKind('9876543210')).toBe('phone');
  });
});
