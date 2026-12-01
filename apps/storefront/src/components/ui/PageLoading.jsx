import { Loader2 } from 'lucide-react';
import Logo from './Logo.jsx';

/** Shown while the router resolves lazy routes on the very first load. */
export default function PageLoading() {
  return (
    <div role="status" aria-live="polite" className="grid min-h-dvh place-items-center bg-ivory">
      <div className="flex flex-col items-center gap-4">
        <Logo variant="square" priority className="h-20 rounded-lg" />
        <p className="flex items-center gap-2 text-small text-brown-muted">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading Sakhi Cart…
        </p>
      </div>
    </div>
  );
}
