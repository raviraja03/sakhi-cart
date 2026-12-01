import { useCallback, useMemo, useState } from 'react';

/**
 * Selection state for a product's variant groups (e.g. Size, Pack). Selection is required: `validate()`
 * returns true when every group has a choice, otherwise it sets an error message naming what is missing.
 */
export function useVariantSelection(product) {
  const [selection, setSelection] = useState({});
  const [error, setError] = useState('');
  const variants = useMemo(() => product?.variants ?? [], [product]);

  const choose = useCallback((name, value) => {
    setSelection((s) => ({ ...s, [name]: value }));
    setError('');
  }, []);

  const validate = useCallback(() => {
    const missing = variants.filter((v) => !selection[v.name]).map((v) => v.name.toLowerCase());
    if (missing.length === 0) return true;
    setError(`Please choose a ${missing.join(' and ')}.`);
    return false;
  }, [variants, selection]);

  return {
    variants,
    selection: variants.length ? selection : null,
    choose,
    validate,
    error,
  };
}

