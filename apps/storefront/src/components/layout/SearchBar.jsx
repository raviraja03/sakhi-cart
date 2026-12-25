import { useEffect, useMemo, useRef, useState } from 'react';
import { Layers, Loader2, MapPin, Search, Shapes, Store } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import { useSearchSuggestions } from '../../hooks/queries.js';
import { useT } from '../../i18n/useT.js';

const groupMeta = {
  products: { labelKey: 'shell.search.groups.products', icon: Search },
  categories: { labelKey: 'shell.search.groups.categories', icon: Layers },
  crafts: { labelKey: 'shell.search.groups.crafts', icon: Shapes },
  sellers: { labelKey: 'shell.search.groups.sellers', icon: Store },
};

/** Flattens the grouped API result into one ordered list of options with target URLs. */
function toOptions(data, t) {
  if (!data) return [];
  const out = [];
  data.products.forEach((p) => out.push({ group: 'products', key: `p-${p.id}`, label: p.title, hint: p.sellerName, to: `/products/${p.slug}` }));
  data.categories.forEach((c) => out.push({ group: 'categories', key: `c-${c.slug}`, label: t.taxonomy('category', c.slug, c.name), to: `/category/${c.slug}` }));
  data.crafts.forEach((c) => out.push({ group: 'crafts', key: `k-${c.slug}`, label: t.taxonomy('craft', c.slug, c.name), to: `/crafts/${c.slug}` }));
  data.sellers.forEach((s) => out.push({ group: 'sellers', key: `s-${s.id}`, label: s.displayName, hint: s.district, to: `/sellers/${s.slug}` }));
  return out;
}

/**
 * Header / drawer search with live suggestions (WAI-ARIA combobox pattern).
 *  - onSearch(query): full search (Enter on free text, or the "Search for…" row)
 *  - onNavigate(to):  direct jump to a suggested product, category, craft or seller
 */
export default function SearchBar({ onSearch, onNavigate, autoFocus = false, className, id = 'site-search' }) {
  const t = useT();
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const inputRef = useRef(null);
  const wrapRef = useRef(null);
  const listId = `${id}-listbox`;

  const { data, isFetching, enabled, term } = useSearchSuggestions(value);
  const options = useMemo(() => toOptions(data, t), [data, t]);
  const total = options.length + (term ? 1 : 0); // last row = "Search for …"
  const showPanel = open && enabled;

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (e) => !wrapRef.current?.contains(e.target) && setOpen(false);
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open]);

  function runSearch() {
    const query = value.trim();
    if (!query) {
      setError('shell.search.empty');
      inputRef.current?.focus();
      return;
    }
    setError('');
    setOpen(false);
    onSearch(query);
  }

  function choose(index) {
    if (index >= 0 && index < options.length) {
      setOpen(false);
      (onNavigate ?? (() => {}))(options[index].to);
    } else {
      runSearch();
    }
  }

  function onKeyDown(e) {
    if (e.key === 'ArrowDown' && showPanel) { e.preventDefault(); setActive((a) => (a + 1) % total); }
    else if (e.key === 'ArrowUp' && showPanel) { e.preventDefault(); setActive((a) => (a <= 0 ? total - 1 : a - 1)); }
    else if (e.key === 'Escape' && open) { e.preventDefault(); setOpen(false); setActive(-1); }
    else if (e.key === 'Enter' && showPanel && active >= 0) { e.preventDefault(); choose(active); }
  }

  return (
    <form
      ref={wrapRef}
      role="search"
      onSubmit={(e) => { e.preventDefault(); runSearch(); }}
      noValidate
      className={cn('relative', className)}
    >
      <label htmlFor={id} className="sr-only">{t('shell.search.label')}</label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-brown-muted" aria-hidden="true" />
        <input
          ref={inputRef}
          id={id}
          type="search"
          role="combobox"
          aria-expanded={showPanel}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showPanel && active >= 0 ? `${id}-opt-${active}` : undefined}
          autoComplete="off"
          value={value}
          autoFocus={autoFocus}
          onChange={(e) => { setValue(e.target.value); setError(''); setOpen(true); setActive(-1); }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder={t('shell.search.placeholder')}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="min-h-11 w-full rounded-md border border-brown/25 bg-white pl-10 pr-24 text-body text-ink placeholder:text-brown-muted/70 hover:border-brown/45 focus:border-pink focus:outline-none focus:ring-2 focus:ring-pink/30 aria-[invalid=true]:border-pink-600 [&::-webkit-search-cancel-button]:hidden"
        />
        <button type="submit" className="absolute right-1 top-1 grid min-h-9 coarse:min-h-tap coarse:top-0.5 place-items-center rounded bg-pink px-4 text-small font-medium text-white transition-colors hover:bg-pink-600">
          {t('shell.search.button')}
        </button>
      </div>

      {error && <p id={`${id}-error`} role="alert" className="absolute left-0 top-full z-10 mt-1 text-caption font-medium text-pink-600">{t.maybe(error)}</p>}

      <div
        id={listId}
        role="listbox"
        aria-label={t('shell.search.suggestions')}
        hidden={!showPanel}
        className="absolute left-0 right-0 top-full z-50 mt-1.5 max-h-[70vh] overflow-y-auto rounded-lg border border-line bg-white py-2 shadow-overlay"
      >
        {showPanel && isFetching && options.length === 0 && (
          <p className="flex items-center gap-2 px-4 py-3 text-small text-brown-muted"><Loader2 className="size-4 animate-spin" aria-hidden="true" /> {t('shell.search.searching')}</p>
        )}
        {showPanel && !isFetching && options.length === 0 && (
          <p className="px-4 py-3 text-small text-brown-muted">{t('shell.search.noMatches', { term })}</p>
        )}
        {options.map((opt, i) => {
          const meta = groupMeta[opt.group];
          // Options are ordered by group, so a heading is needed where the group changes.
          const heading = i === 0 || options[i - 1].group !== opt.group ? t(meta.labelKey) : null;
          return (
            <div key={opt.key} role="presentation">
              {heading && <p className="px-4 pb-1 pt-2 text-eyebrow uppercase text-brown-muted" role="presentation">{heading}</p>}
              <div
                id={`${id}-opt-${i}`}
                role="option"
                aria-selected={active === i}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(i)}
                className={cn('flex cursor-pointer items-center gap-3 px-4 py-2 text-small', active === i ? 'bg-gold-50 text-pink' : 'text-brown')}
              >
                <meta.icon className="size-4 shrink-0 text-brown-muted" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{opt.label}</span>
                {opt.hint && <span className="hidden shrink-0 items-center gap-1 text-caption text-brown-muted sm:flex">{opt.group === 'sellers' && <MapPin className="size-3" aria-hidden="true" />}{opt.hint}</span>}
              </div>
            </div>
          );
        })}
        {showPanel && term && (
          <div
            id={`${id}-opt-${options.length}`}
            role="option"
            aria-selected={active === options.length}
            onMouseEnter={() => setActive(options.length)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(options.length)}
            className={cn('mt-1 flex cursor-pointer items-center gap-3 border-t border-line px-4 py-2.5 text-small font-medium', active === options.length ? 'bg-gold-50 text-pink' : 'text-pink')}
          >
            <Search className="size-4 shrink-0" aria-hidden="true" />
            {t('shell.search.searchAll', { term })}
          </div>
        )}
      </div>
    </form>
  );
}
