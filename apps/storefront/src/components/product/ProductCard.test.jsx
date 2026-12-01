import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import ProductCard from './ProductCard.jsx';

const product = {
  slug: 'x',
  title: 'Test saree',
  sellerName: 'Test SHG',
  pricePaise: 80000,
  comparePricePaise: 100000,
};

const wrap = (props) => (
  <MemoryRouter>
    <ProductCard product={product} {...props} />
  </MemoryRouter>
);

describe('ProductCard', () => {
  it('shows title link, seller, price and discount', () => {
    render(wrap());
    expect(screen.getByRole('link', { name: 'Test saree' })).toHaveAttribute('href', '/products/x');
    expect(screen.getByText('by Test SHG')).toBeInTheDocument();
    expect(screen.getByText('₹800')).toBeInTheDocument();
    expect(screen.getAllByText('20% off').length).toBeGreaterThan(0);
  });

  it('toggles the wishlist with an accurate pressed state and label', async () => {
    const toggle = vi.fn();
    const { rerender } = render(wrap({ onToggleWishlist: toggle }));
    await userEvent.click(screen.getByRole('button', { name: /add test saree to wishlist/i }));
    expect(toggle).toHaveBeenCalledWith(product);
    rerender(wrap({ wishlisted: true, onToggleWishlist: toggle }));
    expect(screen.getByRole('button', { name: /remove test saree from wishlist/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('hides add-to-cart and shows the out-of-stock label when unavailable', () => {
    render(wrap({ product: { ...product, stockStatus: 'out_of_stock' }, onAddToCart: vi.fn() }));
    expect(screen.getByText('Out of stock')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add to cart/i })).not.toBeInTheDocument();
  });
});
