import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ImagePlus, Monitor, Plus, Smartphone, Trash2 } from 'lucide-react';
import { Badge, Button, Checkbox, Field, Input, Select, Textarea } from '../../components/ui/controls.jsx';
import { ConfirmDialog, EmptyState, ErrorState, Modal, TableSkeleton } from '../../components/ui/feedback.jsx';
import { useAction, useAdminGet } from '../../hooks/useList.js';
import { errorText, fieldErrors, request } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';

const PLACEMENTS = [['HOME_HERO', 'Homepage hero'], ['HOME_STRIP', 'Homepage strip'], ['CATEGORY', 'Category pages'], ['ANNOUNCEMENT', 'Announcement bar']];

// Text in English and Hindi. A heading is needed in at least one language; an empty field shows the other language's text.
const optionalText = (max) => z.string().trim().max(max, `At most ${max} characters.`);
const headingText = optionalText(120).refine((v) => !v || v.length >= 2, 'At least 2 characters.');
const schema = z.object({
  placement: z.string(),
  title: headingText, titleHi: headingText,
  subtitle: optionalText(240), subtitleHi: optionalText(240),
  ctaLabel: optionalText(40), ctaLabelHi: optionalText(40),
  altText: optionalText(200), altTextHi: optionalText(200),
  linkUrl: z.string().trim().refine((v) => !v || v.startsWith('/') || v.startsWith('https://'), 'A path such as /shop, or an https:// link.'),
  sortOrder: z.coerce.number().int().min(0), startsAt: z.string(), endsAt: z.string(), isActive: z.boolean(),
})
  .refine((v) => v.title || v.titleHi, { message: 'Give a heading in English or Hindi.', path: ['title'] })
  .refine((v) => !v.startsAt || !v.endsAt || v.endsAt > v.startsAt, { message: 'The end must be after the start.', path: ['endsAt'] });
const local = (iso) => (iso ? new Date(new Date(iso).getTime() + 5.5 * 3_600_000).toISOString().slice(0, 16) : '');
const toIso = (v) => (v ? new Date(`${v}:00+05:30`).toISOString() : null);
const orNull = (v) => v || null;

/** The heading shown in lists: English, else Hindi. */
const headingOf = (b) => b.title || b.titleHi || 'Untitled';

/** One language's fields. `suffix` is '' for English and 'Hi' for Hindi. */
function LanguageFields({ legend, lang, suffix, register, errors, server }) {
  const name = (base) => `${base}${suffix}`;
  const err = (base) => errors[name(base)]?.message ?? server[name(base)];
  return (
    <fieldset className="space-y-3 rounded-md border border-line p-3">
      <legend className="px-1 text-small font-semibold text-brown">{legend}</legend>
      <Field label="Heading" error={err('title')}>{(f) => <Input lang={lang} {...register(name('title'))} {...f} />}</Field>
      <Field label="Description" error={err('subtitle')}>{(f) => <Textarea lang={lang} rows={2} {...register(name('subtitle'))} {...f} />}</Field>
      <Field label="Button label" hint="Empty: “Shop now” in the visitor’s language" error={err('ctaLabel')}>{(f) => <Input lang={lang} {...register(name('ctaLabel'))} {...f} />}</Field>
      <Field label="Image description (alt text)" hint="Describe the picture for people using screen readers." error={err('altText')}>{(f) => <Input lang={lang} {...register(name('altText'))} {...f} />}</Field>
    </fieldset>
  );
}

function Editor({ banner, onClose }) {
  const { register, handleSubmit, formState: { errors } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      placement: banner?.placement ?? 'HOME_HERO',
      title: banner?.title ?? '', titleHi: banner?.titleHi ?? '', subtitle: banner?.subtitle ?? '', subtitleHi: banner?.subtitleHi ?? '',
      ctaLabel: banner?.ctaLabel ?? '', ctaLabelHi: banner?.ctaLabelHi ?? '', altText: banner?.altText ?? '', altTextHi: banner?.altTextHi ?? '',
      linkUrl: banner?.linkUrl ?? '', sortOrder: banner?.sortOrder ?? 0, startsAt: local(banner?.startsAt), endsAt: local(banner?.endsAt), isActive: banner?.isActive ?? true,
    },
  });
  const save = useAction((body) => request(banner ? `/admin/cms/banners/${banner.id}` : '/admin/cms/banners', { method: banner ? 'PATCH' : 'POST', body }), { success: 'Banner saved.', invalidate: ['banners'], onSuccess: onClose });
  const server = fieldErrors(save.error);
  const submit = handleSubmit((v) => save.mutate({
    placement: v.placement,
    title: orNull(v.title), titleHi: orNull(v.titleHi), subtitle: orNull(v.subtitle), subtitleHi: orNull(v.subtitleHi),
    ctaLabel: orNull(v.ctaLabel), ctaLabelHi: orNull(v.ctaLabelHi), altText: orNull(v.altText), altTextHi: orNull(v.altTextHi),
    linkUrl: orNull(v.linkUrl), sortOrder: v.sortOrder, startsAt: toIso(v.startsAt), endsAt: toIso(v.endsAt), isActive: v.isActive,
  }));
  return (
    <Modal open onClose={onClose} title={banner ? 'Edit banner' : 'New banner'} footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={submit} loading={save.isPending}>Save</Button></div>}>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit} noValidate>
        <Field label="Where">{(f) => <Select {...register('placement')} {...f}>{PLACEMENTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>
        <Field label="Order" hint="Lower first">{(f) => <Input type="number" min="0" {...register('sortOrder')} {...f} />}</Field>
        <p className="text-caption text-brown-muted sm:col-span-2">
          Shoppers see the language they chose on the site (Hindi by default). A heading is needed in at least one language; any empty field shows the other language’s text.
        </p>
        <LanguageFields legend="English" lang="en" suffix="" register={register} errors={errors} server={server} />
        <LanguageFields legend="हिंदी (Hindi)" lang="hi" suffix="Hi" register={register} errors={errors} server={server} />
        <Field className="sm:col-span-2" label="Button link" hint="The button shows only when there is a link." error={errors.linkUrl?.message ?? server.linkUrl}>{(f) => <Input placeholder="/collections/festive" {...register('linkUrl')} {...f} />}</Field>
        <Field label="Show from" hint="India time; empty: now">{(f) => <Input type="datetime-local" {...register('startsAt')} {...f} />}</Field>
        <Field label="Show until" error={errors.endsAt?.message ?? server.endsAt} hint="Empty: no end">{(f) => <Input type="datetime-local" {...register('endsAt')} {...f} />}</Field>
        <Checkbox label="Active" {...register('isActive')} />
        {save.error && !Object.keys(server).length && <p role="alert" className="text-small text-pink-600 sm:col-span-2">{errorText(save.error)}</p>}
      </form>
    </Modal>
  );
}

// The API re-checks everything; these checks only save a pointless upload. 8 MB is the API's default limit.
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_IMAGE_BYTES = 8_000_000;
function imageProblem(file) {
  if (!IMAGE_TYPES.includes(file.type)) return 'Choose a JPG, PNG or WebP image.';
  if (file.size > MAX_IMAGE_BYTES) return 'This image is larger than 8 MB. Export it smaller and try again.';
  return null;
}

const SLOTS = {
  desktop: { label: 'Desktop image', icon: Monitor, field: 'imageSmallUrl', aspect: 'aspect-[8/3]', hint: 'Wide, about 1600 × 600 (8:3). Also used on tablets (cropped to 2:1), and on phones when there is no phone image. Keep the subject in the centre.' },
  mobile: { label: 'Phone image', icon: Smartphone, field: 'mobileImageSmallUrl', aspect: 'aspect-[3/2]', hint: 'Optional, about 1200 × 800 (3:2). Shown on phones instead of the desktop image.' },
};

/** Preview, upload/replace and remove for one of a banner's two images. */
function ImageSlot({ banner, variant }) {
  const slot = SLOTS[variant];
  const [problem, setProblem] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const url = banner[slot.field];
  const name = `${slot.label} for ${headingOf(banner)}`;
  const upload = useAction((file) => { const form = new FormData(); form.append('file', file); return request(`/admin/banners/${banner.id}/image?variant=${variant}`, { method: 'POST', body: form }); }, { success: `${slot.label} saved.`, invalidate: ['banners'] });
  const remove = useAction(() => request(`/admin/banners/${banner.id}/image?variant=${variant}`, { method: 'DELETE' }), { success: `${slot.label} removed.`, invalidate: ['banners'], onSuccess: () => setConfirming(false) });
  const choose = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const p = imageProblem(file);
    setProblem(p);
    if (!p) upload.mutate(file);
  };
  const Icon = slot.icon;
  return (
    <div className="min-w-0 space-y-1.5">
      <p className="flex items-center gap-1.5 text-caption font-semibold uppercase tracking-wide text-brown"><Icon className="size-3.5" aria-hidden="true" />{slot.label}</p>
      {url
        ? <img src={url} alt={`${slot.label} preview`} className={`${slot.aspect} w-full rounded-md object-cover`} />
        : <div className={`${slot.aspect} grid w-full place-items-center rounded-md bg-brown-50 px-2 text-center text-caption text-brown-muted`}>{variant === 'mobile' ? 'None: phones crop the desktop image' : 'No image: text only'}</div>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <label className="cursor-pointer text-small text-pink underline underline-offset-4">
          <ImagePlus className="mr-1 inline size-4" aria-hidden="true" />{upload.isPending ? 'Uploading…' : url ? 'Replace' : 'Upload'}
          <input type="file" accept={IMAGE_TYPES.join(',')} className="sr-only" aria-label={name} onChange={choose} />
        </label>
        {url && <button type="button" className="inline-flex items-center gap-1 text-small text-brown-muted hover:text-pink-600" onClick={() => setConfirming(true)} aria-label={`Remove ${name.charAt(0).toLowerCase()}${name.slice(1)}`}><Trash2 className="size-3.5" aria-hidden="true" />Remove</button>}
      </div>
      {problem ? <p role="alert" className="text-caption font-medium text-pink-600">{problem}</p> : <p className="text-caption text-brown-muted">{slot.hint}</p>}
      <ConfirmDialog open={confirming} title={`Remove the ${slot.label.toLowerCase()}?`} message={variant === 'mobile' ? 'Phones will show the desktop image instead.' : 'The banner will show its text without a picture until you upload a new one.'} confirmLabel="Remove" tone="danger" loading={remove.isPending} onConfirm={() => remove.mutate()} onCancel={() => setConfirming(false)} />
    </div>
  );
}

/** Live, off, waiting for its start (scheduled) or past its end (ended). */
function StateBadge({ banner }) {
  if (banner.live) return <Badge tone="green">Live</Badge>;
  if (!banner.isActive) return <Badge>Off</Badge>;
  return <Badge>{banner.endsAt && new Date(banner.endsAt) <= new Date() ? 'Ended' : 'Scheduled'}</Badge>;
}

/** Which languages a banner has a heading in. */
function LanguageBadges({ banner }) {
  return (
    <span className="flex gap-1">
      <Badge tone={banner.title ? 'green' : 'orange'}>{banner.title ? 'English' : 'No English'}</Badge>
      <Badge tone={banner.titleHi ? 'green' : 'orange'}>{banner.titleHi ? 'हिंदी' : 'No Hindi'}</Badge>
    </span>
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
      {query.data.length === 0 ? <EmptyState title="No banners yet" description="Live homepage hero banners appear as slides, in their order. With none, the homepage shows its standard hero." /> : (
        <ul className="grid gap-3 md:grid-cols-2">
          {query.data.map((b) => (
            <li key={b.id} className="card overflow-hidden">
              <div className="space-y-2 p-3 text-small">
                <p className="flex flex-wrap items-center gap-2 font-medium text-brown">
                  <span>{headingOf(b)}</span>
                  {b.title && b.titleHi && <span lang="hi" className="font-normal text-brown-muted">{b.titleHi}</span>}
                  <StateBadge banner={b} />
                </p>
                <p className="flex flex-wrap items-center gap-2 text-brown-muted">{PLACEMENTS.find(([v]) => v === b.placement)?.[1]} · order {b.sortOrder}{b.linkUrl && ` · ${b.linkUrl}`}<LanguageBadges banner={b} /></p>
                {(b.startsAt || b.endsAt) && <p className="text-caption text-brown-muted">{b.startsAt ? formatDateTime(b.startsAt) : 'Now'} – {b.endsAt ? formatDateTime(b.endsAt) : 'no end'}</p>}
                <div className="grid gap-3 pt-1 sm:grid-cols-[3fr_2fr]">
                  <ImageSlot banner={b} variant="desktop" />
                  <ImageSlot banner={b} variant="mobile" />
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1"><Button size="sm" variant="neutral" onClick={() => setEditing(b)}>Edit</Button><Button size="sm" variant="ghost" onClick={() => setDeleting(b)}>Delete</Button></div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && <Editor banner={editing.id ? editing : null} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={Boolean(deleting)} title={`Delete “${deleting ? headingOf(deleting) : ''}”?`} confirmLabel="Delete" tone="danger" loading={remove.isPending} onConfirm={() => remove.mutate(deleting)} onCancel={() => setDeleting(null)} />
    </>
  );
}
