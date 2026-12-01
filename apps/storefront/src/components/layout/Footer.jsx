import { Link } from 'react-router-dom';
import { footerGroups, legalLinks } from '../../constants/navigation.js';
import Logo from '../ui/Logo.jsx';
import { ScallopEdge } from '../art/Ornaments.jsx';

/** Reusable site footer: brand, five link groups, seller CTA and legal links. */
export default function Footer() {
  return (
    <footer className="mt-section">
      <ScallopEdge className="text-brown" />
      <div className="bg-brown text-ivory">
        <div className="container-page py-section-sm">
          <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,3fr)]">
            <div className="max-w-sm">
              {/* The artwork has a white background, so it sits on a white panel rather than being recoloured. */}
              <div className="inline-block rounded-lg bg-white p-3">
                <Logo variant="wide" className="h-28" />
              </div>
              <p className="mt-5 text-small text-ivory/85">Empowering Indian women through commerce, visibility and opportunity.</p>
              <p lang="hi" className="mt-2 text-small text-gold">भारतीय महिला शक्ति की अपनी ऑनलाइन बाजार</p>
              <Link
                to="/become-a-seller"
                className="mt-5 inline-flex min-h-11 items-center rounded-md bg-gold px-5 text-small font-semibold text-brown transition-colors hover:bg-white"
              >
                Become a Seller
              </Link>
            </div>

            <nav aria-label="Footer" className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 xl:grid-cols-5">
              {footerGroups.map((group) => (
                <div key={group.title}>
                  <h2 className="text-eyebrow uppercase text-gold">{group.title}</h2>
                  <ul className="mt-4 space-y-0.5">
                    {group.links.map((link) => (
                      <li key={link.to}>
                        <Link to={link.to} className="inline-flex min-h-8 items-center text-small text-ivory/85 underline-offset-4 hover:text-white hover:underline">
                          {link.name}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>
          </div>
        </div>

        <div className="border-t border-white/15">
          <div className="container-page flex flex-col gap-3 py-5 text-caption text-ivory/70 lg:flex-row lg:items-center lg:justify-between">
            <p>© {new Date().getFullYear()} Sakhi Cart. All rights reserved.</p>
            <ul className="flex flex-wrap gap-x-5 gap-y-1">
              {legalLinks.map((l) => (
                <li key={l.to}>
                  <Link to={l.to} className="underline-offset-4 hover:text-white hover:underline">{l.name}</Link>
                </li>
              ))}
            </ul>
            <p>Demo build: all products, sellers, prices and policy text are sample content.</p>
          </div>
        </div>
      </div>
    </footer>
  );
}
