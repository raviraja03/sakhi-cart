import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Badge, Button, Checkbox, Field, Input, Textarea } from '../../components/ui/controls.jsx';
import { EmptyState, ErrorState, Modal, TableSkeleton } from '../../components/ui/feedback.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import { useAction, useAdminGet } from '../../hooks/useList.js';
import { errorText, fieldErrors, request } from '../../lib/api.js';
import { formatDate, formatDateTime } from '../../lib/format.js';

/** Write a new draft (or edit the current draft) of a policy. */
function DraftEditor({ policyKey, draft, base, onClose }) {
  const [key, setKey] = useState(policyKey ?? '');
  const [title, setTitle] = useState(draft?.title ?? base?.title ?? '');
  const [body, setBody] = useState(draft?.body ?? base?.body ?? '');
  const save = useAction(() => (draft
    ? request(`/admin/cms/policy-versions/${draft.id}`, { method: 'PATCH', body: { title, body } })
    : request('/admin/cms/policies', { method: 'POST', body: { key, title, body } })), { success: 'Draft saved. Publish it after legal review.', invalidate: ['policies', 'policy-versions'], onSuccess: onClose });
  const errors = fieldErrors(save.error);
  return (
    <Modal open onClose={onClose} size="lg" title={draft ? `Edit draft v${draft.version}` : policyKey ? 'New version' : 'New policy'}
      footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!title.trim() || body.trim().length < 20 || !key} onClick={() => save.mutate()}>Save draft</Button></div>}>
      <div className="space-y-4">
        {!policyKey && <Field label="Policy key" error={errors.key} hint="Lowercase words joined by hyphens: return-policy, privacy-policy">{(f) => <Input value={key} onChange={(e) => setKey(e.target.value)} {...f} />}</Field>}
        <Field label="Title" error={errors.title}>{(f) => <Input value={title} onChange={(e) => setTitle(e.target.value)} {...f} />}</Field>
        <Field label="Text" error={errors.body} hint="Plain text; a blank line between paragraphs.">{(f) => <Textarea rows={16} value={body} onChange={(e) => setBody(e.target.value)} {...f} />}</Field>
        {save.error && !Object.keys(errors).length && <p role="alert" className="text-small text-pink-600">{errorText(save.error)}</p>}
      </div>
    </Modal>
  );
}

function Versions({ policyKey, onClose }) {
  const query = useAdminGet(['policy-versions', policyKey], `/admin/cms/policies/${policyKey}`);
  const [editing, setEditing] = useState(null);
  const [publishing, setPublishing] = useState(null);
  const [approved, setApproved] = useState(false);
  const publish = useAction((v) => request(`/admin/cms/policy-versions/${v.id}/publish`, { method: 'POST', body: { legallyApproved: approved } }), {
    success: 'Published. The previous version is retired.', invalidate: ['policies', 'policy-versions'], onSuccess: () => { setPublishing(null); setApproved(false); },
  });
  const versions = query.data ?? [];
  const draft = versions.find((v) => v.status === 'DRAFT');
  return (
    <Modal open onClose={onClose} size="lg" title={`Versions: ${policyKey}`}>
      {query.isPending && <TableSkeleton rows={3} />}
      {query.isError && <ErrorState description={errorText(query.error)} />}
      {!draft && versions.length > 0 && <Button className="mb-3" size="sm" leftIcon={Plus} onClick={() => setEditing({ base: versions[0] })}>New version</Button>}
      <ol className="space-y-3">
        {versions.map((v) => (
          <li key={v.id} className="rounded-md border border-line p-3 text-small">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span><strong className="text-brown">v{v.version} · {v.title}</strong> <StatusBadge status={v.status} />{v.legallyApproved && <Badge tone="green" className="ml-1">Legal approval recorded</Badge>}</span>
              <span className="text-caption text-brown-muted">{v.effectiveFrom ? `In force from ${formatDate(v.effectiveFrom)}` : `Updated ${formatDateTime(v.updatedAt)}`}</span>
            </div>
            <p className="mt-2 line-clamp-4 whitespace-pre-line text-ink">{v.body}</p>
            {v.status === 'DRAFT' && <div className="mt-2 flex gap-2"><Button size="sm" variant="neutral" onClick={() => setEditing({ draft: v })}>Edit draft</Button><Button size="sm" variant="green" onClick={() => setPublishing(v)}>Publish</Button></div>}
          </li>
        ))}
      </ol>
      {editing && <DraftEditor policyKey={policyKey} draft={editing.draft} base={editing.base} onClose={() => setEditing(null)} />}
      <Modal open={Boolean(publishing)} onClose={() => setPublishing(null)} size="sm" title={`Publish v${publishing?.version}?`}
        footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setPublishing(null)}>Cancel</Button><Button variant="green" disabled={!approved} loading={publish.isPending} onClick={() => publish.mutate(publishing)}>Publish</Button></div>}>
        <p className="mb-3 text-small text-brown-muted">It replaces the published version on the site straight away. Policies are legal text: publish only what the legal reviewer approved.</p>
        <Checkbox label="This version has been approved by the legal reviewer" checked={approved} onChange={(e) => setApproved(e.target.checked)} />
      </Modal>
    </Modal>
  );
}

export default function Policies() {
  const query = useAdminGet('policies', '/admin/cms/policies');
  const [open, setOpen] = useState(null);
  const [creating, setCreating] = useState(false);
  if (query.isPending) return <TableSkeleton />;
  if (query.isError) return <ErrorState description={errorText(query.error)} onRetry={() => query.refetch()} />;
  return (
    <>
      <div className="mb-3 flex justify-end"><Button leftIcon={Plus} onClick={() => setCreating(true)}>New policy</Button></div>
      {query.data.length === 0 ? <EmptyState title="No policies in the content system yet" description="The storefront still shows the draft policies from the demo until a policy is published here." /> : (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead><tr><th scope="col">Policy</th><th scope="col">Published</th><th scope="col">Latest</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{query.data.map((p) => (
              <tr key={p.key}><th scope="row" className="font-normal"><strong className="text-brown">{p.title}</strong><span className="block text-caption text-brown-muted">{p.key}</span></th>
                <td>{p.published ? `v${p.published.version} since ${formatDate(p.published.effectiveFrom)}` : <Badge tone="orange">Not published</Badge>}</td>
                <td>v{p.latest.version} <StatusBadge status={p.latest.status} /></td>
                <td><Button size="sm" variant="neutral" onClick={() => setOpen(p.key)}>Versions</Button></td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {open && <Versions policyKey={open} onClose={() => setOpen(null)} />}
      {creating && <DraftEditor onClose={() => setCreating(false)} />}
    </>
  );
}
