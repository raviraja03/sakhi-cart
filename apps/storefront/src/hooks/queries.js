import { keepPreviousData, useQuery } from '@tanstack/react-query';
import * as catalog from '../data/api/catalog.js';
import * as content from '../data/api/content.js';
import { getCheckoutConfig } from '../data/api/checkoutConfig.js';
import { getHomepage } from '../data/api/cms.js';
import { liveData } from '../data/api/source.js';
import { useDebouncedValue } from './useDebouncedValue.js';

/** Query keys in one place so invalidation in Milestone 2 stays predictable. */
export const keys = {
  products: (params) => ['products', params ?? {}],
  product: (slug) => ['product', slug],
  related: (slug) => ['product', slug, 'related'],
  categories: ['categories'],
  category: (slug) => ['category', slug],
  collections: ['collections'],
  collection: (slug) => ['collection', slug],
  sellers: (params) => ['sellers', params ?? {}],
  seller: (slug) => ['seller', slug],
  crafts: ['crafts'],
  regions: ['regions'],
  districts: (params) => ['districts', params ?? {}],
  district: (state, slug) => ['district', state, slug],
  suggestions: (q) => ['suggestions', q],
  homeContent: ['home-content'],
  impact: ['impact'],
};

export const useProducts = (params, options) =>
  useQuery({ queryKey: keys.products(params), queryFn: () => catalog.listProducts(params), placeholderData: keepPreviousData, ...options });
export const useProduct = (slug) => useQuery({ queryKey: keys.product(slug), queryFn: () => catalog.getProduct(slug), enabled: !!slug });
export const useRelatedProducts = (slug) => useQuery({ queryKey: keys.related(slug), queryFn: () => catalog.getRelatedProducts(slug), enabled: !!slug });
export const useCategories = () => useQuery({ queryKey: keys.categories, queryFn: catalog.listCategories });
export const useCategory = (slug) => useQuery({ queryKey: keys.category(slug), queryFn: () => catalog.getCategory(slug), enabled: !!slug });
export const useCollections = () => useQuery({ queryKey: keys.collections, queryFn: catalog.listCollections });
export const useCollection = (slug) => useQuery({ queryKey: keys.collection(slug), queryFn: () => catalog.getCollection(slug), enabled: !!slug });
export const useSellers = (params) => useQuery({ queryKey: keys.sellers(params), queryFn: () => catalog.listSellers(params) });
export const useSeller = (slug) => useQuery({ queryKey: keys.seller(slug), queryFn: () => catalog.getSeller(slug), enabled: !!slug });
export const useCrafts = () => useQuery({ queryKey: keys.crafts, queryFn: catalog.listCrafts });
export const useDistricts = (params) => useQuery({ queryKey: keys.districts(params), queryFn: () => catalog.listDistricts(params), staleTime: 60_000 });
export const useDistrict = (state, slug) =>
  useQuery({ queryKey: keys.district(state, slug), queryFn: () => catalog.getDistrict(state, slug), enabled: !!state && !!slug });
export const useRegions = () => useQuery({ queryKey: keys.regions, queryFn: catalog.listRegions });
export const useHomeContent = () => useQuery({ queryKey: keys.homeContent, queryFn: catalog.getHomeContent });
export const useImpactSummary = () => useQuery({ queryKey: keys.impact, queryFn: catalog.getImpactSummary });

/**
 * Homepage sections (order and visibility) and live banners from the admin panel. Only with the live catalogue; with the
 * demo data `data` stays undefined and the built-in homepage is shown.
 */
export const useHomepageCms = () =>
  useQuery({ queryKey: ['cms-homepage'], queryFn: getHomepage, enabled: liveData, staleTime: 5 * 60_000, retry: 1 });

/** Debounced (200 ms) suggestions for the search box. */
export function useSearchSuggestions(query) {
  const debounced = useDebouncedValue(query.trim(), 200);
  const enabled = debounced.length >= 2;
  const result = useQuery({ queryKey: keys.suggestions(debounced), queryFn: () => catalog.searchSuggestions(debounced), enabled, staleTime: 60_000 });
  return { ...result, term: debounced, enabled };
}

export const useProductsByIds = (ids) =>
  useQuery({ queryKey: ['products-by-ids', ids], queryFn: () => catalog.getProductsByIds(ids), enabled: ids.length > 0 });
export const useProductReviews = (slug) =>
  useQuery({ queryKey: ['product', slug, 'reviews'], queryFn: () => catalog.getProductReviews(slug), enabled: !!slug });
export const useRegion = (slug) => useQuery({ queryKey: ['region', slug], queryFn: () => catalog.getRegion(slug), enabled: !!slug });
export const useCraft = (slug) => useQuery({ queryKey: ['craft', slug], queryFn: () => catalog.getCraft(slug), enabled: !!slug });
export const useImageCredits = () => useQuery({ queryKey: ['image-credits'], queryFn: catalog.getImageCredits });

/** Coupons, shipping estimate and payment methods. Static for the session. */
export const useCheckoutConfig = () =>
  useQuery({ queryKey: ['checkout-config'], queryFn: getCheckoutConfig, staleTime: Infinity });

// ---- Informational pages (static for the session) ----------------------------------------------
const staticQuery = { staleTime: Infinity };
export const useAboutContent = () => useQuery({ queryKey: ['about'], queryFn: content.getAboutContent, ...staticQuery });
export const useMissionContent = () => useQuery({ queryKey: ['mission'], queryFn: content.getMissionContent, ...staticQuery });
export const useSiteConfig = () => useQuery({ queryKey: ['site-config'], queryFn: content.getSiteConfig, ...staticQuery });
export const useFaq = () => useQuery({ queryKey: ['faq'], queryFn: content.getFaq, ...staticQuery });
export const usePolicy = (slug) => useQuery({ queryKey: ['policy', slug], queryFn: () => content.getPolicy(slug), enabled: !!slug, ...staticQuery });
export const useJournal = () => useQuery({ queryKey: ['journal'], queryFn: content.listJournal, ...staticQuery });
export const useJournalPost = (slug) => useQuery({ queryKey: ['journal', slug], queryFn: () => content.getJournalPost(slug), enabled: !!slug, ...staticQuery });
