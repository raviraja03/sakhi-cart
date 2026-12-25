import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Heart, ShoppingBag } from 'lucide-react';
import { QuickViewContext } from '../../features/shop/QuickViewContext.js';
import { maxQuantityFor } from '../../features/cart/cartLogic.js';
import { useShopActions } from '../../features/shop/useShopActions.js';
import { useWishlistStore } from '../../features/wishlist/wishlistStore.js';
import CraftArt from '../art/CraftArt.jsx';
import Button from '../ui/Button.jsx';
import Modal from '../ui/Modal.jsx';
import QuantityStepper from '../ui/QuantityStepper.jsx';
import { DemoRating } from './ProductCard.jsx';
import PriceBlock from './PriceBlock.jsx';
import { useSellerLocation } from '../../hooks/useSellerLocation.js';
import ProvenanceBadges from './ProvenanceBadges.jsx';
import VariantPicker from './VariantPicker.jsx';
import { purchaseState, useVariantSelection } from './useVariantSelection.js';
import { useProduct } from '../../hooks/queries.js';
import { Skeleton } from '../ui/Skeleton.jsx';
import ErrorState from '../ui/ErrorState.jsx';
import { useT } from '../../i18n/useT.js';

function QuickViewBody({ product, onClose }) {
  const t = useT();
  const location = useSellerLocation(product);
  const { addToCart, toggleWishlist } = useShopActions();
  const wishlisted = useWishlistStore((s) => s.items.some((i) => i.productId === product.id));
  const [qty, setQty] = useState(1);
  const variant = useVariantSelection(product);
  const buy = purchaseState(product, variant, maxQuantityFor);
  const max = buy.max;
  const outOfStock = max === 0;
  const image = product.images?.[0];

  function handleAdd() {
    if (!variant.validate()) return;
    addToCart(product, qty, variant.selection);
    onClose();
  }

  return (
    <div className="grid gap-5 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="aspect-[4/5] overflow-hidden rounded-lg shadow-card sm:aspect-auto sm:min-h-72">
        {image?.src ? (
          <img src={image.src} srcSet={image.srcSet} sizes="(min-width: 640px) 240px, 90vw" alt={image.alt ?? ''} style={image.focus ? { objectPosition: image.focus } : undefined} className="size-full object-cover" />
        ) : (
          <CraftArt pattern={product.art?.pattern} palette={product.art?.palette} decorative />
        )}
      </div>
      <div className="flex flex-col gap-3">
        <p className="text-caption text-brown-muted">
          {t.rich('product.byLink', { link: (s) => <Link to={`/sellers/${product.sellerSlug}`} onClick={onClose} className="underline underline-offset-2 hover:text-pink">{s}</Link> }, { name: product.sellerName })}
          {' · '}{location || product.regionName}
        </p>
        <DemoRating rating={product.rating} />
        <PriceBlock pricePaise={buy.pricePaise} comparePricePaise={buy.comparePricePaise} size="lg" />
        <p className="text-small text-ink">{product.shortDescription}</p>
        <ProvenanceBadges provenance={product.provenance} size="md" />
        <p className={outOfStock ? 'text-small font-medium text-pink-600' : 'text-small font-medium text-leaf'}>
          {t(`product.stock.${buy.stockStatus}`)}
          {product.stockStatus === 'made_to_order' && product.leadTimeDays ? ` · ${t('product.leadTime', { count: product.leadTimeDays })}` : ''}
        </p>

        <VariantPicker idPrefix={`qv-${product.id}`} variants={variant.variants} selection={variant.selection} onChange={variant.choose} error={variant.error} />

        {!outOfStock && <QuantityStepper value={qty} onChange={setQty} max={max} />}
        <div className="mt-1 flex flex-wrap gap-2">
          <Button leftIcon={ShoppingBag} disabled={outOfStock} onClick={handleAdd}>
            {outOfStock ? t('product.stock.out_of_stock') : t('product.addToCart')}
          </Button>
          <Button variant="neutral" leftIcon={Heart} aria-pressed={wishlisted} onClick={() => toggleWishlist(product)}>
            {wishlisted ? t('product.saved') : t('product.save')}
          </Button>
        </div>
        <Link to={`/products/${product.slug}`} onClick={onClose} className="text-small font-medium text-pink underline underline-offset-4 hover:text-pink-600">
          {t('product.viewFullDetails')}
        </Link>
      </div>
    </div>
  );
}

/**
 * A product card from a listing knows only its default variant. When the product has several, the full product (its
 * options and each variant's price and stock) is loaded before the choice is offered.
 */
function QuickViewContent({ product, onClose }) {
  const t = useT();
  const needsDetail = Boolean(product.hasVariants && !product.skus?.length);
  const detail = useProduct(needsDetail ? product.slug : null);
  if (!needsDetail) return <QuickViewBody product={product} onClose={onClose} />;
  if (detail.isPending) return <div role="status" aria-label={t('product.loadingOptions')} className="grid gap-4 sm:grid-cols-[2fr_3fr]"><Skeleton className="aspect-[4/5] rounded-lg" /><div className="space-y-3"><Skeleton className="h-6 w-2/3" /><Skeleton className="h-8 w-1/3" /><Skeleton className="h-24" /></div></div>;
  if (detail.isError) return <ErrorState title={t('product.loadError')} onRetry={() => detail.refetch()} />;
  return <QuickViewBody product={detail.data} onClose={onClose} />;
}

/** Holds the single Quick View modal for the whole page. */
export default function QuickViewProvider({ children }) {
  const t = useT();
  const [product, setProduct] = useState(null);
  const value = useMemo(() => ({ open: setProduct }), []);
  const close = () => setProduct(null);
  return (
    <QuickViewContext.Provider value={value}>
      {children}
      <Modal open={product !== null} onClose={close} title={product?.title ?? t('product.quickView')} size="lg">
        {/* Keyed so quantity and variant choice reset for each product. */}
        {product && <QuickViewContent key={product.id} product={product} onClose={close} />}
      </Modal>
    </QuickViewContext.Provider>
  );
}
