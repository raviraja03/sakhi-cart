import Breadcrumbs from '../ui/Breadcrumbs.jsx';
import { cn } from '../../lib/cn.js';

/** Standard page title block: optional breadcrumbs, eyebrow, title and intro. Tighter on phones (below sm). */
export default function PageHeader({ title, eyebrow, description, breadcrumbs, className, children }) {
  return (
    <div className={cn('border-b border-line bg-white', className)}>
      <div className="container-page py-5 sm:py-8 md:py-12">
        {breadcrumbs && <Breadcrumbs items={breadcrumbs} className="mb-3 sm:mb-5" />}
        {eyebrow && <p className="mb-2 text-eyebrow uppercase text-pink">{eyebrow}</p>}
        <h1 className="text-h1">{title}</h1>
        {description && <p className="mt-2 max-w-prose text-body text-brown-muted sm:mt-3 sm:text-body-lg">{description}</p>}
        {children}
      </div>
    </div>
  );
}
