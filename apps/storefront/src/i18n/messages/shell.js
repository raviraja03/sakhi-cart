// Site search, page metadata defaults and site-wide error pages.
export default {
  en: {
    meta: {
      defaultTitle: 'Sakhi Cart | Empowering Indian women through commerce',
      defaultDescription:
        'Sakhi Cart is a marketplace for handmade, ODOP, GI-tagged and SHG products from women entrepreneurs and artisans across India.',
    },
    search: {
      label: 'Search products, crafts and sellers',
      placeholder: 'Search sarees, pottery, millets, sellers…',
      button: 'Search',
      empty: 'Enter a product, craft or seller to search.',
      suggestions: 'Search suggestions',
      searching: 'Searching…',
      noMatches: 'No direct matches for “{term}”. Try a different spelling, or search all products.',
      searchAll: 'Search all for “{term}”',
      groups: { products: 'Products', categories: 'Categories', crafts: 'Crafts', sellers: 'Sellers' },
    },
    routeError: {
      reload: 'Reload the page',
      staleTitle: 'A new version is available',
      staleBody: 'The site was updated while this page was open. Reload to continue.',
      failTitle: 'This page could not be shown',
      failBody: 'Something went wrong on our side. Nothing you did caused it. Please reload, or go back to the home page.',
      rootTitle: 'Sakhi Cart could not load',
      rootStale: 'The site was updated while this page was open. Please reload.',
      rootFail: 'Something went wrong. Please reload the page.',
      rootReload: 'Reload',
    },
    notFoundPage: {
      title: 'Page not found',
      heading: "We couldn't find that page",
      body: "The link may be broken or the page may have moved. Let's get you back to something beautiful.",
    },
  },
  hi: {
    meta: {
      defaultTitle: 'सखी कार्ट | व्यापार के माध्यम से भारतीय महिलाओं का सशक्तिकरण',
      defaultDescription:
        'सखी कार्ट देश भर की महिला उद्यमियों और कारीगरों के हस्तनिर्मित, ओडीओपी, जीआई टैग वाले और एसएचजी उत्पादों का बाज़ार है।',
    },
    search: {
      label: 'उत्पाद, शिल्प और विक्रेता खोजें',
      placeholder: 'साड़ी, मिट्टी के बर्तन, मिलेट, विक्रेता खोजें…',
      button: 'खोजें',
      empty: 'खोजने के लिए कोई उत्पाद, शिल्प या विक्रेता लिखें।',
      suggestions: 'खोज सुझाव',
      searching: 'खोज रहे हैं…',
      noMatches: '“{term}” से सीधे मेल खाता कुछ नहीं मिला। कोई दूसरी वर्तनी आज़माएँ, या सभी उत्पादों में खोजें।',
      searchAll: '“{term}” के लिए सब जगह खोजें',
      groups: { products: 'उत्पाद', categories: 'श्रेणियाँ', crafts: 'शिल्प', sellers: 'विक्रेता' },
    },
    routeError: {
      reload: 'पृष्ठ फिर से लोड करें',
      staleTitle: 'नया संस्करण उपलब्ध है',
      staleBody: 'यह पृष्ठ खुला रहते हुए साइट अपडेट हो गई। जारी रखने के लिए फिर से लोड करें।',
      failTitle: 'यह पृष्ठ नहीं दिखाया जा सका',
      failBody: 'हमारी ओर से कुछ गड़बड़ हुई। इसमें आपकी कोई गलती नहीं है। कृपया फिर से लोड करें, या मुखपृष्ठ पर लौटें।',
      rootTitle: 'सखी कार्ट लोड नहीं हो सका',
      rootStale: 'यह पृष्ठ खुला रहते हुए साइट अपडेट हो गई। कृपया फिर से लोड करें।',
      rootFail: 'कुछ गड़बड़ हो गई। कृपया पृष्ठ फिर से लोड करें।',
      rootReload: 'फिर से लोड करें',
    },
    notFoundPage: {
      title: 'पृष्ठ नहीं मिला',
      heading: 'हमें यह पृष्ठ नहीं मिला',
      body: 'लिंक टूटा हुआ हो सकता है या पृष्ठ कहीं और चला गया है। आइए, आपको कुछ सुंदर चीज़ों तक वापस ले चलें।',
    },
  },
};
