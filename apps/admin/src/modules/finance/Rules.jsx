import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Calculator, History, Plus } from 'lucide-react';
import { useAuth, useCan } from '../../auth/authStore.js';
import { Badge, Button, Field, Input, Select } from '../../components/ui/controls.jsx';
import { DetailList, Section } from '../../components/ui/data.jsx';
import { ConfirmDialog, EmptyState, ErrorState, Modal, TableSkeleton } from '../../components/ui/feedback.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { useAction, useAdminGet, useAdminList } from '../../hooks/useList.js';
import { errorText, fieldErrors, request } from '../../lib/api.js';
import { formatDate, formatDateTime, label, money, toPaise } from '../../lib/format.js';
import { BASIS } from './labels.js';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const tomorrow = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + 86_400_000));
const istMidnight = (d) => new Date(`${d}T00:00:00+05:30`).toISOString();
const rate = (r) => `${r.rateBps / 100}%${r.fixedFeeMinor ? ` + ${money(r.fixedFeeMinor)}/unit` : ''}`;
const target = (r) => (r.scope === 'GLOBAL' ? 'Everything (default)' : r.scope === 'CATEGORY' ? `Category: ${r.categoryName}` : `Seller: ${r.sellerName}`);

const ruleSchema = z.object({
  name: z.string().trim().min(3, 'At least 3 characters.'), scope: z.enum(['GLOBAL', 'CATEGORY', 'SELLER']), categoryId: z.string(), sellerId: z.string(),
  rate: z.coerce.number().min(0).max(100, 'At most 100%.'), fixed: z.string(), priority: z.coerce.number().int().min(0).max(1000),
  effectiveFrom: z.string().min(1, 'Choose a start date.'), effectiveTo: z.string(), basis: z.enum(['ITEM_PRICE_AFTER_DISCOUNT', 'ITEM_PRICE', 'ITEM_PRICE_EXCL_GST']),
}).refine((v) => v.scope !== 'CATEGORY' || v.categoryId, { message: 'Choose a category.', path: ['categoryId'] })
  .refine((v) => v.scope !== 'SELLER' || v.sellerId, { message: 'Choose a seller.', path: ['sellerId'] })
  .refine((v) => !v.effectiveTo || v.effectiveTo > v.effectiveFrom, { message: 'The end must be after the start.', path: ['effectiveTo'] });

/** New rule, edit of a proposal, or a new version of an approved rule (same target, new terms from a later date). */
function RuleEditor({ rule, mode, onClose }) {
  const categories = useAdminGet(['taxonomy', 'category'], '/admin/categories');
  const sellers = useAdminList('sellers-approved', '/admin/sellers', { applicationStatus: 'APPROVED', pageSize: 100 });
  const version = mode === 'version';
  const { register, control, handleSubmit, formState: { errors } } = useForm({
    resolver: zodResolver(ruleSchema),
    defaultValues: {
      name: rule?.name ?? '', scope: rule?.scope ?? 'GLOBAL', categoryId: rule?.categoryId ?? '', sellerId: rule?.sellerId ?? '', rate: rule ? rule.rateBps / 100 : 10,
      fixed: rule ? String(rule.fixedFeeMinor / 100) : '0', priority: rule?.priority ?? 0,
      effectiveFrom: version ? tomorrow() : rule?.effectiveFrom?.slice(0, 10) ?? today(),
      effectiveTo: version ? '' : rule?.effectiveTo?.slice(0, 10) ?? '', basis: rule?.basis ?? 'ITEM_PRICE_AFTER_DISCOUNT',
    },
  });
  const scope = useWatch({ control, name: 'scope' });
  const save = useAction((body) => request(rule ? `/admin/finance/commission-rules/${rule.id}` : '/admin/finance/commission-rules', { method: rule ? 'PATCH' : 'POST', body }), {
    success: version ? 'New version sent for approval.' : rule ? 'Proposal updated.' : 'Rule proposed. Someone else must approve it before it applies.',
    invalidate: ['commission-rules', 'finance-overview'], onSuccess: onClose,
  });
  const server = fieldErrors(save.error);
  const submit = handleSubmit((v) => {
    const terms = {
      name: v.name, rateBps: Math.round(v.rate * 100), fixedFeeMinor: toPaise(v.fixed) ?? 0, priority: v.priority, basis: v.basis,
      effectiveFrom: istMidnight(v.effectiveFrom), effectiveTo: v.effectiveTo ? istMidnight(v.effectiveTo) : null,
    };
    save.mutate(version ? terms : { ...terms, scope: v.scope, categoryId: v.scope === 'CATEGORY' ? v.categoryId : null, sellerId: v.scope === 'SELLER' ? v.sellerId : null });
  });
  const title = version ? `Change “${rule.name}”` : rule ? 'Edit proposal' : 'Propose a commission rule';
  return (
    <Modal open onClose={onClose} title={title}
      footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={submit} loading={save.isPending}>{version ? 'Send for approval' : rule ? 'Save proposal' : 'Propose rule'}</Button></div>}>
      <p className="mb-4 rounded-md bg-gold-50 p-3 text-small">
        {version
          ? 'Approved rules never change. These terms become a new version that replaces the current one from its start date, once someone else approves it.'
          : 'Rates are a business decision. A rule applies only after someone other than you approves it.'}
      </p>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit} noValidate>
        <Field className="sm:col-span-2" label="Name" required error={errors.name?.message ?? server.name}>{(f) => <Input {...register('name')} {...f} />}</Field>
        {!version && <Field label="Applies to" error={server.scope}>{(f) => <Select {...register('scope')} {...f}><option value="GLOBAL">Everything (default)</option><option value="CATEGORY">A category</option><option value="SELLER">A seller (negotiated rate)</option></Select>}</Field>}
        {!version && scope === 'CATEGORY' && <Field label="Category" error={errors.categoryId?.message ?? server.categoryId}>{(f) => <Select {...register('categoryId')} {...f}><option value="">Choose…</option>{(categories.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}</Field>}
        {!version && scope === 'SELLER' && <Field label="Seller" error={errors.sellerId?.message ?? server.sellerId}>{(f) => <Select {...register('sellerId')} {...f}><option value="">Choose…</option>{(sellers.data?.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.displayName}</option>)}</Select>}</Field>}
        <Field label="Commission (%)" error={errors.rate?.message ?? server.rateBps}>{(f) => <Input type="number" step="0.01" min="0" max="100" {...register('rate')} {...f} />}</Field>
        <Field label="Fixed fee per unit (₹)" error={server.fixedFeeMinor}>{(f) => <Input inputMode="decimal" {...register('fixed')} {...f} />}</Field>
        <Field label="Charged on">{(f) => <Select {...register('basis')} {...f}>{Object.entries(BASIS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}</Field>
        <Field label="Priority" hint="Higher wins between rules of the same kind">{(f) => <Input type="number" min="0" {...register('priority')} {...f} />}</Field>
        <Field label="From" error={errors.effectiveFrom?.message ?? server.effectiveFrom}>{(f) => <Input type="date" {...register('effectiveFrom')} {...f} />}</Field>
        <Field label="Until" error={errors.effectiveTo?.message ?? server.effectiveTo} hint="Empty: no end">{(f) => <Input type="date" {...register('effectiveTo')} {...f} />}</Field>
        {save.error && !Object.keys(server).length && <p role="alert" className="text-small text-pink-600 sm:col-span-2">{errorText(save.error)}</p>}
      </form>
    </Modal>
  );
}

function RuleHistory({ id, onClose }) {
  const query = useAdminGet(['commission-rule-history', id], `/admin/finance/commission-rules/${id}/history`);
  return (
    <Modal open onClose={onClose} title="Rule history" size="lg">
      {query.isPending && <TableSkeleton rows={3} />}
      {query.isError && <ErrorState description={errorText(query.error)} onRetry={() => query.refetch()} />}
      {query.data && (
        <div className="space-y-5">
          <table className="table-base">
            <caption className="sr-only">Versions of this rule</caption>
            <thead><tr><th scope="col">Version</th><th scope="col">Rate</th><th scope="col">In effect</th><th scope="col">Status</th><th scope="col">Items priced</th></tr></thead>
            <tbody>{query.data.versions.map((v) => (
              <tr key={v.id}><th scope="row" className="font-normal">{v.name}<span className="block text-caption text-brown-muted">{BASIS[v.basis]}</span></th><td>{rate(v)}</td>
                <td>{formatDate(v.effectiveFrom)} – {v.effectiveTo ? formatDate(v.effectiveTo) : 'no end'}</td><td><StatusBadge status={v.status} /></td><td>{v.entries}</td></tr>
            ))}</tbody>
          </table>
          <ol className="space-y-2 text-small">
            {query.data.audit.map((a, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-2 border-b border-line pb-2">
                <span><strong>{label(a.action.replace('commission_rule.', ''))}</strong>{a.after?.note ? ` — ${a.after.note}` : ''}</span>
                <span className="text-brown-muted">{a.by ?? 'System'} · {formatDateTime(a.at)}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </Modal>
  );
}

function Preview({ onClose }) {
  const [v, setV] = useState({ price: '1000', quantity: '1', discount: '0', sellerCoupon: false, includePending: true });
  const run = useAction((body) => request('/admin/finance/commission-rules/preview', { method: 'POST', body }));
  const set = (k) => (e) => setV((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const r = run.data;
  return (
    <Modal open onClose={onClose} title="Try the commission calculation"
      footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Close</Button>
        <Button loading={run.isPending} onClick={() => run.mutate({ unitPriceMinor: toPaise(v.price) ?? 0, quantity: Number(v.quantity) || 1, discountMinor: toPaise(v.discount) ?? 0, sellerCoupon: v.sellerCoupon, includePending: v.includePending })}>Calculate</Button></div>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Price per unit (₹)">{(f) => <Input inputMode="decimal" value={v.price} onChange={set('price')} {...f} />}</Field>
        <Field label="Quantity">{(f) => <Input type="number" min="1" value={v.quantity} onChange={set('quantity')} {...f} />}</Field>
        <Field label="Discount (₹)">{(f) => <Input inputMode="decimal" value={v.discount} onChange={set('discount')} {...f} />}</Field>
      </div>
      <div className="mt-3 flex flex-wrap gap-4 text-small">
        <label className="flex items-center gap-2"><input type="checkbox" checked={v.sellerCoupon} onChange={set('sellerCoupon')} />The seller’s own coupon</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={v.includePending} onChange={set('includePending')} />Include rules waiting for approval</label>
      </div>
      <p className="mt-2 text-caption text-brown-muted">Uses the default rules (no seller or category chosen) and today’s date.</p>
      {run.error && <p role="alert" className="mt-3 text-small text-pink-600">{errorText(run.error)}</p>}
      {r && (r.breakdown ? (
        <DetailList className="mt-4" items={[
          ['Rule', `${r.rule.name}${r.rule.pending ? ' (waiting for approval)' : ''} · ${rate(r.rule)} on ${BASIS[r.rule.basis].toLowerCase()}`],
          ['Customer pays', money(r.customerPaysMinor)], ['Gross product value', money(r.breakdown.grossMinor)],
          ['Seller-funded discount', money(r.breakdown.discountMinor)], ['Platform-funded discount', money(r.breakdown.platformDiscountMinor)],
          ['Commission', money(r.breakdown.commissionMinor)], ['Seller receives', <strong key="n">{money(r.breakdown.netMinor)}</strong>], ['Platform earns', money(r.breakdown.platformEarningMinor)],
        ]} />
      ) : <p className="mt-4 text-small">No rule applies, so no commission would be charged.</p>)}
    </Modal>
  );
}

export default function Rules() {
  const can = useCan();
  const me = useAuth((s) => s.user?.id);
  const rules = useAdminGet('commission-rules', '/admin/finance/commission-rules');
  const [editing, setEditing] = useState(null);
  const [history, setHistory] = useState(null);
  const [preview, setPreview] = useState(false);
  const [deciding, setDeciding] = useState(null);
  const act = useAction(({ id, action, body }) => request(`/admin/finance/commission-rules/${id}/${action}`, { method: 'POST', body: body ?? {} }), {
    success: (_r, { action }) => ({ approve: 'Rule approved. It applies from its start date.', reject: 'Proposal rejected.', end: 'Rule ended.' }[action]),
    invalidate: ['commission-rules', 'finance-overview'], onSuccess: () => setDeciding(null),
  });
  const list = rules.data ?? [];
  const groups = [['PENDING_APPROVAL', 'Waiting for approval'], ['ACTIVE', 'Approved'], ['RETIRED', 'Ended'], ['REJECTED', 'Rejected']];
  return (
    <div className="space-y-5">
      <Section title="Commission rules" actions={<div className="flex gap-2">
        <Button size="sm" variant="neutral" leftIcon={Calculator} onClick={() => setPreview(true)}>Try a calculation</Button>
        {can('commissions.manage') && <Button size="sm" leftIcon={Plus} onClick={() => setEditing({ mode: 'new' })}>Propose a rule</Button>}
      </div>}>
        <p className="mb-3 text-small text-brown-muted">Nothing is charged until a rule is approved. A seller rule beats a category rule, which beats the default. Approved rules never change: a change is a new version, approved again. Every commission keeps a copy of the rule that priced it.</p>
        {rules.isPending && <TableSkeleton rows={3} />}
        {rules.isError && <ErrorState description={errorText(rules.error)} onRetry={() => rules.refetch()} />}
        {rules.data && list.length === 0 && <EmptyState title="No commission rules yet" description="Propose a default rule. Someone else approves it, then commissions are calculated on delivered items." />}
        {groups.map(([status, title]) => {
          const shown = list.filter((r) => r.status === status);
          if (!shown.length) return null;
          return (
            <div key={status} className="mb-5">
              <h3 className="mb-2 text-small font-semibold">{title} ({shown.length})</h3>
              <table className="table-base">
                <caption className="sr-only">{title}</caption>
                <thead><tr><th scope="col">Rule</th><th scope="col">Applies to</th><th scope="col">Rate</th><th scope="col">In effect</th><th scope="col">Decided</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>{shown.map((r) => {
                  const own = r.createdById === me;
                  return (
                    <tr key={r.id}>
                      <th scope="row" className="font-normal">{r.name}{r.replacesRuleId && <Badge className="ml-2">New version</Badge>}{r.inEffect && <Badge tone="green" className="ml-2">In effect</Badge>}
                        <span className="block text-caption text-brown-muted">{BASIS[r.basis]} · priority {r.priority} · proposed by {r.createdBy ?? '—'}</span></th>
                      <td>{target(r)}</td>
                      <td>{rate(r)}</td>
                      <td>{formatDate(r.effectiveFrom)} – {r.effectiveTo ? formatDate(r.effectiveTo) : 'no end'}</td>
                      <td>{r.approvedBy ? `${r.approvedBy}, ${formatDate(r.approvedAt)}` : r.status === 'REJECTED' ? r.decisionNote : '—'}</td>
                      <td><div className="flex flex-wrap justify-end gap-1">
                        {r.status === 'PENDING_APPROVAL' && can('commissions.approve') && <Button size="sm" variant="green" disabled={own} title={own ? 'Someone else must approve a rule you proposed.' : undefined} onClick={() => act.mutate({ id: r.id, action: 'approve' })}>Approve</Button>}
                        {r.status === 'PENDING_APPROVAL' && can('commissions.approve') && <Button size="sm" variant="ghost" onClick={() => setDeciding({ rule: r, action: 'reject' })}>Reject</Button>}
                        {r.status === 'PENDING_APPROVAL' && can('commissions.manage') && <Button size="sm" variant="neutral" onClick={() => setEditing({ mode: 'edit', rule: r })}>Edit</Button>}
                        {r.status === 'ACTIVE' && can('commissions.manage') && <Button size="sm" variant="neutral" onClick={() => setEditing({ mode: 'version', rule: r })}>Change</Button>}
                        {r.status === 'ACTIVE' && can('commissions.manage') && <Button size="sm" variant="ghost" onClick={() => setDeciding({ rule: r, action: 'end' })}>End</Button>}
                        <Button size="sm" variant="ghost" leftIcon={History} onClick={() => setHistory(r.id)} aria-label={`History of ${r.name}`}>History</Button>
                      </div></td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
          );
        })}
        {act.error && <p role="alert" className="text-small text-pink-600">{errorText(act.error)}</p>}
      </Section>
      {editing && <RuleEditor rule={editing.rule} mode={editing.mode} onClose={() => setEditing(null)} />}
      {history && <RuleHistory id={history} onClose={() => setHistory(null)} />}
      {preview && <Preview onClose={() => setPreview(false)} />}
      <ConfirmDialog open={deciding?.action === 'reject'} title="Reject this proposal?" message="It will never apply. The reason is kept with the rule." reasonLabel="Reason" confirmLabel="Reject" tone="danger"
        loading={act.isPending} onConfirm={(note) => act.mutate({ id: deciding.rule.id, action: 'reject', body: { note } })} onCancel={() => setDeciding(null)} />
      <ConfirmDialog open={deciding?.action === 'end'} title="End this rule now?" message="It stops applying from now. Items delivered while it was in force keep its rate. To change the rate instead, use Change." reasonLabel="Note" minReason={0} confirmLabel="End rule" tone="danger"
        loading={act.isPending} onConfirm={(note) => act.mutate({ id: deciding.rule.id, action: 'end', body: note ? { note } : {} })} onCancel={() => setDeciding(null)} />
    </div>
  );
}
