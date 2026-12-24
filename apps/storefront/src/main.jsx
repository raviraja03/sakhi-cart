import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

// Self-hosted fonts (no third-party requests). Only the subsets and weights we use.
import '@fontsource/poppins/latin-400.css';
import '@fontsource/poppins/latin-500.css';
import '@fontsource/poppins/latin-600.css';
import '@fontsource/poppins/latin-700.css';
import '@fontsource/noto-sans-devanagari/devanagari-400.css';
import '@fontsource/noto-sans-devanagari/devanagari-500.css';
import '@fontsource/noto-sans-devanagari/devanagari-600.css';
import '@fontsource/noto-sans-devanagari/devanagari-700.css';

import './styles/index.css';
// Reads the saved language (Hindi by default) and sets <html lang> before the first render.
import './i18n/langStore.js';
import App from './app/App.jsx';

// index.html carries default meta tags for crawlers that do not run JavaScript. Each page then renders its own
// (PageMeta), so drop the static copies first or the browser would keep using the generic title.
document.querySelectorAll('head [data-static-meta]').forEach((node) => node.remove());

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
