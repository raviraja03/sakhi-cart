import { useCan } from '../../auth/authStore.js';
import { PageHeader, Tabs } from '../../components/ui/data.jsx';
import { EmptyState } from '../../components/ui/feedback.jsx';
import { useUrlFilters } from '../../hooks/useList.js';
import Audit from './Audit.jsx';
import Marketplace from './Marketplace.jsx';
import Roles from './Roles.jsx';
import Users from './Users.jsx';

const TABS = [['users', 'Admin users', 'users.manage', Users], ['roles', 'Roles and permissions', 'roles.manage', Roles], ['marketplace', 'Marketplace', 'settings.manage', Marketplace], ['audit', 'Audit log', 'audit.view', Audit]];

export default function SettingsPage() {
  const can = useCan();
  const [f, set] = useUrlFilters({ tab: '', q: '', status: '', entityType: '', action: '', page: '1' });
  const tabs = TABS.filter(([, , p]) => can(p));
  const active = tabs.find(([k]) => k === f.tab) ?? tabs[0];
  if (!active) return <EmptyState title="No settings access" />;
  const View = active[3];
  return (
    <>
      <PageHeader title="Settings" description="Who can use the admin panel and what they can do, marketplace configuration, and the audit log." />
      <Tabs label="Settings areas" value={active[0]} onChange={(v) => set({ tab: v, q: '', status: '', entityType: '', action: '' })} tabs={tabs.map(([k, l]) => [k, l])} />
      <View key={active[0]} f={f} set={set} />
    </>
  );
}
