// scripts/seo-pages.js builds the indexable store, category and comparison pages at deploy time.
const { test } = require('node:test');
const assert = require('node:assert');
const { buildPages, sitemap, slug } = require('../scripts/seo-pages');

const SITE = 'https://comparezo.giazonest.com';
const deal = (id, store, extra = {}) => ({ id, title: `${store} deal ${id}`, store, url: `/api/go/admitad/${id}`, ...extra });
const deals = [
  ...[1, 2, 3, 4].map(i => deal(`m${i}`, 'Myntra', { category: 'Fashion & Clothing', subCategory: "Men's Wear", discount: `${i * 10}%` })),
  deal('m5', 'Myntra', { code: 'MYN200', title: 'Flat 50% off on shoes', category: 'Fashion & Clothing', subCategory: "Men's Wear" }),
  ...[1, 2, 3].map(i => deal(`a${i}`, 'Ajio', { category: 'Fashion & Clothing', code: i === 1 ? 'AJ1' : null, title: `Up to 70% off sale ${i}` })),
  deal('t1', 'Tiny Store'), deal('t2', 'Tiny Store'),
  ...[1, 2, 3].map(i => deal(`x${i}`, 'Old Store', { endsAt: '2020-01-01' })),
  deal('w1', 'Myntra', { category: 'Whole store' }),
];
const now = new Date('2026-12-06T10:00:00Z');
const r = buildPages({ deals, pairs: [['Myntra', 'Ajio'], ['Myntra', 'Tiny Store']], now });

test('slug matches the app\'s hash routes', () => {
  assert.strictEqual(slug('Fashion & Clothing'), 'fashion-and-clothing');
  assert.strictEqual(slug("Men's Wear"), 'mens-wear');
});

test('builds pages only where there are enough live deals', () => {
  const f = Object.keys(r.files).sort();
  for (const p of ['stores/myntra/index.html', 'stores/ajio/index.html', 'deals/fashion-and-clothing/index.html',
    'deals/fashion-and-clothing/mens-wear/index.html', 'compare/myntra-vs-ajio/index.html', 'stores/index.html', 'deals/index.html', 'compare/index.html']) assert.ok(f.includes(p), p);
  assert.ok(!f.includes('stores/tiny-store/index.html'), 'two deals is too thin');
  assert.ok(!f.includes('stores/old-store/index.html'), 'expired deals do not count');
  assert.ok(!f.some(p => p.startsWith('deals/whole-store')), 'whole-store sales are not a category');
  assert.ok(!f.includes('compare/myntra-vs-tiny-store/index.html'));
});

test('every page has its own title, description, canonical, one h1 and real content', () => {
  const titles = new Set();
  for (const [rel, html] of Object.entries(r.files)) {
    const title = ((html.match(/<title>([^<]+)<\/title>/) || [])[1] || '').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
    assert.ok(title.length >= 20 && title.length <= 65, `${rel}: title length ${title.length}`);
    assert.ok(!titles.has(title), `${rel}: duplicate title`); titles.add(title);
    const desc = (html.match(/<meta name="description" content="([^"]+)"/) || [])[1] || '';
    assert.ok(desc.length >= 70 && desc.length <= 160, `${rel}: description length ${desc.length}`);
    assert.ok(html.includes(`<link rel="canonical" href="${SITE}/${rel.replace(/index\.html$/, '')}">`), `${rel}: canonical`);
    assert.strictEqual((html.match(/<h1[\s>]/g) || []).length, 1, `${rel}: one h1`);
    JSON.parse(html.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)[1]);
  }
  const myntra = r.files['stores/myntra/index.html'];
  assert.match(myntra, /<h1>Myntra coupon codes and offers today<\/h1>/);
  assert.match(myntra, /<title>Myntra Coupon Code Today: Up to 50% Off, December 2026<\/title>/);
  assert.match(myntra, /MYN200/);
  assert.match(myntra, /href="https:\/\/comparezo\.onrender\.com\/api\/go\/admitad\/m5" target="_blank" rel="sponsored nofollow noopener"/);
  assert.match(myntra, /href="\/compare\/myntra-vs-ajio\/"/);
  assert.match(r.files['compare/myntra-vs-ajio/index.html'], /Ajio has the bigger discount \(up to 70% off\)/);
});

test('sitemap lists the home page and every new page', () => {
  const xml = sitemap(r.urls, '2026-12-06');
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  assert.ok(locs.includes(`${SITE}/`) && locs.includes(`${SITE}/stores/myntra/`) && locs.includes(`${SITE}/compare/myntra-vs-ajio/`));
  assert.strictEqual(locs.length, Object.keys(r.files).length + 1);
  for (const loc of locs) assert.ok(loc.endsWith('/') && !loc.includes('#'), loc);
});

test('Amazon.in gets /stores/amazon/, while the app link keeps its own route', () => {
  const r2 = buildPages({ deals: [1, 2, 3].map(i => deal(`z${i}`, 'Amazon.in')), now });
  const html = r2.files['stores/amazon/index.html'];
  assert.ok(html, 'page at /stores/amazon/');
  assert.match(html, /href="\/#deals\/store\/amazon-in"/);
});

test('titles use the words shoppers search for', () => {
  assert.match(r.files['compare/myntra-vs-ajio/index.html'], /<title>Myntra vs Ajio: Which Is Better for Deals\? December 2026<\/title>/);
  assert.match(r.files['deals/fashion-and-clothing/index.html'], /<title>Fashion &amp; Clothing Offers Today: Up to 70% Off, December 2026<\/title>/);
  const r2 = buildPages({ deals: [1, 2, 3].map(i => deal(`n${i}`, 'Gonoise', { title: i === 1 ? 'Extra 10% off on your first order' : `Noise sale ${i}` })), names: { Gonoise: 'Noise' }, now });
  const html = r2.files['stores/gonoise/index.html'];
  assert.ok(html, 'the address keeps the feed name');
  assert.match(html, /<title>Noise Offers Today: Up to 10% Off, December 2026 \| Comparezo<\/title>/);
  assert.match(html, /href="\/#deals\/store\/gonoise"/);
  assert.match(html, /coupon code for the first order or new users/);
});

test('compare pairs can use the searched name', () => {
  const ds = [...[1, 2, 3].map(i => deal(`b${i}`, 'Boat')), ...[1, 2, 3].map(i => deal(`n${i}`, 'Gonoise'))];
  const r2 = buildPages({ deals: ds, pairs: [['boAt', 'Noise']], names: { Gonoise: 'Noise', Boat: 'boAt' }, now });
  assert.match(r2.files['compare/boat-vs-gonoise/index.html'], /<h1>boAt vs Noise: which is better for deals today\?<\/h1>/);
});

test('every pair in compare-pairs.json is listed once', () => {
  const { pairs } = require('../scripts/compare-pairs.json');
  const keys = pairs.map(p => p.map(n => n.toLowerCase()).sort().join('|'));
  assert.strictEqual(new Set(keys).size, keys.length);
});

test('home page block links popular stores, comparisons and categories', () => {
  assert.match(r.home, /href="\/stores\/myntra\/"/);
  assert.match(r.home, /href="\/compare\/myntra-vs-ajio\/"/);
  assert.match(r.home, /href="\/deals\/fashion-and-clothing\/"/);
  const fs = require('node:fs');
  const index = fs.readFileSync(require('node:path').join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.ok(/<!-- seo-links:start -->[\s\S]*<!-- seo-links:end -->/.test(index), 'index.html keeps the markers the build fills in');
});

test('a store with no category still links to other stores', () => {
  const r3 = buildPages({ deals: [...[1, 2, 3].map(i => deal(`p${i}`, 'Plain')), ...[1, 2, 3, 4].map(i => deal(`q${i}`, 'Big'))], now });
  assert.match(r3.files['stores/plain/index.html'], /<h2>Popular stores<\/h2>[\s\S]*href="\/stores\/big\/"/);
});

test('price pages: one per searched product with 3+ stores, cheapest exact match first', () => {
  const res = (id, store, price, match = 'exact', extra = {}) => ({ id, store, title: `Apple iPhone 18 Pro ${store}`, price, match, ...extra });
  const prices = [
    { key: 'k1', q: 'iphone 18 pro', checkedAt: '2026-12-10T07:00:00Z', hits: 5, best: 2, results: [
      res(1, 'Flipkart', 158900), res(2, 'Design Info', 146999, 'exact', { image: 'https://img.example/p.jpg' }), res(3, 'Zepto', 155009, 'exact', { mrp: 164900 }), res(4, 'Amazon.in', 99999, 'close', { why: '128GB, not 256GB' })] },
    { key: 'k2', q: 'iPhone 18 Pro', hits: 1, results: [res(1, 'A', 1), res(2, 'B', 2), res(3, 'C', 3)] },          // same product again: skipped
    { key: 'k3', q: 'boat airdopes 141', hits: 2, results: [res(1, 'Amazon.in', 1299), res(2, 'Flipkart', 1199)] },   // two stores: too thin
  ];
  const pr = buildPages({ deals, pairs: [], prices, now });
  const f = Object.keys(pr.files);
  assert.ok(f.includes('price/iphone-18-pro/index.html'));
  assert.ok(f.includes('price/index.html'));
  assert.ok(!f.some(p => p.startsWith('price/boat')), 'two stores is too thin');
  assert.strictEqual(f.filter(p => p.startsWith('price/iphone')).length, 1);
  const html = pr.files['price/iphone-18-pro/index.html'];
  assert.match(html, /<h1>iPhone 18 Pro price in India: compare 4 stores<\/h1>/);
  assert.match(html, /<title>iPhone 18 Pro Price in India Today: Compare 4 Stores \| Comparezo<\/title>/);
  assert.match(html, /₹1,46,999 at Design Info/);
  assert.match(html, /₹11,901<\/b> less than the costliest/, 'spread among exact matches only');
  assert.match(html, /href="https:\/\/comparezo\.onrender\.com\/api\/go\/price\/k1\/2" target="_blank" rel="sponsored nofollow noopener"/);
  assert.match(html, /close match: 128GB, not 256GB/);
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)[1]);
  const product = ld['@graph'].find(x => x['@type'] === 'Product');
  const { offers: list, ...agg } = product.offers;
  assert.deepEqual(agg, { '@type': 'AggregateOffer', priceCurrency: 'INR', lowPrice: 99999, highPrice: 158900, offerCount: 4 });
  assert.strictEqual(list.length, 4);
  assert.ok(list.every(o => o['@type'] === 'Offer' && o.priceCurrency === 'INR' && o.price > 0 && o.seller.name));
  assert.ok(ld['@graph'].some(x => x['@type'] === 'FAQPage'), 'price page FAQ');
  assert.ok(pr.urls.some(u => u.loc === `${SITE}/price/iphone-18-pro/`));
  assert.match(pr.home, /href="\/price\/iphone-18-pro\/"/);
  assert.strictEqual(pr.counts.prices, 1);
});

test('AdSense: shopper pages carry the publisher script; ads.txt lists the publisher; owner pages have no ads', () => {
  const fs = require('node:fs'), path = require('node:path');
  const pub = path.join(__dirname, '..', 'public');
  const tag = 'adsbygoogle.js?client=ca-pub-9696072089654134';
  const r = buildPages({ deals, pairs: [], now });
  for (const [f, html] of Object.entries(r.files)) assert.ok(html.includes(tag), f);
  assert.ok(fs.readFileSync(path.join(pub, 'index.html'), 'utf8').includes(tag));
  for (const f of ['products.html', 'earnings.html', 'categories.html', 'assistant.html', 'spin-players.html'])
    assert.ok(!fs.readFileSync(path.join(pub, f), 'utf8').includes('adsbygoogle'), f);
  assert.equal(fs.readFileSync(path.join(pub, 'ads.txt'), 'utf8').trim(), 'google.com, pub-9696072089654134, DIRECT, f08c47fec0942fa0');
});

test('home links: each group ends with an "All …" button; product names lose trailing punctuation', () => {
  const r = buildPages({ deals, pairs: [], now, prices: [{ key: 'k', q: 'Bluetooth Headphones.', results: [
    { id: 1, store: 'A', title: 't', price: 10, match: 'exact' }, { id: 2, store: 'B', title: 't', price: 11, match: 'exact' }, { id: 3, store: 'C', title: 't', price: 12, match: 'exact' }] }] });
  assert.match(r.home, /<a class="sp-all-btn" href="\/stores\/">All stores <span aria-hidden="true">→<\/span><\/a>/);
  assert.match(r.home, /class="sp-all-btn" href="\/price\/">All price comparisons/);
  assert.ok(!/<li><a href="\/stores\/">All stores/.test(r.home), 'not a plain list link any more');
  assert.match(r.home, />Bluetooth Headphones price</);
  assert.ok(r.files['price/bluetooth-headphones/index.html']);
});

test('structured data: one @graph per page with the page, its breadcrumb, and FAQ / deal list where shown', () => {
  for (const [rel, html] of Object.entries(r.files)) {
    const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)[1]);
    const url = `${SITE}/${rel.replace(/index\.html$/, '')}`;
    const pg = ld['@graph'].find(x => x['@id'] === `${url}#webpage`);
    assert.ok(pg && pg.url === url && pg.isPartOf['@id'] === `${SITE}/#website`, `${rel}: WebPage`);
    const bc = ld['@graph'].find(x => x['@type'] === 'BreadcrumbList');
    assert.strictEqual(bc.itemListElement[bc.itemListElement.length - 1].item, url, `${rel}: breadcrumb ends at the page`);
    assert.match(html, /<html lang="en-IN">/);
    assert.match(html, /<meta name="robots" content="index, follow, max-image-preview:large/);
    assert.match(html, /<meta name="twitter:title" content="/);
  }
  const store = JSON.parse(r.files['stores/myntra/index.html'].match(/<script type="application\/ld\+json">([^<]+)<\/script>/)[1])['@graph'];
  const faq = store.find(x => x['@type'] === 'FAQPage');
  assert.ok(faq.mainEntity.length >= 3 && faq.mainEntity.every(q => q.name && q.acceptedAnswer.text));
  assert.ok(r.files['stores/myntra/index.html'].includes(faq.mainEntity[0].name.replace(/'/g, '&#39;')), 'FAQ question is on the page');
  const list = store.find(x => x['@type'] === 'ItemList');
  assert.strictEqual(list.numberOfItems, 6);
  assert.strictEqual(store.find(x => x['@type'] === 'CollectionPage').dateModified, '2026-12-06');
});

test('sitemap: daily pages carry the day; about, contact and privacy have no lastmod', () => {
  const xml = sitemap(r.urls, '2026-12-06');
  assert.match(xml, /<loc>https:\/\/comparezo\.giazonest\.com\/stores\/myntra\/<\/loc>\n    <lastmod>2026-12-06<\/lastmod>/);
  assert.match(xml, /<loc>https:\/\/comparezo\.giazonest\.com\/about\/<\/loc>\n    <changefreq>monthly<\/changefreq>/);
});

test('store and category pages carry their own text, so they are more than a list of deals', () => {
  const ldOf = html => JSON.parse(html.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)[1])['@graph'];
  const faqOf = html => ldOf(html).find(x => x['@type'] === 'FAQPage').mainEntity.map(q => q.name);
  // Myntra has hand-written text in seo-content.js.
  const myntra = r.files['stores/myntra/index.html'];
  assert.match(myntra, /<h2>About Myntra<\/h2>/);
  assert.match(myntra, /<h2>When Myntra has its biggest sales<\/h2>[\s\S]*End of Reason Sale/);
  assert.match(myntra, /<h2>How to use a Myntra coupon code<\/h2>[\s\S]*MYN200/);
  assert.ok(faqOf(myntra).includes('When is the next Myntra End of Reason Sale?'), 'hand-written FAQ is in the structured data');
  // Ajio's text comes from seo-content.js too; a store with no entry gets text made from its deals.
  const r2 = buildPages({ deals: [1, 2, 3].map(i => deal(`p${i}`, 'Plain', { category: 'Fashion & Clothing', subCategory: 'Footwear' })), now });
  const plain = r2.files['stores/plain/index.html'];
  assert.match(plain, /<h2>About Plain deals<\/h2>[\s\S]*mostly on footwear/);
  assert.match(plain, /<h2>How to get these Plain offers<\/h2>/);
  assert.doesNotMatch(plain, /biggest sales/);
  // Category pages: hand-written text and a FAQ with FAQPage data; sub-category pages: text made from their deals only.
  const cat = r.files['deals/fashion-and-clothing/index.html'];
  assert.match(cat, /<h2>Shopping for fashion &amp; clothing online in India<\/h2>/);
  assert.match(cat, /<h2>Which store is best for fashion &amp; clothing deals\?<\/h2>[\s\S]*Widest choice of brands/);
  assert.ok(faqOf(cat).includes('Which store has the most fashion & clothing deals today?'));
  assert.ok(faqOf(cat).includes('When are clothes cheapest online in India?'));
  const sub = r.files['deals/fashion-and-clothing/mens-wear/index.html'];
  assert.match(sub, /<h2>About these men&#39;s wear deals<\/h2>/);
  assert.doesNotMatch(sub, /When are clothes cheapest/, 'sub-category pages do not repeat the category text');
  assert.ok(faqOf(sub).length >= 2);
});

test('seo-content.js keys match real store addresses and categories', () => {
  const { STORES, CATEGORIES } = require('../scripts/seo-content');
  for (const [k, v] of Object.entries(STORES)) {
    assert.match(k, /^[a-z0-9-]+$/, k);
    assert.ok(Array.isArray(v.about) && v.about.length, `${k}: about`);
    for (const list of ['facts', 'sales', 'faq']) for (const row of v[list] || []) assert.ok(row.every(x => typeof x === 'string' && x), `${k}: ${list}`);
  }
  const names = require('../server/category-sets/giazonest').map(c => (Array.isArray(c) ? c[0] : c));
  for (const k of Object.keys(CATEGORIES)) assert.ok(names.includes(k), `${k} is a category`);
});

test('WhatsApp share links: every store with a live deal gets /s/<store>/ with its own preview, opening its deals', () => {
  const s = r.shares;
  for (const k of ['myntra', 'ajio', 'tiny-store']) assert.ok(s[`s/${k}/index.html`], k);   // no 3-deal minimum here
  assert.ok(!s['s/old-store/index.html'], 'expired deals do not count');
  assert.ok(s['s/index.html'], 'fallback for any other /s/ link');
  const html = s['s/myntra/index.html'];
  assert.match(html, /<meta property="og:title" content="Myntra: 6 deals, up to 50% off \| Comparezo">/);
  assert.match(html, /<meta property="og:url" content="https:\/\/comparezo\.giazonest\.com\/s\/myntra\/">/);
  assert.match(html, /<meta property="og:image" content="https:\/\/comparezo\.giazonest\.com\/og-image\.png">/);
  assert.match(html, /<meta name="robots" content="noindex/);
  assert.match(html, /location\.replace\("\/\?utm_source=whatsapp&utm_medium=share&utm_campaign=store#deals\/store\/myntra"\)/);
  assert.ok(!r.urls.some(u => u.loc.includes('/s/')), 'share links stay out of sitemap.xml');
  assert.ok(!Object.keys(r.files).some(f => f.startsWith('s/')), 'and out of the indexable pages');
});

test('a store share link previews with a deal photo when there is one', () => {
  const { sharePages } = require('../scripts/seo-pages');
  const f = sharePages([deal('j1', 'Jockey', { image: 'https://img.example/logo.png', imageKind: 'logo' }),
    deal('j2', 'Jockey', { image: 'https://img.example/vest.jpg', title: 'Vests 30% off' }), deal('j3', 'Jockey', { image: 'http://insecure/x.jpg' })]);
  assert.match(f['s/jockey/index.html'], /og:image" content="https:\/\/img\.example\/vest\.jpg"/);
  assert.match(f['s/jockey/index.html'], /Best right now: Vests 30% off/);
});
