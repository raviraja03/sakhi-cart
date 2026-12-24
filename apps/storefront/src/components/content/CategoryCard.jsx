import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import CraftArt from '../art/CraftArt.jsx';
import ImagePlaceholder from '../ui/ImagePlaceholder.jsx';
import { useT } from '../../i18n/useT.js';

/**
 * Category / identity / region tile: imagery with a legible label band.
 * Image order: real `image` → generated `art` → neutral placeholder.
 * category: { name, to, image?, art?, count?, tone? }
 */
export default function CategoryCard({ category, className }) {
  const t = useT();
  const { name, to, image, art, count, tone } = category;
  return (
    <Link
      to={to}
      className={cn('group relative block aspect-[4/5] overflow-hidden rounded-lg bg-brown-50 shadow-card transition-shadow hover:shadow-lift', className)}
    >
      <div className="size-full transition-transform duration-700 group-hover:scale-[1.06]">
        {image?.src ? (
          <img
            src={image.src}
            srcSet={image.srcSet}
            sizes="(min-width: 768px) 22vw, 46vw"
            alt=""
            loading="lazy"
            decoding="async"
            style={image.focus ? { objectPosition: image.focus } : undefined}
            className="size-full object-cover"
          />
        ) : art ? (
          <CraftArt pattern={art.pattern} palette={art.palette} decorative />
        ) : (
          <ImagePlaceholder tone={tone} label={t('product.imagePlaceholder', { title: name })} />
        )}
      </div>
      <span className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-gradient-to-t from-brown/95 via-brown/70 to-transparent px-3.5 pb-3 pt-14 text-ivory">
        <span className="min-w-0">
          <span className="line-clamp-2 text-body font-semibold leading-tight">{name}</span>
          {typeof count === 'number' && <span className="mt-0.5 block text-caption text-ivory/80">{t('home.regional.products', { count })}</span>}
        </span>
        <ArrowUpRight className="size-5 shrink-0 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
      </span>
    </Link>
  );
}
