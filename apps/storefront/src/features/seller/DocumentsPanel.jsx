import { useRef, useState } from 'react';
import { FileText } from 'lucide-react';
import { FormProblem } from '../../components/forms/FormParts.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Button from '../../components/ui/Button.jsx';
import { errorText } from '../auth/helpers.js';
import { DOCUMENT_STATUS, downloadBlob } from './labels.js';

const ACCEPT = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png';
const MAX_MB = 5;

/** One row per document type: what it is, whether it is required, the current file and its review state. */
export default function DocumentsPanel({ application, editable, onUpload, onDelete, onDownload, uploading, busyType }) {
  const [problem, setProblem] = useState('');
  const refs = useRef({});

  async function choose(type, event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setProblem('');
    if (file.size > MAX_MB * 1_000_000) return setProblem(`"${file.name}" is larger than ${MAX_MB} MB. Please choose a smaller file or a lower-resolution photo.`);
    try {
      await onUpload({ documentType: type, file });
    } catch (error) {
      setProblem(errorText(error));
    }
  }

  async function open(doc) {
    setProblem('');
    try {
      const { blob, filename } = await onDownload(doc.id);
      downloadBlob(blob, filename);
    } catch (error) {
      setProblem(errorText(error));
    }
  }

  const show = application.requirements.filter((r) => r.required || r.uploaded || editable);
  return (
    <div>
      <FormProblem>{problem}</FormProblem>
      <p className="mb-4 text-small text-brown-muted">PDF, JPG or PNG, up to {MAX_MB} MB each. Your documents are stored privately and only our reviewers can open them.</p>
      <ul className="divide-y divide-line rounded-md border border-line">
        {show.map((r) => {
          const docs = application.documents.filter((d) => d.documentType === r.type);
          return (
            <li key={r.type} className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-medium text-brown">{r.label} {r.required ? <Badge tone="orange" size="sm">Required</Badge> : <Badge size="sm">Optional</Badge>}</p>
                  <p className="text-small text-brown-muted">{r.help}</p>
                </div>
                {editable && r.type !== 'OTHER' && (
                  <>
                    <input ref={(el) => { refs.current[r.type] = el; }} type="file" accept={ACCEPT} className="sr-only" aria-label={`Choose file for ${r.label}`} onChange={(e) => choose(r.type, e)} />
                    <Button size="sm" variant="secondary" loading={uploading && busyType === r.type} onClick={() => refs.current[r.type]?.click()}>{docs.length ? 'Replace' : 'Upload'}</Button>
                  </>
                )}
                {editable && r.type === 'OTHER' && (
                  <>
                    <input ref={(el) => { refs.current[r.type] = el; }} type="file" accept={ACCEPT} className="sr-only" aria-label="Choose another document" onChange={(e) => choose(r.type, e)} />
                    <Button size="sm" variant="secondary" onClick={() => refs.current[r.type]?.click()}>Add</Button>
                  </>
                )}
              </div>
              {docs.map((d) => (
                <div key={d.id} className="mt-3 rounded-md bg-brown-50 p-3 text-small">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-brown"><FileText className="size-4" aria-hidden="true" />{d.filename}</span>
                    <span className="flex flex-wrap items-center gap-3">
                      <Badge tone={DOCUMENT_STATUS[d.reviewStatus].tone} size="sm">{DOCUMENT_STATUS[d.reviewStatus].label}</Badge>
                      <Button variant="link" onClick={() => open(d)} aria-label={`Download ${d.filename}`}>Download</Button>
                      {editable && d.reviewStatus !== 'APPROVED' && <Button variant="link" onClick={() => onDelete(d.id)} aria-label={`Remove ${d.filename}`}>Remove</Button>}
                    </span>
                  </div>
                  {d.reviewNote && <p className="mt-2 text-brown"><strong>Reviewer:</strong> {d.reviewNote}</p>}
                </div>
              ))}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
