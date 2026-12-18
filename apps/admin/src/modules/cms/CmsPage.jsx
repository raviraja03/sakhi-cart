import { useCan } from '../../auth/authStore.js';
import { PageHeader, Tabs } from '../../components/ui/data.jsx';
import { EmptyState } from '../../components/ui/feedback.jsx';
import { useUrlFilters } from '../../hooks/useList.js';
import Banners from './Banners.jsx';
import Collections from './Collections.jsx';
import Faqs from './Faqs.jsx';
import Pages from './Pages.jsx';
import Policies from './Policies.jsx';
import Sections from './Sections.jsx';

const TABS = [
  ['banners', 'Homepage banners', 'cms.manage', Banners], ['sections', 'Homepage sections', 'cms.manage', Sections], ['collections', 'Featured collections', 'collections.manage', Collections],
  ['pages', 'Pages', 'cms.manage', (p) => <Pages type="PAGE" {...p} />], ['stories', 'Artisan stories', 'cms.manage', (p) => <Pages type="STORY" {...p} />], ['brand', 'Brand stories', 'cms.manage', (p) => <Pages type="BRAND_STORY" {...p} />],
  ['journal', 'Journal', 'cms.manage', (p) => <Pages type="JOURNAL" {...p} />], ['faqs', 'FAQs', 'cms.manage', Faqs], ['policies', 'Policies', 'cms.manage', Policies],
];

export default function CmsPage() {
  const can = useCan();
  const [f, set] = useUrlFilters({ tab: '', q: '', status: '', page: '1' });
  const tabs = TABS.filter(([, , perm]) => can(perm));
  const active = tabs.find(([k]) => k === f.tab) ?? tabs[0];
  if (!active) return <EmptyState title="No content access" />;
  const View = active[3];
  return (
    <>
      <PageHeader title="Content" description="What the storefront shows: banners, homepage blocks, collections, pages (such as About), artisan and brand stories, the journal, FAQs and policies." />
      <Tabs label="Content areas" value={active[0]} onChange={(v) => set({ tab: v, q: '', status: '' })} tabs={tabs.map(([k, l]) => [k, l])} />
      <View key={active[0]} f={f} set={set} />
    </>
  );
}
