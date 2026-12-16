import { useQuickView } from '../../features/shop/QuickViewContext.js';
import { useShopActions } from '../../features/shop/useShopActions.js';
import { useWishlistStore } from '../../features/wishlist/wishlistStore.js';
import ProductCard from './ProductCard.jsx';

/**
 * ProductCard wired to the cart, wishlist and quick-view. Use this on pages; use ProductCard in isolation.
 * Products with variants (size, pack...) open Quick View on "Add to cart" so a choice is made first.
 */
export default function ShopProductCard({ product, className, priority }) {
  const { addToCart, toggleWishlist } = useShopActions();
  const { open } = useQuickView();
  const wishlisted = useWishlistStore((s) => s.items.some((i) => i.productId === product.id));
  return (
    <ProductCard
      product={product}
      className={className}
      priority={priority}
      wishlisted={wishlisted}
      onToggleWishlist={toggleWishlist}
      onAddToCart={(p) => (p.variants?.length || p.hasVariants ? open(p) : addToCart(p))}
      onQuickView={open}
    />
  );
}
