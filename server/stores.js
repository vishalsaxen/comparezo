// Where "Buy here" sends a shopper. A real offer URL from a store feed wins.
// Until feeds are connected, we open the store's own search for the product name.
const SEARCH = {
  'Amazon.in': q => `https://www.amazon.in/s?k=${encodeURIComponent(q)}`,
  'Flipkart': q => `https://www.flipkart.com/search?q=${encodeURIComponent(q)}`,
  'Meesho': q => `https://www.meesho.com/search?q=${encodeURIComponent(q)}`,
  'Myntra': q => `https://www.myntra.com/${encodeURIComponent(q.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''))}`,
  'JioMart': q => `https://www.jiomart.com/search/${encodeURIComponent(q)}`,
  'Ajio': q => `https://www.ajio.com/search/?text=${encodeURIComponent(q)}`,
  'BigBasket': q => `https://www.bigbasket.com/ps/?q=${encodeURIComponent(q)}`,
  'FirstCry': q => `https://www.firstcry.com/search?q=${encodeURIComponent(q)}`,
  'Nykaa': q => `https://www.nykaa.com/search/result/?q=${encodeURIComponent(q)}`,
  'Snapdeal': q => `https://www.snapdeal.com/search?keyword=${encodeURIComponent(q)}`,
  'Croma': q => `https://www.croma.com/searchB?q=${encodeURIComponent(q)}%3Arelevance&text=${encodeURIComponent(q)}`,
  'Tata CLiQ': q => `https://www.tatacliq.com/search/?searchCategory=all&text=${encodeURIComponent(q)}`,
  'Reliance Digital': q => `https://www.reliancedigital.in/products?q=${encodeURIComponent(q)}`,
  'Nykaa Fashion': q => `https://www.nykaafashion.com/catalogsearch/result/?q=${encodeURIComponent(q)}`,
  'Shopsy': q => `https://www.shopsy.in/search?q=${encodeURIComponent(q)}`,
};

function buyUrl(offer, productName) {
  if (offer.url && /^https:\/\//.test(offer.url)) return offer.url;
  const search = SEARCH[offer.store];
  return search ? search(productName) : null;
}

// The store's own search page for a product name, or null for stores we don't know.
const storeSearchUrl = (store, q) => (SEARCH[store] ? SEARCH[store](q) : null);

// Indian online stores by web address, for Google web results (price search): only links to these
// stores are shown, under the names Comparezo already uses.
const DOMAINS = {
  'amazon.in': 'Amazon.in', 'flipkart.com': 'Flipkart', 'meesho.com': 'Meesho', 'myntra.com': 'Myntra', 'ajio.com': 'Ajio',
  'jiomart.com': 'JioMart', 'croma.com': 'Croma', 'reliancedigital.in': 'Reliance Digital', 'vijaysales.com': 'Vijay Sales',
  'tatacliq.com': 'Tata CLiQ', 'snapdeal.com': 'Snapdeal', 'nykaa.com': 'Nykaa', 'bigbasket.com': 'BigBasket',
  'firstcry.com': 'FirstCry', 'pepperfry.com': 'Pepperfry', 'decathlon.in': 'Decathlon', 'boat-lifestyle.com': 'boAt',
  'lenskart.com': 'Lenskart', 'pharmeasy.in': 'PharmEasy', '1mg.com': 'Tata 1mg', 'netmeds.com': 'Netmeds',
  'blinkit.com': 'Blinkit', 'zeptonow.com': 'Zepto', 'swiggy.com': 'Swiggy Instamart', 'poorvika.com': 'Poorvika',
  'sangeethamobiles.com': 'Sangeetha Mobiles', 'shopsy.in': 'Shopsy', 'purplle.com': 'Purplle', 'mamaearth.in': 'Mamaearth',
  'urbanladder.com': 'Urban Ladder', 'ikea.com': 'IKEA', 'hamleys.in': 'Hamleys', 'bewakoof.com': 'Bewakoof',
};
function storeFromUrl(u) {
  let host;
  try { host = new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; }
  for (const [d, name] of Object.entries(DOMAINS)) if (host === d || host.endsWith('.' + d)) return name;
  return null;
}

module.exports = { buyUrl, storeSearchUrl, storeFromUrl, DOMAINS };
