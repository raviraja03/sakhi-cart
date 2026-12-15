import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { errorText } from '../../lib/api.js';
import { cn, count } from '../../lib/format.js';
import { Button, Input, Select } from './controls.jsx';
import { EmptyState, ErrorState, TableSkeleton } from './feedback.jsx';

export function PageHeader({ title, description, actions, children }) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-h1">{title}</h1>
        {description && <p className="mt-1 text-small text-brown-muted">{description}</p>}
        {children}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Section({ title, actions, children, className }) {
  return (
    <section className={cn('card p-4 md:p-5', className)} aria-label={typeof title === 'string' ? title : undefined}>
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-h2">{title}</h2>}
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/** Label / value pairs. Empty values are skipped. */
export function DetailList({ items, className }) {
  return (
    <dl className={cn('grid gap-x-4 gap-y-2 text-small sm:grid-cols-[11rem_1fr]', className)}>
      {items.filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => (
        <div key={k} className="contents"><dt className="text-brown-muted">{k}</dt><dd className="text-ink">{v}</dd></div>
      ))}
    </dl>
  );
}

export function StatCard({ label, value, hint, tone, to, icon: Icon }) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="text-small text-brown-muted">{label}</p>
        {Icon && <Icon className="size-4 text-brown-muted" aria-hidden="true" />}
      </div>
      <p className={cn('mt-1 text-[1.6rem] font-semibold leading-tight', tone === 'alert' ? 'text-pink-600' : 'text-brown')}>{value}</p>
      {hint && <p className="mt-0.5 text-caption text-brown-muted">{hint}</p>}
    </>
  );
  return to ? <Link to={to} className="card block p-4 transition-shadow hover:shadow-overlay">{body}</Link> : <div className="card p-4">{body}</div>;
}

export function Tabs({ tabs, value, onChange, label }) {
  return (
    <div role="tablist" aria-label={label} className="mb-4 flex flex-wrap gap-1 border-b border-line">
      {tabs.map(([key, text, badge]) => (
        <button key={key} type="button" role="tab" aria-selected={value === key} onClick={() => onChange(key)}
          className={cn('-mb-px border-b-2 px-3 py-2 text-small font-medium', value === key ? 'border-pink text-pink-600' : 'border-transparent text-brown hover:text-pink')}>
          {text}{badge ? <span className="ml-1.5 rounded bg-brown-50 px-1.5 text-caption text-brown">{badge}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** Search box that reports its value after the user pauses typing. */
export function SearchInput({ value, onChange, label = 'Search', placeholder }) {
  const [text, setText] = useState(value ?? '');
  const [seen, setSeen] = useState(value);
  if (value !== seen) { // the URL changed (Back, a link): show the new value
    setSeen(value);
    setText(value ?? '');
  }
  useEffect(() => {
    if (text === (value ?? '')) return undefined;
    const t = setTimeout(() => onChange(text.trim()), 350);
    return () => clearTimeout(t);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="relative min-w-[14rem] flex-1">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-brown-muted" aria-hidden="true" />
      <Input type="search" aria-label={label} placeholder={placeholder ?? label} value={text} onChange={(e) => setText(e.target.value)} className="pl-9" />
    </div>
  );
}

/** A labelled select for filter bars. options: [[value, label], ...]; the first option is usually "All". */
export function FilterSelect({ label, value, onChange, options }) {
  return (
    <label className="flex items-center gap-2 text-small text-brown">
      <span className="whitespace-nowrap">{label}</span>
      <Select value={value ?? ''} onChange={(e) => onChange(e.target.value)} className="min-h-9 w-auto">
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </Select>
    </label>
  );
}

export const FilterBar = ({ children }) => <div className="mb-4 flex flex-wrap items-center gap-3">{children}</div>;

export function Pagination({ pagination, onPage }) {
  if (!pagination) return null;
  const { page, totalPages, total, pageSize } = pagination;
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  return (
    <nav aria-label="Pagination" className="mt-3 flex flex-wrap items-center justify-between gap-3 text-small text-brown-muted">
      <span>{count(from)}–{count(Math.min(page * pageSize, total))} of {count(total)}</span>
      {totalPages > 1 && (
        <div className="flex items-center gap-2">
          <Button size="sm" variant="neutral" leftIcon={ChevronLeft} disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
          <span>Page {page} of {totalPages}</span>
          <Button size="sm" variant="neutral" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>Next<ChevronRight className="size-4" aria-hidden="true" /></Button>
        </div>
      )}
    </nav>
  );
}

/**
 * Server-paginated table with loading, error and empty states.
 * columns: [{ key, header, render(row), className }]; query: a React Query result whose data is { data, meta }.
 */
export function DataTable({ columns, query, rowKey = (r) => r.id, caption, empty, onPage, emptyTitle, emptyDescription }) {
  if (query.isPending) return <TableSkeleton columns={Math.min(columns.length, 6)} />;
  if (query.isError) return <ErrorState title="We could not load this list" description={errorText(query.error)} onRetry={() => query.refetch()} />;
  const rows = query.data?.data ?? [];
  if (!rows.length) return empty ?? <EmptyState title={emptyTitle ?? 'No results'} description={emptyDescription ?? 'Try changing the filters.'} />;
  return (
    <>
      <div className={cn('card overflow-x-auto', query.isFetching && 'opacity-70 transition-opacity')}>
        <table className="table-base">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead><tr>{columns.map((c) => <th key={c.key} scope="col" className={c.className}>{c.header}</th>)}</tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={rowKey(row)}>
                {columns.map((c, i) => (i === 0
                  ? <th key={c.key} scope="row" className={cn('font-normal', c.className)}>{c.render ? c.render(row) : row[c.key]}</th>
                  : <td key={c.key} className={c.className}>{c.render ? c.render(row) : row[c.key]}</td>))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination pagination={query.data?.meta?.pagination} onPage={onPage} />
    </>
  );
}
