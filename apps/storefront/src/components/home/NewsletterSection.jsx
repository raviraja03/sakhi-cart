import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertTriangle, CheckCircle2, Mail } from 'lucide-react';
import { subscribeNewsletter } from '../../data/api/forms.js';
import Button from '../ui/Button.jsx';
import Checkbox from '../ui/Checkbox.jsx';
import FormField from '../ui/FormField.jsx';
import Input from '../ui/Input.jsx';
import Reveal from '../ui/Reveal.jsx';
import CraftArt from '../art/CraftArt.jsx';
import { useT } from '../../i18n/useT.js';

const newsletterSchema = z.object({
  email: z.string().trim().min(1, 'validation.emailRequired').email('validation.email'),
  // Explicit, unticked-by-default consent (PRD §8.1).
  consent: z.boolean().refine((v) => v === true, { message: 'validation.newsletterConsent' }),
});

export default function NewsletterSection() {
  const t = useT();
  const [done, setDone] = useState(null);
  const form = useForm({
    resolver: zodResolver(newsletterSchema),
    defaultValues: { email: '', consent: false },
  });
  const { register, handleSubmit, reset, formState: { errors } } = form;
  const mutation = useMutation({
    mutationFn: subscribeNewsletter,
    onSuccess: (_res, vars) => { setDone(vars.email); reset(); },
  });

  return (
    <section aria-labelledby="newsletter-title" className="container-page pt-section">
      <Reveal className="relative grid overflow-hidden rounded-lg bg-gold-50 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="relative hidden min-h-64 lg:block" aria-hidden="true">
          <CraftArt pattern="kantha" palette="gold" scale={1.4} decorative />
        </div>
        <div className="p-6 md:p-10">
          <p className="flex items-center gap-2 text-eyebrow uppercase text-pink"><Mail className="size-4" aria-hidden="true" /> {t('home.newsletter.eyebrow')}</p>
          <h2 id="newsletter-title" className="mt-3 text-h2">{t('home.newsletter.title')}</h2>
          <p className="mt-2 text-brown-muted">{t('home.newsletter.body')}</p>

          {done ? (
            <div role="status" className="mt-6 flex items-start gap-3 rounded-lg border border-leaf/30 bg-white p-4">
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-leaf" aria-hidden="true" />
              <div>
                <p className="font-medium text-brown">{t('home.newsletter.doneTitle')}</p>
                <p className="text-small text-brown-muted">{t('home.newsletter.doneBody', { email: done })}</p>
                <button type="button" onClick={() => setDone(null)} className="mt-2 text-small font-medium text-pink underline underline-offset-4 coarse:min-h-tap">{t('home.newsletter.again')}</button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit((values) => mutation.mutate(values))} noValidate className="mt-6 space-y-4">
              <FormField label={t('home.newsletter.email')} required error={errors.email?.message}>
                {(f) => <Input type="email" autoComplete="email" placeholder="you@example.com" {...f} {...register('email')} />}
              </FormField>
              <div>
                <Checkbox label={t('home.newsletter.consent')} {...register('consent')} aria-invalid={errors.consent ? true : undefined} />
                {errors.consent && <p role="alert" className="mt-1.5 text-caption font-medium text-pink-600">{t.maybe(errors.consent.message)}</p>}
              </div>
              {mutation.isError && (
                <p role="alert" className="flex items-start gap-2 rounded-md bg-pink-50 p-3 text-small text-pink-600">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  {t('home.newsletter.failed')}
                </p>
              )}
              <Button type="submit" loading={mutation.isPending}>{t('home.newsletter.subscribe')}</Button>
              <p className="text-caption text-brown-muted">{t('home.newsletter.demoNote')}</p>
            </form>
          )}
        </div>
      </Reveal>
    </section>
  );
}
