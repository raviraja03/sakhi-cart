// Every message, by language then namespace: messages.hi.cart.title. Each namespace file holds both languages side
// by side so a translator sees the English next to the Hindi. i18n.test.js checks both have exactly the same keys.
import common from './common.js';
import nav from './nav.js';
import shell from './shell.js';
import taxonomy from './taxonomy.js';
import validation from './validation.js';
import home from './home.js';
import product from './product.js';
import catalog from './catalog.js';
import cart from './cart.js';
import shop from './shop.js';
import account from './account.js';
import support from './support.js';
import pages from './pages.js';
import enquiry from './enquiry.js';
import districts from './districts.js';
import gi from './gi.js';
import sellerJoin from './sellerJoin.js';

const namespaces = { common, nav, shell, taxonomy, validation, home, product, catalog, cart, shop, account, support, pages, enquiry, districts, gi, sellerJoin };

function build(lang) {
  return Object.fromEntries(Object.entries(namespaces).map(([name, ns]) => [name, ns[lang]]));
}

export const messages = { en: build('en'), hi: build('hi') };
