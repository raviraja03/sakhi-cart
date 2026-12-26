import {
  BarChart3, Bell, Briefcase, FileText, FolderTree, Headphones, LayoutDashboard, Landmark, Package, Settings, ShieldCheck, ShoppingBag, Store, Users,
} from 'lucide-react';

/**
 * Admin modules and the permission(s) that open each. `any`: the user needs at least one of them. The API checks every
 * request again; this only decides what the menu shows.
 */
export const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, any: [] },
  { to: '/orders', label: 'Orders', icon: ShoppingBag, any: ['orders.view'] },
  { to: '/customers', label: 'Customers', icon: Users, any: ['customers.view'] },
  { to: '/sellers', label: 'Sellers', icon: Store, any: ['sellers.view'] },
  { to: '/products', label: 'Products', icon: Package, any: ['products.view'] },
  { to: '/gi-verifications', label: 'GI verification', icon: ShieldCheck, any: ['products.verify_claims'] },
  { to: '/categories', label: 'Categories', icon: FolderTree, any: ['categories.manage'] },
  { to: '/finance', label: 'Finance', icon: Landmark, any: ['payments.view', 'commissions.view', 'settlements.view'] },
  { to: '/cms', label: 'Content', icon: FileText, any: ['cms.manage', 'collections.manage'] },
  { to: '/enquiries', label: 'Corporate enquiries', icon: Briefcase, any: ['enquiries.manage'] },
  { to: '/support', label: 'Support', icon: Headphones, any: ['support.handle'] },
  { to: '/notifications', label: 'Notifications', icon: Bell, any: ['notifications.view'] },
  { to: '/reports', label: 'Reports', icon: BarChart3, any: ['reports.view'] },
  { to: '/settings', label: 'Settings', icon: Settings, any: ['users.manage', 'roles.manage', 'settings.manage', 'audit.view'] },
];

export const allowed = (item, permissions = []) => item.any.length === 0 || item.any.some((p) => permissions.includes(p));
