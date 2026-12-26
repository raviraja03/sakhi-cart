import { redirect } from 'react-router-dom';
import MainLayout from './layouts/MainLayout.jsx';
import NotFoundPage from '../pages/NotFoundPage.jsx';
import RouteError, { RootError } from '../components/layout/RouteError.jsx';
import PageLoading from '../components/ui/PageLoading.jsx';
import { liveData } from '../data/api/source.js';

// Pages are code-split. Each `lazy` loader returns the route's Component.
const page =
  (loader, exportName = 'default') =>
  async () => ({ Component: (await loader())[exportName] });

const styleGuideEnabled = import.meta.env.DEV || import.meta.env.VITE_ENABLE_STYLE_GUIDE === 'true';

export const routes = [
  {
    path: '/',
    element: <MainLayout />,
    HydrateFallback: PageLoading,
    errorElement: <RootError />,
    children: [
      {
        // A page that fails to load or render shows a friendly message inside the layout (header and footer stay).
        errorElement: <RouteError />,
        children: [
          { index: true, lazy: page(() => import('../pages/HomePage.jsx')) },
          // The design-system page is a developer tool: only in dev, or when VITE_ENABLE_STYLE_GUIDE=true.
          ...(styleGuideEnabled
            ? [{ path: 'style-guide', lazy: page(() => import('../pages/StyleGuidePage.jsx')) }]
            : []),
          { path: 'shop', lazy: page(() => import('../pages/catalog/ShopPage.jsx')) },
          { path: 'category/:slug', lazy: page(() => import('../pages/catalog/CategoryPage.jsx')) },
          {
            path: 'category/:slug/:sub',
            lazy: page(() => import('../pages/catalog/CategoryPage.jsx')),
          },
          {
            path: 'collections',
            lazy: page(() => import('../pages/catalog/CollectionPage.jsx'), 'CollectionsIndexPage'),
          },
          {
            path: 'collections/:slug',
            lazy: page(() => import('../pages/catalog/CollectionPage.jsx'), 'CollectionPage'),
          },
          {
            path: 'handmade',
            lazy: page(() => import('../pages/catalog/IdentityPage.jsx'), 'HandmadePage'),
          },
          {
            path: 'odop',
            lazy: page(() => import('../pages/catalog/IdentityPage.jsx'), 'OdopPage'),
          },
          {
            path: 'gi-tag',
            lazy: page(() => import('../pages/catalog/IdentityPage.jsx'), 'GiTagPage'),
          },
          {
            path: 'shg-products',
            lazy: page(() => import('../pages/catalog/IdentityPage.jsx'), 'ShgPage'),
          },
          { path: 'search', lazy: page(() => import('../pages/catalog/SearchPage.jsx')) },
          { path: 'products/:slug', lazy: page(() => import('../pages/catalog/ProductPage.jsx')) },
          { path: 'sellers/:slug', lazy: page(() => import('../pages/catalog/SellerPage.jsx')) },
          {
            path: 'regions/:slug',
            lazy: page(() => import('../pages/catalog/PlacePages.jsx'), 'RegionPage'),
          },
          {
            path: 'districts',
            lazy: page(() => import('../pages/catalog/DistrictPages.jsx'), 'DistrictsIndexPage'),
          },
          {
            path: 'districts/:state/:district',
            lazy: page(() => import('../pages/catalog/DistrictPages.jsx'), 'DistrictPage'),
          },
          {
            path: 'crafts/:slug',
            lazy: page(() => import('../pages/catalog/PlacePages.jsx'), 'CraftPage'),
          },
          {
            path: 'image-credits',
            lazy: page(() => import('../pages/catalog/ImageCreditsPage.jsx')),
          },
          { path: 'cart', lazy: page(() => import('../pages/shop/CartPage.jsx')) },
          { path: 'wishlist', lazy: page(() => import('../pages/shop/WishlistPage.jsx')) },
          // The live store checks out against the API (Razorpay); the demo build keeps the Milestone 1 demo checkout.
          { path: 'checkout', lazy: page(() => (liveData ? import('../pages/shop/LiveCheckoutPage.jsx') : import('../pages/shop/CheckoutPage.jsx'))) },
          {
            path: 'order-confirmation/:id',
            lazy: page(() => import('../pages/shop/OrderConfirmationPage.jsx')),
          },
          { path: 'about', lazy: page(() => import('../pages/info/AboutPage.jsx')) },
          { path: 'our-mission', lazy: page(() => import('../pages/info/MissionPage.jsx')) },
          { path: 'meet-our-sakhis', lazy: page(() => import('../pages/info/MeetSakhisPage.jsx')) },
          { path: 'sellers', loader: () => redirect('/meet-our-sakhis') },
          {
            path: 'corporate-enquiry',
            lazy: page(() => import('../pages/info/CorporateEnquiryPage.jsx')),
          },
          { path: 'contact', lazy: page(() => import('../pages/info/ContactPage.jsx')) },
          { path: 'faq', lazy: page(() => import('../pages/info/FaqPage.jsx')) },
          {
            path: 'become-a-seller',
            lazy: page(() => import('../pages/info/BecomeSellerPage.jsx')),
          },
          { path: 'track-order', lazy: page(() => import('../pages/info/TrackOrderPage.jsx')) },
          { path: 'account', lazy: page(() => import('../pages/info/AccountPage.jsx')) },
          { path: 'account/profile', lazy: page(() => import('../pages/auth/ProfilePage.jsx')) },
          { path: 'account/orders/:id', lazy: page(() => import('../pages/shop/OrderDetailsPage.jsx')) },
          { path: 'account/notifications', lazy: page(() => import('../pages/account/NotificationsPage.jsx')) },
          { path: 'account/support', lazy: page(() => import('../pages/account/SupportPages.jsx'), 'SupportListPage') },
          { path: 'account/support/new', lazy: page(() => import('../pages/account/SupportPages.jsx'), 'NewSupportPage') },
          { path: 'account/support/:id', lazy: page(() => import('../pages/account/SupportPages.jsx'), 'SupportThreadPage') },
          { path: 'sign-in', lazy: page(() => import('../pages/auth/SignInPage.jsx')) },
          { path: 'sign-up', lazy: page(() => import('../pages/auth/SignUpPage.jsx')) },
          { path: 'seller/sign-in', lazy: page(() => import('../pages/seller/SellerSignInPage.jsx')) },
          { path: 'seller/sign-up', lazy: page(() => import('../pages/seller/SellerSignUpPage.jsx')) },
          { path: 'seller/application', lazy: page(() => import('../pages/seller/SellerApplicationPage.jsx')) },
          { path: 'seller', lazy: page(() => import('../pages/seller/SellerDashboardPage.jsx')) },
          { path: 'seller/orders', lazy: page(() => import('../pages/seller/SellerOrdersPage.jsx')) },
          { path: 'seller/orders/:id', lazy: page(() => import('../pages/seller/SellerOrderPage.jsx')) },
          { path: 'seller/returns', lazy: page(() => import('../pages/seller/SellerReturnsPage.jsx')) },
          { path: 'seller/earnings', lazy: page(() => import('../pages/seller/SellerEarningsPage.jsx')) },
          { path: 'seller/reports', lazy: page(() => import('../pages/seller/SellerReportsPage.jsx')) },
          { path: 'seller/profile', lazy: page(() => import('../pages/seller/SellerProfilePage.jsx')) },
          { path: 'seller/products', lazy: page(() => import('../pages/seller/SellerProductsPage.jsx')) },
          { path: 'seller/products/:id', lazy: page(() => import('../pages/seller/SellerProductEditPage.jsx')) },
          { path: 'seller/inventory', lazy: page(() => import('../pages/seller/SellerInventoryPage.jsx')) },
          { path: 'seller/gi-verification', lazy: page(() => import('../pages/seller/SellerGiPage.jsx')) },
          // Staff screens. Hidden from navigation and noindex; the API enforces who may use them.
          // Staff tools live in the separate admin app (apps/admin); old links land on a notice.
          { path: 'admin/*', lazy: page(() => import('../pages/AdminMovedPage.jsx')) },
          {
            path: 'journal',
            lazy: page(() => import('../pages/info/JournalPages.jsx'), 'JournalPage'),
          },
          {
            path: 'journal/:slug',
            lazy: page(() => import('../pages/info/JournalPages.jsx'), 'JournalPostPage'),
          },
          {
            path: 'shipping-policy',
            lazy: page(() => import('../pages/info/PolicyPage.jsx'), 'ShippingPolicyPage'),
          },
          {
            path: 'cancellation-policy',
            lazy: page(() => import('../pages/info/PolicyPage.jsx'), 'CancellationPolicyPage'),
          },
          {
            path: 'returns-and-exchange',
            lazy: page(() => import('../pages/info/PolicyPage.jsx'), 'ReturnsPolicyPage'),
          },
          {
            path: 'refund-policy',
            lazy: page(() => import('../pages/info/PolicyPage.jsx'), 'RefundPolicyPage'),
          },
          {
            path: 'privacy-policy',
            lazy: page(() => import('../pages/info/PolicyPage.jsx'), 'PrivacyPolicyPage'),
          },
          { path: 'terms', lazy: page(() => import('../pages/info/PolicyPage.jsx'), 'TermsPage') },
          {
            path: 'grievance-redressal',
            lazy: page(() => import('../pages/info/PolicyPage.jsx'), 'GrievancePage'),
          },
          {
            path: 'seller-agreement',
            lazy: page(() => import('../pages/info/PolicyPage.jsx'), 'SellerAgreementPage'),
          },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
];
