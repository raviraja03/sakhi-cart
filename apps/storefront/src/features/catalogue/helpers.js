/** Non-component helpers for the seller and admin catalogue screens. */
import { useSellerAuthStore } from '../auth/authStore.js';
import { formatINR } from '../../lib/format.js';
import { rupeesToPaise } from './labels.js';

const list = (text) => text.split(',').map((s) => s.trim()).filter(Boolean);

/** The seller's membership for the current session (the first; multi-seller users pick one in a later phase). */
export function useSellerMembership() {
  const user = useSellerAuthStore((s) => s.user);
  return user?.sellers?.[0] ?? null;
}

export function initialValues(product) {
  return {
    title: product?.title ?? '',
    shortDescription: product?.shortDescription ?? '',
    description: product?.description ?? '',
    categoryId: product?.categoryId ?? '',
    craftId: product?.craftId ?? '',
    regionId: product?.regionId ?? '',
    materials: (product?.materials ?? []).join(', '),
    colour: product?.colour ?? '',
    careInstructions: product?.careInstructions ?? '',
    dimensions: product?.dimensions?.text ?? '',
    weightGrams: product?.weightGrams ?? '',
    tags: (product?.tags ?? []).join(', '),
    madeToOrder: product?.madeToOrder ?? false,
    leadTimeDays: product?.leadTimeDays ?? '',
    // New products only: the first variant.
    price: '',
    comparePrice: '',
    sku: '',
    stock: '0',
  };
}

/** The product's content fields as the API expects them. */
function contentBody(values) {
  return {
    title: values.title.trim(),
    shortDescription: values.shortDescription.trim() || null,
    description: values.description.trim() || null,
    categoryId: values.categoryId,
    craftId: values.craftId || null,
    regionId: values.regionId || null,
    materials: list(values.materials),
    colour: values.colour.trim() || null,
    careInstructions: values.careInstructions.trim() || null,
    dimensions: values.dimensions.trim() ? { text: values.dimensions.trim(), unit: 'cm' } : null,
    weightGrams: values.weightGrams === '' ? null : Number(values.weightGrams),
    tags: list(values.tags),
    madeToOrder: values.madeToOrder,
    leadTimeDays: values.madeToOrder && values.leadTimeDays !== '' ? Number(values.leadTimeDays) : null,
  };
}

/** The body the API expects. For an edit, only fields that changed are sent (so unchanged content needs no review). */
export function toBody(values, { isNew, original }) {
  const body = contentBody(values);
  if (isNew) {
    return {
      ...body,
      priceMinor: rupeesToPaise(values.price) ?? undefined,
      compareAtPriceMinor: rupeesToPaise(values.comparePrice),
      ...(values.sku.trim() && { sku: values.sku.trim() }),
      stock: Number(values.stock || 0),
    };
  }
  const before = contentBody(initialValues(original));
  return Object.fromEntries(Object.entries(body).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(before[k])));
}

/** The API's field errors (VALIDATION_ERROR) as { field: message }. */
export const fieldErrorsOf = (error) => (error?.code === 'VALIDATION_ERROR' && error.details && typeof error.details === 'object' ? error.details : {});

export const priceSummary = (product) => `${formatINR(product.priceMinor)}${product.compareAtPriceMinor ? ` (was ${formatINR(product.compareAtPriceMinor)})` : ''}`;
