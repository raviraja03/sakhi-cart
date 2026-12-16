import { authEnabled } from '../auth/authClient.js';

/**
 * True when the storefront reads the real API for its catalogue and content. Mirrors the build-time rule in
 * vite.config.js (dataSources): an API is configured, VITE_CATALOGUE_SOURCE is not "demo", and in tests only when
 * VITE_CATALOGUE_SOURCE=api. Modules that are not swapped by the alias use this to choose at run time.
 */
const env = import.meta.env;
export const liveData = authEnabled && env.VITE_CATALOGUE_SOURCE !== 'demo' && (env.MODE !== 'test' || env.VITE_CATALOGUE_SOURCE === 'api');
