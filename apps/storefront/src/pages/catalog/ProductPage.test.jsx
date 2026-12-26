import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { products } from '../../data/demo/index.js';
import { demoDeliveryEstimate } from '../../lib/delivery.js';
import { useCartStore } from '../../features/cart/cartStore.js';
import { formatINR } from '../../lib/format.js';
import { useLangStore } from '../../i18n/langStore.js';
import { renderRoute, resetClientState } from '../../tests/renderRoute.jsx';

const byId = (id) => products.find((p) => p.id === id);
const bangles = byId('p11'); // has a required Size variant
const dabba = byId('p25'); // not handmade
const outOfStock = byId('p36'); // coir doormat
const madeToOrder = byId('p15'); // kantha throw
const odopProduct = byId('p29'); // dokra cattle

async function open(product) {
  const router = renderRoute(`/products/${product.slug}`);
  await screen.findByRole('heading', { level: 1, name: product.title }, { timeout: 20000 });
  return router;
}
const cartLines = () => useCartStore.getState().lines;

beforeEach(resetClientState);

describe('Product detail page', () => {
  it('shows the key facts: name, seller and location, price, discount, stock and rating (marked demo)', async () => {
    const p = byId('p01'); // discounted
    await open(p);
    expect(screen.getByRole('heading', { level: 1, name: p.title })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: p.sellerName })[0]).toHaveAttribute('href', `/sellers/${p.sellerSlug}`);
    expect(screen.getAllByText(new RegExp(p.sellerLocation)).length).toBeGreaterThan(0);
    expect(screen.getAllByText(formatINR(p.pricePaise)).length).toBeGreaterThan(0);
    expect(screen.getAllByText(`${p.discountPercent}% off`).length).toBeGreaterThan(0);
    expect(screen.getByTestId('stock-status')).toHaveTextContent(/in stock/i);
    expect(screen.getAllByText(/sample rating .* \(demo data\)/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/handmade products may vary slightly/i)).toBeInTheDocument();
  });

  it('has a breadcrumb back through category and subcategory', async () => {
    const p = byId('p18');
    await open(p);
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(crumbs).getByRole('link', { name: p.categoryName })).toHaveAttribute('href', `/category/${p.categorySlug}`);
    expect(within(crumbs).getByRole('link', { name: p.subcategoryName })).toHaveAttribute('href', `/category/${p.categorySlug}/${p.subcategorySlug}`);
  });

  it('shows craft, materials, dimensions, weight, care, origin and SKU', async () => {
    const p = byId('p18');
    await open(p);
    const details = screen.getByRole('region', { name: /craft, materials and care/i });
    for (const label of ['Craft', 'Materials', 'Colour', 'Dimensions', 'Weight', 'Care instructions', 'Origin', 'Made by', 'SKU']) {
      expect(within(details).getByText(label)).toBeInTheDocument();
    }
    expect(within(details).getByText(p.sku)).toBeInTheDocument();
    expect(within(details).getByText(p.dimensions)).toBeInTheDocument();
    expect(within(details).getByText(p.careInstructions)).toBeInTheDocument();
  });

  it('shows GI/ODOP/SHG/handmade information only for verified claims', async () => {
    await open(odopProduct);
    const prov = screen.getByRole('region', { name: /handmade, odop and gi information/i });
    expect(within(prov).getByText(/ODOP: One District One Product/)).toBeInTheDocument();
    expect(within(prov).queryByText(/Geographical Indication \(GI\)/)).not.toBeInTheDocument();
    expect(within(prov).getByText(/sample values/i)).toBeInTheDocument();
  });

  it('says plainly when a product is not handmade', async () => {
    await open(dabba);
    const prov = screen.getByRole('region', { name: /handmade, odop and gi information/i });
    expect(within(prov).getByText('Not handmade')).toBeInTheDocument();
    expect(within(prov).getByText(/this product is not handmade/i)).toBeInTheDocument();
  });

  it('shows the seller story with a link to their storefront, labelled as a sample', async () => {
    const p = byId('p01');
    await open(p);
    const seller = await screen.findByRole('complementary', { name: /about the seller/i });
    expect(within(seller).getByText('Sample seller (demo)')).toBeInTheDocument();
    expect(await within(seller).findByText(/fictional/i)).toBeInTheDocument();
    expect(within(seller).getByRole('link', { name: new RegExp(`visit ${p.sellerName}`, 'i') })).toHaveAttribute('href', `/sellers/${p.sellerSlug}`);
  });

  // Phase 7.2 (D-05): the seller type follows the chosen language, like the seller page.
  it('shows the seller type in the chosen language', async () => {
    const p = byId('p01'); // Kutch Bandhani Mahila Mandal, a Self Help Group
    await open(p);
    const seller = await screen.findByRole('complementary', { name: /about the seller/i });
    expect(await within(seller).findByText('Self Help Group')).toBeInTheDocument();

    act(() => useLangStore.getState().setLang('hi'));
    expect(await within(seller).findByText('स्वयं सहायता समूह')).toBeInTheDocument();
    expect(within(seller).queryByText('Self Help Group')).not.toBeInTheDocument();
  });

  it('labels every rating and review as demo content', async () => {
    await open(byId('p01'));
    const reviews = screen.getByRole('region', { name: /customer reviews/i });
    expect(await within(reviews).findByText(/based on \d+ sample reviews/i)).toBeInTheDocument();
    expect(within(reviews).getByText('Demo data')).toBeInTheDocument();
    expect(within(reviews).getByText(/not from real customers/i)).toBeInTheDocument();
    expect(within(reviews).getAllByText('Sample review')).toHaveLength(3);
  });

  it('shows shipping and returns information without inventing policy numbers', async () => {
    await open(byId('p01'));
    const sec = screen.getByRole('region', { name: /shipping and returns/i });
    expect(within(sec).getByText(/shipping and delivery/i)).toBeInTheDocument();
    expect(within(sec).getByText(/returns, exchanges and refunds/i)).toBeInTheDocument();
    expect(within(sec).getByRole('link', { name: /read the shipping policy/i })).toHaveAttribute('href', '/shipping-policy');
    expect(within(sec).getByText(/pending business and legal approval/i)).toBeInTheDocument();
  });

  it('explains made-to-order lead time', async () => {
    await open(madeToOrder);
    expect(screen.getByTestId('stock-status')).toHaveTextContent(/made to order.*14 days/i);
    expect(screen.getByText(/this item is made to order, taking about 14 days/i)).toBeInTheDocument();
  });
});

describe('Variants and add to cart', () => {
  it('requires a variant to be chosen and says which one is missing', async () => {
    await open(bangles);
    await userEvent.click(screen.getAllByRole('button', { name: /^add to cart$/i })[0]);
    expect(await screen.findByRole('alert', {}, { timeout: 5000 })).toHaveTextContent(/please choose a size/i);
    expect(cartLines()).toHaveLength(0);
  });

  it('adds the chosen variant, shows it in the cart, and keeps sizes as separate lines', async () => {
    await open(bangles);
    const [first] = screen.getAllByRole('button', { name: /^add to cart$/i });
    await userEvent.click(screen.getByRole('radio', { name: '2.4' }));
    await userEvent.click(first);
    await waitFor(() => expect(cartLines()).toHaveLength(1));
    expect(cartLines()[0]).toMatchObject({ productId: bangles.id, selection: { Size: '2.4' }, quantity: 1 });

    await userEvent.click(screen.getByRole('radio', { name: '2.6' }));
    await userEvent.click(first);
    await waitFor(() => expect(cartLines()).toHaveLength(2));
    expect(within(screen.getByRole('banner')).getByRole('button', { name: /cart, 2 items/i })).toBeInTheDocument();
  });

  it('respects the quantity selector', async () => {
    const p = byId('p01');
    await open(p);
    await userEvent.click(screen.getByRole('button', { name: /increase quantity/i }));
    await userEvent.click(screen.getByRole('button', { name: /increase quantity/i }));
    await userEvent.click(screen.getAllByRole('button', { name: /^add to cart$/i })[0]);
    await waitFor(() => expect(cartLines()[0].quantity).toBe(3));
  });

  it('caps quantity for low-stock items', async () => {
    const low = byId('p04'); // low_stock, cap 3
    await open(low);
    const inc = screen.getByRole('button', { name: /increase quantity/i });
    for (let i = 0; i < 6; i += 1) await userEvent.click(inc);
    expect(screen.getByRole('group', { name: 'Quantity' })).toHaveTextContent('3');
    expect(inc).toBeDisabled();
  });

  it('disables purchase for out-of-stock items', async () => {
    await open(outOfStock);
    expect(screen.getByTestId('stock-status')).toHaveTextContent(/out of stock/i);
    for (const b of screen.getAllByRole('button', { name: /out of stock/i })) expect(b).toBeDisabled();
    expect(screen.getByRole('button', { name: /^buy now$/i })).toBeDisabled();
  });

  it('Buy now adds to the cart and honestly explains that checkout is not enabled', async () => {
    const p = byId('p01');
    await open(p);
    await userEvent.click(screen.getByRole('button', { name: /^buy now$/i }));
    await waitFor(() => expect(cartLines()).toHaveLength(1));
    const dialog = await waitFor(() => {
      const d = document.querySelector('dialog[open]');
      expect(d).toBeTruthy();
      return d;
    });
    expect(within(dialog).getByText(/payments are not enabled in this demo/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/no order has been placed and nothing has been charged/i)).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: /view cart/i, hidden: true })).toHaveAttribute('href', '/cart');
  });

  it('Buy now also requires a variant', async () => {
    await open(bangles);
    await userEvent.click(screen.getByRole('button', { name: /^buy now$/i }));
    expect(await screen.findByRole('alert', {}, { timeout: 5000 })).toHaveTextContent(/please choose a size/i);
    expect(cartLines()).toHaveLength(0);
    expect(document.querySelector('dialog[open]')).toBeNull();
  });

  it('toggles the wishlist from the product page', async () => {
    const p = byId('p01');
    await open(p);
    await userEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: /^saved$/i })).toHaveAttribute('aria-pressed', 'true'));
    await userEvent.click(screen.getByRole('button', { name: /^saved$/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: /^save$/i })).toBeInTheDocument());
  });

  it('copies the link when sharing is not supported', async () => {
    const writeText = vi.fn().mockResolvedValue();
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    await open(byId('p01'));
    await userEvent.click(screen.getByRole('button', { name: /share/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(await screen.findByText(/link copied/i)).toBeInTheDocument();
  });
});

describe('Delivery PIN check (demo)', () => {
  it('validates the PIN code format', async () => {
    await open(byId('p01'));
    const input = screen.getByLabelText('Delivery PIN code');
    await userEvent.type(input, '123');
    await userEvent.click(screen.getByRole('button', { name: /^check$/i }));
    expect(await screen.findByText(/enter a valid 6-digit pin code/i)).toBeInTheDocument();
    expect(input).toHaveAttribute('aria-invalid', 'true');
  });

  it('strips non-digits as you type and limits the PIN to six digits', async () => {
    await open(byId('p01'));
    const input = screen.getByLabelText('Delivery PIN code');
    await userEvent.type(input, '5a6b0c0d0e1f9');
    expect(input).toHaveValue('560001');
  });

  it('rejects a PIN that starts with 0', async () => {
    await open(byId('p01'));
    await userEvent.type(screen.getByLabelText('Delivery PIN code'), '012345');
    await userEvent.click(screen.getByRole('button', { name: /^check$/i }));
    expect(await screen.findByText(/enter a valid 6-digit pin code/i)).toBeInTheDocument();
  });

  it('shows an estimated window for a valid PIN, clearly labelled as a demo estimate', async () => {
    await open(byId('p01'));
    await userEvent.type(screen.getByLabelText('Delivery PIN code'), '560001');
    await userEvent.click(screen.getByRole('button', { name: /^check$/i }));
    expect(await screen.findByText(/estimated delivery to/i, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText(/demo estimate only/i)).toBeInTheDocument();
  });

  it('shows a not-deliverable state', async () => {
    await open(byId('p01'));
    await userEvent.type(screen.getByLabelText('Delivery PIN code'), '900001');
    await userEvent.click(screen.getByRole('button', { name: /^check$/i }));
    expect(await screen.findByText(/we cannot deliver to/i, {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it('adds lead time for made-to-order items', () => {
    const normal = demoDeliveryEstimate('560001');
    const mto = demoDeliveryEstimate('560001', { madeToOrderDays: 14 });
    expect(mto.minDays).toBe(normal.minDays + 14);
    expect(demoDeliveryEstimate('900001').ok).toBe(false);
  });
});

describe('Gallery', () => {
  it('shows the photo with credit and licence, and a pattern illustration as a second slide', async () => {
    const p = byId('p18');
    await open(p);
    const gallery = screen.getByRole('group', { name: new RegExp(`${p.title} images`) });
    expect(within(gallery).getByRole('img', { name: new RegExp(p.title) })).toHaveAttribute('src');
    expect(within(gallery).getByText(/illustrative photo of the craft/i)).toBeInTheDocument();
    expect(within(gallery).getByText(new RegExp(p.images[0].credit.license.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeInTheDocument();
    expect(within(gallery).getByRole('link', { name: /image credits/i })).toHaveAttribute('href', '/image-credits');
    // Phase 7.2 (D-01): a long credit (an unbroken URL) wraps instead of widening the page on a phone.
    expect(within(gallery).getByText(/illustrative photo of the craft/i)).toHaveClass('[overflow-wrap:anywhere]');

    await userEvent.click(within(gallery).getByRole('button', { name: /next image/i }));
    expect(await within(gallery).findByText(/not a photograph of the product/i)).toBeInTheDocument();
    await userEvent.click(within(gallery).getByRole('button', { name: /show image 1 of 2/i }));
    expect(await within(gallery).findByText(/illustrative photo of the craft/i)).toBeInTheDocument();
  });

  it('supports arrow keys and opens a zoom lightbox with the source link', async () => {
    const p = byId('p18');
    await open(p);
    const gallery = screen.getByRole('group', { name: new RegExp(`${p.title} images`) });
    await userEvent.click(within(gallery).getByRole('button', { name: /show image 1 of 2/i }));
    within(gallery).getByRole('button', { name: /show image 1 of 2/i }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(await within(gallery).findByText(/not a photograph of the product/i)).toBeInTheDocument();
    await userEvent.keyboard('{ArrowLeft}');
    expect(await within(gallery).findByText(/illustrative photo of the craft/i)).toBeInTheDocument();

    await userEvent.click(within(gallery).getByRole('button', { name: /zoom image/i }));
    const dialog = await waitFor(() => {
      const d = document.querySelector('dialog[open]');
      expect(d).toBeTruthy();
      return d;
    });
    expect(within(dialog).getByRole('link', { name: 'Source', hidden: true })).toHaveAttribute('href', expect.stringContaining('commons.wikimedia.org'));
  });
});

describe('Related and recently viewed products', () => {
  it('shows related products from the same craft or category', async () => {
    const p = byId('p18'); // blue pottery vase
    await open(p);
    const related = await screen.findByRole('region', { name: /you may also like/i }, { timeout: 20000 });
    expect(within(related).getAllByRole('article').length).toBeGreaterThan(0);
    expect(within(related).queryByRole('link', { name: p.title })).not.toBeInTheDocument();
  });

  it('remembers viewed products and lists them (excluding the current one)', async () => {
    const a = byId('p01');
    const b = byId('p18');
    const router = await open(a);
    await router.navigate(`/products/${b.slug}`);
    await screen.findByRole('heading', { level: 1, name: b.title }, { timeout: 20000 });
    const recent = await screen.findByRole('region', { name: /recently viewed/i }, { timeout: 20000 });
    expect(within(recent).getByRole('link', { name: a.title })).toBeInTheDocument();
    expect(within(recent).queryByRole('link', { name: b.title })).not.toBeInTheDocument();
  });

  it('has no recently viewed section on a first visit', async () => {
    await open(byId('p01'));
    expect(screen.queryByRole('region', { name: /recently viewed/i })).not.toBeInTheDocument();
  });
});

describe('Errors', () => {
  it('shows a helpful page for an unknown product', async () => {
    renderRoute('/products/this-does-not-exist');
    expect(await screen.findByText(/couldn't find that product/i, {}, { timeout: 20000 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /browse the shop/i })).toHaveAttribute('href', '/shop');
  });
});

describe('Image credits page', () => {
  it('credits every photograph with creator, licence and the products using it', async () => {
    renderRoute('/image-credits');
    expect(await screen.findByRole('heading', { level: 1, name: /image credits/i }, { timeout: 20000 })).toBeInTheDocument();
    const table = await screen.findByRole('table', {}, { timeout: 20000 });
    expect(within(table).getAllByRole('row').length).toBeGreaterThan(products.length);
    expect(within(table).getAllByRole('link', { name: /opens in a new tab|.+/ }).length).toBeGreaterThan(products.length);
  });
});
