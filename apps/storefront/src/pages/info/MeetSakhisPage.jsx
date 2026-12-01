import { useSearchParams } from 'react-router-dom';
import { Users } from 'lucide-react';
import InfoPage from '../../components/info/InfoPage.jsx';
import NextSteps from '../../components/info/NextSteps.jsx';
import SakhiCard from '../../components/sellers/SakhiCard.jsx';
import Button from '../../components/ui/Button.jsx';
import EmptyState from '../../components/ui/EmptyState.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Select from '../../components/ui/Select.jsx';
import { SELLER_GROUP_TYPES } from '../../features/enquiries/options.js';
import { useCrafts, useRegions, useSellers } from '../../hooks/queries.js';

const FILTERS = ['region', 'craft', 'type'];

/** Seller discovery: every sample group as a profile card, filterable by region, craft and type. Filters live in the URL. */
export default function MeetSakhisPage() {
  const [params, setParams] = useSearchParams();
  const region = params.get('region') ?? '';
  const craft = params.get('craft') ?? '';
  const type = params.get('type') ?? '';

  const query = useSellers({ region: region || undefined, craft: craft || undefined, groupType: type || undefined });
  const regions = useRegions();
  const crafts = useCrafts();

  const setFilter = (key) => (e) => {
    const next = new URLSearchParams(params);
    if (e.target.value) next.set(key, e.target.value); else next.delete(key);
    setParams(next, { replace: true });
  };
  const clear = () => setParams(new URLSearchParams(), { replace: true });
  const active = FILTERS.some((k) => params.get(k));

  return (
    <InfoPage
      eyebrow="The people behind it"
      title="Meet Our Sakhis"
      description="Women-led groups, cooperatives and individual artisans. These are sample profiles for the demo: real stories and photographs will replace them."
    >
      {() => (
        <>
          <div className="container-page py-8">
            <form role="search" aria-label="Filter Sakhis" onSubmit={(e) => e.preventDefault()} className="grid gap-4 rounded-lg border border-line bg-white p-4 shadow-card sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,1fr))_auto] lg:items-end">
              <FormField label="Region">
                {(f) => (
                  <Select {...f} value={region} onChange={setFilter('region')}>
                    <option value="">All regions</option>
                    {(regions.data ?? []).map((r) => <option key={r.slug} value={r.slug}>{r.name}</option>)}
                  </Select>
                )}
              </FormField>
              <FormField label="Craft">
                {(f) => (
                  <Select {...f} value={craft} onChange={setFilter('craft')}>
                    <option value="">All crafts</option>
                    {(crafts.data ?? []).map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
                  </Select>
                )}
              </FormField>
              <FormField label="Type of group">
                {(f) => (
                  <Select {...f} value={type} onChange={setFilter('type')}>
                    <option value="">All types</option>
                    {SELLER_GROUP_TYPES.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
                  </Select>
                )}
              </FormField>
              <Button type="button" variant="neutral" onClick={clear} disabled={!active}>Clear filters</Button>
            </form>

            <p role="status" className="mt-5 text-small text-brown-muted">
              {query.isSuccess && `${query.data.length} ${query.data.length === 1 ? 'Sakhi group' : 'Sakhi groups'}${active ? ' match your filters' : ''}`}
            </p>

            <div className="mt-4">
              {query.isPending && (
                <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
                  {Array.from({ length: 6 }, (_, i) => <div key={i} className="h-[26rem] animate-pulse rounded-lg bg-brown-50" />)}
                </div>
              )}
              {query.isError && (
                <EmptyState icon={Users} title="We could not load the Sakhis" description="Something went wrong. Please try again." action={<Button onClick={() => query.refetch()}>Try again</Button>} />
              )}
              {query.isSuccess && query.data.length === 0 && (
                <EmptyState
                  icon={Users}
                  title="No Sakhis match these filters"
                  description="Try a different region, craft or type of group."
                  action={<Button onClick={clear}>Clear filters</Button>}
                />
              )}
              {query.isSuccess && query.data.length > 0 && (
                <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {query.data.map((s) => <li key={s.id}><SakhiCard seller={s} /></li>)}
                </ul>
              )}
            </div>
          </div>

          <NextSteps
            title="Keep exploring"
            items={[
              { to: '/become-a-seller', label: 'Become a seller', text: 'Are you a woman entrepreneur or a group? Tell us about your work.' },
              { to: '/odop', label: 'ODOP products', text: 'Browse One District One Product items, verified only.' },
              { to: '/shg-products', label: 'Self Help Group products', text: 'Products from verified SHG sellers.' },
            ]}
          />
        </>
      )}
    </InfoPage>
  );
}
