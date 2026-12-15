import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Calculator, Plus } from 'lucide-react';
import { useCan } from '../../auth/authStore.js';
import { Badge, Button, Field, Input, Select } from '../../components/ui/controls.jsx';
import { DataTable, FilterBar, FilterSelect, PageHeader, SearchInput, Section, StatCard, Tabs } from '../../components/ui/data.jsx';
import { EmptyState, ErrorState, Modal, TableSkeleton } from '../../components/ui/feedback.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { useAction, useAdminGet, useAdminList, useUrlFilters } from '../../hooks/useList.js';
import { errorText, fieldErrors, request } from '../../lib/api.js';
import { count, formatDate, formatDateTime, label, money, toPaise } from '../../lib/format.js';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const monthStart = () => `${today().slice(0, 8)}01`;
const DEFAULTS = { tab: '', q: '', status: '', page: '1', from: '', to: '' };
const orderLink = (id, n) => <Link to={`/orders/${id}`} className="text-pink underline underline-offset-4">{n}</Link>;

function Payments({ f, set }) {
  const query = useAdminList('payments', '/admin/finance/payments', { q: f.q, status: f.status, from: f.from, to: f.to, page: f.page, pageSize: 25 });
  return (
    <>
      <FilterBar>
        <SearchInput label="Search by order or payment ID" value={f.q} onChange={(v) => set('q', v)} />
        <FilterSelect label="Status" value={f.status} onChange={(v) => set('status', v)} options={[['', 'All'], ['CAPTURED', 'Captured'], ['AUTHORIZED', 'Authorised'], ['PENDING', 'Pending'], ['FAILED', 'Failed'], ['CANCELLED', 'Cancelled']]} />
        <label className="flex items-center gap-2 text-small">From<Input type="date" value={f.from} onChange={(e) => set('from', e.target.value)} className="min-h-9 w-auto" /></label>
        <label className="flex items-center gap-2 text-small">To<Input type="date" value={f.to} onChange={(e) => set('to', e.target.value)} className="min-h-9 w-auto" /></label>
      </FilterBar>
      <DataTable caption="Payment transactions" query={query} onPage={(p) => set('page', p)} emptyTitle="No payments" emptyDescription="Payments appear once checkout and a payment gateway are live."
        columns={[
          { key: 'd', header: 'Date', render: (p) => formatDateTime(p.capturedAt ?? p.createdAt) },
          { key: 'o', header: 'Order', render: (p) => orderLink(p.orderId, p.orderNumber) },
          { key: 'm', header: 'Method', render: (p) => `${p.provider}${p.method ? ` · ${p.method}` : ''}` },
          { key: 'r', header: 'Reference', render: (p) => p.providerPaymentId ?? '—' },
          { key: 's', header: 'Status', render: (p) => <><StatusBadge status={p.status} />{p.failureReason && <span className="block text-caption text-pink-600">{p.failureReason}</span>}</> },
          { key: 'a', header: 'Amount', render: (p) => money(p.amountMinor) },
        ]} />
    </>
  );
}

const ruleSchema = z.object({
  name: z.string().trim().min(3, 'At least 3 characters.'), scope: z.enum(['GLOBAL', 'CATEGORY', 'SELLER']), categoryId: z.string(), sellerId: z.string(),
  rate: z.coerce.number().min(0).max(100, 'At most 100%.'), fixed: z.string(), priority: z.coerce.number().int().min(0).max(1000),
  effectiveFrom: z.string().min(1, 'Choose a start date.'), effectiveTo: z.string(), basis: z.enum(['ITEM_PRICE_AFTER_DISCOUNT', 'ITEM_PRICE']),
}).refine((v) => v.scope !== 'CATEGORY' || v.categoryId, { message: 'Choose a category.', path: ['categoryId'] })
  .refine((v) => v.scope !== 'SELLER' || v.sellerId, { message: 'Choose a seller.', path: ['sellerId'] })
  .refine((v) => !v.effectiveTo || v.effectiveTo > v.effectiveFrom, { message: 'The end must be after the start.', path: ['effectiveTo'] });

function RuleEditor({ rule, onClose }) {
  const categories = useAdminGet(['taxonomy', 'category'], '/admin/categories');
  const sellers = useAdminList('sellers-approved', '/admin/sellers', { applicationStatus: 'APPROVED', pageSize: 100 });
  const { register, control, handleSubmit, formState: { errors } } = useForm({
    resolver: zodResolver(ruleSchema),
    defaultValues: {
      name: rule?.name ?? '', scope: rule?.scope ?? 'GLOBAL', categoryId: rule?.categoryId ?? '', sellerId: rule?.sellerId ?? '', rate: rule ? rule.rateBps / 100 : 10,
      fixed: rule ? String(rule.fixedFeeMinor / 100) : '0', priority: rule?.priority ?? 0, effectiveFrom: rule?.effectiveFrom?.slice(0, 10) ?? today(),
      effectiveTo: rule?.effectiveTo?.slice(0, 10) ?? '', basis: rule?.basis ?? 'ITEM_PRICE_AFTER_DISCOUNT',
    },
  });
  const scope = useWatch({ control, name: 'scope' });
  const save = useAction((body) => request(rule ? `/admin/finance/commission-rules/${rule.id}` : '/admin/finance/commission-rules', { method: rule ? 'PATCH' : 'POST', body }), {
    success: 'Commission rule saved.', invalidate: ['commission-rules'], onSuccess: onClose,
  });
  const server = fieldErrors(save.error);
  const submit = handleSubmit((v) => save.mutate({
    name: v.name, scope: v.scope, categoryId: v.scope === 'CATEGORY' ? v.categoryId : null, sellerId: v.scope === 'SELLER' ? v.sellerId : null,
    rateBps: Math.round(v.rate * 100), fixedFeeMinor: toPaise(v.fixed) ?? 0, priority: v.priority, basis: v.basis,
    effectiveFrom: new Date(`${v.effectiveFrom}T00:00:00+05:30`).toISOString(), effectiveTo: v.effectiveTo ? new Date(`${v.effectiveTo}T00:00:00+05:30`).toISOString() : null,
  }));
  return (
    <Modal open onClose={onClose} title={rule ? 'Edit commission rule' : 'New commission rule'}
      footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={submit} loading={save.isPending}>Save rule</Button></div>}>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit} noValidate>
        <Field className="sm:col-span-2" label="Name" required error={errors.name?.message ?? server.name}>{(f) => <Input {...register('name')} {...f} />}</Field>
        <Field label="Applies to">{(f) => <Select {...register('scope')} {...f}><option value="GLOBAL">Everything (default)</option><option value="CATEGORY">A category</option><option value="SELLER">A seller</option></Select>}</Field>
        {scope === 'CATEGORY' && <Field label="Category" error={errors.categoryId?.message ?? server.categoryId}>{(f) => <Select {...register('categoryId')} {...f}><option value="">Choose…</option>{(categories.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}</Field>}
        {scope === 'SELLER' && <Field label="Seller" error={errors.sellerId?.message ?? server.sellerId}>{(f) => <Select {...register('sellerId')} {...f}><option value="">Choose…</option>{(sellers.data?.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.displayName}</option>)}</Select>}</Field>}
        <Field label="Commission (%)" error={errors.rate?.message ?? server.rateBps}>{(f) => <Input type="number" step="0.01" min="0" max="100" {...register('rate')} {...f} />}</Field>
        <Field label="Fixed fee per unit (₹)" error={server.fixedFeeMinor}>{(f) => <Input inputMode="decimal" {...register('fixed')} {...f} />}</Field>
        <Field label="Charged on">{(f) => <Select {...register('basis')} {...f}><option value="ITEM_PRICE_AFTER_DISCOUNT">Price after discount</option><option value="ITEM_PRICE">List price</option></Select>}</Field>
        <Field label="Priority" hint="Higher wins between rules of the same kind">{(f) => <Input type="number" min="0" {...register('priority')} {...f} />}</Field>
        <Field label="From" error={errors.effectiveFrom?.message}>{(f) => <Input type="date" {...register('effectiveFrom')} {...f} />}</Field>
        <Field label="Until" error={errors.effectiveTo?.message ?? server.effectiveTo} hint="Empty: no end">{(f) => <Input type="date" {...register('effectiveTo')} {...f} />}</Field>
        {save.error && !Object.keys(server).length && <p role="alert" className="text-small text-pink-600 sm:col-span-2">{errorText(save.error)}</p>}
      </form>
    </Modal>
  );
}

function Commissions({ f, set }) {
  const can = useCan();
  const rules = useAdminGet('commission-rules', '/admin/finance/commission-rules');
  const entries = useAdminList('commissions', '/admin/finance/commissions', { status: f.status, page: f.page, pageSize: 25 });
  const [editing, setEditing] = useState(null);
  const compute = useAction(() => request('/admin/finance/commissions/compute', { method: 'POST' }), {
    success: (r) => `${r.created} new earnings, ${r.madeEligible} now settleable, ${r.voided} voided.${r.unpriced ? ` ${r.unpriced} delivered items have no matching rule.` : ''}`,
    invalidate: ['commissions'],
  });
  return (
    <div className="space-y-5">
      <Section title="Commission rules" actions={can('commissions.manage') && <Button size="sm" leftIcon={Plus} onClick={() => setEditing({})}>New rule</Button>}>
        <p className="mb-3 text-small text-brown-muted">Rates are the client’s decision: nothing is charged until a rule exists. A seller rule beats a category rule, which beats the default.</p>
        {rules.isPending && <TableSkeleton rows={3} />}
        {rules.isError && <ErrorState description={errorText(rules.error)} onRetry={() => rules.refetch()} />}
        {rules.data && (rules.data.length === 0 ? <EmptyState title="No commission rules yet" description="Add a default rule to start calculating commissions." /> : (
          <table className="table-base">
            <thead><tr><th scope="col">Rule</th><th scope="col">Applies to</th><th scope="col">Rate</th><th scope="col">In effect</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{rules.data.map((r) => (
              <tr key={r.id}><th scope="row" className="font-normal">{r.name}{!r.isActive && <Badge className="ml-2">Off</Badge>}</th>
                <td>{r.scope === 'GLOBAL' ? 'Everything' : r.categoryName ?? r.sellerName}</td>
                <td>{r.rateBps / 100}%{r.fixedFeeMinor ? ` + ${money(r.fixedFeeMinor)}/unit` : ''}</td>
                <td>{formatDate(r.effectiveFrom)} – {r.effectiveTo ? formatDate(r.effectiveTo) : 'no end'}</td>
                <td>{can('commissions.manage') && <Button size="sm" variant="neutral" onClick={() => setEditing(r)}>Edit</Button>}</td></tr>
            ))}</tbody>
          </table>
        ))}
      </Section>
      <Section title="Earnings" actions={can('commissions.manage') && <Button size="sm" leftIcon={Calculator} loading={compute.isPending} onClick={() => compute.mutate()}>Calculate commissions</Button>}>
        <p className="mb-3 text-small text-brown-muted">Delivered items earn the seller their price minus commission. Earnings become settleable after the returns window (Settings › Marketplace).</p>
        <FilterBar><FilterSelect label="Status" value={f.status} onChange={(v) => set('status', v)} options={[['', 'All'], ['PENDING', 'In returns window'], ['ELIGIBLE', 'Settleable'], ['SETTLED', 'Settled'], ['VOID', 'Void']]} /></FilterBar>
        <DataTable caption="Commission entries" query={entries} onPage={(p) => set('page', p)} emptyTitle="No earnings yet"
          columns={[
            { key: 'i', header: 'Item', render: (e) => <>{e.item}<span className="block text-caption">{orderLink(e.orderId, e.orderNumber)} · {e.seller}</span></> },
            { key: 'g', header: 'Gross', render: (e) => money(e.grossMinor) },
            { key: 'c', header: 'Commission', render: (e) => <>{money(e.commissionMinor)}<span className="block text-caption text-brown-muted">{e.rule?.name}</span></> },
            { key: 'n', header: 'Seller gets', render: (e) => money(e.netMinor) },
            { key: 's', header: 'Status', render: (e) => <><StatusBadge status={e.status} />{e.status === 'PENDING' && <span className="block text-caption text-brown-muted">from {formatDate(e.eligibleAt)}</span>}</> },
          ]} />
      </Section>
      {editing && <RuleEditor rule={editing.id ? editing : null} onClose={() => setEditing(null)} />}
    </div>
  );
}

function Settlements({ f, set }) {
  const can = useCan();
  const query = useAdminList('settlements', '/admin/finance/settlements', { status: f.status, page: f.page, pageSize: 25 });
  const [open, setOpen] = useState(false);
  const [range, setRange] = useState({ periodStart: monthStart(), periodEnd: today() });
  const generate = useAction(() => request('/admin/finance/settlements/generate', { method: 'POST', body: range }), {
    success: (r) => (r.created ? `${r.created} draft settlement${r.created > 1 ? 's' : ''} created.` : 'Nothing to settle in that period.'), invalidate: ['settlements'], onSuccess: () => setOpen(false),
  });
  return (
    <>
      <FilterBar>
        <FilterSelect label="Status" value={f.status} onChange={(v) => set('status', v)} options={[['', 'All'], ['DRAFT', 'Draft'], ['APPROVED', 'Approved'], ['PAID', 'Paid'], ['CANCELLED', 'Cancelled']]} />
        {can('settlements.approve') && <Button size="sm" leftIcon={Plus} onClick={() => setOpen(true)}>Generate settlements</Button>}
      </FilterBar>
      <DataTable caption="Seller settlements" query={query} onPage={(p) => set('page', p)} emptyTitle="No settlements yet"
        columns={[
          { key: 'n', header: 'Settlement', render: (s) => <Link to={`/finance/settlements/${s.id}`} className="font-medium text-pink underline underline-offset-4">{s.settlementNumber}</Link> },
          { key: 's', header: 'Seller', render: (s) => s.seller },
          { key: 'p', header: 'Period', render: (s) => `${formatDate(s.periodStart)} – ${formatDate(s.periodEnd)}` },
          { key: 'i', header: 'Items', render: (s) => count(s.items) },
          { key: 'a', header: 'To pay', render: (s) => money(s.netMinor) },
          { key: 'st', header: 'Status', render: (s) => <StatusBadge status={s.status} /> },
        ]} />
      <Modal open={open} onClose={() => setOpen(false)} size="sm" title="Generate settlements"
        footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button loading={generate.isPending} onClick={() => generate.mutate()}>Generate</Button></div>}>
        <p className="mb-3 text-small text-brown-muted">One draft per seller with settleable earnings in the period. Someone else must approve each one.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="From">{(fp) => <Input type="date" value={range.periodStart} onChange={(e) => setRange((r) => ({ ...r, periodStart: e.target.value }))} {...fp} />}</Field>
          <Field label="To">{(fp) => <Input type="date" value={range.periodEnd} onChange={(e) => setRange((r) => ({ ...r, periodEnd: e.target.value }))} {...fp} />}</Field>
        </div>
        {generate.error && <p role="alert" className="mt-2 text-small text-pink-600">{errorText(generate.error)}</p>}
      </Modal>
    </>
  );
}

function Payouts({ f, set }) {
  const query = useAdminList('payouts', '/admin/finance/payouts', { status: f.status, page: f.page, pageSize: 25 });
  return (
    <DataTable caption="Payout history" query={query} onPage={(p) => set('page', p)} emptyTitle="No payouts yet"
      columns={[
        { key: 'd', header: 'Paid', render: (p) => formatDateTime(p.completedAt ?? p.initiatedAt) },
        { key: 's', header: 'Seller', render: (p) => p.seller },
        { key: 'n', header: 'Settlement', render: (p) => <Link to={`/finance/settlements/${p.settlementId}`} className="text-pink underline underline-offset-4">{p.settlementNumber}</Link> },
        { key: 'u', header: 'UTR', render: (p) => p.utr ?? '—' },
        { key: 'b', header: 'By', render: (p) => p.initiatedBy ?? '—' },
        { key: 'st', header: 'Status', render: (p) => <StatusBadge status={p.status} /> },
        { key: 'a', header: 'Amount', render: (p) => money(p.amountMinor) },
      ]} />
  );
}

const EXCEPTIONS = {
  PAID_WITHOUT_CAPTURE: 'Marked paid, but no captured payment', AMOUNT_MISMATCH: 'Captured amount differs from the order total',
  CANCELLED_NOT_REFUNDED: 'Cancelled, but not fully refunded', REFUND_OPEN: 'Refund still open',
};
function Reconciliation({ f, set }) {
  const from = f.from || monthStart();
  const to = f.to || today();
  const query = useAdminGet(['reconciliation', from, to], `/admin/finance/reconciliation?from=${from}&to=${to}`);
  const r = query.data;
  return (
    <>
      <FilterBar>
        <label className="flex items-center gap-2 text-small">From<Input type="date" value={from} onChange={(e) => set('from', e.target.value)} className="min-h-9 w-auto" /></label>
        <label className="flex items-center gap-2 text-small">To<Input type="date" value={to} onChange={(e) => set('to', e.target.value)} className="min-h-9 w-auto" /></label>
        <Link to={`/reports?report=reconciliation&from=${from}&to=${to}`} className="text-small text-pink underline underline-offset-4">Export</Link>
      </FilterBar>
      {query.isPending && <TableSkeleton rows={3} />}
      {query.isError && <ErrorState description={errorText(query.error)} onRetry={() => query.refetch()} />}
      {r && (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Orders placed" value={money(r.orderValueMinor)} hint={`${count(r.orders)} orders`} />
            <StatCard label="Payments captured" value={money(r.capturedMinor)} />
            <StatCard label="Refunded" value={money(r.refundedMinor)} />
            <StatCard label="Net collected" value={money(r.netCollectedMinor)} />
            <StatCard label="Cash on delivery to collect" value={money(r.codOutstandingMinor)} />
            <StatCard label="Commission earned" value={money(r.commissionMinor)} />
            <StatCard label="Paid to sellers" value={money(r.paidOutMinor)} />
            <StatCard label="Exceptions" value={count(r.exceptions.length)} tone={r.exceptions.length ? 'alert' : undefined} />
          </div>
          <Section title="Exceptions to check">
            {r.exceptions.length === 0 ? <p className="text-small text-brown-muted">Everything reconciles for this period.</p> : (
              <table className="table-base">
                <thead><tr><th scope="col">Order</th><th scope="col">Problem</th><th scope="col">Expected</th><th scope="col">Actual</th></tr></thead>
                <tbody>{r.exceptions.map((e) => <tr key={`${e.kind}-${e.orderId}`}><th scope="row" className="font-normal">{orderLink(e.orderId, e.orderNumber)}</th><td>{EXCEPTIONS[e.kind] ?? label(e.kind)}</td><td>{money(e.expectedMinor)}</td><td>{money(e.actualMinor)}</td></tr>)}</tbody>
              </table>
            )}
          </Section>
        </div>
      )}
    </>
  );
}

const TABS = [
  ['payments', 'Payments', ['payments.view'], Payments], ['commissions', 'Commissions', ['commissions.view'], Commissions],
  ['settlements', 'Settlements', ['settlements.view'], Settlements], ['payouts', 'Payouts', ['settlements.view'], Payouts],
  ['reconciliation', 'Reconciliation', ['payments.reconcile'], Reconciliation],
];

export default function FinancePage() {
  const can = useCan();
  const [f, set] = useUrlFilters(DEFAULTS);
  const tabs = TABS.filter(([, , perms]) => perms.some((p) => can(p)));
  const active = tabs.find(([k]) => k === f.tab) ?? tabs[0];
  if (!active) return <EmptyState title="No finance access" />;
  const View = active[3];
  return (
    <>
      <PageHeader title="Finance" description="Payments, commissions, seller settlements, payouts and reconciliation. Amounts in rupees; dates India time." />
      <Tabs label="Finance areas" value={active[0]} onChange={(v) => set({ tab: v, status: '', q: '' })} tabs={tabs.map(([k, l]) => [k, l])} />
      <View key={active[0]} f={f} set={set} />
    </>
  );
}

