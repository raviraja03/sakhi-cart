import { useCallback, useMemo, useState } from 'react';
import { keyed } from '../../i18n/keyed.js';

/**
 * Selection state for a product's variant groups (e.g. Size, Pack). Selection is required: `validate()`
 * returns true when every group has a choice, otherwise it sets an error message naming what is missing.
 * A group with a single value has nothing to choose, so it starts chosen.
 *
 * With the live catalogue a product also lists its sellable variants (`product.skus`: id, options, price, stock).
 * `sku` is the variant the complete selection points to (or the only variant when there are no groups), so the page can
 * show that variant's price and stock; it is null while the choice is incomplete. `unavailable` is true when every group
 * is chosen but no variant has that combination.
 */
export function useVariantSelection(product) {
  const [picked, setSelection] = useState({});
  const [error, setError] = useState('');
  const variants = useMemo(() => product?.variants ?? [], [product]);
  const selection = useMemo(() => {
    const only = Object.fromEntries(variants.filter((v) => v.values?.length === 1).map((v) => [v.name, v.values[0]]));
    return { ...only, ...picked };
  }, [variants, picked]);

  const choose = useCallback((name, value) => {
    setSelection((s) => ({ ...s, [name]: value }));
    setError('');
  }, []);

  const complete = variants.every((v) => selection[v.name]);
  const sku = useMemo(() => {
    const skus = product?.skus ?? [];
    if (!skus.length) return null;
    if (!variants.length) return skus.find((s) => s.isDefault) ?? skus[0];
    if (!complete) return null;
    return skus.find((s) => variants.every((v) => s.options?.[v.name] === selection[v.name])) ?? null;
  }, [product, variants, selection, complete]);

  const validate = useCallback(() => {
    const missing = variants.filter((v) => !selection[v.name]).map((v) => v.name.toLowerCase());
    if (missing.length === 0) return true;
    const what = missing.join(' and ');
    // A message key with values (translated where it is shown). Variant names come from the seller's data.
    setError(keyed('product.chooseVariant', { article: /^[aeiou]/.test(what) ? 'an' : 'a', what }));
    return false;
  }, [variants, selection]);

  return {
    variants,
    selection: variants.length ? selection : null,
    choose,
    validate,
    error,
    sku,
    unavailable: Boolean(product?.skus?.length && variants.length && complete && !sku),
  };
}

const STOCK_KEYS = new Set(['in_stock', 'low_stock', 'made_to_order', 'out_of_stock']);

/** Price, stock key and maximum quantity for what is chosen: the variant's own when known, else the product's. */
export function purchaseState(product, variant, maxQuantityFor) {
  const { sku } = variant;
  if (variant.unavailable) return { pricePaise: product.pricePaise, comparePricePaise: product.comparePricePaise, stockStatus: 'out_of_stock', max: 0, skuCode: product.sku };
  if (!sku) return { pricePaise: product.pricePaise, comparePricePaise: product.comparePricePaise, stockStatus: product.stockStatus, max: maxQuantityFor(product), skuCode: product.sku };
  const stockStatus = !sku.inStock ? 'out_of_stock' : product.stockStatus === 'made_to_order' ? 'made_to_order' : sku.lowStock ? 'low_stock' : 'in_stock';
  return {
    pricePaise: sku.priceMinor ?? product.pricePaise,
    comparePricePaise: sku.priceMinor !== undefined ? sku.compareAtPriceMinor ?? null : product.comparePricePaise,
    stockStatus: STOCK_KEYS.has(stockStatus) ? stockStatus : product.stockStatus,
    max: sku.inStock ? sku.maxQuantity ?? maxQuantityFor(product) : 0,
    skuCode: sku.sku ?? product.sku,
  };
}
