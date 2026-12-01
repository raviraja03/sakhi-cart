import Breadcrumbs from '../ui/Breadcrumbs.jsx';
import { cn } from '../../lib/cn.js';

/** Standard page title block: optional breadcrumbs, eyebrow, title and intro. */
export default function PageHeader({ title, eyebrow, description, breadcrumbs, className, children }) {
  return (
    <div className={cn('border-b border-line bg-white', className)}>
      <div className="container-page py-8 md:py-12">
        {breadcrumbs && <Breadcrumbs items={breadcrumbs} className="mb-5" />}
        {eyebrow && <p className="mb-2 text-eyebrow uppercase text-pink">{eyebrow}</p>}
        <h1 className="text-h1">{title}</h1>
        {description && <p className="mt-3 max-w-prose text-body-lg text-brown-muted">{description}</p>}
        {children}
      </div>
    </div>
  );
}
