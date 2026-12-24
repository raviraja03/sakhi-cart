import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import Button from '../ui/Button.jsx';
import Checkbox from '../ui/Checkbox.jsx';
import { formatDateTime } from '../../lib/format.js';
import { useT } from '../../i18n/useT.js';

/** Unticked-by-default demo acknowledgement, with its error announced next to it. */
export function ConsentField({ id, label, error, registration }) {
  const t = useT();
  return (
    <div>
      <Checkbox
        id={id}
        label={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        {...registration}
      />
      {error && <p id={`${id}-error`} role="alert" className="mt-2 text-caption font-medium text-pink-600">{t.maybe(error)}</p>}
    </div>
  );
}

/** Banner shown above a form when submission failed. */
export function FormProblem({ children }) {
  const t = useT();
  if (!children) return null;
  return (
    <div role="alert" className="mb-5 flex gap-3 rounded-lg border border-pink-600/40 bg-pink-50 p-4 text-small text-brown">
      <AlertTriangle className="mt-0.5 size-5 shrink-0 text-pink-600" aria-hidden="true" />
      <p>{typeof children === 'string' ? t.maybe(children) : children}</p>
    </div>
  );
}

/**
 * The confirmation shown after a demo submission. It says plainly that nothing was sent, so it can never be
 * mistaken for a real enquiry being received.
 */
export function DemoSuccess({ title, result, rows = [], children, onAgain, againLabel }) {
  const t = useT();
  return (
    <div role="status" className="rounded-lg border border-leaf/30 bg-white p-6 shadow-card md:p-8">
      <div className="flex items-start gap-3">
        <CheckCircle2 className="mt-1 size-6 shrink-0 text-leaf" aria-hidden="true" />
        <div className="min-w-0">
          <h2 className="text-h3">{title}</h2>
          <p className="mt-1 text-brown-muted">
            {result.demo === false ? t('cart.form.reference') : t('cart.form.demoReference')} <strong data-testid="demo-reference" className="text-brown">{result.reference}</strong>
            {result.submittedAt && <> · {formatDateTime(result.submittedAt)}</>}
          </p>
        </div>
      </div>
      {result.demo === false ? (
        <p className="mt-4 rounded-md bg-leaf-50 p-3 text-small text-brown">
          <strong>{t('cart.form.receivedTitle')}</strong> {t('cart.form.receivedBody')}
        </p>
      ) : (
        <p className="mt-4 rounded-md bg-gold-50 p-3 text-small text-brown">
          <strong>{t('cart.form.notSentTitle')}</strong> {t('cart.form.notSentBody')}
        </p>
      )}
      {rows.length > 0 && (
        <dl className="mt-5 grid gap-x-6 gap-y-3 text-small sm:grid-cols-2">
          {rows.filter(([, value]) => value).map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-caption uppercase tracking-wide text-brown-muted">{label}</dt>
              <dd className="mt-0.5 break-words text-brown">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {children}
      <Button type="button" variant="neutral" className="mt-6" onClick={onAgain}>{againLabel ?? t('cart.form.again')}</Button>
    </div>
  );
}
