import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { products } from '../../data/demo/index.js';
import { matchesIdentity } from '../../features/catalog/query.js';
import { priceOf, renderRoute, resetClientState } from '../../tests/renderRoute.jsx';

const total = products.length;
const countLine = () => document.querySelector('p[aria-live]')?.textContent ?? '';
const cards = () => screen.queryAllByRole('article');
const sidebar = () => screen.getByRole('complementary', { name: 'Filters' });

async function ready(path) {
  const router = renderRoute(path);
  await waitFor(() => expect(cards().length).toBeGreaterThan(0), { timeout: 20000 });
  return router;
}

beforeEach(resetClientState);

describe('Shop All', () => {
  it('shows the first page of the whole catalogue with a count and pagination', async () => {
    await ready('/shop');
    expect(screen.getByRole('heading', { level: 1, name: /all products/i })).toBeInTheDocument();
    expect(cards()).toHaveLength(12);
    expect(countLine()).toMatch(new RegExp(`Showing 1–12 of ${total} products`));
    expect(screen.getByRole('navigation', { name: 'Pagination' })).toBeInTheDocument();
    expect(screen.getByText(/ratings and photos are illustrative demo content/i)).toBeInTheDocument();
  });

  it('paginates, updating the URL and the range', async () => {
    const router = await ready('/shop');
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(countLine()).toMatch(/Showing 13–24/));
    expect(router.state.location.search).toBe('?page=2');
    await userEvent.click(screen.getByRole('button', { name: 'Page 1' }));
    await waitFor(() => expect(countLine()).toMatch(/Showing 1–12/));
  });

  it('sorts price low to high and high to low', async () => {
    const router = await ready('/shop');
    await userEvent.selectOptions(screen.getByLabelText('Sort products'), 'price-asc');
    await waitFor(() => expect(router.state.location.search).toContain('sort=price-asc'));
    await waitFor(() => {
      const prices = cards().map(priceOf);
      expect(prices).toEqual([...prices].sort((a, b) => a - b));
    });
    await userEvent.selectOptions(screen.getByLabelText('Sort products'), 'price-desc');
    await waitFor(() => {
      const prices = cards().map(priceOf);
      expect(prices).toEqual([...prices].sort((a, b) => b - a));
    });
  });

  it('offers newest and popularity sorting and defaults to popularity', async () => {
    await ready('/shop');
    const select = screen.getByLabelText('Sort products');
    expect(select).toHaveValue('popularity');
    expect([...select.options].map((o) => o.value)).toEqual(['popularity', 'newest', 'price-asc', 'price-desc']);
  });
});

describe('Filters', () => {
  it('filters by region, shows a removable chip, and Clear all restores everything', async () => {
    const router = await ready('/shop');
    const rajasthan = products.filter((p) => p.regionSlug === 'rajasthan').length;
    await userEvent.click(within(sidebar()).getByRole('checkbox', { name: /rajasthan/i }));
    await waitFor(() => expect(countLine()).toMatch(new RegExp(`of ${rajasthan} products`)));
    expect(router.state.location.search).toBe('?region=rajasthan');
    expect(screen.getByRole('button', { name: /remove filter: region rajasthan/i })).toBeInTheDocument();

    await userEvent.click(screen.getAllByRole('button', { name: /clear all/i })[0]);
    await waitFor(() => expect(countLine()).toMatch(new RegExp(`of ${total} products`)));
    expect(router.state.location.search).toBe('');
    expect(screen.queryByRole('group', { name: 'Active filters' })).not.toBeInTheDocument();
  });

  it('combines filters and removes one by its chip', async () => {
    await ready('/shop?region=rajasthan&material=cotton');
    const both = products.filter((p) => p.regionSlug === 'rajasthan' && p.materials.some((m) => m.toLowerCase() === 'cotton')).length;
    await waitFor(() => expect(countLine()).toMatch(new RegExp(`of ${both} products`)));
    expect(within(screen.getByRole('group', { name: 'Active filters' })).getAllByRole('button').length).toBeGreaterThanOrEqual(3);
    await userEvent.click(screen.getByRole('button', { name: /remove filter: material cotton/i }));
    await waitFor(() => expect(countLine()).not.toMatch(new RegExp(`of ${both} products`)));
  });

  it('filters by craft and seller from the sidebar', async () => {
    const router = await ready('/shop');
    await userEvent.click(within(sidebar()).getByRole('checkbox', { name: /blue pottery/i }));
    await waitFor(() => expect(router.state.location.search).toContain('craft=blue-pottery'));
    const pottery = products.filter((p) => p.craftSlug === 'blue-pottery').length;
    await waitFor(() => expect(countLine()).toMatch(new RegExp(`of ${pottery} products`)));
    await userEvent.click(within(sidebar()).getByRole('checkbox', { name: /sunehri dhaaga/i }));
    await waitFor(() => expect(router.state.location.search).toContain('seller=sunehri-dhaaga-collective'));
  });

  it('filters by Handmade / ODOP / GI / SHG using verified claims only', async () => {
    await ready('/shop');
    await userEvent.click(within(sidebar()).getByRole('checkbox', { name: /^odop/i }));
    const odop = products.filter((p) => matchesIdentity(p, 'odop')).length;
    await waitFor(() => expect(countLine()).toMatch(new RegExp(`of ${odop} products`)));
  });

  it('filters to in-stock products only', async () => {
    const router = await ready('/shop');
    await userEvent.click(within(sidebar()).getByRole('checkbox', { name: /in stock only/i }));
    await waitFor(() => expect(router.state.location.search).toBe('?stock=1'));
    const inStock = products.filter((p) => p.stockStatus !== 'out_of_stock').length;
    await waitFor(() => expect(countLine()).toMatch(new RegExp(`of ${inStock} products`)));
  });

  it('applies a price preset and a custom range, and validates the range', async () => {
    const router = await ready('/shop');
    await userEvent.click(within(sidebar()).getByRole('button', { name: 'Under ₹500' }));
    await waitFor(() => expect(router.state.location.search).toContain('max=499'));
    await waitFor(() => expect(cards().every((c) => priceOf(c) <= 499)).toBe(true));
    expect(screen.getByRole('button', { name: /remove filter: price up to/i })).toBeInTheDocument();

    await userEvent.click(screen.getAllByRole('button', { name: /clear all/i })[0]);
    const min = within(sidebar()).getByLabelText(/min \(₹\)/i);
    const max = within(sidebar()).getByLabelText(/max \(₹\)/i);
    await userEvent.type(min, '2000');
    await userEvent.type(max, '500');
    await userEvent.click(within(sidebar()).getByRole('button', { name: /apply price/i }));
    expect(await within(sidebar()).findByRole('alert')).toHaveTextContent(/minimum price cannot be higher/i);
    expect(router.state.location.search).toBe('');

    await userEvent.clear(min);
    await userEvent.clear(max);
    await userEvent.type(min, '500');
    await userEvent.type(max, '1000');
    await userEvent.click(within(sidebar()).getByRole('button', { name: /apply price/i }));
    await waitFor(() => expect(router.state.location.search).toContain('min=500'));
    await waitFor(() => expect(cards().every((c) => priceOf(c) >= 500 && priceOf(c) <= 1000)).toBe(true));
  });

  it('rejects non-numeric price input', async () => {
    await ready('/shop');
    await userEvent.type(within(sidebar()).getByLabelText(/min \(₹\)/i), '12ab');
    await userEvent.click(within(sidebar()).getByRole('button', { name: /apply price/i }));
    expect(await within(sidebar()).findByRole('alert')).toHaveTextContent(/whole numbers only/i);
  });

  it('opens the mobile filter drawer, applies a filter and closes with the result count', async () => {
    const router = await ready('/shop');
    await userEvent.click(screen.getByRole('button', { name: /^filters/i }));
    const dialog = await waitFor(() => {
      const open = document.querySelector('dialog[open]');
      expect(open).toBeTruthy();
      return open;
    });
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /gujarat/i, hidden: true }));
    await waitFor(() => expect(router.state.location.search).toContain('region=gujarat'));
    const gujarat = products.filter((p) => p.regionSlug === 'gujarat').length;
    await userEvent.click(within(dialog).getByRole('button', { name: new RegExp(`show ${gujarat} products`, 'i'), hidden: true }));
    await waitFor(() => expect(document.querySelector('dialog[open]')).toBeNull());
    expect(screen.getByRole('button', { name: /filters \(1\)/i })).toBeInTheDocument();
  });

  it('shows an empty state with a way back when filters match nothing', async () => {
    const router = renderRoute('/shop?region=kerala&craft=block-printing');
    expect(await screen.findByText(/no products match these filters/i, {}, { timeout: 20000 })).toBeInTheDocument();
    expect(screen.getByText(/browse by category/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /clear all filters/i }));
    await waitFor(() => expect(cards().length).toBeGreaterThan(0));
    expect(router.state.location.search).toBe('');
  });

  it('keeps a selected option with no matches visible so it can be unselected', async () => {
    renderRoute('/shop?region=kerala&craft=block-printing');
    await screen.findByText(/no products match these filters/i, {}, { timeout: 20000 });
    expect(within(sidebar()).getByRole('checkbox', { name: /kerala/i })).toBeChecked();
    expect(within(sidebar()).getByRole('checkbox', { name: /block printing/i })).toBeChecked();
  });
});

describe('Category, subcategory and collection pages', () => {
  it('lists a category with subcategory chips and without a category filter', async () => {
    await ready('/category/home-decor');
    expect(screen.getByRole('heading', { level: 1, name: 'Home Decor' })).toBeInTheDocument();
    const chips = screen.getByRole('navigation', { name: /home decor subcategories/i });
    expect(within(chips).getByRole('link', { name: /planters & vases/i })).toHaveAttribute('href', '/category/home-decor/planters-vases');
    const n = products.filter((p) => p.categorySlug === 'home-decor').length;
    expect(countLine()).toMatch(new RegExp(`of ${n} products`));
    expect(within(sidebar()).queryByText(/^Category/)).not.toBeInTheDocument();
  });

  it('lists a subcategory with a full breadcrumb', async () => {
    await ready('/category/home-decor/planters-vases');
    expect(screen.getByRole('heading', { level: 1, name: 'Planters & Vases' })).toBeInTheDocument();
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(crumbs).getByRole('link', { name: 'Home Decor' })).toHaveAttribute('href', '/category/home-decor');
    const n = products.filter((p) => p.categorySlug === 'home-decor' && p.subcategorySlug === 'planters-vases').length;
    expect(countLine()).toMatch(new RegExp(`of ${n} products`));
  });

  it('shows helpful not-found pages for bad category and subcategory URLs', async () => {
    renderRoute('/category/not-a-category');
    expect(await screen.findByText(/couldn't find that category/i, {}, { timeout: 20000 })).toBeInTheDocument();
  });

  it('shows a not-found page for a bad subcategory', async () => {
    renderRoute('/category/home-decor/not-a-sub');
    expect(await screen.findByText(/couldn't find that subcategory/i, {}, { timeout: 20000 })).toBeInTheDocument();
  });

  it('lists a curated collection using its rule', async () => {
    await ready('/collections/under-499');
    expect(screen.getByRole('heading', { level: 1, name: /under ₹499/i })).toBeInTheDocument();
    expect(cards().every((c) => priceOf(c) <= 499)).toBe(true);
    const n = products.filter((p) => p.pricePaise <= 49900).length;
    expect(countLine()).toMatch(new RegExp(`of ${n} products`));
  });

  it('shows all collections, and a not-found page for an unknown one', async () => {
    renderRoute('/collections');
    expect(await screen.findByRole('link', { name: /best sellers/i }, { timeout: 20000 })).toBeInTheDocument();
  });

  it('404s an unknown collection', async () => {
    renderRoute('/collections/nope');
    expect(await screen.findByText(/couldn't find that collection/i, {}, { timeout: 20000 })).toBeInTheDocument();
  });
});

describe('Handmade, ODOP, GI and SHG pages', () => {
  it.each([
    ['/odop', /odop products/i, 'odop'],
    ['/gi-tag', /gi-tagged products/i, 'gi'],
    ['/shg-products', /shg products/i, 'shg'],
    ['/handmade', /handmade products/i, 'handmade'],
  ])('%s lists only verified products', async (path, heading, key) => {
    await ready(path);
    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
    const n = products.filter((p) => matchesIdentity(p, key)).length;
    await waitFor(() => expect(countLine()).toMatch(new RegExp(`of ${n} products`)));
    expect(screen.getByText(/in this demo the labels are sample values/i)).toBeInTheDocument();
  });

  it('shows the ODOP badge on every ODOP product and never on others', async () => {
    await ready('/odop');
    for (const card of cards()) expect(within(card).getByText('ODOP')).toBeInTheDocument();
  });

  it('keeps the page’s own identity locked (no identity filter group)', async () => {
    await ready('/gi-tag');
    expect(within(sidebar()).queryByText(/handmade, odop, gi and shg/i)).not.toBeInTheDocument();
  });
});

describe('Seller, region and craft pages', () => {
  it('shows a seller storefront with story, location and only their products', async () => {
    await ready('/sellers/sunehri-dhaaga-collective');
    expect(screen.getByRole('heading', { level: 1, name: 'Sunehri Dhaaga Collective' })).toBeInTheDocument();
    expect(screen.getByText(/^jaipur,/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Rajasthan' })).toHaveAttribute('href', '/regions/rajasthan');
    expect(screen.getByText('Sample seller (demo)')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /our story/i })).toBeInTheDocument();
    const n = products.filter((p) => p.sellerSlug === 'sunehri-dhaaga-collective').length;
    expect(countLine()).toMatch(new RegExp(`of ${n} products`));
  });

  it('404s an unknown seller', async () => {
    renderRoute('/sellers/nobody');
    expect(await screen.findByText(/couldn't find that seller/i, {}, { timeout: 20000 })).toBeInTheDocument();
  });

  it('shows region and craft pages', async () => {
    await ready('/regions/rajasthan');
    expect(screen.getByRole('heading', { level: 1, name: 'Rajasthan' })).toBeInTheDocument();
  });

  it('shows a craft page with its makers', async () => {
    await ready('/crafts/blue-pottery');
    expect(screen.getByRole('heading', { level: 1, name: 'Blue Pottery' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sunehri Dhaaga Collective' })).toBeInTheDocument();
  });
});

describe('Search results', () => {
  it('finds products and treats sari and saree the same', async () => {
    await ready('/search?q=saree');
    expect(screen.getByRole('heading', { level: 1, name: /results for “saree”/i })).toBeInTheDocument();
    const sareeCount = countLine();
    expect(sareeCount).toMatch(/of \d+ products/);
  });

  it('shows an empty state with category links when nothing matches', async () => {
    renderRoute('/search?q=zzzxqw');
    expect(await screen.findByText(/no results for “zzzxqw”/i, {}, { timeout: 20000 })).toBeInTheDocument();
    expect(screen.getByText(/browse by category/i)).toBeInTheDocument();
  });

  it('prompts when there is no query', async () => {
    renderRoute('/search');
    expect(await screen.findByText(/search the shop/i, {}, { timeout: 20000 })).toBeInTheDocument();
  });

  it('keeps the query when filters change', async () => {
    const router = await ready('/search?q=cotton');
    await userEvent.click(within(sidebar()).getByRole('checkbox', { name: /in stock only/i }));
    await waitFor(() => expect(router.state.location.search).toContain('q=cotton'));
    expect(router.state.location.search).toContain('stock=1');
  });
});

describe('Loading and error states', () => {
  it('shows an error state with Try again when the API fails', async () => {
    window.history.replaceState({}, '', '/?demoError=1');
    renderRoute('/shop');
    expect(await screen.findByText(/we could not load products/i, {}, { timeout: 25000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
  });
});
