import { useMemo } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { MapPin, PackageOpen, Store } from 'lucide-react';
import CatalogListing from '../../components/catalog/CatalogListing.jsx';
import HeaderSkeleton from '../../components/catalog/HeaderSkeleton.jsx';
import DistrictBrowser, { DistrictGridSkeleton } from '../../components/districts/DistrictBrowser.jsx';
import PageHeader from '../../components/layout/PageHeader.jsx';
import PageMeta from '../../components/layout/PageMeta.jsx';
import Button from '../../components/ui/Button.jsx';
import EmptyState from '../../components/ui/EmptyState.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import QueryBoundary from '../../components/ui/QueryBoundary.jsx';
import ResourceNotFound from '../../components/ui/ResourceNotFound.jsx';
import Select from '../../components/ui/Select.jsx';
import { useDistrict, useDistricts } from '../../hooks/queries.js';
import { useLanguage, useT } from '../../i18n/useT.js';
import { altLang, districtAltName, districtName, districtPath } from '../../lib/districtText.js';

/** Groups districts by state, keeping the API order (states, then districts, in master order). */
function byState(list) {
  const groups = new Map();
  for (const d of list) {
    if (!groups.has(d.state.slug)) groups.set(d.state.slug, { state: d.state, districts: [] });
    groups.get(d.state.slug).districts.push(d);
  }
  return [...groups.values()];
}

/** /districts: every district of the master, searchable, with how many products each has. */
export function DistrictsIndexPage() {
  const t = useT();
  const query = useDistricts({});
  return (
    <>
      <PageMeta title={t('districts.index.metaTitle')} description={t('districts.index.metaDescription')} />
      <PageHeader
        eyebrow={t('districts.index.eyebrow')}
        title={t('districts.index.title')}
        description={t('districts.index.body')}
        breadcrumbs={[{ label: t('nav.home'), to: '/' }, { label: t('districts.page.districts') }]}
      />
      <div className="container-page py-8 lg:py-10">
        <QueryBoundary
          query={query}
          errorTitle={t('districts.section.loadError')}
          skeleton={<DistrictGridSkeleton count={16} label={t('districts.section.loading')} />}
          isEmpty={(d) => d.length === 0}
          empty={<EmptyState icon={MapPin} title={t('districts.index.empty')} action={<Button as={Link} to="/shop">{t('common.browseShop')}</Button>} />}
        >
          {(list) => (
            <div className="space-y-10">
              {byState(list).map(({ state, districts }) => {
                const stateName = t.taxonomy('region', state.slug, state.name);
                return (
                  <section key={state.slug} aria-labelledby={`state-${state.slug}`}>
                    <h2 id={`state-${state.slug}`} className="mb-4 flex items-center gap-2 text-h3">
                      <MapPin className="size-5 text-marigold-600" aria-hidden="true" /> {stateName}
                    </h2>
                    <DistrictBrowser districts={districts} stateName={stateName} />
                  </section>
                );
              })}
            </div>
          )}
        </QueryBoundary>
      </div>
    </>
  );
}

/** A native select of the state's districts: the quickest way to move to another district on any screen size. */
function ChangeDistrict({ district }) {
  const t = useT();
  const { lang } = useLanguage();
  const navigate = useNavigate();
  const query = useDistricts({ state: district.state.slug });
  const options = query.data ?? [district];
  return (
    <div className="w-full sm:w-72">
      <label htmlFor="change-district" className="mb-1 block text-small font-medium text-brown">{t('districts.page.change')}</label>
      <Select
        id="change-district"
        value={district.slug}
        disabled={!query.data}
        onChange={(e) => {
          const next = options.find((d) => d.slug === e.target.value);
          if (next) navigate(districtPath(next));
        }}
      >
        {options.map((d) => (
          <option key={d.id} value={d.slug}>
            {districtName(d, lang)}{d.productCount > 0 ? ` · ${t('districts.browser.products', { count: d.productCount })}` : ''}
          </option>
        ))}
      </Select>
    </div>
  );
}

/**
 * /districts/:state/:district: the products of sellers located in one district. The district is looked up by its
 * slugs and the listing is filtered by the district id the API returned (never by a name typed in the URL).
 */
export function DistrictPage() {
  const t = useT();
  const { lang } = useLanguage();
  const { state, district: slug } = useParams();
  const query = useDistrict(state, slug);
  const id = query.data?.id;
  const scope = useMemo(() => (id ? { district: [id] } : null), [id]);

  if (query.isPending) return <HeaderSkeleton />;
  if (query.isError) {
    return query.error?.status === 404
      ? <ResourceNotFound what="district" backTo="/districts" backLabel={t('districts.page.browseDistricts')} />
      : <ErrorState title={t('districts.page.loadError')} onRetry={() => query.refetch()} />;
  }
  const district = query.data;
  const name = districtName(district, lang);
  const alt = districtAltName(district, lang);
  const stateName = t.taxonomy('region', district.state.slug, district.state.name);

  return (
    <>
      <PageMeta title={t('districts.page.metaTitle', { name, state: stateName })} description={t('districts.page.metaDescription', { name, state: stateName })} />
      <PageHeader
        eyebrow={t('districts.page.eyebrow', { state: stateName })}
        title={<>{name}{alt && <span lang={altLang(lang)} className="ml-3 align-middle text-h4 font-medium text-brown-muted">{alt}</span>}</>}
        description={t('districts.page.intro', { name, state: stateName })}
        breadcrumbs={[{ label: t('nav.home'), to: '/' }, { label: t('districts.page.districts'), to: '/districts' }, { label: name }]}
      >
        <div className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          {district.productCount > 0 ? (
            <p className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-brown">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-leaf-50 px-3 py-1 font-medium text-leaf-600">
                <PackageOpen className="size-4" aria-hidden="true" /> {t('districts.page.count', { count: district.productCount })}
              </span>
              <span className="inline-flex items-center gap-1.5 text-brown-muted">
                <Store className="size-4" aria-hidden="true" /> {t('districts.page.sellers', { count: district.sellerCount })}
              </span>
            </p>
          ) : <span />}
          <ChangeDistrict district={district} />
        </div>
      </PageHeader>
      {district.productCount > 0 && scope ? (
        <CatalogListing scope={scope} hide={['region']} />
      ) : (
        <div className="container-page">
          <EmptyState
            icon={MapPin}
            title={t('districts.page.emptyTitle', { name })}
            description={t('districts.page.emptyBody')}
            action={
              <>
                <Button as={Link} to="/districts">{t('districts.page.browseDistricts')}</Button>
                <Button as={Link} to="/shop" variant="secondary">{t('common.browseShop')}</Button>
              </>
            }
          />
        </div>
      )}
    </>
  );
}
