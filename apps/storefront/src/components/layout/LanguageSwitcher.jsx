import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, Languages } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import { LANGUAGES } from '../../i18n/config.js';
import { useLanguage, useT } from '../../i18n/useT.js';

/**
 * Language dropdown for the header (top right). A disclosure button with the current language's short name opens a
 * small list; the choice is saved in this browser and applies at once, without a reload or losing what was typed.
 * Each language is labelled in its own script ("हिन्दी", "English") with a matching lang attribute, so it is
 * recognisable whatever language the page is in.
 *
 * `variant="block"` is the full-width version used inside the mobile menu drawer.
 */
export default function LanguageSwitcher({ variant = 'compact', className }) {
  const t = useT();
  const { lang, setLang, info } = useLanguage();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const buttonRef = useRef(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    const onPointer = (e) => !wrapRef.current?.contains(e.target) && setOpen(false);
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  const choose = (code) => {
    setLang(code);
    setOpen(false);
    buttonRef.current?.focus();
  };

  if (variant === 'block') {
    return (
      <div role="group" aria-label={t('nav.language.choose')} className={cn('grid grid-cols-2 gap-2', className)}>
        {LANGUAGES.map((l) => (
          <button
            key={l.code}
            type="button"
            lang={l.code}
            aria-pressed={l.code === lang}
            onClick={() => setLang(l.code)}
            className={cn(
              'flex min-h-11 items-center justify-center gap-2 rounded-md border text-body font-medium transition-colors',
              l.code === lang ? 'border-pink bg-pink-50 text-pink' : 'border-brown/25 bg-white text-brown hover:border-pink',
            )}
          >
            {l.code === lang && <Check className="size-4" aria-hidden="true" />}
            {l.label}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div ref={wrapRef} className={cn('relative', className)}>
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={t('nav.language.current', { short: info.short, name: info.label })}
        title={t('nav.language.choose')}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          'inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-md px-1.5 text-small font-semibold text-brown transition-colors hover:bg-brown-50',
          open && 'bg-brown-50 text-pink',
        )}
      >
        <Languages className="size-5 shrink-0" aria-hidden="true" />
        <span lang={info.code} aria-hidden="true">{info.short}</span>
        <ChevronDown className={cn('hidden size-3.5 transition-transform xs:block', open && 'rotate-180')} aria-hidden="true" />
      </button>

      {open && (
        <ul
          id={listId}
          aria-label={t('nav.language.choose')}
          className="absolute right-0 top-full z-50 mt-1 w-44 animate-fade-in rounded-lg border border-line bg-white py-1.5 shadow-overlay"
        >
          {LANGUAGES.map((l) => (
            <li key={l.code}>
              <button
                type="button"
                lang={l.code}
                aria-pressed={l.code === lang}
                onClick={() => choose(l.code)}
                className={cn(
                  'flex min-h-11 w-full items-center justify-between gap-3 px-4 text-left text-body transition-colors hover:bg-gold-50',
                  l.code === lang ? 'font-semibold text-pink' : 'text-brown',
                )}
              >
                {l.label}
                {l.code === lang && <Check className="size-4" aria-hidden="true" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
