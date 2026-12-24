/**
 * A message key with values, as one string: 'validation.keepUnder::{"max":600}'. Zod messages must be plain strings,
 * so schemas use keyed() to pass the numbers a message needs; t.maybe() (FormField) turns it back into translated
 * text. Kept in its own module so schemas do not pull in the message catalogue.
 */
export const keyed = (key, vars) => `${key}::${JSON.stringify(vars)}`;
