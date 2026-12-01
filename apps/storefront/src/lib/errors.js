/**
 * After a new deployment, an open tab still holds the OLD index.html, whose hashed JavaScript files no longer
 * exist on the server. The next lazy page load then fails. That is expected, and fixed by reloading.
 */
export function isStaleChunkError(error) {
  const message = String(error?.message ?? error ?? '');
  return /dynamically imported module|Importing a module script failed|error loading dynamically|Failed to fetch dynamically|Unable to preload CSS/i.test(message);
}
