import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Plus } from 'lucide-react';
import { Badge, Button, Checkbox, Field, Input, Textarea } from '../../components/ui/controls.jsx';
import { ConfirmDialog, EmptyState, ErrorState, Modal, TableSkeleton } from '../../components/ui/feedback.jsx';
import { useAction, useAdminGet } from '../../hooks/useList.js';
import { errorText, fieldErrors, request } from '../../lib/api.js';

const schema = z.object({ category: z.string().trim().min(2, 'Name a group, e.g. Orders.').max(60), question: z.string().trim().min(5, 'At least 5 characters.').max(300), answer: z.string().trim().min(5, 'At least 5 characters.').max(5000), sortOrder: z.coerce.number().int().min(0), isPublished: z.boolean() });

function Editor({ faq, onClose }) {
  const { register, handleSubmit, formState: { errors } } = useForm({ resolver: zodResolver(schema), defaultValues: { category: faq?.category ?? '', question: faq?.question ?? '', answer: faq?.answer ?? '', sortOrder: faq?.sortOrder ?? 0, isPublished: faq?.isPublished ?? false } });
  const save = useAction((body) => request(faq ? `/admin/cms/faqs/${faq.id}` : '/admin/cms/faqs', { method: faq ? 'PATCH' : 'POST', body }), { success: 'Saved.', invalidate: ['faqs'], onSuccess: onClose });
  const server = fieldErrors(save.error);
  const submit = handleSubmit((v) => save.mutate(v));
  return (
    <Modal open onClose={onClose} title={faq ? 'Edit question' : 'New question'} footer={<div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={submit} loading={save.isPending}>Save</Button></div>}>
      <form className="space-y-4" onSubmit={submit} noValidate>
        <Field label="Group" required error={errors.category?.message ?? server.category}>{(f) => <Input {...register('category')} {...f} />}</Field>
        <Field label="Question" required error={errors.question?.message ?? server.question}>{(f) => <Input {...register('question')} {...f} />}</Field>
        <Field label="Answer" required error={errors.answer?.message ?? server.answer}>{(f) => <Textarea rows={5} {...register('answer')} {...f} />}</Field>
        <Field label="Order">{(f) => <Input type="number" min="0" {...register('sortOrder')} {...f} />}</Field>
        <Checkbox label="Published" description="Only published questions appear on the FAQ page." {...register('isPublished')} />
        {save.error && !Object.keys(server).length && <p role="alert" className="text-small text-pink-600">{errorText(save.error)}</p>}
      </form>
    </Modal>
  );
}

export default function Faqs() {
  const query = useAdminGet('faqs', '/admin/cms/faqs');
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const toggle = useAction((q) => request(`/admin/cms/faqs/${q.id}`, { method: 'PATCH', body: { isPublished: !q.isPublished } }), { success: (_r, q) => (q.isPublished ? 'Unpublished.' : 'Published.'), invalidate: ['faqs'] });
  const remove = useAction((q) => request(`/admin/cms/faqs/${q.id}`, { method: 'DELETE' }), { success: 'Deleted.', invalidate: ['faqs'], onSuccess: () => setDeleting(null) });
  if (query.isPending) return <TableSkeleton />;
  if (query.isError) return <ErrorState description={errorText(query.error)} onRetry={() => query.refetch()} />;
  const groups = [...new Set(query.data.map((q) => q.category))];
  return (
    <>
      <div className="mb-3 flex justify-end"><Button leftIcon={Plus} onClick={() => setEditing({})}>New question</Button></div>
      {groups.length === 0 ? <EmptyState title="No questions yet" /> : groups.map((g) => (
        <section key={g} className="card mb-4 p-4" aria-label={g}>
          <h2 className="mb-2 text-h2">{g}</h2>
          <ul className="divide-y divide-line">
            {query.data.filter((q) => q.category === g).map((q) => (
              <li key={q.id} className="flex flex-wrap items-start justify-between gap-2 py-2 text-small">
                <span className="max-w-3xl"><strong className="text-brown">{q.question}</strong>{!q.isPublished && <Badge className="ml-2">Draft</Badge>}<span className="block text-brown-muted">{q.answer}</span></span>
                <span className="flex gap-1.5"><Button size="sm" variant="neutral" onClick={() => setEditing(q)}>Edit</Button><Button size="sm" variant="neutral" onClick={() => toggle.mutate(q)}>{q.isPublished ? 'Unpublish' : 'Publish'}</Button><Button size="sm" variant="ghost" onClick={() => setDeleting(q)}>Delete</Button></span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {editing && <Editor faq={editing.id ? editing : null} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={Boolean(deleting)} title="Delete this question?" confirmLabel="Delete" tone="danger" loading={remove.isPending} onConfirm={() => remove.mutate(deleting)} onCancel={() => setDeleting(null)} />
    </>
  );
}
