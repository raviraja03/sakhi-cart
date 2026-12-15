import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button, Field, Input, Select, Textarea } from '../../components/ui/controls.jsx';
import { Modal } from '../../components/ui/feedback.jsx';
import { useAction, useAdminGet } from '../../hooks/useList.js';
import { errorText, fieldErrors, request } from '../../lib/api.js';

const list = (t) => t.split(',').map((s) => s.trim()).filter(Boolean);
const schema = z.object({
  title: z.string().trim().min(3, 'At least 3 characters.').max(150),
  shortDescription: z.string().trim().max(300),
  description: z.string().trim().max(10000),
  categoryId: z.string().min(1, 'Choose a category.'),
  craftId: z.string(),
  regionId: z.string(),
  materials: z.string(),
  colour: z.string().trim().max(60),
  careInstructions: z.string().trim().max(2000),
  tags: z.string(),
  reason: z.string().trim().max(300),
});

const toBody = (v) => ({
  title: v.title.trim(), shortDescription: v.shortDescription.trim() || null, description: v.description.trim() || null, categoryId: v.categoryId,
  craftId: v.craftId || null, regionId: v.regionId || null, materials: list(v.materials), colour: v.colour.trim() || null,
  careInstructions: v.careInstructions.trim() || null, tags: list(v.tags),
});

/** A moderator's correction of a listing's content. Sends only changed fields; the seller sees a note in the history. */
export default function ProductEditor({ product, onClose }) {
  const categories = useAdminGet(['taxonomy', 'category'], '/admin/categories');
  const crafts = useAdminGet(['taxonomy', 'craft'], '/admin/crafts');
  const regions = useAdminGet(['taxonomy', 'region'], '/admin/regions');
  const initial = {
    title: product.title, shortDescription: product.shortDescription ?? '', description: product.description ?? '', categoryId: product.categoryId, craftId: product.craftId ?? '',
    regionId: product.regionId ?? '', materials: product.materials.join(', '), colour: product.colour ?? '', careInstructions: product.careInstructions ?? '', tags: product.tags.join(', '), reason: '',
  };
  const { register, handleSubmit, formState: { errors } } = useForm({ resolver: zodResolver(schema), defaultValues: initial });
  const save = useAction((body) => request(`/admin/products/${product.id}`, { method: 'PATCH', body }), { success: 'Product corrected.', invalidate: [['product', product.id], 'products'], onSuccess: onClose });
  const server = fieldErrors(save.error);
  const submit = handleSubmit((v) => {
    const now = toBody(v);
    const was = toBody(initial);
    const changed = Object.fromEntries(Object.entries(now).filter(([k, val]) => JSON.stringify(val) !== JSON.stringify(was[k])));
    if (!Object.keys(changed).length) return onClose();
    save.mutate({ ...changed, ...(v.reason && { reason: v.reason }) });
  });
  const options = (q) => q.data ?? [];
  return (
    <Modal open onClose={onClose} size="lg" title={`Correct “${product.title}”`}
      footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={submit} loading={save.isPending}>Save correction</Button></div>}>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit} noValidate>
        <p className="text-small text-brown-muted sm:col-span-2">Use this to fix mistakes. The product stays in its current status; the seller sees a note in its history. Price and stock stay with the seller.</p>
        <Field className="sm:col-span-2" label="Title" required error={errors.title?.message ?? server.title}>{(f) => <Input {...register('title')} {...f} />}</Field>
        <Field className="sm:col-span-2" label="Summary" error={errors.shortDescription?.message}>{(f) => <Input {...register('shortDescription')} {...f} />}</Field>
        <Field className="sm:col-span-2" label="Description" error={errors.description?.message}>{(f) => <Textarea rows={5} {...register('description')} {...f} />}</Field>
        <Field label="Category" required error={errors.categoryId?.message ?? server.categoryId}>
          {(f) => <Select {...register('categoryId')} {...f}>{options(categories).map((c) => <optgroup key={c.id} label={c.name}><option value={c.id}>{c.name} (general)</option>{(c.subcategories ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>)}</Select>}
        </Field>
        <Field label="Craft" error={server.craftId}>{(f) => <Select {...register('craftId')} {...f}><option value="">None</option>{options(crafts).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}</Field>
        <Field label="Region" error={server.regionId}>{(f) => <Select {...register('regionId')} {...f}><option value="">None</option>{options(regions).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>}</Field>
        <Field label="Colour">{(f) => <Input {...register('colour')} {...f} />}</Field>
        <Field label="Materials" hint="Comma separated">{(f) => <Input {...register('materials')} {...f} />}</Field>
        <Field label="Tags" hint="Comma separated">{(f) => <Input {...register('tags')} {...f} />}</Field>
        <Field className="sm:col-span-2" label="Care instructions">{(f) => <Textarea rows={2} {...register('careInstructions')} {...f} />}</Field>
        <Field className="sm:col-span-2" label="Reason (shown to the seller)" hint="Optional, e.g. Fixed the category">{(f) => <Input {...register('reason')} {...f} />}</Field>
        {save.error && !Object.keys(server).length && <p role="alert" className="text-small text-pink-600 sm:col-span-2">{errorText(save.error)}</p>}
      </form>
    </Modal>
  );
}
