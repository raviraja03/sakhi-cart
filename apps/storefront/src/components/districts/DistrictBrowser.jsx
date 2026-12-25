import { useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, MapPin, Search, X } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import { altLang, browseOrder, districtAltName, districtName, districtPath, matchesDistrict } from '../../lib/districtText.js';
import { useLanguage, useT } from '../../i18n/useT.js';
import Button from '../ui/Button.jsx';
import Input from '../ui/Input.jsx';
import { Skeleton } from '../ui/Skeleton.jsx';

/** One district: its name in the visitor's language, the other language under it, and how many products it has. */
export function DistrictTile({ district }) {
  const t = useT();
  const { lang } = useLanguage();
  const has = district.productCount > 0;
  const alt = districtAltName(district, lang);
  return (
    <Link
      to={districtPath(district)}
      className={cn(
        'group flex h-full min-h-tap items-center gap-3 rounded-lg border p-3 transition-[border-color,box-shadow,background-color] duration-200',
        'hover:border-pink hover:shadow-card focus-visible:border-pink',
        has ? 'border-line bg-white' : 'border-dashed border-brown/20 bg-ivory/70',
      )}
    >
      {/* Below 480px the tile is too narrow for an icon and a name side by side: the name gets the room. */}
      <span aria-hidden="true" className={cn('hidden size-9 shrink-0 place-items-center rounded-full transition-colors xs:grid', has ? 'bg-marigold-50 text-marigold-600 group-hover:bg-pink-50 group-hover:text-pink' : 'bg-brown-50 text-brown-muted')}>
        <MapPin className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span lang={lang} className="line-clamp-2 break-words font-semibold leading-snug text-brown group-hover:text-pink">{districtName(district, lang)}</span>
        {alt && <span lang={altLang(lang)} className="block truncate text-caption text-brown-muted">{alt}</span>}
        <span className={cn('mt-0.5 block text-caption font-medium', has ? 'text-leaf' : 'text-brown-muted')}>
          {has ? t('districts.browser.products', { count: district.productCount }) : t('districts.browser.noProducts')}
        </span>
      </span>
    </Link>
  );
}

const GRID = 'grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 xl:grid-cols-4';

export function DistrictGridSkeleton({ count = 8, label, className }) {
  return (
    <ul className={cn(GRID, className)} aria-busy="true" aria-label={label}>
      {Array.from({ length: count }, (_, i) => <li key={i}><Skeleton className="h-[4.75rem] rounded-lg" /></li>)}
    </ul>
  );
}

/**
 * Search and browse the districts of a state. Districts with products come first. `initialCount` shows only the first
 * few until the visitor asks for all (the homepage), `initialCountLg` from the lg breakpoint (done in CSS, so nothing
 * moves after the first paint); without them every district is listed (the districts page). Searching always looks
 * through all of them, in English or Hindi.
 */
export default function DistrictBrowser({ districts, stateName, initialCount, initialCountLg = initialCount, className }) {
  const t = useT();
  const id = useId();
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(false);
  const ordered = useMemo(() => browseOrder(districts), [districts]);
  const matches = useMemo(() => ordered.filter((d) => matchesDistrict(d, query)), [ordered, query]);
  const searching = query.trim().length > 0;
  const collapsible = Boolean(initialCount) && !searching && matches.length > initialCount;
  const collapsed = collapsible && !expanded;
  const shown = collapsed ? matches.slice(0, Math.max(initialCount, initialCountLg)) : matches;
  // Nothing more to reveal on large screens when all matches already fit.
  const toggleClass = matches.length <= initialCountLg ? 'lg:hidden' : '';
  const listId = `${id}-list`;

  return (
    <div className={className}>
      <div role="search" className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <label htmlFor={`${id}-q`} className="sr-only">{t('districts.browser.searchLabel')}</label>
        <div className="relative w-full sm:max-w-sm">
          <Input
            id={`${id}-q`}
            type="search"
            icon={Search}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('districts.browser.searchPlaceholder')}
            autoComplete="off"
            enterKeyHint="search"
            aria-controls={listId}
            className="pr-11 [&::-webkit-search-cancel-button]:hidden"
          />
          {searching && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label={t('districts.browser.clear')}
              className="absolute right-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full text-brown-muted hover:bg-brown-50 hover:text-pink coarse:size-11"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          )}
        </div>
        <p aria-live="polite" className="text-small text-brown-muted">{t('districts.browser.results', { count: matches.length })}</p>
      </div>

      {matches.length === 0 ? (
        // Keeps the list's id, so the search box and the toggle always point at an element that exists.
        <div id={listId} role="status" className="mt-4 rounded-lg border border-dashed border-brown/25 bg-ivory/60 p-5 text-center">
          <p className="font-semibold text-brown">{t('districts.browser.noMatch', { q: query.trim() })}</p>
          <p className="mt-1 text-small text-brown-muted">{t('districts.browser.noMatchHint')}</p>
          <Button className="mt-3" size="sm" variant="secondary" onClick={() => setQuery('')}>{t('districts.browser.clear')}</Button>
        </div>
      ) : (
        <ul id={listId} aria-label={t('districts.browser.listLabel', { state: stateName })} className={cn(GRID, 'mt-4')}>
          {shown.map((d, i) => <li key={d.id} className={collapsed && i >= initialCount ? 'hidden lg:block' : undefined}><DistrictTile district={d} /></li>)}
        </ul>
      )}

      {collapsible && (
        <div className={cn('mt-4 flex justify-center', toggleClass)}>
          <Button variant="neutral" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded} aria-controls={listId}>
            {expanded ? t('districts.browser.showFewer') : t('districts.browser.showAll', { count: matches.length })}
            <ChevronDown className={cn('size-4 transition-transform', expanded && 'rotate-180')} aria-hidden="true" />
          </Button>
        </div>
      )}
    </div>
  );
}
