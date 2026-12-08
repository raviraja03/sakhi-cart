import { Check, Circle } from 'lucide-react';

export default function CompletionCard({ completion }) {
  return (
    <section aria-labelledby="completion-title" className="rounded-lg border border-line bg-white p-5 shadow-card">
      <h2 id="completion-title" className="text-h3">Profile completion</h2>
      <div className="mt-3 flex items-center gap-3">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-brown-50" role="progressbar" aria-valuenow={completion.percent} aria-valuemin={0} aria-valuemax={100} aria-label="Profile completion">
          <div className="h-full rounded-full bg-leaf" style={{ width: `${completion.percent}%` }} />
        </div>
        <span className="text-small font-medium text-brown">{completion.percent}%</span>
      </div>
      <ul className="mt-4 space-y-2 text-small">
        {completion.items.map((i) => (
          <li key={i.key} className="flex items-start gap-2">
            {i.done ? <Check className="mt-0.5 size-4 shrink-0 text-leaf" aria-label="Done" /> : <Circle className="mt-0.5 size-4 shrink-0 text-brown-muted" aria-label="Not done" />}
            <span className={i.done ? 'text-brown-muted' : 'text-brown'}>{i.label}{!i.required && <span className="text-caption text-brown-muted"> (needed for payouts)</span>}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
