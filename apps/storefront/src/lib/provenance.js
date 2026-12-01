import { Hand, MapPinned, Tag, Users } from 'lucide-react';

export const provenanceDefinitions = [
  { key: 'handmade', label: 'Handmade', icon: Hand, tone: 'green' },
  { key: 'odop', label: 'ODOP', icon: MapPinned, tone: 'orange' },
  { key: 'gi', label: 'GI Tag', icon: Tag, tone: 'pink' },
  { key: 'shg', label: 'SHG', icon: Users, tone: 'gold' },
];

/**
 * Per PRD §8.3 / TRD §15.1 a classification claim is shown ONLY when its status
 * is exactly "verified" (or, for the `handmade` flag, true). Never inferred.
 */
export function isVerified(value) {
  if (value === true) return true;
  return value?.status === 'verified';
}

export function getVerifiedProvenance(provenance = {}) {
  return provenanceDefinitions.filter((d) => isVerified(provenance[d.key]));
}
