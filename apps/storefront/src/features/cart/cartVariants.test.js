import { describe, expect, it } from 'vitest';
import { addLine, lineIdFor, removeLine, setLineQuantity, variantLabel } from './cartLogic.js';
import { MAX_RECENT, pushRecent } from '../recent/recentStore.js';

const bangles = { id: 'p11', slug: 'bangles', title: 'Bangles', sellerName: 'SHG', pricePaise: 59900, stockStatus: 'in_stock' };

describe('cart lines with variants', () => {
  it('builds a stable line id regardless of key order', () => {
    expect(lineIdFor('p1', null)).toBe('p1');
    expect(lineIdFor('p1', {})).toBe('p1');
    expect(lineIdFor('p1', { Size: '2.4', Colour: 'Red' })).toBe(lineIdFor('p1', { Colour: 'Red', Size: '2.4' }));
    expect(variantLabel({ Size: '2.4', Pack: '6' })).toBe('Size: 2.4 · Pack: 6');
  });

  it('keeps different sizes of one product as separate lines, and merges the same size', () => {
    let { lines } = addLine([], bangles, 1, { Size: '2.4' });
    ({ lines } = addLine(lines, bangles, 1, { Size: '2.6' }));
    expect(lines).toHaveLength(2);
    const merged = addLine(lines, bangles, 2, { Size: '2.4' });
    expect(merged.status).toBe('updated');
    expect(merged.lines).toHaveLength(2);
    expect(merged.lines.find((l) => l.selection.Size === '2.4').quantity).toBe(3);
  });

  it('records the selection on the line for display', () => {
    const { lines } = addLine([], bangles, 1, { Size: '2.8' });
    expect(lines[0]).toMatchObject({ productId: 'p11', selection: { Size: '2.8' }, variantLabel: 'Size: 2.8' });
  });

  it('updates and removes by line id, leaving other variants alone', () => {
    let { lines } = addLine([], bangles, 1, { Size: '2.4' });
    ({ lines } = addLine(lines, bangles, 1, { Size: '2.6' }));
    const id = lines[0].lineId;
    expect(setLineQuantity(lines, id, 4).find((l) => l.lineId === id).quantity).toBe(4);
    expect(removeLine(lines, id)).toHaveLength(1);
    expect(removeLine(lines, id)[0].selection.Size).toBe('2.6');
  });
});

describe('recently viewed list', () => {
  it('moves a revisited product to the front without duplicates', () => {
    expect(pushRecent(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c']);
    expect(pushRecent([], 'a')).toEqual(['a']);
  });

  it('caps the list length', () => {
    const many = Array.from({ length: MAX_RECENT }, (_, i) => `p${i}`);
    const next = pushRecent(many, 'new');
    expect(next).toHaveLength(MAX_RECENT);
    expect(next[0]).toBe('new');
    expect(next).not.toContain(`p${MAX_RECENT - 1}`);
  });
});
