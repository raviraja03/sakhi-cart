import { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { Badge, Button, Checkbox, Field, Input, Select, Textarea } from '../../components/ui/controls.jsx';
import { SearchInput } from '../../components/ui/data.jsx';
import { ConfirmDialog, EmptyState, ErrorState, Modal, TableSkeleton } from '../../components/ui/feedback.jsx';
import { useAction, useAdminGet, useAdminList } from '../../hooks/useList.js';
import { errorText, fieldErrors, request } from '../../lib/api.js';
import { count, toPaise } from '../../lib/format.js';

const IDENTITIES = [['handmade', 'Handmade'], ['odop', 'ODOP'], ['gi', 'GI Tag'], ['shg', 'SHG products']];
const SORTS = [['popularity', 'Most popular'], ['newest', 'Newest'], ['price-asc', 'Price, low to high'], ['price-desc', 'Price, high to low'], ['manual', 'Your order']];
const list = (t) => t.split(',').map((s) => s.trim()).filter(Boolean);

function summary(c) {
  if (c.collectionType === 'MANUAL') return `Hand-picked · ${count(c.products.length)} products`;
  const f = c.rule?.filters ?? {};
  return `Automatic · ${[f.category && `categories ${f.category.join(', ')}`, f.craft && `crafts ${f.craft.join(', ')}`, f.region && `regions ${f.region.join(', ')}`, f.identity && `verified ${f.identity.join(', ')}`, f.tag && `tag ${f.tag}`, f.maxPrice && `up to ₹${f.maxPrice / 100}`, f.flags?.includes('new') && 'new arrivals'].filter(Boolean).join('; ') || 'no filters'}`;
}

function Editor({ collection, categories, onClose }) {
  const f0 = collection?.rule?.filters ?? {};
  const [v, setV] = useState({
    title: collection?.title ?? '', description: collection?.description ?? '', type: collection?.collectionType ?? 'MANUAL', sort: collection?.rule?.sort ?? (collection?.collectionType === 'RULE' ? 'popularity' : 'manual'),
    category: f0.category ?? [], craft: (f0.craft ?? []).join(', '), region: (f0.region ?? []).join(', '), identity: f0.identity ?? [], tag: f0.tag ?? '', maxPrice: f0.maxPrice ? String(f0.maxPrice / 100) : '', newOnly: Boolean(f0.flags?.includes('new')),
    homepage: collection?.showOnHomepage ?? false, rank: collection?.homepageRank ?? 0,
  });
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const filters = () => Object.fromEntries(Object.entries({
    category: v.category.length ? v.category : undefined, craft: list(v.craft).length ? list(v.craft) : undefined, region: list(v.region).length ? list(v.region) : undefined,
    identity: v.identity.length ? v.identity : undefined, tag: v.tag.trim() || undefined, maxPrice: toPaise(v.maxPrice) || undefined, flags: v.newOnly ? ['new'] : undefined,
  }).filter(([, x]) => x !== undefined));
  const save = useAction(() => request(collection ? `/admin/collections/${collection.id}` : '/admin/collections', {
    method: collection ? 'PATCH' : 'POST',
    body: { title: v.title.trim(), description: v.description.trim() || null, ...(!collection && { collectionType: v.type }), rule: v.type === 'RULE' ? { filters: filters(), sort: v.sort === 'manual' ? 'popularity' : v.sort } : { sort: v.sort }, showOnHomepage: v.homepage, homepageRank: Number(v.rank || 0) },
  }), { success: 'Collection saved.', invalidate: ['collections'], onSuccess: onClose });
  const errors = fieldErrors(save.error);
  return (
    <Modal open onClose={onClose} size="lg" title={collection ? `Edit ${collection.title}` : 'New collection'}
      footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={v.title.trim().length < 2} loading={save.isPending} onClick={() => save.mutate()}>Save</Button></div>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field className="sm:col-span-2" label="Title" required error={errors.title ?? errors.slug}>{(f) => <Input value={v.title} onChange={set('title')} {...f} />}</Field>
        <Field className="sm:col-span-2" label="Description">{(f) => <Textarea rows={2} value={v.description} onChange={set('description')} {...f} />}</Field>
        {!collection && <Field label="Products">{(f) => <Select value={v.type} onChange={set('type')} {...f}><option value="MANUAL">Hand-picked</option><option value="RULE">Automatic, by filters</option></Select>}</Field>}
        <Field label="Order">{(f) => <Select value={v.sort} onChange={set('sort')} {...f}>{SORTS.filter(([k]) => v.type === 'MANUAL' || k !== 'manual').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}</Field>
        {v.type === 'RULE' && (
          <>
            <fieldset className="sm:col-span-2"><legend className="mb-1 text-small font-medium text-brown">Categories</legend>
              <div className="flex flex-wrap gap-3">{categories.map((c) => <Checkbox key={c.id} label={c.name} checked={v.category.includes(c.slug)} onChange={(e) => setV((x) => ({ ...x, category: e.target.checked ? [...x.category, c.slug] : x.category.filter((s) => s !== c.slug) }))} />)}</div>
            </fieldset>
            <Field label="Crafts" hint="Addresses (slugs), comma separated">{(f) => <Input value={v.craft} onChange={set('craft')} {...f} />}</Field>
            <Field label="Regions" hint="Slugs, e.g. rajasthan">{(f) => <Input value={v.region} onChange={set('region')} {...f} />}</Field>
            <Field label="Tag">{(f) => <Input value={v.tag} onChange={set('tag')} {...f} />}</Field>
            <Field label="Up to price (₹)">{(f) => <Input inputMode="decimal" value={v.maxPrice} onChange={set('maxPrice')} {...f} />}</Field>
            <fieldset><legend className="mb-1 text-small font-medium text-brown">Verified classification</legend>
              {IDENTITIES.map(([k, l]) => <Checkbox key={k} label={l} checked={v.identity.includes(k)} onChange={(e) => setV((x) => ({ ...x, identity: e.target.checked ? [...x.identity, k] : x.identity.filter((i) => i !== k) }))} />)}
            </fieldset>
            <Checkbox label="New arrivals only (30 days)" checked={v.newOnly} onChange={set('newOnly')} />
            {errors.rule && <p role="alert" className="text-small text-pink-600 sm:col-span-2">{errors.rule}</p>}
          </>
        )}
        <Checkbox label="Show on the homepage" checked={v.homepage} onChange={set('homepage')} />
        <Field label="Homepage order">{(f) => <Input type="number" min="0" value={v.rank} onChange={set('rank')} {...f} />}</Field>
        {save.error && !Object.keys(errors).length && <p role="alert" className="text-small text-pink-600 sm:col-span-2">{errorText(save.error)}</p>}
      </div>
    </Modal>
  );
}

function Picker({ collection, onClose }) {
  const [q, setQ] = useState('');
  const [ids, setIds] = useState(collection.products.map((p) => p.id));
  const [titles] = useState(() => new Map(collection.products.map((p) => [p.id, p.title])));
  const search = useAdminList('products-picker', '/admin/products', { status: 'ACTIVE', q, pageSize: 10 });
  const save = useAction(() => request(`/admin/collections/${collection.id}/products`, { method: 'PUT', body: { productIds: ids } }), { success: 'Products saved.', invalidate: ['collections'], onSuccess: onClose });
  const move = (i, by) => setIds((l) => { const n = [...l]; [n[i], n[i + by]] = [n[i + by], n[i]]; return n; });
  return (
    <Modal open onClose={onClose} size="lg" title={`Products in ${collection.title}`}
      footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Save products</Button></div>}>
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <h3 className="mb-2 text-small font-medium text-brown">In this collection ({ids.length})</h3>
          <ol className="space-y-1 text-small">{ids.map((id, i) => (
            <li key={id} className="flex items-center gap-1"><span className="flex-1">{i + 1}. {titles.get(id) ?? id}</span>
              <Button size="sm" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="size-4" aria-hidden="true" /></Button>
              <Button size="sm" variant="ghost" aria-label="Move down" disabled={i === ids.length - 1} onClick={() => move(i, 1)}><ArrowDown className="size-4" aria-hidden="true" /></Button>
              <Button size="sm" variant="ghost" aria-label="Remove" onClick={() => setIds((l) => l.filter((x) => x !== id))}><X className="size-4" aria-hidden="true" /></Button></li>
          ))}</ol>
        </div>
        <div>
          <SearchInput label="Find products on sale" value={q} onChange={setQ} />
          <ul className="mt-2 space-y-1 text-small">{(search.data?.data ?? []).filter((p) => !ids.includes(p.id)).map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2"><span>{p.title} <span className="text-brown-muted">· {p.seller.displayName}</span></span><Button size="sm" variant="neutral" onClick={() => { titles.set(p.id, p.title); setIds((l) => [...l, p.id]); }}>Add</Button></li>
          ))}</ul>
        </div>
      </div>
    </Modal>
  );
}

export default function Collections() {
  const query = useAdminGet('collections', '/admin/collections');
  const categories = useAdminGet(['taxonomy', 'category'], '/admin/categories', { retry: false });
  const [editing, setEditing] = useState(null);
  const [picking, setPicking] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const update = useAction(({ c, body }) => request(`/admin/collections/${c.id}`, { method: 'PATCH', body }), { success: 'Saved.', invalidate: ['collections'] });
  const remove = useAction((c) => request(`/admin/collections/${c.id}`, { method: 'DELETE' }), { success: 'Collection deleted.', invalidate: ['collections'], onSuccess: () => setDeleting(null) });
  if (query.isPending) return <TableSkeleton />;
  if (query.isError) return <ErrorState description={errorText(query.error)} onRetry={() => query.refetch()} />;
  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-3"><p className="text-small text-brown-muted">Featured collections for the homepage and collection pages. Hand-picked ones show only products on sale.</p><Button leftIcon={Plus} onClick={() => setEditing({})}>New collection</Button></div>
      {query.data.length === 0 ? <EmptyState title="No collections yet" /> : (
        <ul className="space-y-3">{query.data.map((c) => (
          <li key={c.id} className="card p-4 text-small">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div><p className="font-medium text-brown">{c.title} <span className="font-normal text-brown-muted">/collections/{c.slug}</span></p><p className="text-brown-muted">{summary(c)} · {count(c.visibleProductCount)} shown</p></div>
              <div className="flex flex-wrap gap-1.5">{c.isActive ? <Badge tone="green">Live</Badge> : <Badge>Hidden</Badge>}{c.showOnHomepage && <Badge tone="gold">Homepage #{c.homepageRank}</Badge>}</div>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Button size="sm" variant="neutral" onClick={() => setEditing(c)}>Edit</Button>
              {c.collectionType === 'MANUAL' && <Button size="sm" variant="secondary" onClick={() => setPicking(c)}>Choose products</Button>}
              <Button size="sm" variant="neutral" onClick={() => update.mutate({ c, body: { isActive: !c.isActive } })}>{c.isActive ? 'Hide' : 'Make live'}</Button>
              <Button size="sm" variant="neutral" onClick={() => update.mutate({ c, body: { showOnHomepage: !c.showOnHomepage } })}>{c.showOnHomepage ? 'Remove from homepage' : 'Show on homepage'}</Button>
              <Button size="sm" variant="ghost" onClick={() => setDeleting(c)}>Delete</Button>
            </div>
          </li>
        ))}</ul>
      )}
      {editing && <Editor collection={editing.id ? editing : null} categories={categories.data ?? []} onClose={() => setEditing(null)} />}
      {picking && <Picker collection={picking} onClose={() => setPicking(null)} />}
      <ConfirmDialog open={Boolean(deleting)} title={`Delete ${deleting?.title}?`} confirmLabel="Delete" tone="danger" loading={remove.isPending} onConfirm={() => remove.mutate(deleting)} onCancel={() => setDeleting(null)} />
    </>
  );
}
