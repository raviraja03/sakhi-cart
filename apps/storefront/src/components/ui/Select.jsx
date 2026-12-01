import { ChevronDown } from 'lucide-react';
import { cn } from '../../lib/cn.js';
import { controlClasses } from './Input.jsx';

/** Native <select> (best mobile UX + accessibility) with a custom chevron. */
export default function Select({ className, children, ...props }) {
  return (
    <div className="relative">
      <select className={cn(controlClasses, 'min-h-11 appearance-none pr-10', className)} {...props}>
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 size-[18px] -translate-y-1/2 text-brown-muted" aria-hidden="true" />
    </div>
  );
}
