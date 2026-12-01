import CraftArt from '../art/CraftArt.jsx';
import { cn } from '../../lib/cn.js';

/**
 * Thumbnail for a cart / wishlist / order line. The photo comes from FRESH catalogue data (`product`), because
 * image URLs are not stored in saved carts. Until it arrives (or if the product is gone) the craft pattern shows.
 */
export default function LineThumb({ product, art, className }) {
  const image = product?.images?.[0];
  return (
    <div className={cn('shrink-0 overflow-hidden rounded-md bg-brown-50', className)}>
      {image?.src ? (
        <img src={image.src} srcSet={image.srcSet} sizes="96px" alt="" loading="lazy" style={image.focus ? { objectPosition: image.focus } : undefined} className="size-full object-cover" />
      ) : (
        <CraftArt pattern={(product?.art ?? art)?.pattern} palette={(product?.art ?? art)?.palette} decorative framed={false} />
      )}
    </div>
  );
}
