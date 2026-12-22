import { cn } from '../../lib/cn.js';

// coarse: on touch screens every field is at least 16px text (smaller text makes iOS Safari zoom the page on focus)
// and 44px tall, even where a page asks for a compact control.
export const controlClasses =
  'block w-full rounded-md border border-brown/25 bg-white px-3.5 text-body text-ink placeholder:text-brown-muted/70 coarse:min-h-tap coarse:text-body ' +
  'transition-colors hover:border-brown/45 focus:border-pink focus:outline-none focus:ring-2 focus:ring-pink/30 ' +
  'disabled:cursor-not-allowed disabled:bg-brown-50 disabled:opacity-70 aria-[invalid=true]:border-pink-600 aria-[invalid=true]:ring-1 aria-[invalid=true]:ring-pink-600/40';

export default function Input({ className, icon: Icon, ...props }) {
  if (!Icon) return <input className={cn(controlClasses, 'min-h-11', className)} {...props} />;
  return (
    <div className="relative">
      <Icon className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-brown-muted" aria-hidden="true" />
      <input className={cn(controlClasses, 'min-h-11 pl-10', className)} {...props} />
    </div>
  );
}
