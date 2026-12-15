import { ArrowDown, ArrowUp } from 'lucide-react';
import { Badge, Button } from '../../components/ui/controls.jsx';
import { ErrorState, TableSkeleton } from '../../components/ui/feedback.jsx';
import { useAction, useAdminGet } from '../../hooks/useList.js';
import { errorText, request } from '../../lib/api.js';

/** Which homepage blocks show, and in what order. */
export default function Sections() {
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
            <span><span className="mr-2 text-brown-muted">{i + 1}.</span><strong className="text-brown">{s.title}</strong>{s.subtitle && <span className="text-brown-muted"> · {s.subtitle}</span>}{!s.isVisible && <Badge className="ml-2">Hidden</Badge>}</span>
            <span className="flex gap-1">
              <Button size="sm" variant="ghost" aria-label={`Move ${s.title} up`} disabled={i === 0 || reorder.isPending} onClick={() => move(i, -1)}><ArrowUp className="size-4" aria-hidden="true" /></Button>
              <Button size="sm" variant="ghost" aria-label={`Move ${s.title} down`} disabled={i === list.length - 1 || reorder.isPending} onClick={() => move(i, 1)}><ArrowDown className="size-4" aria-hidden="true" /></Button>
              <Button size="sm" variant="neutral" onClick={() => toggle.mutate(s)}>{s.isVisible ? 'Hide' : 'Show'}</Button>
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}
