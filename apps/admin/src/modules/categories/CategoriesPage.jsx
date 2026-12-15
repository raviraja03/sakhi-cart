import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ImagePlus, Plus } from 'lucide-react';
import { Badge, Button, Checkbox, Field, Input, Select, Textarea } from '../../components/ui/controls.jsx';
import { PageHeader, Tabs } from '../../components/ui/data.jsx';
import { ConfirmDialog, EmptyState, ErrorState, Modal, TableSkeleton } from '../../components/ui/feedback.jsx';
import { useAction, useAdminGet, useUrlFilters } from '../../hooks/useList.js';
import { errorText, fieldErrors, request } from '../../lib/api.js';
import { count } from '../../lib/format.js';

const KINDS = { category: ['categories', 'Categories'], craft: ['crafts', 'Crafts'], region: ['regions', 'Regions'] };
const REGION_TYPES = [['STATE', 'State'], ['UNION_TERRITORY', 'Union territory'], ['ZONE', 'Zone']];
const slugRule = z.string().trim().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Lowercase letters, digits and single hyphens.').or(z.literal(''));
const schema = z.object({
  name: z.string().trim().min(2, 'At least 2 characters.').max(80),
  slug: slugRule,
  description: z.string().trim().max(1000),
  sortOrder: z.coerce.number().int().min(0).max(10000),
  isActive: z.boolean(),
  parentId: z.string().optional(),
  primaryRegionId: z.string().optional(),
  regionType: z.string().optional(),
});

/** Create or edit a category, subcategory, craft or region. Slug: leave empty to make one from the name. */
function Editor({ kind, record, parents, regions, onClose }) {
  const [path] = KINDS[kind];
  const isNew = !record?.id;
  const { register, handleSubmit, formState: { errors } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      name: record?.name ?? '', slug: record?.slug ?? '', description: record?.description ?? '', sortOrder: record?.sortOrder ?? 0, isActive: record?.isActive ?? true,
      parentId: record?.parentId ?? '', primaryRegionId: record?.primaryRegionId ?? '', regionType: record?.regionType ?? 'STATE',
    },
  });
  const save = useAction((body) => request(isNew ? `/admin/${path}` : `/admin/${path}/${record.id}`, { method: isNew ? 'POST' : 'PATCH', body }), {
    success: isNew ? 'Added.' : 'Saved.', invalidate: [['taxonomy', kind]], onSuccess: onClose,
  });
  const server = fieldErrors(save.error);
  const submit = handleSubmit((v) => {
    const body = { name: v.name, description: v.description || null, sortOrder: v.sortOrder, isActive: v.isActive };
    if (v.slug && (isNew || v.slug !== record.slug)) body.slug = v.slug;
    if (kind === 'category') body.parentId = v.parentId || null;
    if (kind === 'craft') body.primaryRegionId = v.primaryRegionId || null;
    if (kind === 'region') body.regionType = v.regionType;
    save.mutate(body);
  });
  return (
    <Modal open onClose={onClose} title={isNew ? `Add ${kind === 'category' ? (record?.parentId ? 'subcategory' : 'category') : kind}` : `Edit ${record.name}`}
      footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={submit} loading={save.isPending}>{isNew ? 'Add' : 'Save'}</Button></div>}>
      <form className="space-y-4" onSubmit={submit} noValidate>
        <Field label="Name" required error={errors.name?.message ?? server.name}>{(f) => <Input {...register('name')} {...f} />}</Field>
        <Field label="Web address (slug)" error={errors.slug?.message ?? server.slug} hint={isNew ? 'Leave empty to make one from the name.' : 'Changing it breaks existing links to this page.'}>{(f) => <Input {...register('slug')} {...f} />}</Field>
        {kind === 'category' && (
          <Field label="Inside" error={server.parentId} hint="Empty for a top-level category. Subcategories cannot have their own subcategories.">
            {(f) => <Select {...register('parentId')} {...f}><option value="">Top level</option>{parents.filter((p) => p.id !== record?.id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>}
          </Field>
        )}
        {kind === 'craft' && <Field label="Home region">{(f) => <Select {...register('primaryRegionId')} {...f}><option value="">None</option>{regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>}</Field>}
        {kind === 'region' && <Field label="Type">{(f) => <Select {...register('regionType')} {...f}>{REGION_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>}
        <Field label="Description" error={errors.description?.message}>{(f) => <Textarea rows={3} {...register('description')} {...f} />}</Field>
        <Field label="Order" error={errors.sortOrder?.message} hint="Lower numbers come first.">{(f) => <Input type="number" min="0" {...register('sortOrder')} {...f} />}</Field>
        <Checkbox label="Visible on the storefront" description="Hidden items stay attached to their products but are not shown or offered to sellers." {...register('isActive')} />
        {save.error && !Object.keys(server).length && <p role="alert" className="text-small text-pink-600">{errorText(save.error)}</p>}
      </form>
    </Modal>
  );
}

function ImageButton({ category }) {
  const upload = useAction((file) => { const form = new FormData(); form.append('file', file); return request(`/admin/categories/${category.id}/image`, { method: 'POST', body: form }); }, {
    success: 'Image saved.', invalidate: [['taxonomy', 'category']],
  });
  const remove = useAction(() => request(`/admin/categories/${category.id}/image`, { method: 'DELETE' }), { success: 'Image removed.', invalidate: [['taxonomy', 'category']] });
  return (
    <div className="flex items-center gap-2">
      {category.imageUrl ? <img src={category.imageUrl.replace(/\.webp$/, '-sm.webp')} alt="" className="size-10 rounded object-cover" /> : <span className="grid size-10 place-items-center rounded bg-brown-50 text-caption text-brown-muted">None</span>}
      <label className="cursor-pointer text-small text-pink underline underline-offset-4">
        <ImagePlus className="mr-1 inline size-4" aria-hidden="true" />{upload.isPending ? 'Uploading…' : category.imageUrl ? 'Replace' : 'Upload'}
        <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label={`Image for ${category.name}`} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload.mutate(f); e.target.value = ''; }} />
      </label>
      {category.imageUrl && <Button variant="link" size="sm" onClick={() => remove.mutate()}>Remove</Button>}
    </div>
  );
}

function Rows({ kind, items, depth = 0, onEdit, onDelete, onToggle, onAddChild, regions }) {
  return items.flatMap((item) => [
    <tr key={item.id}>
      <th scope="row" className={depth ? 'pl-8 font-normal' : 'font-medium text-brown'}>{depth ? '↳ ' : ''}{item.name}<span className="block text-caption font-normal text-brown-muted">/{item.slug}</span></th>
      {kind === 'category' && <td><ImageButton category={item} /></td>}
      {kind === 'craft' && <td>{regions.find((r) => r.id === item.primaryRegionId)?.name ?? '—'}</td>}
      {kind === 'region' && <td>{REGION_TYPES.find(([v]) => v === item.regionType)?.[1]}</td>}
      <td>{count(item.productCount)} <span className="text-caption text-brown-muted">({count(item.onSaleCount)} on sale)</span></td>
      <td>{item.isActive ? <Badge tone="green">Visible</Badge> : <Badge>Hidden</Badge>}</td>
      <td>
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="neutral" onClick={() => onEdit(item)}>Edit</Button>
          <Button size="sm" variant="neutral" onClick={() => onToggle(item)}>{item.isActive ? 'Hide' : 'Show'}</Button>
          {kind === 'category' && depth === 0 && <Button size="sm" variant="ghost" leftIcon={Plus} onClick={() => onAddChild(item)}>Subcategory</Button>}
          <Button size="sm" variant="ghost" onClick={() => onDelete(item)}>Delete</Button>
        </div>
      </td>
    </tr>,
    ...(item.subcategories?.length ? Rows({ kind, items: item.subcategories, depth: 1, onEdit, onDelete, onToggle, onAddChild, regions }) : []),
  ]);
}

export default function CategoriesPage() {
  const [{ tab }, set] = useUrlFilters({ tab: 'category' });
  const kind = KINDS[tab] ? tab : 'category';
  const [path, title] = KINDS[kind];
  const query = useAdminGet(['taxonomy', kind], `/admin/${path}`);
  const regions = useAdminGet(['taxonomy', 'region'], '/admin/regions');
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const toggle = useAction((item) => request(`/admin/${path}/${item.id}`, { method: 'PATCH', body: { isActive: !item.isActive } }), {
    success: (_r, item) => (item.isActive ? `${item.name} hidden.` : `${item.name} visible.`), invalidate: [['taxonomy', kind]],
  });
  const remove = useAction((item) => request(`/admin/${path}/${item.id}`, { method: 'DELETE' }), { success: 'Deleted.', invalidate: [['taxonomy', kind]], onSuccess: () => setDeleting(null) });

  return (
    <>
      <PageHeader title="Categories" description="Categories and subcategories customers browse by, and the crafts and regions products are classified with."
        actions={<Button leftIcon={Plus} onClick={() => setEditing({})}>Add {kind === 'category' ? 'category' : kind}</Button>} />
      <Tabs label="Classification" value={kind} onChange={(v) => set('tab', v)} tabs={Object.entries(KINDS).map(([k, [, l]]) => [k, l])} />
      {query.isPending && <TableSkeleton />}
      {query.isError && <ErrorState title={`We could not load ${title.toLowerCase()}`} description={errorText(query.error)} onRetry={() => query.refetch()} />}
      {query.data && (query.data.length === 0 ? <EmptyState title={`No ${title.toLowerCase()} yet`} action={<Button onClick={() => setEditing({})}>Add the first one</Button>} /> : (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <caption className="sr-only">{title}</caption>
            <thead><tr><th scope="col">Name</th>{kind === 'category' && <th scope="col">Image</th>}{kind === 'craft' && <th scope="col">Home region</th>}{kind === 'region' && <th scope="col">Type</th>}<th scope="col">Products</th><th scope="col">Visibility</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {Rows({ kind, items: query.data, onEdit: setEditing, onDelete: setDeleting, onToggle: (i) => toggle.mutate(i), onAddChild: (parent) => setEditing({ parentId: parent.id }), regions: regions.data ?? [] })}
            </tbody>
          </table>
        </div>
      ))}
      {editing && <Editor key={editing.id ?? 'new'} kind={kind} record={editing} parents={kind === 'category' ? query.data ?? [] : []} regions={regions.data ?? []} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={Boolean(deleting)} title={`Delete ${deleting?.name}?`}
        message="Only something no product, seller or subcategory uses can be deleted. Otherwise hide it instead." confirmLabel="Delete" tone="danger"
        loading={remove.isPending} onConfirm={() => remove.mutate(deleting)} onCancel={() => setDeleting(null)} />
    </>
  );
}
