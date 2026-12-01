import { describe, expect, it } from 'vitest';
import { addLine, countItems, LOW_STOCK_CAP, MAX_PER_LINE, removeLine, savingsPaise, setLineQuantity, subtotalPaise } from './cartLogic.js';

const saree = { id: 'p1', slug: 'saree', title: 'Saree', sellerName: 'SHG', pricePaise: 100000, comparePricePaise: 120000, stockStatus: 'in_stock' };
const lamp = { id: 'p2', slug: 'lamp', title: 'Lamp', sellerName: 'SHG', pricePaise: 50050, stockStatus: 'low_stock' };
const gone = { id: 'p3', slug: 'gone', title: 'Gone', sellerName: 'SHG', pricePaise: 100, stockStatus: 'out_of_stock' };

describe('cart logic', () => {
  it('adds new lines and merges repeats', () => {
    let { lines, status } = addLine([], saree, 1);
    expect(status).toBe('added');
    ({ lines, status } = addLine(lines, saree, 2));
    expect(status).toBe('updated');
    expect(lines).toHaveLength(1);
    expect(lines[0].quantity).toBe(3);
  });

  it('refuses out-of-stock products', () => {
    const result = addLine([], gone, 1);
    expect(result.status).toBe('unavailable');
    expect(result.lines).toEqual([]);
  });

  it('caps quantity per line and for low stock', () => {
    const big = addLine([], saree, 99);
    expect(big.status).toBe('capped');
    expect(big.lines[0].quantity).toBe(MAX_PER_LINE);
    const low = addLine(addLine([], lamp, 2).lines, lamp, 5);
    expect(low.status).toBe('capped');
    expect(low.lines[0].quantity).toBe(LOW_STOCK_CAP);
  });

  it('sets quantity, clamps to the line maximum, and removes at zero', () => {
    const { lines } = addLine([], lamp, 1);
    expect(setLineQuantity(lines, 'p2', 99)[0].quantity).toBe(LOW_STOCK_CAP);
    expect(setLineQuantity(lines, 'p2', 2)[0].quantity).toBe(2);
    expect(setLineQuantity(lines, 'p2', 0)).toEqual([]);
    expect(removeLine(lines, 'p2')).toEqual([]);
  });

  it('computes counts, subtotal and savings in integer paise', () => {
    let lines = addLine([], saree, 2).lines;
    lines = addLine(lines, lamp, 1).lines;
    expect(countItems(lines)).toBe(3);
    expect(subtotalPaise(lines)).toBe(2 * 100000 + 50050);
    expect(savingsPaise(lines)).toBe(2 * 20000);
    expect(Number.isInteger(subtotalPaise(lines))).toBe(true);
  });

  it('does not mutate the previous lines array', () => {
    const before = addLine([], saree, 1).lines;
    const snapshot = JSON.stringify(before);
    addLine(before, saree, 1);
    setLineQuantity(before, 'p1', 5);
    expect(JSON.stringify(before)).toBe(snapshot);
  });
});
