import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, ZoomIn } from 'lucide-react';
import { cn } from '../../../lib/cn.js';
import CraftArt from '../../art/CraftArt.jsx';
import Modal from '../../ui/Modal.jsx';
import { useT } from '../../../i18n/useT.js';

/**
 * Product gallery: main image, thumbnails, previous / next (buttons, arrow keys and a sideways swipe on touch screens)
 * and a zoom lightbox.
 *
 * Slides are the product's real photos plus one generated "craft pattern" illustration, which is labelled as
 * an illustration. Credits are shown under the photo because the images are CC BY / CC BY-SA licensed.
 */
export default function ProductGallery({ product }) {
  const t = useT();
  const photos = (product.images ?? []).map((img) => ({ kind: 'photo', ...img }));
  const slides = [...photos, ...(product.art ? [{ kind: 'art', art: product.art }] : [])];
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(false);
  const current = slides[index] ?? slides[0];
  const multiple = slides.length > 1;

  const go = (delta) => setIndex((i) => (i + delta + slides.length) % slides.length);
  // Swipe: a mostly horizontal drag of at least 40px changes the slide. touch-action: pan-y leaves vertical scrolling to
  // the browser, so the page still scrolls when the drag starts on the image.
  const swipe = useRef(null);
  const onTouchStart = (e) => {
    const p = e.touches[0];
    swipe.current = e.touches.length === 1 ? { x: p.clientX, y: p.clientY } : null;
  };
  const onTouchEnd = (e) => {
    const start = swipe.current;
    swipe.current = null;
    if (!start || !multiple) return;
    const p = e.changedTouches[0];
    const dx = p.clientX - start.x;
    const dy = p.clientY - start.y;
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
  };
  const onKeyDown = (e) => {
    if (!multiple) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
  };

  if (!current) return null;
  const isPhoto = current.kind === 'photo';

  return (
    <div className="space-y-3" role="group" aria-roledescription="carousel" aria-label={t('product.gallery.images', { title: product.title })} onKeyDown={onKeyDown}>
      <div className="relative overflow-hidden rounded-lg bg-brown-50 shadow-card">
        <div className="aspect-[4/5] touch-pan-y" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
          {isPhoto ? (
            <img
              key={current.src}
              src={current.src}
              srcSet={current.srcSet}
              sizes="(min-width: 1024px) 45vw, 100vw"
              alt={current.alt}
              width={current.width}
              height={current.height}
              fetchPriority="high"
              style={current.focus ? { objectPosition: current.focus } : undefined}
              className="size-full animate-fade-in object-cover"
            />
          ) : (
            <CraftArt pattern={current.art.pattern} palette={current.art.palette} scale={1.6} label={t('product.gallery.artLabel', { craft: product.craftName })} />
          )}
        </div>

        {isPhoto && (
          <button
            type="button"
            onClick={() => setZoom(true)}
            aria-label={t('product.gallery.zoom')}
            className="absolute right-3 top-3 grid size-11 place-items-center rounded-full bg-white/95 text-brown shadow-card transition-colors hover:bg-brown hover:text-ivory"
          >
            <ZoomIn className="size-5" aria-hidden="true" />
          </button>
        )}

        {multiple && (
          <>
            <button type="button" onClick={() => go(-1)} aria-label={t('product.gallery.previous')} className="absolute left-3 top-1/2 grid size-10 -translate-y-1/2 coarse:size-11 place-items-center rounded-full bg-white/95 text-brown shadow-card hover:bg-brown hover:text-ivory">
              <ChevronLeft className="size-5" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => go(1)} aria-label={t('product.gallery.next')} className="absolute right-3 top-1/2 grid size-10 -translate-y-1/2 coarse:size-11 place-items-center rounded-full bg-white/95 text-brown shadow-card hover:bg-brown hover:text-ivory">
              <ChevronRight className="size-5" aria-hidden="true" />
            </button>
            {/* Position for sighted users (screen readers get it from the thumbnail buttons). */}
            <span aria-hidden="true" className="absolute bottom-3 left-3 rounded-full bg-brown/75 px-2.5 py-0.5 text-caption font-medium tabular-nums text-ivory">
              {index + 1} / {slides.length}
            </span>
          </>
        )}
      </div>

      {multiple && (
        <ul className="scrollbar-none -mx-1 flex gap-2 overflow-x-auto px-1 py-0.5" aria-label={t('product.gallery.thumbnails')}>
          {slides.map((s, i) => (
            <li key={s.kind === 'photo' ? s.src : 'art'} className="shrink-0">
              <button
                type="button"
                onClick={() => setIndex(i)}
                aria-label={t(s.kind === 'art' ? 'product.gallery.showArt' : 'product.gallery.show', { index: i + 1, total: slides.length })}
                aria-current={i === index ? 'true' : undefined}
                className={cn('block size-16 overflow-hidden rounded-md border-2 transition-colors sm:size-20', i === index ? 'border-pink' : 'border-transparent hover:border-brown/40')}
              >
                {s.kind === 'photo' ? (
                  <img src={s.src} srcSet={s.srcSet} sizes="80px" alt="" loading="lazy" style={s.focus ? { objectPosition: s.focus } : undefined} className="size-full object-cover" />
                ) : (
                  <CraftArt pattern={s.art.pattern} palette={s.art.palette} decorative framed={false} />
                )}
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* A credit can hold a long unbroken URL (Wikimedia file pages): overflow-wrap:anywhere lets it break inside
          words and also lowers the paragraph's minimum width, so it cannot widen the page on a phone (Phase 7.2, D-01). */}
      <p className="text-caption text-brown-muted [overflow-wrap:anywhere]">
        {isPhoto && current.illustrative ? (
          <>
            {t('product.gallery.illustrative', { author: current.credit.author, license: current.credit.license })}{' '}
            <Link to="/image-credits" className="underline underline-offset-2 hover:text-pink">{t('product.gallery.credits')}</Link>
          </>
        ) : isPhoto && current.credit?.author ? (
          <>
            {current.credit.license ? t('product.gallery.photoByLicense', { author: current.credit.author, license: current.credit.license }) : t('product.gallery.photoBy', { author: current.credit.author })}{' '}
            <Link to="/image-credits" className="underline underline-offset-2 hover:text-pink">{t('product.gallery.credits')}</Link>
          </>
        ) : isPhoto ? (
          t('product.gallery.sellerPhoto')
        ) : (
          t('product.gallery.generated')
        )}
      </p>

      <Modal open={zoom} onClose={() => setZoom(false)} title={product.title} size="lg">
        {isPhoto && (
          <figure>
            <img src={current.src} alt={current.alt} className="mx-auto max-h-[70dvh] w-auto max-w-full rounded-md object-contain" />
            {current.credit?.source && (
              <figcaption className="mt-3 text-center text-caption text-brown-muted">
                {t('product.gallery.photoByLicense', { author: current.credit.author, license: current.credit.license })}{' '}
                <a href={current.credit.source} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2 hover:text-pink">{t('product.gallery.source')}</a>
              </figcaption>
            )}
          </figure>
        )}
      </Modal>
    </div>
  );
}
