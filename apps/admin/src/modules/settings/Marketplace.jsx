import { useState } from 'react';
import { Button, Checkbox, Field, Input, Select } from '../../components/ui/controls.jsx';
import { Section } from '../../components/ui/data.jsx';
import { ErrorState, TableSkeleton } from '../../components/ui/feedback.jsx';
import { useAction, useAdminGet } from '../../hooks/useList.js';
import { errorText, fieldErrors, request } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';

function Setting({ s }) {
  const [value, setValue] = useState(s.value === null || s.value === undefined ? '' : String(s.value));
  const save = useAction((v) => request(`/admin/settings/${s.key}`, { method: 'PATCH', body: { value: v } }), { success: `${s.label} saved.`, invalidate: ['settings'] });
  const parse = () => (s.type === 'number' ? (value === '' ? null : Number(value)) : value.trim());
  const error = fieldErrors(save.error).value ?? (save.error && errorText(save.error));
  if (s.type === 'boolean') {
    return <Checkbox label={s.label} description={s.description} checked={Boolean(s.value)} disabled={s.readOnly || save.isPending} onChange={(e) => save.mutate(e.target.checked)} />;
  }
  const changed = String(parse() ?? '') !== String(s.value ?? '');
  if (s.type === 'choice') {
    return (
      <Field label={s.label} hint={`${s.description}${s.updatedAt ? ` Last changed ${formatDateTime(s.updatedAt)}.` : ''}`} error={error}>
        {(f) => (
          <Select value={s.value ?? ''} disabled={s.readOnly || save.isPending} onChange={(e) => save.mutate(e.target.value)} {...f}>
            {s.value === null && <option value="">Not set</option>}
            {s.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
        )}
      </Field>
    );
  }
  return (
    <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
      <Field label={s.label} hint={`${s.description}${s.updatedAt ? ` Last changed ${formatDateTime(s.updatedAt)}.` : ''}`} error={error}>
        {(f) => <Input type={s.type === 'number' ? 'number' : 'text'} value={value} disabled={s.readOnly} onChange={(e) => setValue(e.target.value)} {...f} />}
      </Field>
      {!s.readOnly && <Button size="sm" disabled={!changed} loading={save.isPending} onClick={() => save.mutate(parse())}>Save</Button>}
    </div>
  );
}

export default function Marketplace() {
  const query = useAdminGet('settings', '/admin/settings');
  if (query.isPending) return <TableSkeleton />;
  if (query.isError) return <ErrorState description={errorText(query.error)} onRetry={() => query.refetch()} />;
  const groups = [...new Set(query.data.map((s) => s.group))];
  return (
    <div className="space-y-5">
      <p className="text-small text-brown-muted">Settings marked as business decisions need the client’s confirmation before launch. Every change is recorded in the audit log.</p>
      {groups.map((g) => (
        <Section key={g} title={g}>
          <div className="space-y-4">{query.data.filter((s) => s.group === g).map((s) => <Setting key={`${s.key}-${s.updatedAt}`} s={s} />)}</div>
        </Section>
      ))}
    </div>
  );
}
