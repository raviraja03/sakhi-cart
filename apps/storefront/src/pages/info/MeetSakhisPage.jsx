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
import { useT } from '../../i18n/useT.js';

const FILTERS = ['region', 'craft', 'type'];

/** Seller discovery: every sample group as a profile card, filterable by region, craft and type. Filters live in the URL. */
export default function MeetSakhisPage() {
  const t = useT();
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
      eyebrow={t('enquiry.sakhis.eyebrow')}
      title={t('enquiry.sakhis.title')}
      description={t('enquiry.sakhis.description')}
    >
      {() => (
        <>
          <div className="container-page py-8">
            <form role="search" aria-label={t('enquiry.sakhis.filter')} onSubmit={(e) => e.preventDefault()} className="grid gap-4 rounded-lg border border-line bg-white p-4 shadow-card sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,1fr))_auto] lg:items-end">
              <FormField label={t('enquiry.sakhis.region')}>
                {(f) => (
                  <Select {...f} value={region} onChange={setFilter('region')}>
                    <option value="">{t('enquiry.sakhis.allRegions')}</option>
                    {(regions.data ?? []).map((r) => <option key={r.slug} value={r.slug}>{t.taxonomy('region', r.slug, r.name)}</option>)}
                  </Select>
                )}
              </FormField>
              <FormField label={t('enquiry.sakhis.craft')}>
                {(f) => (
                  <Select {...f} value={craft} onChange={setFilter('craft')}>
                    <option value="">{t('enquiry.sakhis.allCrafts')}</option>
                    {(crafts.data ?? []).map((c) => <option key={c.slug} value={c.slug}>{t.taxonomy('craft', c.slug, c.name)}</option>)}
                  </Select>
                )}
              </FormField>
              <FormField label={t('enquiry.sakhis.type')}>
                {(f) => (
                  <Select {...f} value={type} onChange={setFilter('type')}>
                    <option value="">{t('enquiry.sakhis.allTypes')}</option>
                    {SELLER_GROUP_TYPES.map((g) => <option key={g.value} value={g.value}>{t.or(`enquiry.groupTypes.${g.value}`, g.label)}</option>)}
                  </Select>
                )}
              </FormField>
              <Button type="button" variant="neutral" onClick={clear} disabled={!active}>{t('enquiry.sakhis.clear')}</Button>
            </form>

            <p role="status" className="mt-5 text-small text-brown-muted">
              {query.isSuccess && t(active ? 'enquiry.sakhis.countFiltered' : 'enquiry.sakhis.count', { count: query.data.length })}
            </p>

            <div className="mt-4">
              {query.isPending && (
                <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
                  {Array.from({ length: 6 }, (_, i) => <div key={i} className="h-[26rem] animate-pulse rounded-lg bg-brown-50" />)}
                </div>
              )}
              {query.isError && (
                <EmptyState icon={Users} title={t('enquiry.sakhis.loadError')} description={t('enquiry.sakhis.loadErrorBody')} action={<Button onClick={() => query.refetch()}>{t('common.tryAgain')}</Button>} />
              )}
              {query.isSuccess && query.data.length === 0 && (
                <EmptyState
                  icon={Users}
                  title={t('enquiry.sakhis.noneTitle')}
                  description={t('enquiry.sakhis.noneBody')}
                  action={<Button onClick={clear}>{t('enquiry.sakhis.clear')}</Button>}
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
            title={t('enquiry.sakhis.keepExploring')}
            items={[
              { to: '/become-a-seller', label: t('enquiry.sakhis.nextSeller'), text: t('enquiry.sakhis.nextSellerText') },
              { to: '/odop', label: t('enquiry.sakhis.nextOdop'), text: t('enquiry.sakhis.nextOdopText') },
              { to: '/shg-products', label: t('enquiry.sakhis.nextShg'), text: t('enquiry.sakhis.nextShgText') },
            ]}
          />
        </>
      )}
    </InfoPage>
  );
}
