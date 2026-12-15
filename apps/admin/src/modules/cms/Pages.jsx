import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ImagePlus, Plus } from 'lucide-react';
import { Button, Field, Input, Select, Textarea } from '../../components/ui/controls.jsx';
import { DataTable, FilterBar, FilterSelect, SearchInput } from '../../components/ui/data.jsx';
import { ConfirmDialog, Modal } from '../../components/ui/feedback.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { useAction, useAdminList } from '../../hooks/useList.js';
import { errorText, fieldErrors, request } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { PAGE_TYPES } from './labels.js';

const schema = z.object({
  title: z.string().trim().min(2, 'At least 2 characters.').max(160),
  slug: z.string().trim().regex(/^([a-z0-9]+(-[a-z0-9]+)*)?$/, 'Lowercase letters, digits and hyphens.'),
  summary: z.string().trim().max(400), body: z.string().max(50000), seoTitle: z.string().trim().max(70, 'At most 70 characters.'), seoDescription: z.string().trim().max(160, 'At most 160 characters.'), sellerId: z.string(),
});

function Editor({ type, record, onClose }) {
  const sellers = useAdminList('sellers-approved', '/admin/sellers', { applicationStatus: 'APPROVED', pageSize: 100 }, { enabled: type === 'STORY' });
  const { register, handleSubmit, formState: { errors } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { title: record?.title ?? '', slug: record?.slug ?? '', summary: record?.summary ?? '', body: record?.body ?? '', seoTitle: record?.seoTitle ?? '', seoDescription: record?.seoDescription ?? '', sellerId: record?.sellerId ?? '' },
  });
  const save = useAction((body) => request(record ? `/admin/cms/pages/${record.id}` : '/admin/cms/pages', { method: record ? 'PATCH' : 'POST', body }), { success: 'Saved as draft changes.', invalidate: ['cms-pages'], onSuccess: onClose });
  const server = fieldErrors(save.error);
  const submit = handleSubmit((v) => save.mutate({
    ...(!record && { pageType: type }), title: v.title, ...(v.slug && { slug: v.slug }), summary: v.summary || null, body: v.body, seoTitle: v.seoTitle || null, seoDescription: v.seoDescription || null,
    ...(type === 'STORY' && { sellerId: v.sellerId || null }),
  }));
  return (
    <Modal open onClose={onClose} size="lg" title={record ? `Edit “${record.title}”` : `New ${PAGE_TYPES[type][0].toLowerCase()}`}
      footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={submit} loading={save.isPending}>Save</Button></div>}>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit} noValidate>
        <Field className="sm:col-span-2" label="Title" required error={errors.title?.message ?? server.title}>{(f) => <Input {...register('title')} {...f} />}</Field>
        <Field label="Web address (slug)" error={errors.slug?.message ?? server.slug} hint={record ? 'Changing it breaks old links.' : 'Empty: made from the title.'}>{(f) => <Input {...register('slug')} {...f} />}</Field>
        {type === 'STORY' && <Field label="Seller featured">{(f) => <Select {...register('sellerId')} {...f}><option value="">None</option>{(sellers.data?.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.displayName}</option>)}</Select>}</Field>}
        <Field className="sm:col-span-2" label="Summary" hint="One or two sentences for cards and previews.">{(f) => <Textarea rows={2} {...register('summary')} {...f} />}</Field>
        <Field className="sm:col-span-2" label="Text" error={server.body} hint="Plain text. Leave a blank line between paragraphs. Formatting and HTML are not used.">{(f) => <Textarea rows={12} {...register('body')} {...f} />}</Field>
        <Field label="Search title" error={errors.seoTitle?.message}>{(f) => <Input {...register('seoTitle')} {...f} />}</Field>
        <Field label="Search description" error={errors.seoDescription?.message}>{(f) => <Input {...register('seoDescription')} {...f} />}</Field>
        {save.error && !Object.keys(server).length && <p role="alert" className="text-small text-pink-600 sm:col-span-2">{errorText(save.error)}</p>}
      </form>
    </Modal>
  );
}

export default function Pages({ type, f, set }) {
  const query = useAdminList('cms-pages', '/admin/cms/pages', { type, q: f.q, status: f.status, page: f.page, pageSize: 25 });
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const status = useAction(({ page, to }) => request(`/admin/cms/pages/${page.id}/status`, { method: 'POST', body: { status: to } }), {
    success: (_r, { to }) => ({ PUBLISHED: 'Published.', DRAFT: 'Moved back to draft.', ARCHIVED: 'Archived (no longer public).' }[to]), invalidate: ['cms-pages'],
  });
  const remove = useAction((p) => request(`/admin/cms/pages/${p.id}`, { method: 'DELETE' }), { success: 'Deleted.', invalidate: ['cms-pages'], onSuccess: () => setDeleting(null) });
  const upload = useAction(({ page, file }) => { const form = new FormData(); form.append('file', file); return request(`/admin/cms/pages/${page.id}/image`, { method: 'POST', body: form }); }, { success: 'Image saved.', invalidate: ['cms-pages'] });
  return (
    <>
      <p className="mb-3 text-small text-brown-muted">{PAGE_TYPES[type][1]}</p>
      <FilterBar>
        <SearchInput label="Search by title or address" value={f.q} onChange={(v) => set('q', v)} />
        <FilterSelect label="Status" value={f.status} onChange={(v) => set('status', v)} options={[['', 'All'], ['DRAFT', 'Draft'], ['PUBLISHED', 'Published'], ['ARCHIVED', 'Archived']]} />
        <Button leftIcon={Plus} onClick={() => setEditing({})}>New {PAGE_TYPES[type][0].toLowerCase()}</Button>
      </FilterBar>
      <DataTable caption={PAGE_TYPES[type][0]} query={query} onPage={(p) => set('page', p)} emptyTitle={`No ${PAGE_TYPES[type][0].toLowerCase()}s yet`}
        columns={[
          { key: 't', header: 'Title', render: (p) => <div className="flex items-center gap-3">{p.imageSmallUrl ? <img src={p.imageSmallUrl} alt="" className="size-10 rounded object-cover" /> : <span className="size-10 rounded bg-brown-50" aria-hidden="true" />}<span><span className="font-medium text-brown">{p.title}</span><span className="block text-caption text-brown-muted">/{p.slug}{p.sellerName && ` · ${p.sellerName}`}</span></span></div> },
          { key: 's', header: 'Status', render: (p) => <StatusBadge status={p.status} /> },
          { key: 'u', header: 'Updated', render: (p) => formatDateTime(p.updatedAt) },
          { key: 'a', header: <span className="sr-only">Actions</span>, render: (p) => (
            <div className="flex flex-wrap items-center gap-1.5">
              <Button size="sm" variant="neutral" onClick={() => setEditing(p)}>Edit</Button>
              {p.status !== 'PUBLISHED' && <Button size="sm" variant="green" onClick={() => status.mutate({ page: p, to: 'PUBLISHED' })}>Publish</Button>}
              {p.status === 'PUBLISHED' && <Button size="sm" variant="neutral" onClick={() => status.mutate({ page: p, to: 'ARCHIVED' })}>Unpublish</Button>}
              <label className="cursor-pointer text-small text-pink underline underline-offset-4"><ImagePlus className="mr-0.5 inline size-4" aria-hidden="true" />Image
                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label={`Image for ${p.title}`} onChange={(e) => { const file = e.target.files?.[0]; if (file) upload.mutate({ page: p, file }); e.target.value = ''; }} />
              </label>
              {p.status !== 'PUBLISHED' && <Button size="sm" variant="ghost" onClick={() => setDeleting(p)}>Delete</Button>}
            </div>
          ) },
        ]} />
      {editing && <Editor type={type} record={editing.id ? editing : null} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={Boolean(deleting)} title={`Delete “${deleting?.title}”?`} message="This cannot be undone." confirmLabel="Delete" tone="danger" loading={remove.isPending} onConfirm={() => remove.mutate(deleting)} onCancel={() => setDeleting(null)} />
    </>
  );
}
