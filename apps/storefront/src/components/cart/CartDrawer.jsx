import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ShoppingBag, Trash2 } from 'lucide-react';
import { formatINR } from '../../lib/format.js';
import { selectCartSavings, selectCartSubtotal, useCartStore } from '../../features/cart/cartStore.js';
import { useProductMap } from '../../hooks/useProductMap.js';
import Button from '../ui/Button.jsx';
import Drawer from '../ui/Drawer.jsx';
import EmptyState from '../ui/EmptyState.jsx';
import QuantityStepper from '../ui/QuantityStepper.jsx';
import LineThumb from './LineThumb.jsx';

function Line({ line, product }) {
  const setQuantity = useCartStore((s) => s.setQuantity);
  const remove = useCartStore((s) => s.remove);
  return (
    <li className="flex gap-3 py-4">
      <LineThumb product={product} art={line.art} className="size-20" />
      <div className="min-w-0 flex-1">
        <Link to={`/products/${line.slug}`} className="line-clamp-2 text-small font-medium text-brown hover:text-pink">{line.title}</Link>
        <p className="text-caption text-brown-muted">by {line.sellerName}</p>
        {line.variantLabel && <p className="text-caption font-medium text-brown">{line.variantLabel}</p>}
        <div className="mt-2 flex items-center justify-between gap-2">
          <QuantityStepper size="sm" label={`Quantity of ${line.title}`} value={line.quantity} max={line.maxQuantity} onChange={(q) => setQuantity(line.lineId, q)} />
          <p className="text-small font-semibold text-brown">{formatINR(line.pricePaise * line.quantity)}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={() => remove(line.lineId)}
        aria-label={`Remove ${line.title} from cart`}
        className="-mr-1 grid size-9 shrink-0 place-items-center rounded text-brown-muted hover:bg-brown-50 hover:text-pink"
      >
        <Trash2 className="size-4" aria-hidden="true" />
      </button>
    </li>
  );
}

/** Mini-cart opened from the header. Full details, coupons and totals are on the cart page. */
export default function CartDrawer({ open, onClose }) {
  const lines = useCartStore((s) => s.lines);
  const subtotal = useCartStore(selectCartSubtotal);
  const savings = useCartStore(selectCartSavings);
  const ids = useMemo(() => lines.map((l) => l.productId), [lines]);
  // Only fetch product photos while the drawer is open.
  const { map } = useProductMap(open ? ids : []);
  const empty = lines.length === 0;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      side="right"
      title="Your cart"
      footer={
        empty ? null : (
          <div className="space-y-3">
            <div className="flex items-baseline justify-between">
              <span className="text-small text-brown-muted">Subtotal</span>
              <span className="text-h4">{formatINR(subtotal)}</span>
            </div>
            {savings > 0 && <p className="text-caption text-leaf">You are saving {formatINR(savings)} on listed prices.</p>}
            <p className="text-caption text-brown-muted">Shipping, coupons and taxes are shown on the cart page. This is a demo: no payment is taken.</p>
            <div className="grid grid-cols-2 gap-2">
              <Button as={Link} to="/cart" variant="neutral" onClick={onClose}>View cart</Button>
              <Button as={Link} to="/checkout" onClick={onClose}>Checkout (demo)</Button>
            </div>
          </div>
        )
      }
    >
      {empty ? (
        <EmptyState
          icon={ShoppingBag}
          title="Your cart is empty"
          description="Discover handmade pieces from women makers across India."
          action={<Button as={Link} to="/shop" onClick={onClose}>Start shopping</Button>}
        />
      ) : (
        <ul className="-my-4 divide-y divide-line">
          {lines.map((line) => <Line key={line.lineId} line={line} product={map.get(line.productId)} />)}
        </ul>
      )}
    </Drawer>
  );
}
