import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Badge from '../../components/ui/Badge.jsx';
import Button from '../../components/ui/Button.jsx';
import Checkbox from '../../components/ui/Checkbox.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import Modal from '../../components/ui/Modal.jsx';
import Select from '../../components/ui/Select.jsx';
import { Skeleton } from '../../components/ui/Skeleton.jsx';
import { useToast } from '../../components/ui/toast/useToast.js';
import { errorText } from '../../features/auth/helpers.js';
import {
  adjustStock, markAlertsRead, setThreshold, useInventoryMutation, useMovements, useSellerInventory, useStockAlerts,
} from '../../features/catalogue/catalogueApi.js';
import { MOVEMENT_LABELS, PRODUCT_STATUS } from '../../features/catalogue/labels.js';
import { Pager, SellerPage } from '../../features/catalogue/PortalShell.jsx';
import { fieldErrorsOf } from '../../features/catalogue/helpers.js';
import { formatDateTime } from '../../lib/format.js';

const TYPES = [
  ['RECEIPT', 'Add stock (made or received)'],
  ['RETURN', 'Returned item back in stock'],
  ['DAMAGE', 'Remove damaged or lost items'],
  ['ADJUSTMENT', 'Stock count (set the exact number)'],
];

function AdjustDialog({ row, onClose }) {
  const toast = useToast();
  const [type, setType] = useState('RECEIPT');
  const [quantity, setQuantity] = useState('');
  const [note, setNote] = useState('');
  const adjust = useInventoryMutation((body) => adjustStock(row.variantId, body));
  const errors = fieldErrorsOf(adjust.error);
  const counting = type === 'ADJUSTMENT';
  return (
    <Modal open onClose={onClose} title={`Change stock: ${row.product.title}`} size="sm">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const n = Number(quantity);
          adjust.mutate(
            { type, ...(counting ? { setOnHand: n } : { quantity: n }), ...(note.trim() && { note: note.trim() }) },
            { onSuccess: (r) => { toast.success(`Stock is now ${r.onHand} (${r.available} available).`); onClose(); } },
          );
        }}
      >
        <p className="text-small text-brown-muted">{row.sku} · on hand {row.onHand}, held for buyers {row.reserved}, available {row.available}</p>
        <FormField label="What happened?">{(f) => <Select value={type} onChange={(e) => setType(e.target.value)} {...f}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</FormField>
        <FormField label={counting ? 'Units you counted' : 'How many units'} required error={errors.quantity ?? errors.setOnHand}>
          {(f) => <Input type="number" min={counting ? 0 : 1} value={quantity} onChange={(e) => setQuantity(e.target.value)} {...f} />}
        </FormField>
        <FormField label="Note" required={counting} error={errors.note} hint={counting ? 'Why the number changed, e.g. monthly count' : 'Optional'}>
          {(f) => <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} {...f} />}
        </FormField>
        {adjust.error && !Object.keys(errors).length && <p role="alert" className="text-small text-pink-600">{errorText(adjust.error)}</p>}
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={adjust.isPending}>Save</Button></div>
      </form>
    </Modal>
  );
}

function MovementsDialog({ row, onClose }) {
  const [page, setPage] = useState(1);
  const query = useMovements(row.variantId, page);
  return (
    <Modal open onClose={onClose} title={`Stock history: ${row.sku}`} size="md">
      {query.isPending && <Skeleton className="h-32" />}
      {query.isError && <ErrorState title="We could not load the history" description={errorText(query.error)} onRetry={() => query.refetch()} />}
      {query.data && (
        <table className="w-full text-small">
          <caption className="sr-only">Stock movements, newest first</caption>
          <thead className="text-left text-brown"><tr><th scope="col" className="p-2">When</th><th scope="col" className="p-2">What</th><th scope="col" className="p-2">Change</th><th scope="col" className="p-2">On hand</th></tr></thead>
          <tbody className="divide-y divide-line">
            {query.data.data.map((m) => (
              <tr key={m.id}>
                <td className="p-2 text-brown-muted">{formatDateTime(m.createdAt)}</td>
                <td className="p-2">{MOVEMENT_LABELS[m.type] ?? m.type}{m.note && <span className="block text-caption text-brown-muted">{m.note}</span>}{m.by && <span className="block text-caption text-brown-muted">{m.by}</span>}</td>
                <td className="p-2">{m.delta > 0 ? `+${m.delta}` : m.delta}</td>
                <td className="p-2">{m.onHandAfter}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Pager pagination={query.data?.meta?.pagination} page={page} onPage={setPage} />
    </Modal>
  );
}

function ThresholdInput({ row }) {
  const toast = useToast();
  const [value, setValue] = useState(String(row.lowStockThreshold));
  const save = useInventoryMutation((n) => setThreshold(row.variantId, n));
  const changed = Number(value) !== row.lowStockThreshold && value !== '';
  return (
    <div className="flex items-center gap-1.5">
      <Input aria-label={`Low-stock alert level for ${row.sku}`} type="number" min="0" max="1000" className="w-20" value={value} onChange={(e) => setValue(e.target.value)} />
      {changed && <Button size="sm" variant="neutral" loading={save.isPending} onClick={() => save.mutate(Number(value), { onSuccess: () => toast.success('Alert level saved.'), onError: (e) => toast.error(errorText(e)) })}>Save</Button>}
    </div>
  );
}

function Alerts() {
  const alerts = useStockAlerts();
  const read = useInventoryMutation(() => markAlertsRead());
  const unread = alerts.data?.notifications.filter((n) => !n.read) ?? [];
  if (!unread.length) return null;
  return (
    <section aria-labelledby="alerts-title" className="rounded-lg border border-marigold/40 bg-marigold-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="alerts-title" className="font-medium text-brown">Stock alerts</h2>
        <Button size="sm" variant="neutral" loading={read.isPending} onClick={() => read.mutate(undefined, { onSuccess: () => alerts.refetch() })}>Mark all read</Button>
      </div>
      <ul className="mt-2 space-y-1 text-small">{unread.slice(0, 8).map((n) => <li key={n.id}><strong>{n.subject}</strong> · {n.body} <span className="text-brown-muted">({formatDateTime(n.createdAt)})</span></li>)}</ul>
    </section>
  );
}

function Inventory() {
  const [params, setParams] = useSearchParams();
  const [filters, setFilters] = useState({ q: '', lowStock: params.get('lowStock') === 'true', page: 1 });
  const query = useSellerInventory({ ...filters, lowStock: filters.lowStock ? 'true' : undefined });
  const [adjusting, setAdjusting] = useState(null);
  const [history, setHistory] = useState(null);

  return (
    <div className="space-y-6">
      <Alerts />
      <form role="search" aria-label="Filter stock" className="flex flex-wrap items-end gap-4" onSubmit={(e) => e.preventDefault()}>
        <FormField label="Search by product or SKU" className="w-full max-w-sm">{(f) => <Input value={filters.q} onChange={(e) => setFilters((x) => ({ ...x, q: e.target.value, page: 1 }))} {...f} />}</FormField>
        <Checkbox label="Low stock only" checked={filters.lowStock} onChange={(e) => { setFilters((x) => ({ ...x, lowStock: e.target.checked, page: 1 })); setParams(e.target.checked ? { lowStock: 'true' } : {}); }} />
      </form>
      <p className="text-small text-brown-muted">“Held” units are in a buyer’s checkout and cannot be removed. You get an alert when available stock falls to the alert level.</p>

      {query.isPending && <Skeleton className="h-48 rounded-lg" />}
      {query.isError && <ErrorState title="We could not load your stock" description={errorText(query.error)} onRetry={() => query.refetch()} />}
      {query.data && (query.data.data.length === 0 ? <p className="rounded-lg border border-line bg-white p-5 text-brown-muted">{filters.lowStock ? 'Nothing is low on stock.' : 'No stock to show yet. Add a product first.'}</p> : (
        <div className="overflow-x-auto rounded-lg border border-line bg-white shadow-card">
          <table className="w-full text-left text-small">
            <caption className="sr-only">Stock per variant, lowest first</caption>
            <thead className="border-b border-line bg-brown-50 text-brown">
              <tr><th scope="col" className="p-3">Product</th><th scope="col" className="p-3">On hand</th><th scope="col" className="p-3">Held</th><th scope="col" className="p-3">Available</th><th scope="col" className="p-3">Alert at</th><th scope="col" className="p-3"><span className="sr-only">Actions</span></th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {query.data.data.map((row) => (
                <tr key={row.variantId} className={row.isActive ? undefined : 'opacity-60'}>
                  <th scope="row" className="p-3 font-medium">
                    <Link to={`/seller/products/${row.product.id}`} className="text-pink underline underline-offset-4">{row.product.title}</Link>
                    <span className="block text-caption font-normal text-brown-muted">{[row.variantTitle, row.sku].filter(Boolean).join(' · ')}</span>
                    <Badge size="sm" tone={PRODUCT_STATUS[row.product.status]?.tone}>{PRODUCT_STATUS[row.product.status]?.label}</Badge>
                  </th>
                  <td className="p-3">{row.onHand}</td>
                  <td className="p-3">{row.reserved}</td>
                  <td className="p-3">{row.madeToOrder ? 'Made to order' : row.available}{row.lowStock && <span className="block text-caption font-medium text-marigold-text">Low stock</span>}</td>
                  <td className="p-3"><ThresholdInput key={`${row.variantId}-${row.lowStockThreshold}`} row={row} /></td>
                  <td className="p-3">
                    <div className="flex flex-wrap gap-1.5">
                      <Button size="sm" onClick={() => setAdjusting(row)}>Change stock</Button>
                      <Button size="sm" variant="neutral" onClick={() => setHistory(row)}>History</Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      <Pager pagination={query.data?.meta?.pagination} page={filters.page} onPage={(page) => setFilters((x) => ({ ...x, page }))} />
      {adjusting && <AdjustDialog row={adjusting} onClose={() => setAdjusting(null)} />}
      {history && <MovementsDialog row={history} onClose={() => setHistory(null)} />}
    </div>
  );
}

export default function SellerInventoryPage() {
  return (
    <SellerPage title="Stock" description="Add stock, record damage, count your shelves and see every change." permission="seller_inventory.manage">
      <Inventory />
    </SellerPage>
  );
}
