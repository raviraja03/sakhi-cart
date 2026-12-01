import { useState } from 'react';
import { CheckCircle2, TicketPercent, TriangleAlert, X } from 'lucide-react';
import { evaluateCoupon, normalizeCode } from '../../features/cart/pricing.js';
import Button from '../ui/Button.jsx';
import Input from '../ui/Input.jsx';

/**
 * Demo coupon entry. Invalid codes are rejected with a message and never stored. A valid code whose minimum is
 * not met IS kept (with a clear "add ₹X more" warning), so it starts working as soon as the cart reaches it.
 */
export default function CouponForm({ couponCode, evaluation, coupons = [], subtotalPaise, onApply, onRemove }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [liveMessage, setLiveMessage] = useState('');
  const hasCode = !!couponCode;

  function submit(e) {
    e.preventDefault();
    const code = normalizeCode(value);
    if (!code) { setError('Enter a coupon code.'); return; }
    const result = evaluateCoupon(code, subtotalPaise, coupons);
    if (result.status === 'invalid') { setError(result.message); setLiveMessage(''); return; }
    setError('');
    setValue('');
    onApply(code);
    setLiveMessage(result.message);
  }

  return (
    <section aria-labelledby="coupon-title">
      <h2 id="coupon-title" className="flex items-center gap-2 text-small font-semibold text-brown">
        <TicketPercent className="size-4 text-pink" aria-hidden="true" /> Coupon code <span className="rounded-sm bg-gold-50 px-1.5 py-0.5 text-[11px] font-medium text-marigold-text">Demo</span>
      </h2>

      {hasCode ? (
        <div
          className={`mt-3 flex items-start gap-2 rounded-md border p-3 text-small ${evaluation?.status === 'applied' ? 'border-leaf/30 bg-leaf-50 text-leaf-600' : 'border-gold bg-gold-50 text-brown'}`}
        >
          {evaluation?.status === 'applied'
            ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />}
          <p className="min-w-0 flex-1">{evaluation?.message}</p>
          <button type="button" onClick={() => { onRemove(); setLiveMessage('Coupon removed.'); }} aria-label={`Remove coupon ${couponCode}`} className="-m-1 grid size-8 shrink-0 place-items-center rounded hover:bg-black/5">
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="mt-3">
          <div className="flex gap-2">
            <div className="min-w-0 flex-1">
              <label htmlFor="coupon-input" className="sr-only">Coupon code</label>
              <Input
                id="coupon-input"
                value={value}
                onChange={(e) => { setValue(e.target.value); setError(''); }}
                placeholder="Enter a demo code"
                autoComplete="off"
                autoCapitalize="characters"
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? 'coupon-error' : undefined}
              />
            </div>
            <Button type="submit" variant="neutral">Apply</Button>
          </div>
          {error && <p id="coupon-error" role="alert" className="mt-2 text-caption font-medium text-pink-600">{error}</p>}
        </form>
      )}

      <p className="sr-only" role="status" aria-live="polite">{liveMessage}</p>

      {!hasCode && coupons.length > 0 && (
        <div className="mt-3">
          <p className="text-caption text-brown-muted">Demo codes you can try:</p>
          <ul className="mt-1.5 flex flex-wrap gap-1.5">
            {coupons.map((c) => (
              <li key={c.code}>
                <button
                  type="button"
                  title={c.description}
                  onClick={() => { setValue(c.code); setError(''); }}
                  className="min-h-8 rounded-full border border-dashed border-brown/40 px-3 text-caption font-medium text-brown hover:border-pink hover:text-pink"
                >
                  {c.code}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
