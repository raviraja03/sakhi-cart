import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, MapPin, XCircle } from 'lucide-react';
import { z } from 'zod';
import { demoDeliveryEstimate } from '../../../lib/delivery.js';
import Button from '../../ui/Button.jsx';
import Input from '../../ui/Input.jsx';
import { useT } from '../../../i18n/useT.js';

const pinSchema = z.string().trim().regex(/^[1-9][0-9]{5}$/, 'validation.pin');

export default function DeliveryCheck({ madeToOrderDays }) {
  const t = useT();
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('idle'); // idle | loading | done
  const [result, setResult] = useState(null);
  const timer = useRef(null);

  useEffect(() => () => clearTimeout(timer.current), []);

  function submit(e) {
    e.preventDefault();
    const parsed = pinSchema.safeParse(pin);
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      setStatus('idle');
      setResult(null);
      return;
    }
    setError('');
    setStatus('loading');
    timer.current = setTimeout(() => {
      setResult({ pin: parsed.data, ...demoDeliveryEstimate(parsed.data, { madeToOrderDays }) });
      setStatus('done');
    }, 700);
  }

  return (
    <form onSubmit={submit} noValidate className="rounded-lg border border-line bg-white p-4">
      <h2 className="flex items-center gap-2 text-small font-semibold text-brown">
        <MapPin className="size-4 text-pink" aria-hidden="true" /> {t('product.delivery.title')}
      </h2>
      <div className="mt-3 flex gap-2">
        <div className="min-w-0 flex-1">
          <label htmlFor="pdp-pin" className="sr-only">{t('product.delivery.label')}</label>
          <Input
            id="pdp-pin"
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={6}
            placeholder={t('product.delivery.placeholder')}
            value={pin}
            onChange={(e) => { setPin(e.target.value.replace(/\D/g, '')); setError(''); }}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'pdp-pin-error' : 'pdp-pin-note'}
          />
        </div>
        <Button type="submit" variant="neutral" loading={status === 'loading'}>{t('product.delivery.check')}</Button>
      </div>
      {error && <p id="pdp-pin-error" role="alert" className="mt-2 text-caption font-medium text-pink-600">{t.maybe(error)}</p>}

      <div aria-live="polite">
        {status === 'loading' && (
          <p className="mt-3 flex items-center gap-2 text-small text-brown-muted"><Loader2 className="size-4 animate-spin" aria-hidden="true" /> {t('product.delivery.checking')}</p>
        )}
        {status === 'done' && result?.ok && (
          <p className="mt-3 flex items-start gap-2 text-small text-leaf">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              {t.rich(madeToOrderDays ? 'product.delivery.estimateMto' : 'product.delivery.estimate', { b: (s) => <strong>{s}</strong> }, { pin: result.pin, min: result.minDays, max: result.maxDays })}
            </span>
          </p>
        )}
        {status === 'done' && result && !result.ok && (
          <p className="mt-3 flex items-start gap-2 text-small text-pink-600">
            <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{t.rich('product.delivery.unavailable', { b: (s) => <strong>{s}</strong> }, { pin: result.pin })}</span>
          </p>
        )}
      </div>
      <p id="pdp-pin-note" className="mt-3 text-caption text-brown-muted">
        {t('product.delivery.note')}
      </p>
    </form>
  );
}
