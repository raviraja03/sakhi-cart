import { AlertTriangle, CheckCircle2, Clock, XCircle } from 'lucide-react';
import Badge from '../../components/ui/Badge.jsx';
import { STATUS_INFO } from './labels.js';

const icons = { green: CheckCircle2, pink: XCircle, orange: AlertTriangle, gold: Clock, neutral: Clock };

/** The one-line answer to "where is my application?", with the reviewer's reason when there is one. */
export default function StatusBanner({ status, reason }) {
  const info = STATUS_INFO[status] ?? STATUS_INFO.DRAFT;
  const Icon = icons[info.tone] ?? Clock;
  return (
    <section aria-labelledby="status-title" className="rounded-lg border border-line bg-white p-5 shadow-card">
      <div className="flex flex-wrap items-center gap-3">
        <Icon className="size-6 text-brown-muted" aria-hidden="true" />
        <h2 id="status-title" className="text-h3">Application status</h2>
        <Badge tone={info.tone}>{info.label}</Badge>
      </div>
      <p className="mt-2 text-brown-muted">{info.text}</p>
      {reason && (
        <blockquote className="mt-3 rounded-md border-l-4 border-marigold bg-gold-50 p-3 text-small text-brown">
          <span className="block font-medium">Note from the reviewer</span>
          {reason}
        </blockquote>
      )}
    </section>
  );
}
