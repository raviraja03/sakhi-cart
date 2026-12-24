import { getVerifiedProvenance } from '../../lib/provenance.js';
import Badge from '../ui/Badge.jsx';
import { useT } from '../../i18n/useT.js';

/** Renders badges for verified claims only; renders nothing otherwise. `max` keeps cards uncluttered. */
export default function ProvenanceBadges({ provenance, max, size = 'sm', className }) {
  const t = useT();
  let items = getVerifiedProvenance(provenance);
  if (max) items = items.slice(0, max);
  if (items.length === 0) return null;
  return (
    <ul className={className ?? 'flex flex-wrap gap-1.5'} aria-label={t('product.provenance.label')}>
      {items.map(({ key, labelKey, icon, tone }) => (
        <li key={key}>
          <Badge tone={tone} icon={icon} size={size}>
            {t(labelKey)}
          </Badge>
        </li>
      ))}
    </ul>
  );
}
