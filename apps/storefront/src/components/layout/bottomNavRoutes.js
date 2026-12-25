/**
 * Route rules for the mobile bottom navigation (BottomNav.jsx).
 *
 * Pages that have their own bottom action bar (product page: add to cart), a focused flow (checkout), or that are not
 * part of the shop (seller portal) do not show the bar. `/sellers/:slug` (a seller's shop page) does.
 */
const HIDDEN_ON = [/^\/checkout(\/|$)/, /^\/products\//, /^\/seller(\/|$)/, /^\/admin(\/|$)/];

export function bottomNavHidden(pathname) {
  return HIDDEN_ON.some((re) => re.test(pathname));
}

const CATEGORY_PATHS = [/^\/category\//, /^\/shop(\/|$)/, /^\/collections(\/|$)/, /^\/(handmade|odop|gi-tag|shg-products)(\/|$)/];

/** Which item a path belongs to: 'home' | 'categories' | 'wishlist' | 'account' | 'cart', or null (e.g. an info page). */
export function activeItem(pathname) {
  if (pathname === '/') return 'home';
  if (CATEGORY_PATHS.some((re) => re.test(pathname))) return 'categories';
  if (/^\/wishlist(\/|$)/.test(pathname)) return 'wishlist';
  if (/^\/(account|sign-in|sign-up)(\/|$)/.test(pathname)) return 'account';
  if (/^\/cart(\/|$)/.test(pathname)) return 'cart';
  return null;
}
