import { useEffect } from 'react';

/**
 * Declares that a fixed bar is shown at the bottom of the screen (below the lg breakpoint), so the page reserves its
 * height: <html data-bottom-bar="name"> sets --bottom-nav-h in styles/index.css, which pads the page and lifts the
 * toasts. Names: "nav" (BottomNav), "product" (the product page's purchase bar). Only one bar is shown at a time.
 */
export function useBottomBar(name, active = true) {
  useEffect(() => {
    if (!active) return undefined;
    const root = document.documentElement;
    root.setAttribute('data-bottom-bar', name);
    return () => {
      if (root.getAttribute('data-bottom-bar') === name) root.removeAttribute('data-bottom-bar');
    };
  }, [name, active]);
}
