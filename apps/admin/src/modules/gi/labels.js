/** GI verification statuses as reviewers see them. The API keeps UNVERIFIED for "not submitted" and VERIFIED for "approved". */
export const GI_STATUS_LABELS = {
  UNVERIFIED: 'Not submitted',
  PENDING: 'Pending',
  UNDER_REVIEW: 'Under review',
  CORRECTION_REQUIRED: 'Correction required',
  VERIFIED: 'Approved',
  REJECTED: 'Rejected',
  WITHDRAWN: 'Withdrawn',
};

const todayIST = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/**
 * An approved claim without a badge is either past its validity date, or an approval from before migration 0023 that
 * has no GI name or origin (no badge until the seller completes it and it is approved again).
 */
export const giStatusLabel = (status, badgeActive, validUntil) => {
  if (status === 'VERIFIED' && badgeActive === false) {
    return validUntil && validUntil < todayIST() ? 'Approved · expired' : 'Approved · GI details incomplete, no badge';
  }
  return GI_STATUS_LABELS[status] ?? status;
};

/** Queue tabs: OPEN is PENDING + UNDER_REVIEW. */
export const GI_VIEWS = [
  ['OPEN', 'To review'],
  ['CORRECTION_REQUIRED', 'Correction required'],
  ['VERIFIED', 'Approved'],
  ['REJECTED', 'Rejected'],
  ['WITHDRAWN', 'Withdrawn'],
  ['ALL', 'All'],
];
