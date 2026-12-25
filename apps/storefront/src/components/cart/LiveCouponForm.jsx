import { useState } from 'react';
import { CheckCircle2, TicketPercent, TriangleAlert, X } from 'lucide-react';
import { useCartStore } from '../../features/cart/cartStore.js';
import Button from '../ui/Button.jsx';
import Input from '../ui/Input.jsx';
import { useT } from '../../i18n/useT.js';

/**
 * Coupon entry for the live store. The server decides: a code is applied only if it is valid for this cart right now, and
 * the reason is shown when it is not. A coupon that stops applying (for example the cart drops below its minimum) stays on
 * the cart with that reason, and is checked again when the order is placed.
 */
export default function LiveCouponForm() {
  const t = useT();
  const coupon = useCartStore((s) => s.serverCoupon);
  const apply = useCartStore((s) => s.applyServerCoupon);
  const remove = useCartStore((s) => s.removeServerCoupon);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [announce, setAnnounce] = useState('');

  async function submit(e) {
    e.preventDefault();
    const code = value.trim().toUpperCase();
    if (!code) { setError(t('cart.coupon.empty')); return; }
    setBusy(true);
    try {
      await apply(code);
      setValue('');
      setError('');
      setAnnounce(t('cart.coupon.appliedLive', { code }));
    } catch (err) {
      setError(err?.message ?? t('cart.coupon.failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="coupon-title">
      <h2 id="coupon-title" className="flex items-center gap-2 text-small font-semibold text-brown">
        <TicketPercent className="size-4 text-pink" aria-hidden="true" /> {t('cart.coupon.title')}
      </h2>
      {coupon?.code ? (
        <div className={`mt-3 flex items-start gap-2 rounded-md border p-3 text-small ${coupon.applied ? 'border-leaf/30 bg-leaf-50 text-leaf-600' : 'border-gold bg-gold-50 text-brown'}`}>
          {coupon.applied ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />}
          <p className="min-w-0 flex-1">{coupon.applied ? t('cart.coupon.appliedLive', { code: coupon.code }) : t('cart.coupon.notApplied', { code: coupon.code, message: coupon.message })}</p>
          <button type="button" onClick={() => { remove(); setAnnounce(t('cart.coupon.removed')); }} aria-label={t('cart.coupon.remove', { code: coupon.code })} className="-m-1 grid size-8 shrink-0 place-items-center rounded hover:bg-black/5 coarse:-m-2 coarse:size-11">
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="mt-3">
          <div className="flex gap-2">
            <div className="min-w-0 flex-1">
              <label htmlFor="coupon-input" className="sr-only">{t('cart.coupon.label')}</label>
              <Input
                id="coupon-input"
                value={value}
                onChange={(e) => { setValue(e.target.value); setError(''); }}
                placeholder={t('cart.coupon.placeholder')}
                autoComplete="off"
                autoCapitalize="characters"
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? 'coupon-error' : undefined}
              />
            </div>
            <Button type="submit" variant="secondary" loading={busy}>{t('cart.coupon.apply')}</Button>
          </div>
          {error && <p id="coupon-error" role="alert" className="mt-2 text-small text-pink-600">{error}</p>}
        </form>
      )}
      <p className="sr-only" role="status" aria-live="polite">{announce}</p>
    </section>
  );
}
