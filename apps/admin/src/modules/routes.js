/**
 * Every admin page, its URL and the permissions that open it (at least one of `any`). Pages are code-split per module.
 * Keep `any` in step with layout/nav.js and with the API's own checks.
 */
export const MODULE_ROUTES = [
  { path: '', load: () => import('./dashboard/DashboardPage.jsx') },
  { path: 'orders', load: () => import('./orders/OrdersPage.jsx'), any: ['orders.view'] },
  { path: 'orders/:id', load: () => import('./orders/OrderDetailPage.jsx'), any: ['orders.view'] },
  { path: 'finance', load: () => import('./finance/FinancePage.jsx'), any: ['payments.view', 'commissions.view', 'settlements.view'] },
  { path: 'finance/settlements/:id', load: () => import('./finance/SettlementPage.jsx'), any: ['settlements.view'] },
  { path: 'cms', load: () => import('./cms/CmsPage.jsx'), any: ['cms.manage', 'collections.manage'] },
  { path: 'enquiries', load: () => import('./service/EnquiriesPage.jsx'), any: ['enquiries.manage'] },
  { path: 'enquiries/:id', load: () => import('./service/EnquiryPage.jsx'), any: ['enquiries.manage'] },
  { path: 'support', load: () => import('./service/SupportPage.jsx'), any: ['support.handle'] },
  { path: 'support/:id', load: () => import('./service/TicketPage.jsx'), any: ['support.handle'] },
  { path: 'notifications', load: () => import('./notifications/NotificationsPage.jsx'), any: ['notifications.view'] },
  { path: 'notifications/templates/:id', load: () => import('./notifications/TemplatePage.jsx'), any: ['notifications.view'] },
  { path: 'reports', load: () => import('./reports/ReportsPage.jsx'), any: ['reports.view'] },
  { path: 'settings', load: () => import('./settings/SettingsPage.jsx'), any: ['users.manage', 'roles.manage', 'settings.manage', 'audit.view'] },
  { path: 'customers', load: () => import('./customers/CustomersPage.jsx'), any: ['customers.view'] },
  { path: 'sellers', load: () => import('./sellers/SellersPage.jsx'), any: ['sellers.view'] },
  { path: 'sellers/:id', load: () => import('./sellers/SellerDetailPage.jsx'), any: ['sellers.view'] },
  { path: 'products', load: () => import('./products/ProductsPage.jsx'), any: ['products.view'] },
  { path: 'products/:id', load: () => import('./products/ProductDetailPage.jsx'), any: ['products.view'] },
  { path: 'gi-verifications', load: () => import('./gi/GiVerificationsPage.jsx'), any: ['products.verify_claims'] },
  { path: 'gi-verifications/:id', load: () => import('./gi/GiVerificationDetailPage.jsx'), any: ['products.verify_claims'] },
  { path: 'categories', load: () => import('./categories/CategoriesPage.jsx'), any: ['categories.manage'] },
  { path: 'customers/:id', load: () => import('./customers/CustomerDetailPage.jsx'), any: ['customers.view'] },
];
