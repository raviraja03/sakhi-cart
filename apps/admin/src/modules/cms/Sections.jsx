import { useState } from 'react';
import { ArrowDown, ArrowUp, Settings2 } from 'lucide-react';
import { Badge, Button, Field, Input, Select } from '../../components/ui/controls.jsx';
import { Modal } from '../../components/ui/feedback.jsx';
import { ErrorState, TableSkeleton } from '../../components/ui/feedback.jsx';
import { useAction, useAdminGet } from '../../hooks/useList.js';
import { errorText, request } from '../../lib/api.js';

/** Product blocks (best sellers, new arrivals, festive): which collection they show, and how many products. */
function SectionSettings({ section, onClose }) {
  const collections = useAdminGet('collections-public', '/collections');
  const [collection, setCollection] = useState(section.config.collection);
  const [limit, setLimit] = useState(String(section.config.limit));
  const save = useAction(() => request(`/admin/cms/homepage-sections/${section.id}`, { method: 'PATCH', body: { config: { collection, limit: Number(limit) } } }), {
    success: `${section.title} updated.`, invalidate: ['homepage-sections'], onSuccess: onClose,
  });
  const n = Number(limit);
  return (
    <Modal open onClose={onClose} title={`${section.title}: what it shows`} size="sm"
      footer={<><Button variant="neutral" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!collection || !(n >= 1 && n <= 24)} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="space-y-4">
        <Field label="Collection" hint="Manage collections and their products under Featured collections.">
          {(f) => (
            <Select value={collection} onChange={(e) => setCollection(e.target.value)} disabled={collections.isPending} {...f}>
              {!(collections.data ?? []).some((c) => c.slug === collection) && <option value={collection}>{collection} (not active)</option>}
              {(collections.data ?? []).map((c) => <option key={c.slug} value={c.slug}>{c.title} ({c.productCount} products)</option>)}
            </Select>
          )}
        </Field>
        <Field label="Products shown" hint="1 to 24.">{(f) => <Input type="number" min={1} max={24} value={limit} onChange={(e) => setLimit(e.target.value)} {...f} />}</Field>
        {save.isError && <p role="alert" className="text-caption text-pink-600">{errorText(save.error)}</p>}
      </div>
    </Modal>
  );
}

/** Which homepage blocks show, and in what order. */
export default function Sections() {
  const [editing, setEditing] = useState(null);
  const query = useAdminGet('homepage-sections', '/admin/cms/homepage-sections');
  const toggle = useAction((s) => request(`/admin/cms/homepage-sections/${s.id}`, { method: 'PATCH', body: { isVisible: !s.isVisible } }), { success: (_r, s) => `${s.title} ${s.isVisible ? 'hidden' : 'shown'}.`, invalidate: ['homepage-sections'] });
  const reorder = useAction((ids) => request('/admin/cms/homepage-sections/order', { method: 'PUT', body: { ids } }), { success: 'Order saved.', invalidate: ['homepage-sections'] });
  if (query.isPending) return <TableSkeleton />;
  if (query.isError) return <ErrorState description={errorText(query.error)} onRetry={() => query.refetch()} />;
  const list = query.data;
  const move = (i, by) => { const ids = list.map((s) => s.id); [ids[i], ids[i + by]] = [ids[i + by], ids[i]]; reorder.mutate(ids); };
  return (
    <>
      <p className="mb-3 text-small text-brown-muted">The homepage shows these blocks top to bottom. Hidden blocks are skipped.</p>
      <ol className="card divide-y divide-line">
        {list.map((s, i) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-small">
            <span><span className="mr-2 text-brown-muted">{i + 1}.</span><strong className="text-brown">{s.title}</strong>{s.subtitle && <span className="text-brown-muted"> · {s.subtitle}</span>}{s.configurable && <span className="text-brown-muted"> · {s.config.collection}, {s.config.limit} products</span>}{!s.isVisible && <Badge className="ml-2">Hidden</Badge>}</span>
            <span className="flex gap-1">
              <Button size="sm" variant="ghost" aria-label={`Move ${s.title} up`} disabled={i === 0 || reorder.isPending} onClick={() => move(i, -1)}><ArrowUp className="size-4" aria-hidden="true" /></Button>
              <Button size="sm" variant="ghost" aria-label={`Move ${s.title} down`} disabled={i === list.length - 1 || reorder.isPending} onClick={() => move(i, 1)}><ArrowDown className="size-4" aria-hidden="true" /></Button>
              {s.configurable && <Button size="sm" variant="ghost" aria-label={`Settings for ${s.title}`} onClick={() => setEditing(s)}><Settings2 className="size-4" aria-hidden="true" /></Button>}
              <Button size="sm" variant="neutral" onClick={() => toggle.mutate(s)}>{s.isVisible ? 'Hide' : 'Show'}</Button>
            </span>
          </li>
        ))}
      </ol>
      {editing && <SectionSettings section={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
