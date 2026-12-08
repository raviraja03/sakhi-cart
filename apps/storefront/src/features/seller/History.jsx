import { formatDateTime } from '../../lib/format.js';
import { DOCUMENT_STATUS, STATUS_INFO } from './labels.js';

function describe(e) {
  if (e.kind === 'DOCUMENT') {
    const s = DOCUMENT_STATUS[e.documentStatus]?.label ?? e.documentStatus;
    return `Document ${e.documentType?.replaceAll('_', ' ').toLowerCase() ?? ''}: ${s}`;
  }
  if (e.kind === 'NOTE') return 'Internal note';
  return `Status: ${STATUS_INFO[e.to]?.label ?? e.to}`;
}

export default function History({ events }) {
  if (!events.length) return <p className="text-brown-muted">Nothing has happened yet.</p>;
  return (
    <ol className="space-y-3">
      {[...events].reverse().map((e) => (
        <li key={e.id} className="rounded-md border border-line p-3 text-small">
          <p className="font-medium text-brown">{describe(e)}{e.actor && <span className="font-normal text-brown-muted"> · {e.actor}</span>}</p>
          <p className="text-caption text-brown-muted">{formatDateTime(e.at)}</p>
          {e.note && <p className="mt-1 text-brown">{e.note}</p>}
        </li>
      ))}
    </ol>
  );
}
