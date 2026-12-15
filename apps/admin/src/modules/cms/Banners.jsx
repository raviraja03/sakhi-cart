import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ImagePlus, Plus } from 'lucide-react';
import { Badge, Button, Checkbox, Field, Input, Select } from '../../components/ui/controls.jsx';
import { ConfirmDialog, EmptyState, ErrorState, Modal, TableSkeleton } from '../../components/ui/feedback.jsx';
import { useAction, useAdminGet } from '../../hooks/useList.js';
import { errorText, fieldErrors, request } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';

const PLACEMENTS = [['HOME_HERO', 'Homepage hero'], ['HOME_STRIP', 'Homepage strip'], ['CATEGORY', 'Category pages'], ['ANNOUNCEMENT', 'Announcement bar']];
const schema = z.object({
  placement: z.string(), title: z.string().trim().min(2, 'At least 2 characters.').max(120), subtitle: z.string().trim().max(240), altText: z.string().trim().max(200),
  linkUrl: z.string().trim().refine((v) => !v || v.startsWith('/') || v.startsWith('https://'), 'A path such as /shop, or an https:// link.'),
  sortOrder: z.coerce.number().int().min(0), startsAt: z.string(), endsAt: z.string(), isActive: z.boolean(),
}).refine((v) => !v.startsAt || !v.endsAt || v.endsAt > v.startsAt, { message: 'The end must be after the start.', path: ['endsAt'] });
const local = (iso) => (iso ? new Date(new Date(iso).getTime() + 5.5 * 3_600_000).toISOString().slice(0, 16) : '');
const toIso = (v) => (v ? new Date(`${v}:00+05:30`).toISOString() : null);

function Editor({ banner, onClose }) {
  const { register, handleSubmit, formState: { errors } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { placement: banner?.placement ?? 'HOME_HERO', title: banner?.title ?? '', subtitle: banner?.subtitle ?? '', altText: banner?.altText ?? '', linkUrl: banner?.linkUrl ?? '', sortOrder: banner?.sortOrder ?? 0, startsAt: local(banner?.startsAt), endsAt: local(banner?.endsAt), isActive: banner?.isActive ?? true },
  });
  const save = useAction((body) => request(banner ? `/admin/cms/banners/${banner.id}` : '/admin/cms/banners', { method: banner ? 'PATCH' : 'POST', body }), { success: 'Banner saved.', invalidate: ['banners'], onSuccess: onClose });
  const server = fieldErrors(save.error);
  const submit = handleSubmit((v) => save.mutate({ placement: v.placement, title: v.title, subtitle: v.subtitle || null, altText: v.altText || null, linkUrl: v.linkUrl || null, sortOrder: v.sortOrder, startsAt: toIso(v.startsAt), endsAt: toIso(v.endsAt), isActive: v.isActive }));
  return (
    <Modal open onClose={onClose} title={banner ? 'Edit banner' : 'New banner'} footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={submit} loading={save.isPending}>Save</Button></div>}>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit} noValidate>
        <Field label="Where">{(f) => <Select {...register('placement')} {...f}>{PLACEMENTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>
        <Field label="Order" hint="Lower first">{(f) => <Input type="number" min="0" {...register('sortOrder')} {...f} />}</Field>
        <Field className="sm:col-span-2" label="Heading" required error={errors.title?.message ?? server.title}>{(f) => <Input {...register('title')} {...f} />}</Field>
        <Field className="sm:col-span-2" label="Subheading">{(f) => <Input {...register('subtitle')} {...f} />}</Field>
        <Field className="sm:col-span-2" label="Link" error={errors.linkUrl?.message ?? server.linkUrl}>{(f) => <Input placeholder="/collections/festive" {...register('linkUrl')} {...f} />}</Field>
        <Field className="sm:col-span-2" label="Image description (alt text)" hint="Describe the picture for people using screen readers.">{(f) => <Input {...register('altText')} {...f} />}</Field>
        <Field label="Show from" hint="India time; empty: now">{(f) => <Input type="datetime-local" {...register('startsAt')} {...f} />}</Field>
        <Field label="Show until" error={errors.endsAt?.message} hint="Empty: no end">{(f) => <Input type="datetime-local" {...register('endsAt')} {...f} />}</Field>
        <Checkbox label="Active" {...register('isActive')} />
        {save.error && !Object.keys(server).length && <p role="alert" className="text-small text-pink-600 sm:col-span-2">{errorText(save.error)}</p>}
      </form>
    </Modal>
  );
}

function ImageUpload({ banner }) {
  const upload = useAction((file) => { const form = new FormData(); form.append('file', file); return request(`/admin/banners/${banner.id}/image`, { method: 'POST', body: form }); }, { success: 'Image saved.', invalidate: ['banners'] });
  return (
    <label className="cursor-pointer text-small text-pink underline underline-offset-4">
      <ImagePlus className="mr-1 inline size-4" aria-hidden="true" />{upload.isPending ? 'Uploading…' : banner.imageUrl ? 'Replace image' : 'Add image'}
      <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label={`Image for ${banner.title}`} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload.mutate(f); e.target.value = ''; }} />
    </label>
  );
}

export default function Banners() {
  const query = useAdminGet('banners', '/admin/cms/banners');
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const remove = useAction((b) => request(`/admin/cms/banners/${b.id}`, { method: 'DELETE' }), { success: 'Banner deleted.', invalidate: ['banners'], onSuccess: () => setDeleting(null) });
  if (query.isPending) return <TableSkeleton />;
  if (query.isError) return <ErrorState description={errorText(query.error)} onRetry={() => query.refetch()} />;
  return (
    <>
      <div className="mb-3 flex justify-end"><Button leftIcon={Plus} onClick={() => setEditing({})}>New banner</Button></div>
      {query.data.length === 0 ? <EmptyState title="No banners yet" description="Homepage banners appear in the hero area in their order." /> : (
        <ul className="grid gap-3 md:grid-cols-2">
          {query.data.map((b) => (
            <li key={b.id} className="card overflow-hidden">
              {b.imageSmallUrl ? <img src={b.imageSmallUrl} alt="" className="aspect-[16/6] w-full object-cover" /> : <div className="grid aspect-[16/6] place-items-center bg-brown-50 text-small text-brown-muted">No image</div>}
              <div className="space-y-1 p-3 text-small">
                <p className="flex flex-wrap items-center gap-2 font-medium text-brown">{b.title}{b.live ? <Badge tone="green">Live</Badge> : <Badge>{b.isActive ? 'Scheduled' : 'Off'}</Badge>}</p>
                <p className="text-brown-muted">{PLACEMENTS.find(([v]) => v === b.placement)?.[1]} · order {b.sortOrder}{b.linkUrl && ` · ${b.linkUrl}`}</p>
                {(b.startsAt || b.endsAt) && <p className="text-caption text-brown-muted">{b.startsAt ? formatDateTime(b.startsAt) : 'Now'} – {b.endsAt ? formatDateTime(b.endsAt) : 'no end'}</p>}
                <div className="flex flex-wrap items-center gap-2 pt-1"><Button size="sm" variant="neutral" onClick={() => setEditing(b)}>Edit</Button><ImageUpload banner={b} /><Button size="sm" variant="ghost" onClick={() => setDeleting(b)}>Delete</Button></div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && <Editor banner={editing.id ? editing : null} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={Boolean(deleting)} title={`Delete “${deleting?.title}”?`} confirmLabel="Delete" tone="danger" loading={remove.isPending} onConfirm={() => remove.mutate(deleting)} onCancel={() => setDeleting(null)} />
    </>
  );
}
