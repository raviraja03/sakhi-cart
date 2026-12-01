import { Link } from 'react-router-dom';
import { ArrowRight, Hand, MapPinned, Tag, Users } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import { useProducts } from '../../hooks/queries.js';
import CraftArt from '../art/CraftArt.jsx';
import SectionHeading from '../layout/SectionHeading.jsx';
import Reveal from '../ui/Reveal.jsx';

const identities = [
  { key: 'handmade', to: '/handmade', name: 'Handmade', text: 'Made by hand, with care and time. Small batches, natural variation.', icon: Hand, art: { pattern: 'kantha', palette: 'green' }, accent: 'bg-leaf text-white', hover: 'hover:border-leaf' },
  { key: 'odop', to: '/odop', name: 'ODOP', text: 'One District One Product: the speciality each district is known for.', icon: MapPinned, art: { pattern: 'dokra', palette: 'saffron' }, accent: 'bg-marigold text-brown', hover: 'hover:border-marigold' },
  { key: 'gi', to: '/gi-tag', name: 'GI Tagged', text: 'Products tied to the place they come from, with Geographical Indication status.', icon: Tag, art: { pattern: 'ikat', palette: 'pink' }, accent: 'bg-pink text-white', hover: 'hover:border-pink' },
  { key: 'shg', to: '/shg-products', name: 'SHG Products', text: 'Made by Self Help Groups: purchases that support women-led enterprises.', icon: Users, art: { pattern: 'bandhani', palette: 'gold' }, accent: 'bg-brown text-ivory', hover: 'hover:border-brown' },
];

export default function IdentitySection() {
  // Counts come from the facets of an unfiltered query (verified claims only).
  const { data } = useProducts({ pageSize: 1 });
  const counts = Object.fromEntries((data?.facets.identity ?? []).map((i) => [i.value, i.count]));

  return (
    <section aria-labelledby="identity-title" className="container-page pt-section">
      <SectionHeading
        id="identity-title"
        eyebrow="Shop by identity"
        title="Know exactly what you are buying"
        description="The four marks on our logo are not decoration. Each is a way to find products, and each label appears only when it has been verified."
        align="center"
      />
      <Reveal as="ul" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-5">
        {identities.map(({ key, to, name, text, icon: Icon, art, accent, hover }) => (
          <li key={key}>
            <Link
              to={to}
              className={cn('group flex h-full flex-col overflow-hidden rounded-lg border border-line bg-white shadow-card transition-all duration-300 hover:-translate-y-1 hover:shadow-lift', hover)}
            >
              {/* The icon circle overlaps the art's edge, so it sits OUTSIDE the overflow-hidden art box. */}
              <div className="relative">
                <div className="h-28 overflow-hidden">
                  <div className="size-full transition-transform duration-700 group-hover:scale-110">
                    <CraftArt pattern={art.pattern} palette={art.palette} decorative framed={false} />
                  </div>
                </div>
                <span className={cn('absolute -bottom-7 left-5 grid size-14 place-items-center rounded-full ring-4 ring-white', accent)}>
                  <Icon className="size-6" aria-hidden="true" />
                </span>
              </div>
              <div className="flex flex-1 flex-col px-5 pb-5 pt-9">
                <h3 className="text-h3">{name}</h3>
                <p className="mt-2 flex-1 text-small text-brown-muted">{text}</p>
                <p className="mt-4 flex items-center justify-between text-small font-medium text-pink">
                  <span>
                    Explore
                    {typeof counts[key] === 'number' && <span className="ml-1.5 text-brown-muted">· {counts[key]} products</span>}
                  </span>
                  <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </p>
              </div>
            </Link>
          </li>
        ))}
      </Reveal>
      <p className="mt-5 text-center text-caption text-brown-muted">Classification labels in this demo are sample values for illustration and do not describe any real product.</p>
    </section>
  );
}
