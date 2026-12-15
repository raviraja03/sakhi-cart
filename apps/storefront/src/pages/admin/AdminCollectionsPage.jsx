import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import Badge from '../../components/ui/Badge.jsx';
import Button from '../../components/ui/Button.jsx';
import Checkbox from '../../components/ui/Checkbox.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { useToast } from '../../components/ui/toast/useToast.js';
import { errorText } from '../../features/auth/helpers.js';
import { useCollectionMutation, useCollectionsAdmin, useModerationList } from '../../features/catalogue/catalogueApi.js';
import { AdminPage } from '../../features/catalogue/PortalShell.jsx';
import { fieldErrorsOf } from '../../features/catalogue/helpers.js';
import { Panel } from '../../features/catalogue/ProductPanels.jsx';
import { rupeesToPaise } from '../../features/catalogue/labels.js';

const IDENTITIES = [['handmade', 'Handmade'], ['odop', 'ODOP'], ['gi', 'GI Tag'], ['shg', 'SHG products']];
const SORTS = { popularity: 'Most popular', newest: 'Newest', 'price-asc': 'Price, low to high', 'price-desc': 'Price, high to low', manual: 'Your order (manual only)' };
const list = (text) => text.split(',').map((s) => s.trim()).filter(Boolean);

function ruleSummary(rule) {
  const f = rule?.filters ?? {};
  const parts = [];
  if (f.category) parts.push(`category ${f.category.join(' or ')}`);
  if (f.craft) parts.push(`craft ${f.craft.join(' or ')}`);
  if (f.region) parts.push(`region ${f.region.join(' or ')}`);
  if (f.identity) parts.push(`verified ${f.identity.join(' or ')}`);
  if (f.tag) parts.push(`tag “${f.tag}”`);
  if (f.maxPrice) parts.push(`up to ₹${f.maxPrice / 100}`);
  if (f.flags?.includes('new')) parts.push('new arrivals');
  if (f.flags?.includes('bestSeller')) parts.push('featured');
  return parts.join(', ') || 'no filters';
}

/** Picks products for a manual collection by searching all products on sale. */
function ProductPicker({ collection }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [ids, setIds] = useState(collection.products.map((p) => p.id));
  const [titles] = useState(() => new Map(collection.products.map((p) => [p.id, p.title])));
  const search = useModerationList({ status: 'ACTIVE', q: q || undefined, pageSize: 8 });
  const save = useCollectionMutation();
  const changed = JSON.stringify(ids) !== JSON.stringify(collection.products.map((p) => p.id));
  const move = (i, by) => setIds((list2) => { const next = [...list2]; [next[i], next[i + by]] = [next[i + by], next[i]]; return next; });
  return (
    <div className="mt-4 grid gap-4 md:grid-cols-2">
      <div>
        <h4 className="text-small font-medium text-brown">In this collection ({ids.length})</h4>
        <ol className="mt-2 space-y-1 text-small">
          {ids.map((id, i) => (
            <li key={id} className="flex items-center gap-1">
              <span className="flex-1">{i + 1}. {titles.get(id) ?? id}</span>
              {i > 0 && <Button size="sm" variant="ghost" aria-label="Move earlier" onClick={() => move(i, -1)}><ArrowUp className="size-4" aria-hidden="true" /></Button>}
              {i < ids.length - 1 && <Button size="sm" variant="ghost" aria-label="Move later" onClick={() => move(i, 1)}><ArrowDown className="size-4" aria-hidden="true" /></Button>}
              <Button size="sm" variant="ghost" aria-label="Remove" onClick={() => setIds((l) => l.filter((x) => x !== id))}><X className="size-4" aria-hidden="true" /></Button>
            </li>
          ))}
        </ol>
        {changed && <Button className="mt-3" size="sm" loading={save.isPending} onClick={() => save.mutate({ id: collection.id, productIds: ids }, { onSuccess: () => toast.success('Products saved.'), onError: (e) => toast.error(errorText(e)) })}>Save products</Button>}
      </div>
      <div>
        <FormField label="Find products on sale">{(f) => <Input value={q} onChange={(e) => setQ(e.target.value)} {...f} />}</FormField>
        <ul className="mt-2 space-y-1 text-small">
          {(search.data?.data ?? []).filter((p) => !ids.includes(p.id)).map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2">
              <span>{p.title} <span className="text-brown-muted">· {p.seller.displayName}</span></span>
              <Button size="sm" variant="neutral" onClick={() => { titles.set(p.id, p.title); setIds((l) => [...l, p.id]); }}>Add</Button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function CollectionCard({ collection }) {
  const toast = useToast();
  const mutation = useCollectionMutation();
  const [open, setOpen] = useState(false);
  const [rank, setRank] = useState(String(collection.homepageRank));
  const onError = (e) => toast.error(errorText(e));
  const update = (body, message = 'Saved.') => mutation.mutate({ id: collection.id, body }, { onSuccess: () => toast.success(message), onError });
  return (
    <li className="rounded-md border border-line p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-medium text-brown">{collection.title} <span className="text-caption font-normal text-brown-muted">/collections/{collection.slug}</span></h3>
          <p className="text-small text-brown-muted">{collection.collectionType === 'RULE' ? `Automatic: ${ruleSummary(collection.rule)}` : 'Hand-picked'} · {collection.visibleProductCount} products shown</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {collection.isActive ? <Badge size="sm" tone="green">Live</Badge> : <Badge size="sm">Hidden</Badge>}
          {collection.showOnHomepage && <Badge size="sm" tone="gold">Homepage #{collection.homepageRank}</Badge>}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <Button size="sm" variant="neutral" onClick={() => update({ isActive: !collection.isActive })}>{collection.isActive ? 'Hide' : 'Make live'}</Button>
        <Button size="sm" variant="neutral" onClick={() => update({ showOnHomepage: !collection.showOnHomepage, homepageRank: Number(rank || 0) })}>{collection.showOnHomepage ? 'Remove from homepage' : 'Show on homepage'}</Button>
        <FormField label="Homepage order">{(f) => <Input type="number" min="0" className="w-20" value={rank} onChange={(e) => setRank(e.target.value)} {...f} />}</FormField>
        {Number(rank) !== collection.homepageRank && <Button size="sm" onClick={() => update({ homepageRank: Number(rank || 0) })}>Save order</Button>}
        {collection.collectionType === 'MANUAL' && <Button size="sm" variant="secondary" onClick={() => setOpen((o) => !o)}>{open ? 'Close' : 'Choose products'}</Button>}
        <Button size="sm" variant="ghost" onClick={() => mutation.mutate({ id: collection.id, remove: true }, { onSuccess: () => toast.success('Collection deleted.'), onError })}>Delete</Button>
        {collection.isActive && <Link to={`/collections/${collection.slug}`} className="text-small text-pink underline underline-offset-4">View</Link>}
      </div>
      {open && <ProductPicker collection={collection} />}
    </li>
  );
}

function NewCollection() {
  const toast = useToast();
  const mutation = useCollectionMutation();
  const [v, setV] = useState({ title: '', type: 'MANUAL', category: '', craft: '', region: '', identity: [], tag: '', maxPrice: '', newOnly: false, sort: 'popularity', homepage: false });
  const errors = fieldErrorsOf(mutation.error);
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const filters = () => {
    const f = {};
    if (list(v.category).length) f.category = list(v.category);
    if (list(v.craft).length) f.craft = list(v.craft);
    if (list(v.region).length) f.region = list(v.region);
    if (v.identity.length) f.identity = v.identity;
    if (v.tag.trim()) f.tag = v.tag.trim();
    if (rupeesToPaise(v.maxPrice)) f.maxPrice = rupeesToPaise(v.maxPrice);
    if (v.newOnly) f.flags = ['new'];
    return f;
  };
  return (
    <Panel title="New collection" id="new-collection-title">
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          const body = { title: v.title.trim(), collectionType: v.type, showOnHomepage: v.homepage, rule: v.type === 'RULE' ? { filters: filters(), sort: v.sort } : { sort: v.sort === 'manual' ? 'manual' : v.sort } };
          mutation.mutate({ body }, { onSuccess: () => { toast.success('Collection created.'); setV((x) => ({ ...x, title: '' })); } });
        }}
      >
        <FormField label="Title" required error={errors.title ?? errors.slug}>{(f) => <Input value={v.title} onChange={set('title')} maxLength={120} {...f} />}</FormField>
        <FormField label="Products">{(f) => <Select value={v.type} onChange={set('type')} {...f}><option value="MANUAL">Hand-picked</option><option value="RULE">Automatic, by filters</option></Select>}</FormField>
        {v.type === 'RULE' && (
          <>
            <FormField label="Categories" hint="Web addresses (slugs), comma separated, e.g. home-decor">{(f) => <Input value={v.category} onChange={set('category')} {...f} />}</FormField>
            <FormField label="Crafts" hint="Slugs, e.g. madhubani-painting">{(f) => <Input value={v.craft} onChange={set('craft')} {...f} />}</FormField>
            <FormField label="Regions" hint="Slugs, e.g. rajasthan">{(f) => <Input value={v.region} onChange={set('region')} {...f} />}</FormField>
            <FormField label="Tag" hint="Optional, e.g. festive">{(f) => <Input value={v.tag} onChange={set('tag')} {...f} />}</FormField>
            <FormField label="Up to price (₹)" hint="Optional">{(f) => <Input inputMode="decimal" value={v.maxPrice} onChange={set('maxPrice')} {...f} />}</FormField>
            <fieldset className="space-y-1">
              <legend className="text-small font-medium text-brown">Verified classification</legend>
              {IDENTITIES.map(([value, label]) => (
                <Checkbox key={value} label={label} checked={v.identity.includes(value)} onChange={(e) => setV((x) => ({ ...x, identity: e.target.checked ? [...x.identity, value] : x.identity.filter((i) => i !== value) }))} />
              ))}
            </fieldset>
            <Checkbox label="New arrivals only (last 30 days)" checked={v.newOnly} onChange={set('newOnly')} />
          </>
        )}
        <FormField label="Order">{(f) => <Select value={v.sort} onChange={set('sort')} {...f}>{Object.entries(SORTS).filter(([k]) => v.type === 'MANUAL' || k !== 'manual').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}</FormField>
        <Checkbox label="Show on the homepage" checked={v.homepage} onChange={set('homepage')} />
        {(errors.rule || (mutation.error && !Object.keys(errors).length)) && <p role="alert" className="text-small text-pink-600 sm:col-span-2">{errors.rule ?? errorText(mutation.error)}</p>}
        <div><Button type="submit" loading={mutation.isPending} disabled={v.title.trim().length < 2}>Create collection</Button></div>
      </form>
    </Panel>
  );
}

function Collections() {
  const query = useCollectionsAdmin();
  return (
    <div className="space-y-6">
      <Panel title="Collections" id="collections-title">
        <p className="mb-4 text-small text-brown-muted">Homepage collections appear in their homepage order. Automatic collections always show what matches their filters right now; hand-picked ones show only products that are on sale.</p>
        {query.isPending && <Skeleton className="h-40 rounded-lg" />}
        {query.isError && <ErrorState title="We could not load collections" description={errorText(query.error)} onRetry={() => query.refetch()} />}
        {query.data && (query.data.length === 0 ? <p className="text-small text-brown-muted">No collections yet.</p> : (
          <ul className="space-y-3">{query.data.map((c) => <CollectionCard key={`${c.id}-${c.updatedAt}`} collection={c} />)}</ul>
        ))}
      </Panel>
      <NewCollection />
    </div>
  );
}

export default function AdminCollectionsPage() {
  return (
    <AdminPage title="Collections" description="Curated and automatic collections, and what the homepage shows.">
      <Collections />
    </AdminPage>
  );
}
