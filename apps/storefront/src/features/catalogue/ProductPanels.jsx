import { useState } from 'react';
import { ArrowDown, ArrowUp, Download, Trash2, Upload } from 'lucide-react';
import Badge from '../../components/ui/Badge.jsx';
import Button from '../../components/ui/Button.jsx';
import ConfirmDialog from '../../components/ui/ConfirmDialog.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import { useToast } from '../../components/ui/toast/useToast.js';
import { formatDateTime } from '../../lib/format.js';
import { errorText } from '../auth/helpers.js';
import { productActions, saveDownload, useProductMutation } from './catalogueApi.js';
import { CLAIM_HELP, CLAIM_STATUS, PRODUCT_STATUS, paiseToRupees, rupeesToPaise } from './labels.js';
import { GiClaimLink } from './GiVerification.jsx';

export const Panel = ({ title, id, children, action }) => (
  <section aria-labelledby={id} className="rounded-lg border border-line bg-white p-5 shadow-card md:p-6">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h2 id={id} className="font-display text-h4 text-brown">{title}</h2>
      {action}
    </div>
    {children}
  </section>
);


function useAction(id, fn, success) {
  const toast = useToast();
  return useProductMutation(id, async (arg) => {
    const result = await fn(arg);
    if (result?.sentToReview) toast.info('The change was saved and the product is back in review. It is off sale until approved.');
    else if (success) toast.success(typeof success === 'function' ? success(result) : success);
    return result;
  });
}

// ---- Status and actions -------------------------------------------------------------------------------------------------

export function StatusPanel({ product, onDeleted }) {
  const toast = useToast();
  const api = productActions(product.id);
  const transition = useAction(product.id, (action) => api.transition(action));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const info = PRODUCT_STATUS[product.status] ?? { label: product.status };
  const missing = product.checklist.filter((c) => !c.done);
  const can = (action) => ({
    submit: ['DRAFT', 'REJECTED'], withdraw: ['PENDING_REVIEW'], publish: ['APPROVED', 'INACTIVE'], unpublish: ['ACTIVE', 'OUT_OF_STOCK'],
  }[action].includes(product.status));
  const run = (action, message) => transition.mutate(action, { onSuccess: () => toast.success(message), onError: (e) => toast.error(errorText(e)) });

  return (
    <Panel title="Status" id="status-title">
      <p className="flex flex-wrap items-center gap-2"><Badge tone={info.tone}>{info.label}</Badge><span className="text-small text-brown-muted">{info.text}</span></p>
      {product.status === 'REJECTED' && product.moderationNote && (
        <p className="mt-3 rounded-md bg-pink-50 p-3 text-small text-pink-600" role="note"><strong>Reviewer’s reason:</strong> {product.moderationNote}</p>
      )}
      {['DRAFT', 'REJECTED'].includes(product.status) && (
        <div className="mt-4">
          <h3 className="text-small font-medium text-brown">Before you submit</h3>
          <ul className="mt-2 space-y-1 text-small">
            {product.checklist.map((c) => <li key={c.key} className={c.done ? 'text-leaf' : 'text-brown-muted'}>{c.done ? '✓' : '○'} {c.label}</li>)}
          </ul>
        </div>
      )}
      <div className="mt-5 flex flex-wrap gap-2">
        {can('submit') && <Button onClick={() => run('submit', 'Sent for review.')} loading={transition.isPending} disabled={missing.length > 0}>Submit for review</Button>}
        {can('withdraw') && <Button variant="neutral" onClick={() => run('withdraw', 'Withdrawn from review. You can edit it now.')} loading={transition.isPending}>Withdraw from review</Button>}
        {can('publish') && <Button variant="green" onClick={() => run('publish', 'The product is on sale.')} loading={transition.isPending}>Put on sale</Button>}
        {can('unpublish') && <Button variant="neutral" onClick={() => run('unpublish', 'Taken off sale.')} loading={transition.isPending}>Take off sale</Button>}
        {product.status !== 'ARCHIVED' && <Button variant="ghost" leftIcon={Trash2} onClick={() => setConfirmDelete(true)}>Delete</Button>}
      </div>
      <ConfirmDialog
        open={confirmDelete}
        title="Delete this product?"
        message="A product that was never ordered and never had stock is deleted with its photos. Otherwise it is archived: hidden everywhere and kept for your records."
        confirmLabel={deleting ? 'Deleting…' : 'Delete'}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          setDeleting(true);
          try {
            const result = await api.remove();
            toast.success(result.deleted ? 'Product deleted.' : result.reason);
            onDeleted(result);
          } catch (e) {
            toast.error(errorText(e));
          } finally {
            setDeleting(false);
            setConfirmDelete(false);
          }
        }}
      />
    </Panel>
  );
}

// ---- Variants and prices --------------------------------------------------------------------------------------------

function VariantRow({ product, variant, editable }) {
  const toast = useToast();
  const api = productActions(product.id);
  const [price, setPrice] = useState(paiseToRupees(variant.priceMinor));
  const [compare, setCompare] = useState(paiseToRupees(variant.compareAtPriceMinor));
  const save = useAction(product.id, (body) => api.updateVariant(variant.id, body), 'Saved.');
  const remove = useAction(product.id, () => api.removeVariant(variant.id), (r) => (r.variantResult === 'deleted' ? 'Variant removed.' : 'Variant switched off (it has history).'));
  const dirty = rupeesToPaise(price) !== variant.priceMinor || rupeesToPaise(compare) !== variant.compareAtPriceMinor;
  const label = Object.entries(variant.options ?? {}).map(([k, v]) => `${k}: ${v}`).join(', ') || variant.title || 'Standard';
  return (
    <tr className={variant.isActive ? undefined : 'opacity-60'}>
      <th scope="row" className="p-2 text-left font-medium">{label}<span className="block text-caption font-normal text-brown-muted">{variant.sku}</span></th>
      <td className="p-2"><Input aria-label={`Selling price for ${label} (₹)`} inputMode="decimal" className="w-28" value={price} onChange={(e) => setPrice(e.target.value)} disabled={!editable} /></td>
      <td className="p-2"><Input aria-label={`Original price for ${label} (₹)`} inputMode="decimal" className="w-28" value={compare} onChange={(e) => setCompare(e.target.value)} disabled={!editable} /></td>
      <td className="p-2">{product.madeToOrder ? 'Made to order' : variant.stock?.available ?? 0}{variant.stock?.lowStock && <span className="block text-caption text-marigold-text">Low</span>}</td>
      <td className="p-2">
        <div className="flex flex-wrap gap-1.5">
          {editable && dirty && (
            <Button size="sm" loading={save.isPending} onClick={() => save.mutate({ priceMinor: rupeesToPaise(price), compareAtPriceMinor: rupeesToPaise(compare) }, { onError: (e) => toast.error(errorText(e)) })}>Save</Button>
          )}
          {editable && (
            <Button size="sm" variant="neutral" onClick={() => save.mutate({ isActive: !variant.isActive }, { onError: (e) => toast.error(errorText(e)) })}>{variant.isActive ? 'Switch off' : 'Switch on'}</Button>
          )}
          {editable && <Button size="sm" variant="ghost" aria-label={`Remove ${label}`} onClick={() => remove.mutate(undefined, { onError: (e) => toast.error(errorText(e)) })}><Trash2 className="size-4" aria-hidden="true" /></Button>}
        </div>
      </td>
    </tr>
  );
}

export function VariantsPanel({ product, editable }) {
  const toast = useToast();
  const api = productActions(product.id);
  const optionNames = Object.keys(product.variants.find((v) => v.isActive)?.options ?? product.variants[0]?.options ?? {});
  const [draft, setDraft] = useState({ names: optionNames.length ? optionNames : ['Size'], values: {}, sku: '', price: '', stock: '0' });
  const add = useAction(product.id, (body) => api.addVariant(body), 'Variant added.');
  const fixedNames = optionNames.length > 0;

  return (
    <Panel title="Variants, prices and stock" id="variants-title">
      <p className="mb-3 text-small text-brown-muted">Price changes take effect at once and do not need review. To change stock, use the <a href="/seller/inventory" className="text-pink underline underline-offset-4">Stock page</a>.</p>
      <div className="overflow-x-auto">
        <table className="w-full text-small">
          <thead className="text-left text-brown"><tr><th scope="col" className="p-2">Variant</th><th scope="col" className="p-2">Price (₹)</th><th scope="col" className="p-2">Original (₹)</th><th scope="col" className="p-2">Available</th><th scope="col" className="p-2"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody className="divide-y divide-line">{product.variants.map((v) => <VariantRow key={v.id} product={product} variant={v} editable={editable} />)}</tbody>
        </table>
      </div>
      {editable && (
        <form
          className="mt-5 grid gap-3 rounded-md border border-line p-4 sm:grid-cols-2 lg:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault();
            const options = Object.fromEntries(draft.names.filter(Boolean).map((n) => [n, draft.values[n] ?? '']));
            add.mutate(
              { options, priceMinor: rupeesToPaise(draft.price) ?? 0, stock: Number(draft.stock || 0), ...(draft.sku.trim() && { sku: draft.sku.trim() }) },
              { onSuccess: () => setDraft((d) => ({ ...d, values: {}, sku: '', price: '', stock: '0' })), onError: (err) => toast.error(errorText(err)) },
            );
          }}
        >
          <p className="text-small font-medium text-brown sm:col-span-2 lg:col-span-4">Add a variant {fixedNames ? `(${optionNames.join(', ')})` : '(for example a size or colour)'}</p>
          {draft.names.map((name, i) => (
            <div key={i} className="grid gap-2">
              {!fixedNames && <FormField label="Option name">{(f) => <Input value={name} onChange={(e) => setDraft((d) => ({ ...d, names: d.names.map((n, j) => (j === i ? e.target.value : n)) }))} {...f} />}</FormField>}
              <FormField label={name || 'Value'}>{(f) => <Input value={draft.values[name] ?? ''} onChange={(e) => setDraft((d) => ({ ...d, values: { ...d.values, [name]: e.target.value } }))} {...f} />}</FormField>
            </div>
          ))}
          <FormField label="Price (₹)" required>{(f) => <Input inputMode="decimal" value={draft.price} onChange={(e) => setDraft((d) => ({ ...d, price: e.target.value }))} {...f} />}</FormField>
          <FormField label="SKU" hint="Optional">{(f) => <Input value={draft.sku} onChange={(e) => setDraft((d) => ({ ...d, sku: e.target.value }))} {...f} />}</FormField>
          <FormField label="Units in stock">{(f) => <Input type="number" min="0" value={draft.stock} onChange={(e) => setDraft((d) => ({ ...d, stock: e.target.value }))} {...f} />}</FormField>
          <div className="self-end"><Button type="submit" loading={add.isPending}>Add variant</Button></div>
        </form>
      )}
    </Panel>
  );
}

// ---- Photographs -----------------------------------------------------------------------------------------------------

export function PhotosPanel({ product, editable }) {
  const toast = useToast();
  const api = productActions(product.id);
  const [file, setFile] = useState(null);
  const [alt, setAlt] = useState('');
  const [inputKey, setInputKey] = useState(0);
  const upload = useAction(product.id, ({ file: f, altText }) => api.uploadPhoto(f, altText), 'Photo added.');
  const update = useAction(product.id, ({ mediaId, body }) => api.updatePhoto(mediaId, body), 'Saved.');
  const reorder = useAction(product.id, (ids) => api.reorderPhotos(ids));
  const remove = useAction(product.id, (mediaId) => api.removePhoto(mediaId), 'Photo removed.');
  const ids = product.media.map((m) => m.id);
  const move = (index, by) => {
    const next = [...ids];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    reorder.mutate(next, { onError: (e) => toast.error(errorText(e)) });
  };

  return (
    <Panel title="Photographs" id="photos-title">
      <p className="mb-4 text-small text-brown-muted">Up to 8 photos (JPG, PNG or WebP, at least 400 pixels). We resize them and remove hidden information such as the location where they were taken. The first photo is the main one.</p>
      {product.media.length === 0 && <p className="mb-4 text-small text-brown-muted">No photos yet.</p>}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {product.media.map((m, i) => (
          <li key={m.id} className="rounded-md border border-line p-2">
            <img src={m.smallUrl} alt={m.altText ?? ''} className="aspect-square w-full rounded object-cover" loading="lazy" />
            <p className="mt-2 text-caption text-brown">{m.altText}</p>
            {m.isPrimary && <Badge size="sm" tone="green">Main photo</Badge>}
            {editable && (
              <div className="mt-2 flex flex-wrap gap-1">
                {!m.isPrimary && <Button size="sm" variant="neutral" onClick={() => update.mutate({ mediaId: m.id, body: { isPrimary: true } })}>Make main</Button>}
                {i > 0 && <Button size="sm" variant="ghost" aria-label="Move earlier" onClick={() => move(i, -1)}><ArrowUp className="size-4" aria-hidden="true" /></Button>}
                {i < product.media.length - 1 && <Button size="sm" variant="ghost" aria-label="Move later" onClick={() => move(i, 1)}><ArrowDown className="size-4" aria-hidden="true" /></Button>}
                <Button size="sm" variant="ghost" aria-label="Remove photo" onClick={() => remove.mutate(m.id, { onError: (e) => toast.error(errorText(e)) })}><Trash2 className="size-4" aria-hidden="true" /></Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {editable && product.media.length < 8 && (
        <form
          className="mt-5 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            if (!file) return toast.error('Choose a photo first.');
            upload.mutate({ file, altText: alt }, {
              onSuccess: () => { setFile(null); setAlt(''); setInputKey((k) => k + 1); },
              onError: (err) => toast.error(errorText(err)),
            });
          }}
        >
          <FormField label="Photo">{(f) => <input key={inputKey} type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full text-small" {...f} />}</FormField>
          <FormField label="Describe the photo" hint="For people using screen readers, e.g. Indigo cushion on a cane chair">{(f) => <Input value={alt} onChange={(e) => setAlt(e.target.value)} maxLength={200} {...f} />}</FormField>
          <Button type="submit" leftIcon={Upload} loading={upload.isPending}>Upload</Button>
        </form>
      )}
    </Panel>
  );
}

// ---- Provenance claims -----------------------------------------------------------------------------------------------

function ClaimCard({ product, type, label, claim, editable }) {
  const toast = useToast();
  const api = productActions(product.id);
  const [reference, setReference] = useState(claim?.referenceCode ?? '');
  const [text, setText] = useState(claim?.claimText ?? '');
  const [file, setFile] = useState(null);
  const [inputKey, setInputKey] = useState(0);
  const save = useAction(product.id, (body) => api.saveClaim(type, body), 'Claim saved.');
  const remove = useAction(product.id, () => api.removeClaim(type), 'Claim withdrawn.');
  const upload = useAction(product.id, (f) => api.uploadEvidence(type, f), 'Evidence uploaded.');
  const removeEvidence = useAction(product.id, (evidenceId) => api.removeEvidence(type, evidenceId), 'File removed.');
  const status = claim ? CLAIM_STATUS[claim.status] : null;
  const onError = (e) => toast.error(errorText(e));

  return (
    <li className="rounded-md border border-line p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium text-brown">{label}</h3>
        {status && <Badge size="sm" tone={status.tone}>{status.label}</Badge>}
      </div>
      <p className="mt-1 text-caption text-brown-muted">{CLAIM_HELP[type]}</p>
      {status && <p className="mt-2 text-small text-brown">{status.text}</p>}
      {claim?.status === 'REJECTED' && claim.reviewNote && <p className="mt-2 rounded bg-pink-50 p-2 text-small text-pink-600"><strong>Reason:</strong> {claim.reviewNote}</p>}
      {editable && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <FormField label="Registration or reference number" hint="Optional">{(f) => <Input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={80} {...f} />}</FormField>
          <FormField label="What you are claiming" hint="Optional, in your words">{(f) => <Input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} {...f} />}</FormField>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button size="sm" variant={claim ? 'neutral' : 'secondary'} loading={save.isPending} onClick={() => save.mutate({ referenceCode: reference.trim() || null, claimText: text.trim() || null }, { onError })}>
              {claim ? 'Save details' : `Claim ${label}`}
            </Button>
            {claim && <Button size="sm" variant="ghost" onClick={() => remove.mutate(undefined, { onError })}>Withdraw claim</Button>}
          </div>
        </div>
      )}
      {claim && (
        <div className="mt-4">
          <h4 className="text-small font-medium text-brown">Evidence</h4>
          {claim.evidence.length === 0 ? <p className="text-caption text-brown-muted">No files yet.</p> : (
            <ul className="mt-1 space-y-1 text-small">
              {claim.evidence.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center gap-2">
                  <span>{e.filename}</span>
                  <Button size="sm" variant="link" leftIcon={Download} onClick={() => api.downloadEvidence(type, e.id).then(saveDownload).catch(onError)}>Download</Button>
                  {editable && <Button size="sm" variant="link" onClick={() => removeEvidence.mutate(e.id, { onError })}>Remove</Button>}
                </li>
              ))}
            </ul>
          )}
          {editable && claim.evidence.length < 5 && (
            <div className="mt-2 flex flex-wrap items-end gap-2">
              <FormField label="Add a file (PDF, JPG or PNG, up to 5 MB)">{(f) => <input key={inputKey} type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block text-small" {...f} />}</FormField>
              <Button size="sm" leftIcon={Upload} disabled={!file} loading={upload.isPending} onClick={() => upload.mutate(file, { onSuccess: () => { setFile(null); setInputKey((k) => k + 1); }, onError })}>Upload</Button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

export function ClaimsPanel({ product, claimTypes, editable }) {
  return (
    <Panel title="Handmade, GI, ODOP and SHG claims" id="claims-title">
      <p className="mb-4 text-small text-brown-muted">Customers see a badge only after our team has verified your evidence. You cannot mark a claim as verified yourself.</p>
      <ul className="grid gap-4 md:grid-cols-2">
        {claimTypes.map(({ type, label }) => (type === 'GI' ? <GiClaimLink key="GI" product={product} /> : (
          <ClaimCard key={`${type}-${product.claims.find((c) => c.type === type)?.id ?? 'none'}`} product={product} type={type} label={label} claim={product.claims.find((c) => c.type === type)} editable={editable} />
        )))}
      </ul>
    </Panel>
  );
}

// ---- History -----------------------------------------------------------------------------------------------------------

export function HistoryList({ history, showInternal = false }) {
  const label = (h) => {
    if (h.kind === 'NOTE') return 'Note';
    const to = h.kind === 'CLAIM' ? `${h.claimType} claim: ${CLAIM_STATUS[h.toStatus]?.label ?? h.toStatus}` : PRODUCT_STATUS[h.toStatus]?.label ?? h.toStatus;
    return to;
  };
  if (!history.length) return <p className="text-small text-brown-muted">Nothing yet.</p>;
  return (
    <ol className="space-y-3 text-small">
      {history.filter((h) => showInternal || !h.internal).map((h) => (
        <li key={h.id} className="border-l-2 border-line pl-3">
          <p className="font-medium text-brown">{label(h)} {h.internal && <Badge size="sm">Internal</Badge>}</p>
          {h.note && <p className="text-ink">{h.note}</p>}
          <p className="text-caption text-brown-muted">{formatDateTime(h.at)}{h.by ? ` · ${h.by}` : ''}</p>
        </li>
      ))}
    </ol>
  );
}

