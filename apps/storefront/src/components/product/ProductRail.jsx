import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import ShopProductCard from './ShopProductCard.jsx';
import { useT } from '../../i18n/useT.js';

/**
 * Horizontally scrolling product rail with scroll-snap. Swipe on touch; arrow buttons from md up.
 * The track is keyboard-focusable so it can be scrolled with the arrow keys.
 */
export default function ProductRail({ products, label }) {
  const t = useT();
  const trackRef = useRef(null);
  const [edge, setEdge] = useState({ start: true, end: false });

  const measure = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setEdge({ start: el.scrollLeft <= 4, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 });
  }, []);

  useEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure, products.length]);

  const scrollBy = (dir) => {
    const el = trackRef.current;
    el?.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: 'smooth' });
  };

  const arrow = 'absolute top-[38%] z-10 hidden size-11 -translate-y-1/2 place-items-center rounded-full border border-line bg-white text-brown shadow-lift transition-all hover:bg-brown hover:text-ivory disabled:pointer-events-none disabled:opacity-0 md:grid';

  return (
    <div className="relative">
      <button type="button" aria-label={t('product.rail.left', { label })} className={cn(arrow, '-left-4')} disabled={edge.start} onClick={() => scrollBy(-1)}>
        <ChevronLeft className="size-5" aria-hidden="true" />
      </button>
      <ul
        ref={trackRef}
        onScroll={measure}
        tabIndex={0}
        aria-label={label}
        className="scrollbar-none -mx-gutter flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth scroll-px-gutter px-gutter pb-2 sm:gap-4 lg:gap-5"
      >
        {products.map((p) => (
          <li key={p.id} className="w-[46%] shrink-0 snap-start sm:w-[31%] lg:w-[23.5%]">
            <ShopProductCard product={p} />
          </li>
        ))}
      </ul>
      <button type="button" aria-label={t('product.rail.right', { label })} className={cn(arrow, '-right-4')} disabled={edge.end} onClick={() => scrollBy(1)}>
        <ChevronRight className="size-5" aria-hidden="true" />
      </button>
    </div>
  );
}

export function ProductGrid({ products, className }) {
  return (
    <ul className={cn('grid grid-cols-2 gap-x-3 gap-y-8 md:grid-cols-3 md:gap-x-5 lg:grid-cols-4', className)}>
      {products.map((p) => (
        <li key={p.id}>
          <ShopProductCard product={p} />
        </li>
      ))}
    </ul>
  );
}
