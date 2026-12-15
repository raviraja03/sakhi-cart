import { useState } from 'react';
import Badge from '../../components/ui/Badge.jsx';
import Button from '../../components/ui/Button.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { useToast } from '../../components/ui/toast/useToast.js';
import { errorText } from '../../features/auth/helpers.js';
import { useTaxonomy, useTaxonomyMutation } from '../../features/catalogue/catalogueApi.js';
import { AdminPage } from '../../features/catalogue/PortalShell.jsx';
import { fieldErrorsOf } from '../../features/catalogue/helpers.js';
import { Panel } from '../../features/catalogue/ProductPanels.jsx';
import { cn } from '../../lib/cn.js';

const KINDS = { category: 'Categories', craft: 'Crafts', region: 'Regions' };
const REGION_TYPES = { STATE: 'State', UNION_TERRITORY: 'Union territory', ZONE: 'Zone' };

/** One editable row: name, order, active, and delete (the API refuses to delete anything in use). */
function ItemRow({ kind, item, depth = 0, regions }) {
  const toast = useToast();
  const mutation = useTaxonomyMutation(kind);
  const [name, setName] = useState(item.name);
  const [sortOrder, setSortOrder] = useState(String(item.sortOrder ?? 0));
  const [extra, setExtra] = useState(kind === 'region' ? item.regionType : kind === 'craft' ? item.primaryRegionId ?? '' : null);
  const onError = (e) => toast.error(errorText(e));
  const extraChanged = kind === 'region' ? extra !== item.regionType : kind === 'craft' ? (extra || null) !== (item.primaryRegionId ?? null) : false;
  const dirty = name.trim() !== item.name || Number(sortOrder) !== item.sortOrder || extraChanged;
  const save = () => {
    const body = { name: name.trim(), sortOrder: Number(sortOrder || 0) };
    if (kind === 'region') body.regionType = extra;
    if (kind === 'craft') body.primaryRegionId = extra || null;
    mutation.mutate({ id: item.id, body }, { onSuccess: () => toast.success('Saved.'), onError });
  };
  return (
    <tr className={item.isActive ? undefined : 'bg-brown-50/50'}>
      <th scope="row" className={cn('p-2 text-left font-normal', depth && 'pl-8')}>
        <Input aria-label={`Name of ${item.name}`} value={name} onChange={(e) => setName(e.target.value)} />
        <span className="mt-1 block text-caption text-brown-muted">/{item.slug}</span>
      </th>
      {kind !== 'category' && (
        <td className="p-2">
          {kind === 'region' ? (
            <Select aria-label={`Type of ${item.name}`} value={extra} onChange={(e) => setExtra(e.target.value)}>{Object.entries(REGION_TYPES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
          ) : (
            <Select aria-label={`Home region of ${item.name}`} value={extra} onChange={(e) => setExtra(e.target.value)}>
              <option value="">None</option>
              {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </Select>
          )}
        </td>
      )}
      <td className="p-2"><Input aria-label={`Order of ${item.name}`} type="number" min="0" className="w-20" value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} /></td>
      <td className="p-2">{item.productCount} <span className="text-caption text-brown-muted">({item.onSaleCount} on sale)</span></td>
      <td className="p-2">{item.isActive ? <Badge size="sm" tone="green">Shown</Badge> : <Badge size="sm">Hidden</Badge>}</td>
      <td className="p-2">
        <div className="flex flex-wrap gap-1.5">
          {dirty && <Button size="sm" loading={mutation.isPending} onClick={save}>Save</Button>}
          <Button size="sm" variant="neutral" onClick={() => mutation.mutate({ id: item.id, body: { isActive: !item.isActive } }, { onError })}>{item.isActive ? 'Hide' : 'Show'}</Button>
          <Button size="sm" variant="ghost" onClick={() => mutation.mutate({ id: item.id, remove: true }, { onSuccess: () => toast.success('Deleted.'), onError })}>Delete</Button>
        </div>
      </td>
    </tr>
  );
}

function AddForm({ kind, parents, regions }) {
  const toast = useToast();
  const mutation = useTaxonomyMutation(kind);
  const [values, setValues] = useState({ name: '', parentId: '', regionType: 'STATE', primaryRegionId: '', description: '' });
  const errors = fieldErrorsOf(mutation.error);
  const set = (k) => (e) => setValues((v) => ({ ...v, [k]: e.target.value }));
  return (
    <form
      className="mt-5 grid gap-3 rounded-md border border-line p-4 sm:grid-cols-2 lg:grid-cols-4"
      onSubmit={(e) => {
        e.preventDefault();
        const body = { name: values.name.trim(), ...(values.description.trim() && { description: values.description.trim() }) };
        if (kind === 'category' && values.parentId) body.parentId = values.parentId;
        if (kind === 'region') body.regionType = values.regionType;
        if (kind === 'craft' && values.primaryRegionId) body.primaryRegionId = values.primaryRegionId;
        mutation.mutate({ body }, { onSuccess: () => { toast.success('Added.'); setValues((v) => ({ ...v, name: '', description: '' })); } });
      }}
    >
      <p className="text-small font-medium text-brown sm:col-span-2 lg:col-span-4">Add {kind === 'category' ? 'a category or subcategory' : `a ${kind}`}</p>
      <FormField label="Name" required error={errors.name ?? errors.slug}>{(f) => <Input value={values.name} onChange={set('name')} maxLength={80} {...f} />}</FormField>
      {kind === 'category' && (
        <FormField label="Inside" error={errors.parentId} hint="Leave empty for a top-level category">
          {(f) => <Select value={values.parentId} onChange={set('parentId')} {...f}><option value="">Top level</option>{parents.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>}
        </FormField>
      )}
      {kind === 'region' && <FormField label="Type">{(f) => <Select value={values.regionType} onChange={set('regionType')} {...f}>{Object.entries(REGION_TYPES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</FormField>}
      {kind === 'craft' && <FormField label="Home region">{(f) => <Select value={values.primaryRegionId} onChange={set('primaryRegionId')} {...f}><option value="">None</option>{regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>}</FormField>}
      <FormField label="Description" hint="Optional">{(f) => <Input value={values.description} onChange={set('description')} maxLength={1000} {...f} />}</FormField>
      {mutation.error && !Object.keys(errors).length && <p role="alert" className="text-small text-pink-600 sm:col-span-2 lg:col-span-4">{errorText(mutation.error)}</p>}
      <div className="self-end"><Button type="submit" loading={mutation.isPending} disabled={values.name.trim().length < 2}>Add</Button></div>
    </form>
  );
}

function Section({ kind }) {
  const query = useTaxonomy(kind);
  const regions = useTaxonomy('region');
  if (query.isPending) return <Skeleton className="h-64 rounded-lg" />;
  if (query.isError) return <ErrorState title={`We could not load ${KINDS[kind].toLowerCase()}`} description={errorText(query.error)} onRetry={() => query.refetch()} />;
  const items = query.data;
  const regionList = regions.data ?? [];
  return (
    <Panel title={KINDS[kind]} id={`${kind}-title`}>
      <p className="mb-3 text-small text-brown-muted">
        Anything in use cannot be deleted: hide it instead. Something with products on sale cannot be hidden until they are moved. Renaming updates search straight away.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-small">
          <thead className="text-left text-brown">
            <tr>
              <th scope="col" className="p-2">Name</th>
              {kind === 'region' && <th scope="col" className="p-2">Type</th>}
              {kind === 'craft' && <th scope="col" className="p-2">Home region</th>}
              <th scope="col" className="p-2">Order</th><th scope="col" className="p-2">Products</th><th scope="col" className="p-2">Shown</th><th scope="col" className="p-2"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {items.flatMap((item) => [
              <ItemRow key={`${item.id}-${item.updatedAt ?? ''}-${item.isActive}`} kind={kind} item={item} regions={regionList} />,
              ...(item.subcategories ?? []).map((s) => <ItemRow key={`${s.id}-${s.isActive}`} kind={kind} item={s} depth={1} regions={regionList} />),
            ])}
          </tbody>
        </table>
      </div>
      <AddForm kind={kind} parents={kind === 'category' ? items : []} regions={regionList} />
    </Panel>
  );
}

function Taxonomy() {
  const [kind, setKind] = useState('category');
  return (
    <div className="space-y-6">
      <div role="tablist" aria-label="What to manage" className="flex flex-wrap gap-1.5">
        {Object.entries(KINDS).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => setKind(k)}
            className={cn('rounded-full border px-3 py-1.5 text-small', kind === k ? 'border-pink bg-pink-50 font-medium text-pink-600' : 'border-line bg-white text-brown hover:bg-brown-50')}>
            {label}
          </button>
        ))}
      </div>
      <Section key={kind} kind={kind} />
    </div>
  );
}

export default function AdminCataloguePage() {
  return (
    <AdminPage title="Categories, crafts and regions" description="The classification sellers choose from and customers browse by.">
      <Taxonomy />
    </AdminPage>
  );
}
