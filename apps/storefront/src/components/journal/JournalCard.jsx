import { Link } from 'react-router-dom';
import { ArrowRight, Clock } from 'lucide-react';
import CraftArt from '../art/CraftArt.jsx';
import Badge from '../ui/Badge.jsx';
import { useT } from '../../i18n/useT.js';

/** Journal story card, shared by the homepage section and the Journal index. */
export default function JournalCard({ post }) {
  const t = useT();
  return (
    <Link to={`/journal/${post.slug}`} className="group flex h-full flex-col overflow-hidden rounded-lg border border-line bg-white shadow-card transition-all duration-300 hover:-translate-y-1 hover:shadow-lift">
      <div className="aspect-[16/10] overflow-hidden">
        <div className="size-full transition-transform duration-700 group-hover:scale-105">
          {post.image?.src
            ? <img src={post.image.src} srcSet={post.image.srcSet} sizes="(min-width: 768px) 33vw, 100vw" alt="" loading="lazy" className="size-full object-cover" />
            : <CraftArt pattern={post.art.pattern} palette={post.art.palette} decorative />}
        </div>
      </div>
      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-center gap-3 text-caption text-brown-muted">
          <Badge tone="pink" size="sm">{post.category}</Badge>
          <span className="inline-flex items-center gap-1"><Clock className="size-3.5" aria-hidden="true" /> {t('cart.cards.minRead', { count: post.readMinutes })}</span>
        </div>
        <h3 className="mt-3 text-h4 group-hover:text-pink">{post.title}</h3>
        <p className="mt-2 flex-1 text-small text-brown-muted">{post.excerpt}</p>
        <span className="mt-4 inline-flex items-center gap-1 text-small font-medium text-pink">{t('cart.cards.readStory')} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" /></span>
      </div>
    </Link>
  );
}
