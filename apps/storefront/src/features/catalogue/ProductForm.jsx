import { useMemo, useState } from 'react';
import DemoNotice from '../../components/layout/DemoNotice.jsx';
import Button from '../../components/ui/Button.jsx';
import Checkbox from '../../components/ui/Checkbox.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import Textarea from '../../components/ui/Textarea.jsx';
import { initialValues, toBody } from './helpers.js';

/**
 * Product details. `fieldErrors` are the API's field messages (VALIDATION_ERROR). On a live product, saving content changes
 * sends it back to review; the form says so before the seller saves.
 */
export default function ProductForm({ product, options, onSubmit, saving, fieldErrors = {}, live = false }) {
  const isNew = !product;
  const [values, setValues] = useState(() => initialValues(product));
  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const err = (key) => fieldErrors[key];
  const body = useMemo(() => toBody(values, { isNew, original: product }), [values, isNew, product]);
  const unchanged = !isNew && Object.keys(body).length === 0;

  return (
    <form
      className="space-y-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(body);
      }}
    >
      {live && (
        <DemoNotice title="Changes here need review">
          This product is approved. Saving a change to these details takes it off sale until our team reviews the change. Price and stock changes (below) do not need review.
        </DemoNotice>
      )}
      <FormField label="Title" required error={err('title')} hint="What the product is, in a few words. For example: Dabu block-print cushion cover, indigo.">
        {(f) => <Input value={values.title} onChange={set('title')} maxLength={150} {...f} />}
      </FormField>
      <FormField label="One-line summary" error={err('shortDescription')}>{(f) => <Input value={values.shortDescription} onChange={set('shortDescription')} maxLength={300} {...f} />}</FormField>
      <FormField label="Description" required error={err('description')} hint="How it is made, by whom, and what makes it special. At least 40 characters.">
        {(f) => <Textarea rows={6} value={values.description} onChange={set('description')} maxLength={10000} {...f} />}
      </FormField>

      <div className="grid gap-4 sm:grid-cols-3">
        <FormField label="Category" required error={err('categoryId')}>
          {(f) => (
            <Select value={values.categoryId} onChange={set('categoryId')} {...f}>
              <option value="">Choose…</option>
              {options.categories.map((c) => (
                <optgroup key={c.id} label={c.name}>
                  <option value={c.id}>{c.name} (general)</option>
                  {c.subcategories.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </optgroup>
              ))}
            </Select>
          )}
        </FormField>
        <FormField label="Craft" error={err('craftId')}>
          {(f) => (
            <Select value={values.craftId} onChange={set('craftId')} {...f}>
              <option value="">Not a specific craft</option>
              {options.crafts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          )}
        </FormField>
        <FormField label="Region or state of origin" required error={err('regionId')}>
          {(f) => (
            <Select value={values.regionId} onChange={set('regionId')} {...f}>
              <option value="">Choose…</option>
              {options.regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </Select>
          )}
        </FormField>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Materials" required error={err('materials')} hint="Separate with commas, e.g. cotton, natural dyes">{(f) => <Input value={values.materials} onChange={set('materials')} {...f} />}</FormField>
        <FormField label="Colour" error={err('colour')}>{(f) => <Input value={values.colour} onChange={set('colour')} maxLength={60} {...f} />}</FormField>
        <FormField label="Dimensions" error={err('dimensions')} hint="e.g. 40 cm x 40 cm">{(f) => <Input value={values.dimensions} onChange={set('dimensions')} maxLength={120} {...f} />}</FormField>
        <FormField label="Weight (grams)" error={err('weightGrams')}>{(f) => <Input type="number" min="1" inputMode="numeric" value={values.weightGrams} onChange={set('weightGrams')} {...f} />}</FormField>
      </div>
      <FormField label="Care instructions" error={err('careInstructions')}>{(f) => <Textarea rows={2} value={values.careInstructions} onChange={set('careInstructions')} maxLength={2000} {...f} />}</FormField>
      <FormField label="Tags" error={err('tags')} hint="Optional words that help people find it, separated by commas: gifts, festive">{(f) => <Input value={values.tags} onChange={set('tags')} {...f} />}</FormField>

      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Checkbox label="Made to order" description="Made after it is ordered, so it never runs out of stock." checked={values.madeToOrder} onChange={set('madeToOrder')} />
        {values.madeToOrder && (
          <FormField label="Days to make" required error={err('leadTimeDays')}>{(f) => <Input type="number" min="1" max="120" value={values.leadTimeDays} onChange={set('leadTimeDays')} {...f} />}</FormField>
        )}
      </div>

      {isNew && (
        <fieldset className="rounded-lg border border-line p-4">
          <legend className="px-1 text-small font-medium text-brown">Price and stock</legend>
          <p className="mb-3 text-caption text-brown-muted">Add sizes or colours as variants after saving.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Selling price (₹)" required error={err('priceMinor')}>{(f) => <Input inputMode="decimal" value={values.price} onChange={set('price')} {...f} />}</FormField>
            <FormField label="Original price (₹)" error={err('compareAtPriceMinor')} hint="Only if it is discounted">{(f) => <Input inputMode="decimal" value={values.comparePrice} onChange={set('comparePrice')} {...f} />}</FormField>
            <FormField label="SKU (your stock code)" error={err('sku')} hint="Leave empty to create one">{(f) => <Input value={values.sku} onChange={set('sku')} maxLength={64} {...f} />}</FormField>
            <FormField label="Units in stock" error={err('stock')}>{(f) => <Input type="number" min="0" value={values.stock} onChange={set('stock')} {...f} />}</FormField>
          </div>
        </fieldset>
      )}

      <Button type="submit" loading={saving} disabled={unchanged}>{isNew ? 'Save as draft' : 'Save changes'}</Button>
      {!isNew && unchanged && <p className="text-caption text-brown-muted">No changes to save.</p>}
    </form>
  );
}
