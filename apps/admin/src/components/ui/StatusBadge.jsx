import { label } from '../../lib/format.js';
import { toneOf } from '../../lib/statuses.js';
import { Badge } from './controls.jsx';

export default function StatusBadge({ status, text }) {
  return <Badge tone={toneOf(status)}>{text ?? label(status)}</Badge>;
}
