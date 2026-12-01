import { createContext, useContext } from 'react';

export const QuickViewContext = createContext({ open: () => {} });

/** Returns { open(product) }. Rendered once by <QuickViewProvider> in the main layout. */
export const useQuickView = () => useContext(QuickViewContext);
