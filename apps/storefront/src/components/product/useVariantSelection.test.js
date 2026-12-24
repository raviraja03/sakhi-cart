import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useVariantSelection } from './useVariantSelection.js';
import { getT } from '../../i18n/useT.js';

const sku = (id, options) => ({ id, options, inStock: true });

describe('useVariantSelection', () => {
  it('treats a group with a single value as chosen, so the only variant can be added straight away', () => {
    const product = { variants: [{ name: 'Option', values: ['Medium'] }], skus: [sku('v1', { Option: 'Medium' })] };
    const { result } = renderHook(() => useVariantSelection(product));
    expect(result.current.selection).toEqual({ Option: 'Medium' });
    expect(result.current.sku.id).toBe('v1');
    let ok;
    act(() => { ok = result.current.validate(); });
    expect(ok).toBe(true);
    expect(result.current.error).toBe('');
  });

  it('asks for the groups that still need a choice, with the right article', () => {
    const product = {
      variants: [{ name: 'Option', values: ['Small', 'Large'] }, { name: 'Pack', values: ['One'] }],
      skus: [sku('s', { Option: 'Small', Pack: 'One' }), sku('l', { Option: 'Large', Pack: 'One' })],
    };
    const { result } = renderHook(() => useVariantSelection(product));
    expect(result.current.sku).toBeNull();
    act(() => { result.current.validate(); });
    expect(getT('en').maybe(result.current.error)).toBe('Please choose an option.');
    act(() => { result.current.choose('Option', 'Large'); });
    expect(result.current.sku.id).toBe('l');
    expect(result.current.error).toBe('');
  });

  it('says "a" before a consonant', () => {
    const product = { variants: [{ name: 'Size', values: ['S', 'M'] }], skus: [] };
    const { result } = renderHook(() => useVariantSelection(product));
    act(() => { result.current.validate(); });
    expect(getT('en').maybe(result.current.error)).toBe('Please choose a size.');
  });
});
