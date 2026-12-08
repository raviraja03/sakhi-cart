/** Works out which fields of a form actually changed, so only those are sent to the API. */
const NULLABLE = new Set(['legalName', 'addressLine2', 'gstin']);
const blank = (v) => v === null || v === undefined || v === '';

/** Only what changed is sent, so untouched required fields can never be rejected for being empty. */
export function changesBetween(profile, values) {
  const changes = {};
  for (const [key, value] of Object.entries(values)) {
    const before = profile[key];
    if (key === 'categoryIds') {
      if ([...value].sort().join() !== [...(before ?? [])].sort().join()) changes.categoryIds = value;
    } else if (key === 'memberCount') {
      const next = blank(value) ? null : Number(value);
      if (next !== (before ?? null)) changes.memberCount = next;
    } else if (String(value ?? '') !== String(before ?? '')) {
      changes[key] = blank(value) && NULLABLE.has(key) ? null : value;
    }
  }
  return changes;
}

