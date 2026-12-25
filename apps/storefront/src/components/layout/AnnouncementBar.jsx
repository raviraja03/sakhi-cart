import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import { announcements as demoMessages } from '../../data/demo/content.js';
import { liveData } from '../../data/api/source.js';
import { useHomepageCms } from '../../hooks/queries.js';
import { useLanguage, useT } from '../../i18n/useT.js';
import { bannerField } from '../../lib/bannerText.js';

const INTERVAL_MS = 6000;

/**
 * Slim promotional strip. Messages rotate every 6 s (paused on hover/focus, and not at all for
 * reduced-motion users). With the live catalogue the messages are the ANNOUNCEMENT banners that are live in the admin
 * panel (none: no strip). With the demo data they are sample messages and always carry the "Demo" tag, so promotions
 * are never mistaken for real offers.
 */
export default function AnnouncementBar({ messages: given }) {
  const t = useT();
  const { lang } = useLanguage();
  const cms = useHomepageCms();
  const live = (cms.data?.banners ?? []).filter((b) => b.placement === 'ANNOUNCEMENT')
    // Text in the visitor's language, falling back to the other language (banners may be written in one language only).
    .map((b) => ({ id: b.id, text: bannerField(b, 'title', lang)?.text ?? '', cta: bannerField(b, 'subtitle', lang)?.text || (b.linkUrl ? t('nav.announcement.findOutMore') : ''), to: b.linkUrl }))
    .filter((m) => m.text);
  const messages = given ?? (liveData ? live : demoMessages);
  const [dismissed, setDismissed] = useState(false);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || messages.length < 2) return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    const id = setInterval(() => setIndex((i) => (i + 1) % messages.length), INTERVAL_MS);
    return () => clearInterval(id);
  }, [paused, messages.length]);

  if (dismissed || messages.length === 0) return null;
  const current = messages[index % messages.length];

  return (
    <div
      className="bg-brown text-ivory"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="container-page relative flex min-h-10 items-center justify-center gap-3 py-2 pr-9 coarse:min-h-11 coarse:pr-12">
        {!liveData && <span className="hidden shrink-0 rounded-sm bg-gold px-1.5 py-0.5 text-caption font-semibold uppercase tracking-wider text-brown sm:inline">{t('nav.announcement.demo')}</span>}
        <p key={current.id} className="animate-fade-in text-center text-caption sm:text-small">
          {current.text}{' '}
          {current.to && current.cta && (current.to.startsWith('/') && !current.to.startsWith('//')
            ? <Link to={current.to} className="font-medium text-gold underline underline-offset-4 hover:text-white">{current.cta}</Link>
            : <a href={current.to} className="font-medium text-gold underline underline-offset-4 hover:text-white">{current.cta}</a>)}
        </p>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label={t('nav.announcement.dismiss')}
          className="absolute right-gutter top-1/2 grid size-8 -translate-y-1/2 coarse:-mr-2 coarse:size-11 place-items-center rounded text-ivory/80 hover:bg-white/10 hover:text-ivory"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
