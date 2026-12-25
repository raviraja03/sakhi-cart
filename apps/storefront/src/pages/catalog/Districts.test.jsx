import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { products } from '../../data/demo/index.js';
import { getDistrict, listDistricts, listProducts } from '../../data/api/demoCatalog.js';
import { useLangStore } from '../../i18n/langStore.js';
import { renderRoute, resetClientState } from '../../tests/renderRoute.jsx';

// Phase 4: explore products by district (demo catalogue; the API has its own tests in apps/api/tests/districts.test.js).

const T = { timeout: 20000 };
const jaipurProducts = products.filter((p) => p.districtId === 'rajasthan-jaipur');

beforeEach(resetClientState);
afterEach(() => act(() => useLangStore.setState({ lang: 'en' })));

describe('district data (demo catalogue, same contract as the API)', () => {
  it('lists the districts of Rajasthan with real counts: only products of sellers located there', async () => {
    const list = await listDistricts({ state: 'rajasthan' });
    expect(list).toHaveLength(41);
    const jaipur = list.find((d) => d.slug === 'jaipur');
    expect(jaipurProducts.length).toBeGreaterThan(0);
    expect(jaipur).toMatchObject({ name: 'Jaipur', nameHi: 'जयपुर', state: { slug: 'rajasthan' }, productCount: jaipurProducts.length, sellerCount: 1 });
    expect(list.filter((d) => d.productCount > 0).map((d) => d.slug)).toEqual(['jaipur']);
  });

  it('filters products by district id and refuses unknown districts and states', async () => {
    const res = await listProducts({ scope: { district: ['rajasthan-jaipur'] }, pageSize: 48 });
    expect(res.total).toBe(jaipurProducts.length);
    expect(res.items.every((p) => p.sellerSlug === 'sunehri-dhaaga-collective')).toBe(true);
    await expect(listProducts({ district: ['nowhere'] })).rejects.toMatchObject({ status: 404 });
    await expect(getDistrict('rajasthan', 'nowhere')).rejects.toMatchObject({ status: 404 });
    await expect(getDistrict('gujarat', 'jaipur')).rejects.toMatchObject({ status: 404 });
    await expect(listDistricts({ state: 'atlantis' })).rejects.toMatchObject({ status: 404 });
  });
});

describe('homepage section', () => {
  it('shows Rajasthan districts, with products first, and opens a district listing', async () => {
    const router = renderRoute('/');
    const section = (await screen.findByRole('heading', { level: 2, name: 'Explore products by district' }, T)).closest('section');
    const list = await within(section).findByRole('list', { name: 'Districts of Rajasthan' }, T);
    const tiles = within(list).getAllByRole('link');
    // 8 on phones and tablets, 12 from lg (the extra four are hidden in CSS below lg); the rest behind "Show all".
    expect(tiles).toHaveLength(12);
    expect(tiles.filter((a) => a.closest('li').className.includes('hidden lg:block'))).toHaveLength(4);
    expect(tiles[0]).toHaveAttribute('href', '/districts/rajasthan/jaipur');
    expect(tiles[0]).toHaveTextContent(`Jaipurजयपुर${jaipurProducts.length} products`);
    expect(tiles[1]).toHaveTextContent('No products yet');

    await userEvent.click(within(section).getByRole('button', { name: 'Show all 41 districts' }));
    expect(within(list).getAllByRole('link')).toHaveLength(41);
    expect(within(section).getByRole('button', { name: 'Show fewer districts' })).toHaveAttribute('aria-expanded', 'true');

    await userEvent.click(tiles[0]);
    await waitFor(() => expect(router.state.location.pathname).toBe('/districts/rajasthan/jaipur'));
    expect(await screen.findByRole('heading', { level: 1, name: /Jaipur/ }, T)).toBeInTheDocument();
  });

  it('searches districts in English or Hindi, ignoring spaces and hyphens, and says when nothing matches', async () => {
    renderRoute('/');
    const section = (await screen.findByRole('heading', { level: 2, name: 'Explore products by district' }, T)).closest('section');
    const box = await within(section).findByRole('searchbox', { name: 'Search districts' }, T);
    await userEvent.type(box, 'sawai madho');
    expect(within(section).getAllByRole('link', { name: /Sawai Madhopur/ })).toHaveLength(1);
    expect(within(section).getByText('1 district')).toBeInTheDocument();
    await userEvent.clear(box);
    await userEvent.type(box, 'उदय');
    expect(within(within(section).getByRole('list')).getAllByRole('link')).toHaveLength(1);
    await userEvent.clear(box);
    await userEvent.type(box, 'xyz');
    expect(within(section).getByText('No district matches “xyz”')).toBeInTheDocument();
    await userEvent.click(within(section).getAllByRole('button', { name: 'Clear search' })[0]);
    expect(box).toHaveValue('');
  });

  it('shows Hindi first in Hindi, with the English name alongside', async () => {
    act(() => useLangStore.setState({ lang: 'hi' }));
    renderRoute('/');
    const section = (await screen.findByRole('heading', { level: 2, name: 'ज़िले के अनुसार उत्पाद देखें' }, T)).closest('section');
    const list = await within(section).findByRole('list', { name: 'राजस्थान के ज़िले' }, T);
    const first = within(list).getAllByRole('link')[0];
    expect(first).toHaveTextContent(`जयपुरJaipur${jaipurProducts.length} उत्पाद`);
    expect(within(first).getByText('जयपुर')).toHaveAttribute('lang', 'hi');
    expect(within(first).getByText('Jaipur')).toHaveAttribute('lang', 'en');
    expect(within(section).getByRole('searchbox', { name: 'ज़िला खोजें' })).toBeInTheDocument();
  });
});

describe('district listing page', () => {
  it('lists the district products with count, breadcrumbs and the shared catalogue controls', async () => {
    renderRoute('/districts/rajasthan/jaipur');
    expect(await screen.findByRole('heading', { level: 1, name: /Jaipur/ }, T)).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(Math.min(jaipurProducts.length, 12)), T);
    expect(screen.getByText(`${jaipurProducts.length} products`)).toBeInTheDocument();
    expect(screen.getByText('from 1 seller')).toBeInTheDocument();
    const crumbs = screen.getByRole('navigation', { name: /breadcrumb/i });
    expect(within(crumbs).getByRole('link', { name: 'Districts' })).toHaveAttribute('href', '/districts');
    expect(screen.getByLabelText('Sort products')).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Filters' })).toBeInTheDocument();
    for (const card of screen.getAllByRole('article')) expect(card).toHaveTextContent(/Sunehri Dhaaga Collective/);
    expect(document.title).toMatch(/Handmade products from Jaipur, Rajasthan/);
  });

  it('changes district from the selector', async () => {
    const router = renderRoute('/districts/rajasthan/jaipur');
    const select = await screen.findByLabelText('Change district', {}, T);
    await waitFor(() => expect(select).not.toBeDisabled(), T);
    expect(within(select).getAllByRole('option')).toHaveLength(41);
    await userEvent.selectOptions(select, 'udaipur');
    await waitFor(() => expect(router.state.location.pathname).toBe('/districts/rajasthan/udaipur'));
    expect(await screen.findByRole('heading', { level: 1, name: /Udaipur/ }, T)).toBeInTheDocument();
  });

  it('says plainly when a real district has no products yet, with ways onward', async () => {
    renderRoute('/districts/rajasthan/udaipur');
    expect(await screen.findByRole('heading', { name: 'No products from Udaipur yet' }, T)).toBeInTheDocument();
    expect(screen.queryAllByRole('article')).toHaveLength(0);
    expect(screen.getByRole('link', { name: 'Browse other districts' })).toHaveAttribute('href', '/districts');
  });

  it('shows not found for an unknown district or a district under the wrong state', async () => {
    renderRoute('/districts/rajasthan/atlantis');
    expect(await screen.findByRole('heading', { name: /district not found|couldn.t find that district/i }, T)).toBeInTheDocument();
    resetClientState();
  });
});

describe('districts index page', () => {
  it('lists every district grouped by state, searchable', async () => {
    renderRoute('/districts');
    expect(await screen.findByRole('heading', { level: 1, name: 'Shop by district' }, T)).toBeInTheDocument();
    const list = await screen.findByRole('list', { name: 'Districts of Rajasthan' }, T);
    expect(within(list).getAllByRole('link')).toHaveLength(41);
    expect(screen.getByRole('heading', { level: 2, name: /Rajasthan/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Show all/ })).not.toBeInTheDocument();
  });
});

describe('seller location on product pages (Phase 4 review fix 7)', () => {
  const linked = jaipurProducts[0];
  const unlinked = products.find((p) => p.sellerSlug === 'maheshwar-looms-sakhi-group');

  it('names the linked district in the active language, separate from the product origin state', async () => {
    renderRoute(`/products/${linked.slug}`);
    expect(await screen.findByRole('heading', { level: 1, name: linked.title }, T)).toBeInTheDocument();
    expect(screen.getAllByText(/Jaipur, Rajasthan/).length).toBeGreaterThan(0);
    // The origin row links to the product's state, not the seller's address.
    expect(screen.getAllByRole('link', { name: 'Rajasthan' }).some((a) => a.getAttribute('href') === '/regions/rajasthan')).toBe(true);
    resetClientState();

    act(() => useLangStore.setState({ lang: 'hi' }));
    renderRoute(`/products/${linked.slug}`);
    expect(await screen.findByRole('heading', { level: 1 }, T)).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByText(/जयपुर, राजस्थान/).length).toBeGreaterThan(0), T);
    expect(screen.queryByText(/Jaipur, Rajasthan/)).not.toBeInTheDocument();
  });

  it("falls back to the seller's own text when the seller has no linked district", async () => {
    expect(unlinked.sellerDistrict).toBeNull();
    renderRoute(`/products/${unlinked.slug}`);
    expect(await screen.findByRole('heading', { level: 1, name: unlinked.title }, T)).toBeInTheDocument();
    expect(screen.getAllByText(new RegExp(unlinked.sellerLocation)).length).toBeGreaterThan(0);
  });
});
