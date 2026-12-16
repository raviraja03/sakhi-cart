import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, ZoomIn } from 'lucide-react';
import { cn } from '../../../lib/cn.js';
import CraftArt from '../../art/CraftArt.jsx';
import Modal from '../../ui/Modal.jsx';

/**
 * Product gallery: main image, thumbnails, previous / next (buttons and arrow keys) and a zoom lightbox.
 *
 * Slides are the product's real photos plus one generated "craft pattern" illustration, which is labelled as
 * an illustration. Credits are shown under the photo because the images are CC BY / CC BY-SA licensed.
 */
export default function ProductGallery({ product }) {
  const photos = (product.images ?? []).map((img) => ({ kind: 'photo', ...img }));
  const slides = [...photos, ...(product.art ? [{ kind: 'art', art: product.art }] : [])];
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(false);
  const current = slides[index] ?? slides[0];
  const multiple = slides.length > 1;

  const go = (delta) => setIndex((i) => (i + delta + slides.length) % slides.length);
  const onKeyDown = (e) => {
    if (!multiple) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
  };

  if (!current) return null;
  const isPhoto = current.kind === 'photo';

  return (
    <div className="space-y-3" role="group" aria-roledescription="carousel" aria-label={`${product.title} images`} onKeyDown={onKeyDown}>
      <div className="relative overflow-hidden rounded-lg bg-brown-50 shadow-card">
        <div className="aspect-[4/5]">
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
            <CraftArt pattern={current.art.pattern} palette={current.art.palette} scale={1.6} label={`Illustration of the ${product.craftName} pattern`} />
          )}
        </div>

        {isPhoto && (
          <button
            type="button"
            onClick={() => setZoom(true)}
            aria-label="Zoom image"
            className="absolute right-3 top-3 grid size-11 place-items-center rounded-full bg-white/95 text-brown shadow-card transition-colors hover:bg-brown hover:text-ivory"
          >
            <ZoomIn className="size-5" aria-hidden="true" />
          </button>
        )}

        {multiple && (
          <>
            <button type="button" onClick={() => go(-1)} aria-label="Previous image" className="absolute left-3 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-white/95 text-brown shadow-card hover:bg-brown hover:text-ivory">
              <ChevronLeft className="size-5" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => go(1)} aria-label="Next image" className="absolute right-3 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-white/95 text-brown shadow-card hover:bg-brown hover:text-ivory">
              <ChevronRight className="size-5" aria-hidden="true" />
            </button>
          </>
        )}
      </div>

      {multiple && (
        <ul className="flex gap-2" aria-label="Image thumbnails">
          {slides.map((s, i) => (
            <li key={s.kind === 'photo' ? s.src : 'art'}>
              <button
                type="button"
                onClick={() => setIndex(i)}
                aria-label={`Show image ${i + 1} of ${slides.length}${s.kind === 'art' ? ' (pattern illustration)' : ''}`}
                aria-current={i === index ? 'true' : undefined}
                className={cn('block size-16 overflow-hidden rounded-md border-2 transition-colors sm:size-20', i === index ? 'border-pink' : 'border-transparent hover:border-brown/40')}
              >
                {s.kind === 'photo' ? (
                  <img src={s.src} alt="" loading="lazy" style={s.focus ? { objectPosition: s.focus } : undefined} className="size-full object-cover" />
                ) : (
                  <CraftArt pattern={s.art.pattern} palette={s.art.palette} decorative framed={false} />
                )}
              </button>
            </li>
          ))}
        </ul>
      )}

      <p className="text-caption text-brown-muted">
        {isPhoto && current.illustrative ? (
          <>
            Illustrative photo of the craft. Photo: {current.credit.author}, {current.credit.license}.{' '}
            <Link to="/image-credits" className="underline underline-offset-2 hover:text-pink">Image credits</Link>
          </>
        ) : isPhoto && current.credit?.author ? (
          <>
            Photo: {current.credit.author}{current.credit.license ? `, ${current.credit.license}` : ''}.{' '}
            <Link to="/image-credits" className="underline underline-offset-2 hover:text-pink">Image credits</Link>
          </>
        ) : isPhoto ? (
          'Photo provided by the seller.'
        ) : (
          'Generated illustration of the craft’s pattern. Not a photograph of the product.'
        )}
      </p>

      <Modal open={zoom} onClose={() => setZoom(false)} title={product.title} size="lg">
        {isPhoto && (
          <figure>
            <img src={current.src} alt={current.alt} className="mx-auto max-h-[70dvh] w-auto max-w-full rounded-md object-contain" />
            {current.credit?.source && (
              <figcaption className="mt-3 text-center text-caption text-brown-muted">
                Photo: {current.credit.author}, {current.credit.license}.{' '}
                <a href={current.credit.source} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2 hover:text-pink">Source</a>
              </figcaption>
            )}
          </figure>
        )}
      </Modal>
    </div>
  );
}
