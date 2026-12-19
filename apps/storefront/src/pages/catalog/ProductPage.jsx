import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CheckCircle2, Clock, Heart, Share2, ShoppingBag, XCircle, Zap } from 'lucide-react';
import { maxQuantityFor } from '../../features/cart/cartLogic.js';
import { useRecentStore } from '../../features/recent/recentStore.js';
import { useShopActions } from '../../features/shop/useShopActions.js';
import { useWishlistStore } from '../../features/wishlist/wishlistStore.js';
import { useProduct, useSeller } from '../../hooks/queries.js';
import StructuredData from '../../components/layout/StructuredData.jsx';
import { breadcrumbStructuredData, productStructuredData } from '../../lib/structuredData.js';
import PageMeta from '../../components/layout/PageMeta.jsx';
import DeliveryCheck from '../../components/product/pdp/DeliveryCheck.jsx';
import ProductGallery from '../../components/product/pdp/ProductGallery.jsx';
import { RecentlyViewed, RelatedProducts } from '../../components/product/pdp/RelatedProducts.jsx';
import { ProvenanceSection, ReviewsSection, Section, SellerCard, ShippingReturns, SpecsTable } from '../../components/product/pdp/ProductSections.jsx';
import { DemoRating } from '../../components/product/ProductCard.jsx';
import PriceBlock from '../../components/product/PriceBlock.jsx';
import ProvenanceBadges from '../../components/product/ProvenanceBadges.jsx';
import VariantPicker from '../../components/product/VariantPicker.jsx';
import { purchaseState, useVariantSelection } from '../../components/product/useVariantSelection.js';
import Breadcrumbs from '../../components/ui/Breadcrumbs.jsx';
import Button from '../../components/ui/Button.jsx';
import ErrorState from '../../components/ui/ErrorState.jsx';
import Modal from '../../components/ui/Modal.jsx';
import QuantityStepper from '../../components/ui/QuantityStepper.jsx';
import ResourceNotFound from '../../components/ui/ResourceNotFound.jsx';
import { Skeleton, TextSkeleton } from '../../components/ui/Skeleton.jsx';
import { useToast } from '../../components/ui/toast/useToast.js';

function PageSkeleton() {
  return (
    <div className="container-page py-8" aria-busy="true" aria-label="Loading product">
      <Skeleton className="mb-6 h-4 w-64" />
      <div className="grid gap-10 lg:grid-cols-2">
        <Skeleton className="aspect-[4/5] w-full rounded-lg" />
        <div className="space-y-4">
          <Skeleton className="h-9 w-3/4" />
          <Skeleton className="h-5 w-1/3" />
          <Skeleton className="h-8 w-40" />
          <TextSkeleton lines={4} />
          <Skeleton className="h-12 w-full" />
        </div>
      </div>
    </div>
  );
}

const stock = {
  in_stock: { icon: CheckCircle2, text: 'In stock', tone: 'text-leaf' },
  low_stock: { icon: CheckCircle2, text: 'Only a few left', tone: 'text-marigold-text' },
  made_to_order: { icon: Clock, text: 'Made to order', tone: 'text-brown' },
  out_of_stock: { icon: XCircle, text: 'Out of stock', tone: 'text-pink-600' },
};

/** Product detail page (/products/:slug). */
export default function ProductPage() {
  const { slug } = useParams();
  const query = useProduct(slug);

  if (query.isPending) return <PageSkeleton />;
  if (query.isError) {
    return query.error?.status === 404
      ? <ResourceNotFound what="product" />
      : <div className="container-page py-10"><ErrorState title="We could not load this product" onRetry={() => query.refetch()} /></div>;
  }
  // Keyed by id so quantity, variant choice and the PIN check reset when navigating between products.
  return <ProductView key={query.data.id} product={query.data} />;
}

function ProductView({ product }) {
  const toast = useToast();
  const { addToCart, toggleWishlist } = useShopActions();
  const wishlisted = useWishlistStore((s) => s.items.some((i) => i.productId === product.id));
  const visit = useRecentStore((s) => s.visit);
  const sellerQuery = useSeller(product.sellerSlug);
  const variant = useVariantSelection(product);
  // The chosen variant's own price, stock and SKU once every option is picked (live catalogue); otherwise the product's.
  const buy = purchaseState(product, variant, maxQuantityFor);
  const max = buy.max;
  const [qty, setQty] = useState(1);
  const [buyNowOpen, setBuyNowOpen] = useState(false);
  const outOfStock = max === 0;
  const st = stock[buy.stockStatus];

  // Record the visit for "Recently viewed".
  useEffect(() => { visit(product.id); }, [visit, product.id]);

  function handleAdd() {
    if (!variant.validate()) return false;
    addToCart(product, qty, variant.selection);
    return true;
  }

  function handleBuyNow() {
    if (!handleAdd()) return;
    setBuyNowOpen(true);
  }

  async function handleShare() {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: product.title, url });
      else {
        await navigator.clipboard.writeText(url);
        toast.success('Link copied to your clipboard.');
      }
    } catch (error) {
      // The user closing the share sheet is not an error.
      if (error?.name !== 'AbortError') toast.error('We could not share this link. You can copy it from the address bar.');
    }
  }

  const crumbs = [
    { label: 'Home', to: '/' },
    { label: 'Shop', to: '/shop' },
    { label: product.categoryName, to: `/category/${product.categorySlug}` },
    { label: product.subcategoryName, to: `/category/${product.categorySlug}/${product.subcategorySlug}` },
    { label: product.title },
  ];

  return (
    <>
      <PageMeta title={product.title} description={product.shortDescription || product.description} image={product.images?.[0]?.src} type="product" />
      <StructuredData data={[productStructuredData(product), breadcrumbStructuredData(crumbs)]} />

      <div className="container-page pb-24 pt-6 lg:pb-10">
        <Breadcrumbs className="mb-6" items={crumbs} />

        <div className="grid gap-8 lg:grid-cols-2 lg:gap-12">
          <div className="min-w-0 lg:sticky lg:top-44 lg:self-start">
            <ProductGallery product={product} />
          </div>

          <div className="min-w-0 space-y-5">
            <div>
              <p className="text-small text-brown-muted">
                by <Link to={`/sellers/${product.sellerSlug}`} className="font-medium text-pink underline underline-offset-4 hover:text-pink-600">{product.sellerName}</Link>
                {' · '}{product.sellerLocation}
              </p>
              <h1 className="mt-1 text-h1">{product.title}</h1>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                {product.rating && <a href="#reviews" className="rounded hover:text-pink"><DemoRating rating={product.rating} className="text-small" /></a>}
                <span className="text-caption text-brown-muted">SKU {buy.skuCode}</span>
              </div>
            </div>

            <div>
              <PriceBlock pricePaise={buy.pricePaise} comparePricePaise={buy.comparePricePaise} size="lg" />
              <p className="mt-1 text-caption text-brown-muted">Shipping and taxes are calculated at checkout.</p>
            </div>

            <ProvenanceBadges provenance={product.provenance} size="md" />

            <p className="text-body text-ink">{product.shortDescription}</p>

            <VariantPicker idPrefix="pdp" variants={variant.variants} selection={variant.selection} onChange={variant.choose} error={variant.error} />

            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              {!outOfStock && (
                <div>
                  <p id="qty-label" className="mb-1.5 text-small font-medium text-brown">Quantity</p>
                  <QuantityStepper value={qty} onChange={setQty} max={max} label="Quantity" />
                </div>
              )}
              <p className={`flex items-center gap-1.5 text-small font-medium ${st.tone}`} data-testid="stock-status">
                <st.icon className="size-4" aria-hidden="true" />
                {st.text}
                {buy.stockStatus === 'made_to_order' && product.leadTimeDays ? `: about ${product.leadTimeDays} days` : ''}
                {variant.unavailable ? ' (this combination is not made)' : ''}
              </p>
            </div>

            <div className="flex flex-wrap gap-3">
              <Button size="lg" leftIcon={ShoppingBag} disabled={outOfStock} onClick={handleAdd} className="flex-1 sm:flex-none sm:min-w-44">
                {outOfStock ? 'Out of stock' : 'Add to cart'}
              </Button>
              <Button size="lg" variant="accent" leftIcon={Zap} disabled={outOfStock} onClick={handleBuyNow} className="flex-1 sm:flex-none sm:min-w-36">
                Buy now
              </Button>
              <Button size="lg" variant="neutral" leftIcon={Heart} aria-pressed={wishlisted} onClick={() => toggleWishlist(product)}>
                {wishlisted ? 'Saved' : 'Save'}
              </Button>
              <Button size="lg" variant="ghost" leftIcon={Share2} onClick={handleShare}>Share</Button>
            </div>
            <p className="text-caption text-brown-muted">Handmade products may vary slightly in colour, texture and size from the photos.</p>

            <DeliveryCheck madeToOrderDays={product.stockStatus === 'made_to_order' ? product.leadTimeDays : undefined} />
          </div>
        </div>

        <div className="mt-12 grid gap-10 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-14">
          <div className="min-w-0">
            <Section id="description" title="About this piece">
              <p className="max-w-prose text-body text-ink">
                {product.shortDescription} Made by {product.sellerName} in {product.sellerLocation}.
              </p>
            </Section>
            <Section id="craft" title={`About the craft: ${product.craftName}`}>
              <p className="max-w-prose text-body text-ink">{product.craftDescription}</p>
              <Link to={`/crafts/${product.craftSlug}`} className="mt-3 inline-block text-small font-medium text-pink underline underline-offset-4 hover:text-pink-600">
                More from {product.craftName}
              </Link>
            </Section>
            <Section id="details" title="Craft, materials and care">
              <SpecsTable product={product} />
            </Section>
            <Section id="provenance" title="Handmade, ODOP and GI information">
              <ProvenanceSection product={product} />
            </Section>
            <Section id="shipping" title="Shipping and returns">
              <ShippingReturns product={product} />
            </Section>
            <Section id="reviews" title="Customer reviews">
              <ReviewsSection slug={product.slug} />
            </Section>
          </div>
          <div className="min-w-0 lg:sticky lg:top-44 lg:self-start">
            <SellerCard seller={sellerQuery.data} product={product} />
          </div>
        </div>
      </div>

      <RelatedProducts slug={product.slug} />
      <RecentlyViewed currentId={product.id} />

      {/* Mobile purchase bar: keeps the main action in reach while scrolling. */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white p-3 shadow-overlay lg:hidden">
        <div className="mx-auto flex max-w-xl items-center gap-3">
          <div className="min-w-0">
            <p className="truncate text-caption text-brown-muted">{product.title}</p>
            <PriceBlock pricePaise={buy.pricePaise} comparePricePaise={buy.comparePricePaise} />
          </div>
          <Button className="ml-auto shrink-0" leftIcon={ShoppingBag} disabled={outOfStock} onClick={handleAdd}>
            {outOfStock ? 'Out of stock' : 'Add to cart'}
          </Button>
        </div>
      </div>

      <Modal open={buyNowOpen} onClose={() => setBuyNowOpen(false)} title="Checkout is not enabled in this demo" size="sm"
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setBuyNowOpen(false)}>Continue shopping</Button>
            <Button as={Link} to="/cart" onClick={() => setBuyNowOpen(false)}>View cart</Button>
          </div>
        }
      >
        <p className="text-small text-ink">
          We have added <strong>{product.title}</strong> to your cart. Payments are not enabled in this demo, so no order has been placed and nothing has been charged.
        </p>
        <p className="mt-2 text-caption text-brown-muted">A live checkout with secure payment arrives with the production marketplace.</p>
      </Modal>
    </>
  );
}
