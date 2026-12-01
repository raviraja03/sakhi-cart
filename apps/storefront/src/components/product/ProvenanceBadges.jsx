import { getVerifiedProvenance } from '../../lib/provenance.js';
import Badge from '../ui/Badge.jsx';

/** Renders badges for verified claims only; renders nothing otherwise. `max` keeps cards uncluttered. */
export default function ProvenanceBadges({ provenance, max, size = 'sm', className }) {
  let items = getVerifiedProvenance(provenance);
  if (max) items = items.slice(0, max);
  if (items.length === 0) return null;
  return (
    <ul className={className ?? 'flex flex-wrap gap-1.5'} aria-label="Verified classifications">
      {items.map(({ key, label, icon, tone }) => (
        <li key={key}>
          <Badge tone={tone} icon={icon} size={size}>
            {label}
          </Badge>
        </li>
      ))}
    </ul>
  );
}
