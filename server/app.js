const express = require('express');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { compareOffers } = require('./pricing');
const { buyUrl } = require('./stores');
const { getTrends } = require('./trends');
const cats = require('./categories');
const feeds = require('./feeds');
const { addProduct, updateProduct, deleteProduct } = require('./catalog');
const { createDeals } = require('./deals');
const { createDealChanges } = require('./deal-changes');
const { createDealImages } = require('./deal-images');
const { createEarnKaro } = require('./earnkaro');
const { createAdmitad } = require('./admitad');
const { createPartnerize } = require('./partnerize');
const { freshDeals, indiaDay } = require('./deal-freshness');
const { createSiteCheck } = require('./site-check');
const { createApiPartners } = require('./api-partners');
const { createVcommission } = require('./vcommission');
const { createAffAlliances } = require('./affalliances');
const { createInrDeals } = require('./inrdeals');
const { createEarnings } = require('./earnings');
const { importRows, storeFromUrl, checkDeal, httpsLink } = require('./bulk');
const { createStoreSearch } = require('./store-search');
const { createSerpApi } = require('./serpapi');
const { createBrightData, createShoppingSearch } = require('./brightdata');
const { createQuickCommerce } = require('./quickcommerce');
const { createAssistant } = require('./assistant');
const { createAnalytics, todayIndia, addDays } = require('./analytics');
const { createHomeCharts } = require('./home-charts');
const { createOfferBanners, BannerError } = require('./offer-banner');
const { createPriceSearch } = require('./price-search');
const { createSearchAi } = require('./search-ai');
const { createLikes } = require('./likes');
const { createDealVotes } = require('./deal-votes');
const { createPriceAlerts } = require('./price-alerts');
const { createMailer } = require('./mailer');
const { createPhoneAuth, createSpins } = require('./spin');
const { createDealClicks, subidFor } = require('./deal-clicks');
const { createContact } = require('./contact');
const { createDealCleanup, autoEnd } = require('./deal-cleanup');
const { createLinkRouting } = require('./link-routing');
const { createGiaZoNest } = require('./giazonest');
const { createDealCategories, suggest } = require('./deal-categories');


// Admitad tracking links (from Admitad product feeds and deeplinks) already carry the commission.
const isAdmitadLink = u => { try { return /(^|\.)admitad\.com$/.test(new URL(u).hostname); } catch { return false; } };
// Admitad tracking links take a subid, which comes back in Admitad's sub-ID report.
const withSubid = (u, subid) => { if (!subid) return u; try { const x = new URL(u); x.searchParams.set('subid', subid); return x.toString(); } catch { return u; } };

// Where the static front end is hosted (Firebase Hosting for the "comparezo" project).
const DEFAULT_ORIGINS = ['https://comparezo.web.app', 'https://comparezo.firebaseapp.com', 'https://comparezo.giazonest.com'];

function createApp(db, { uploadsDir, adminKey = '', cuelinksCid = '', feedRunner = feeds.createFeedRunner(db), deals = createDeals(), earnkaro = createEarnKaro(), admitad = createAdmitad(), partnerize = createPartnerize(), vcommission = createVcommission(), affalliances = createAffAlliances(), inrdeals = createInrDeals(), linkRouting = createLinkRouting(), giazonest = createGiaZoNest(), cuelinksPageScript = false, storeSearch = null, serpapi = createSerpApi(), brightdata = createBrightData(), shoppingOrder = ['serpapi', 'brightdata'], quickcommerce = createQuickCommerce(), publicQuickCommerce = false, publicSearch = null, priceSearchWeb = null, priceSearchAi = null, assistantOptions = {}, analytics = createAnalytics(), homeChartsAutoRun = false, siteCheckAutoRun = false, siteCheckFetch = globalThis.fetch, siteCheckEmail = '', contactEmail = '', amazonTag = '', dealCleanupAutoRun = false, mailer = createMailer(), priceAlertsAutoRun = false, alertChecksPerDay = 15, phoneAuth = createPhoneAuth(), firebaseWebConfig = null, dealImageOptions = { autoRun: false }, onChange = null, corsOrigins = DEFAULT_ORIGINS, clock = () => Date.now() }) {
  fs.mkdirSync(uploadsDir, { recursive: true });
  const app = express();
  // The front end can also be served from Firebase Hosting, which calls this API from another address.
  const allowed = new Set(corsOrigins);
  app.use((req, res, next) => {
    const origin = req.get('origin');
    // The partner API (/v1) can be called from any website: the API key is what's checked.
    if (req.path.startsWith('/v1/')) {
      res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, X-API-Key', 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Max-Age': '600' });
      if (req.method === 'OPTIONS') return res.sendStatus(204);
      return next();
    }
    // The Contact us form can be sent from the landing page on any of our sites.
    if (req.path === '/api/contact' || req.path === '/api/stats' || req.path.startsWith('/api/visits/')) {
      res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Max-Age': '600' });
      if (req.method === 'OPTIONS') return res.sendStatus(204);
      return next();
    }
    if (origin && allowed.has(origin)) {
      res.set({ 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Key, Authorization',
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE', 'Access-Control-Max-Age': '600' });
      if (req.method === 'OPTIONS') return res.sendStatus(204);
    }
    next();
  });
  // A store link -> the link that earns commission: Admitad links as they are, then EarnKaro,
  // then an Aff Alliances tracking link for stores set in AFFALLIANCES_LINKS, then an INRDeals link for stores
  // set in INRDEALS_LINKS, then Cuelinks, else the plain link.
  // Stores Cuelinks doesn't pay for (Amazon, Cashify, Alonge; see link-routing.js) never get a Cuelinks
  // link: after EarnKaro, Aff Alliances and INRDeals they try an Admitad deeplink, else the plain link.
  // Comparezo's own links and links that already are affiliate redirects (bit.ly, linksredirect…) are kept as they are.
  // Cuelinks tracking link for a store page: linksredirect.com with the channel id (CUELINKS_CID).
  // Built on the server because the Cuelinks page script did not rewrite clicks on the live site.
  const cuelinksOn = /^\d{1,12}$/.test(cuelinksCid);
  // A sub ID (subid=deals-<id>) is added to deal links so the Cuelinks reports can show which deal earned.
  const cuelinksLink = (url, subid) => `https://linksredirect.com/?cid=${cuelinksCid}&source=linkkit&url=${encodeURIComponent(url)}${subid ? `&subid=${encodeURIComponent(subid)}` : ''}`;
  const viaGo = earnkaro.connected || affalliances.connected || inrdeals.connected || cuelinksOn;
  async function commissionLink(url, subid = null) {
    if (isAdmitadLink(url)) return withSubid(url, subid);
    if (linkRouting.isOwnSite(url) || linkRouting.isRedirect(url)) return url;
    const ek = await earnkaro.convert(url);
    if (ek && ek !== url) return ek;
    const aa = affalliances.convert(url);
    if (aa) return aa;
    const inr = inrdeals.convert(url);
    if (inr) return inr;
    if (linkRouting.cuelinksPays(url)) return cuelinksOn ? cuelinksLink(url, subid) : url;
    if (admitad.connected && admitad.deeplink) {
      const r = await admitad.deeplink(url).catch(() => ({}));
      if (r && r.link) return withSubid(r.link, subid);
    }
    return url;
  }
  // Buy clicks are sent as text/plain so the browser needs no CORS preflight; the body is still JSON.
  app.use(express.json({ limit: '5mb', type: ['application/json', 'text/plain'] }));
  // Tell the caller after every request that changed data, so it can be saved (see firestore-sync.js).
  if (onChange) app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') res.on('finish', () => { if (res.statusCode < 400) onChange(); });
    next();
  });
  // The Cuelinks page script (cuelinksv2.js) is off by default. Every Buy and deal link already goes through
  // /api/go, which builds the Cuelinks link on the server, so the script added nothing. It did count clicks
  // on our own links (comparezo.onrender.com/api/go/…) and on Amazon as "unmonetized traffic" in Cuelinks.
  // Set CUELINKS_PAGE_SCRIPT=on (with CUELINKS_CID) to load it again.
  app.get('/affiliate.js', (_req, res) => {
    res.type('application/javascript').set('Cache-Control', 'public, max-age=300');
    if (!/^\d{1,12}$/.test(cuelinksCid)) return res.send('// No affiliate network is set up.\n');
    if (!cuelinksPageScript) return res.send('// Affiliate links are built on the server (/api/go), so no page script is needed.\n');
    res.send(`var cId = '${cuelinksCid}';
(function () {
  var s = document.createElement('script');
  s.async = true;
  s.src = 'https://cdn0.cuelinks.com/js/cuelinksv2.js';
  document.body.appendChild(s);
}());
`);
  });
  // The shopper site lives at comparezo.giazonest.com (Firebase Hosting). This server serves the same pages at
  // comparezo.onrender.com, and Google could index that copy as a duplicate that competes with the real site.
  // So pages served from here say noindex; Google still follows their links and the /api/ data calls stay crawlable.
  app.use(express.static(path.join(__dirname, '..', 'public'), {
    setHeaders: (res, file) => { if (file.endsWith('.html')) res.set('X-Robots-Tag', 'noindex, follow'); },
  }));
  app.use('/uploads', express.static(uploadsDir));

  const offersFor = db.prepare('SELECT * FROM offers WHERE product_id = ?');

  app.get('/api/categories', (_req, res) => res.json(cats.categoryTree(db)));

  // Editing categories needs the ADMIN_KEY set on the server, sent as the X-Admin-Key header.
  function requireAdmin(req, res, next) {
    if (!adminKey) return res.status(403).json({ error: 'Admin tools are turned off. Set ADMIN_KEY on the server to turn them on.' });
    const sent = Buffer.from(String(req.get('x-admin-key') || ''));
    const want = Buffer.from(adminKey);
    if (sent.length !== want.length || !crypto.timingSafeEqual(sent, want)) return res.status(401).json({ error: 'Wrong admin key.' });
    next();
  }
  const edit = fn => (req, res) => {
    try { res.json(fn(req)); } catch (e) {
      if (e instanceof cats.CategoryError) return res.status(e.status).json({ error: e.message });
      throw e;
    }
  };
  app.post('/api/admin/check', requireAdmin, (_req, res) => res.json({ ok: true }));
  app.post('/api/categories', requireAdmin, edit(req => {
    const b = req.body || {};
    cats.addCategory(db, { name: b.name, parentId: b.parentId ?? null });
    return cats.categoryTree(db);
  }));
  app.patch('/api/categories/:id', requireAdmin, edit(req => {
    const b = req.body || {};
    if (b.name !== undefined) cats.renameCategory(db, req.params.id, b.name);
    if (b.move === 'up' || b.move === 'down') cats.moveCategory(db, req.params.id, b.move === 'up' ? -1 : 1);
    if (b.icon !== undefined) cats.setIcon(db, req.params.id, String(b.icon));
    return cats.categoryTree(db);
  }));
  app.delete('/api/categories/:id', requireAdmin, edit(req => {
    cats.deleteCategory(db, req.params.id);
    return cats.categoryTree(db);
  }));
  // Category suggestions from a product name or deal title (see deal-categories.js).
  app.get('/api/admin/category-suggest', requireAdmin, (req, res) => {
    res.json(suggest(db, String(req.query.q || '').slice(0, 300), { mode: req.query.mode === 'deal' ? 'deal' : 'product', limit: 3 }));
  });

  // Seller Catalog: live products from the GiaZoNest shop (see giazonest.js). Read-only; GiaZoNest
  // already shows the same products to anyone on its shop page.
  app.get('/api/seller-catalog', async (_req, res) => res.json(await giazonest.list()));
  app.post('/api/admin/seller-catalog/refresh', requireAdmin, async (_req, res) => res.json(await giazonest.list({ refresh: true })));
  // "View on GiaZoNest" goes through here so the click counts (deals grabbed counter, Linezo).
  app.get('/api/go/seller/:id', async (req, res) => {
    const { items = [] } = await giazonest.list();
    const x = items.find(i => String(i.id) === String(req.params.id));
    if (!x) return res.status(404).type('text/plain').send('This product is no longer on GiaZoNest.');
    dealClicks.record(req, { deal: `seller-${x.id}`, title: x.name, store: 'GiaZoNest', category: x.category });
    res.set('Cache-Control', 'no-store').redirect(302, x.url);
  });
  app.get('/api/seller-catalog/thumb/:id', async (req, res) => {
    await giazonest.list();
    const t = giazonest.thumb(req.params.id);
    if (!t) return res.status(404).type('text/plain').send('No photo.');
    res.set({ 'Content-Type': t.type, 'Cache-Control': 'public, max-age=1800' }).send(t.data);
  });

  app.get('/api/seller-catalog/brochure-cover/:id', async (req, res) => {
    await giazonest.list();
    const t = giazonest.cover && giazonest.cover(req.params.id);
    if (!t) return res.status(404).type('text/plain').send('No photo.');
    res.set({ 'Content-Type': t.type, 'Cache-Control': 'public, max-age=1800' }).send(t.data);
  });

  // Search products; each result carries its cheapest effective price.
  app.get('/api/products', (req, res) => {
    const q = String(req.query.q || '').trim();
    const cat = cats.findTop(db, req.query.category) ? req.query.category : null;
    const sub = cat && req.query.sub ? String(req.query.sub) : null;
    const type = sub && req.query.type ? String(req.query.type) : null;
    let sql = 'SELECT * FROM products WHERE 1=1';
    const args = [];
    if (q) { sql += ' AND (name LIKE ? OR spec LIKE ? OR category LIKE ? OR sub_category LIKE ? OR type LIKE ?)'; const like = `%${q}%`; args.push(like, like, like, like, like); }
    if (cat) { sql += ' AND category = ?'; args.push(cat); }
    if (sub) { sql += ' AND sub_category = ?'; args.push(sub); }
    if (type) { sql += ' AND type = ?'; args.push(type); }
    const rows = db.prepare(sql + ' ORDER BY id').all(...args).map(p => {
      const c = compareOffers(offersFor.all(p.id));
      return { ...p, storeCount: c.offers.length, lowest: c.cheapest ? c.cheapest.effective : null, cheapestStore: c.cheapest ? c.cheapest.store : null, savings: c.savings };
    });
    res.json(rows);
  });

  app.get('/api/products/:id', (req, res) => {
    const p = db.prepare('SELECT * FROM products WHERE id = ?').get(Number(req.params.id));
    if (!p) return res.status(404).json({ error: 'Product not found' });
    const includeExtras = req.query.extras !== '0';
    const comparison = compareOffers(offersFor.all(p.id), { includeExtras });
    // With EarnKaro or Aff Alliances on, Buy goes through /api/go/<offer>, which swaps in the commission link.
    comparison.offers.forEach(o => { const u = buyUrl(o, p.name); o.buyUrl = u && viaGo ? `/api/go/${o.id}` : u; });
    res.json({ product: p, ...comparison, includeExtras });
  });

  // Sends a shopper to the store through a commission link (EarnKaro, Aff Alliances) or the plain link.
  app.get('/api/go/:offerId', async (req, res) => {
    const o = db.prepare('SELECT o.*, p.name AS product_name FROM offers o JOIN products p ON p.id = o.product_id WHERE o.id = ?').get(Number(req.params.offerId));
    const url = o && buyUrl(o, o.product_name);
    if (!url) return res.status(404).type('text/plain').send('This store link is no longer available.');
    // Links that came from an Admitad feed already earn commission, so they are not sent to EarnKaro.
    res.set('Cache-Control', 'no-store').redirect(302, await commissionLink(url));
  });

  // Record a Buy click (the shopper is sent to the store). This is what Linezo tracks.
  app.post('/api/purchases', (req, res) => {
    const b = req.body || {};
    const quantity = Math.min(Math.max(parseInt(b.quantity, 10) || 1, 1), 50);
    if (b.offerId) {
      const o = db.prepare('SELECT o.*, p.category FROM offers o JOIN products p ON p.id = o.product_id WHERE o.id = ?').get(Number(b.offerId));
      if (!o) return res.status(404).json({ error: 'Offer not found' });
      const amount = Math.max(0, o.price + o.delivery_fee - o.coupon);
      db.prepare('INSERT INTO purchases (product_id, store, category, amount, quantity) VALUES (?, ?, ?, ?, ?)').run(o.product_id, o.store, o.category, amount, quantity);
      return res.status(201).json({ ok: true, store: o.store, amount });
    }
    res.status(400).json({ error: 'Send an offerId.' });
  });

  // Products the site owner adds by hand: pick a product on a store, paste its link and price.
  // With CUELINKS_CID set, those links earn commission when shoppers click through.
  // Lists and deletes every product (added on the admin page, from catalog.json, or from a store feed).
  const manualProducts = () => db.prepare('SELECT * FROM products ORDER BY id DESC LIMIT 500').all()
    .map(p => ({ ...p, offers: offersFor.all(p.id) }));
  app.get('/api/admin/products', requireAdmin, (_req, res) => res.json(manualProducts()));
  app.post('/api/admin/products', requireAdmin, (req, res) => {
    const r = addProduct(db, req.body, 'manual');
    if (r.errors) return res.status(400).json({ errors: r.errors });
    res.status(201).json(manualProducts().find(p => p.id === r.id));
  });
  // Many products at once, from the spreadsheet the owner uploads (see bulk.js).
  app.post('/api/admin/products/bulk', requireAdmin, (req, res) => {
    const b = req.body || {};
    const r = importRows(db, b.rows, b.defaults || {});
    if (r.error) return res.status(400).json({ error: r.error });
    res.json(r);
  });

  // Turns store product links into commission links: EarnKaro first, then Admitad for stores
  // the Admitad website has joined. Used to fill the "Affiliate link" column of a sheet.
  app.post('/api/admin/affiliate-links', requireAdmin, async (req, res) => {
    const urls = Array.isArray(req.body && req.body.urls) ? req.body.urls.slice(0, 25).map(u => String(u || '').trim()) : [];
    const one = async url => {
      if (!/^https:\/\/\S+$/.test(url)) return { url, link: null, via: null, note: 'Not an https:// link.' };
      if (earnkaro.connected) {
        const link = await earnkaro.convert(url);
        if (link && link !== url) return { url, link, via: 'EarnKaro' };
      }
      const aa = affalliances.convert(url);
      if (aa) return { url, link: aa, via: 'Aff Alliances' };
      const inr = inrdeals.convert(url);
      if (inr) return { url, link: inr, via: 'INRDeals' };
      if (admitad.connected && admitad.deeplink) {
        const r = await admitad.deeplink(url);
        if (r.link) return { url, link: r.link, via: 'Admitad' };
        return { url, link: null, via: null, note: (earnkaro.connected ? 'EarnKaro could not convert it. ' : '') + `Admitad: ${r.error}` };
      }
      return { url, link: null, via: null, note: earnkaro.connected ? 'EarnKaro could not convert it.' : 'Set EARNKARO_API_KEY, AFFALLIANCES_LINKS, INRDEALS_LINKS or the ADMITAD_* keys on the server.' };
    };
    const results = [];
    for (let i = 0; i < urls.length; i += 5) results.push(...await Promise.all(urls.slice(i, i + 5).map(one)));
    res.json({ earnkaro: earnkaro.connected, affalliances: affalliances.connected, inrdeals: inrdeals.connected, admitad: !!admitad.connected, results });
  });
  // "Find in stores": search every connected store's official API or product feed by name.
  let googleWeb = null;   // normal Google results for the shoppers' price search (SerpApi, then Bright Data)
  if (!storeSearch) {
    const status = feedRunner.status ? feedRunner.status() : { notConnected: {} };
    const sources = [...(feedRunner.searchers ? feedRunner.searchers() : [])];
    const notConnected = { ...(status.notConnected || {}) };
    if (admitad.connected && admitad.findProducts) sources.push({ name: 'Admitad', find: admitad.findProducts });
    else notConnected.Admitad = 'Set ADMITAD_CLIENT_ID, ADMITAD_CLIENT_SECRET and ADMITAD_WEBSITE_ID to search the product feeds of stores you joined in Admitad.';
    // Google Shopping through SerpApi, with Bright Data as the backup (order set by SHOPPING_ORDER).
    const providers = { serpapi: { name: 'SerpApi', api: serpapi }, brightdata: { name: 'Bright Data', api: brightdata } };
    const shopping = createShoppingSearch(shoppingOrder.map(k => providers[k]).filter(Boolean));
    if (shopping.connected) { sources.push({ name: 'Google Shopping', find: shopping.findProducts }); googleWeb = shopping.webSearch; }
    else notConnected['Google Shopping'] = 'Set SERPAPI_KEY (from serpapi.com), or BRIGHTDATA_API_KEY and BRIGHTDATA_ZONE (from brightdata.com), to search Google Shopping India: Amazon.in, Flipkart, Croma, Reliance Digital and more in one search.';
    // Blinkit, Zepto, Swiggy Instamart, BigBasket... live prices for one location (QuickCommerce API).
    if (quickcommerce.connected) sources.push({ name: 'Quick commerce', find: quickcommerce.findProducts });
    else notConnected['Quick commerce'] = 'Set QCOM_API_KEY (from quickcommerceapi.com) to search Blinkit, Zepto, Swiggy Instamart and BigBasket. Each search uses 1 credit per app.';
    notConnected.EarnKaro = 'EarnKaro only turns links into commission links. It has no product search, so stores you reach through EarnKaro are added by pasting their link.';
    storeSearch = createStoreSearch(db, { sources, notConnected });
    // Shoppers' price search: the same sources, but quick commerce only if the owner allows it (each search spends credits).
    if (!publicSearch) publicSearch = createStoreSearch(db, { sources: sources.filter(s => s.name !== 'Quick commerce' || publicQuickCommerce), notConnected });
  }
  if (!publicSearch) publicSearch = storeSearch;
  app.get('/api/admin/store-search', requireAdmin, async (req, res) => res.json(await storeSearch.search(req.query.q)));

  // ---------- Shopping assistant (server/assistant.js; settings on /assistant.html) ----------
  const assistant = createAssistant(db, {
    compareOffers,
    buyLink: (o, p) => { const u = buyUrl(o, p.name); return u && viaGo ? `/api/go/${o.id}` : u; },
    liveSearch: q => storeSearch.search(q),
    linkFor: url => commissionLink(url),
    ...assistantOptions,
  });
  const isOwner = req => {
    if (!adminKey) return false;
    const sent = Buffer.from(String(req.get('x-admin-key') || '')), want = Buffer.from(adminKey);
    return sent.length === want.length && crypto.timingSafeEqual(sent, want);
  };
  // Shoppers: at most 20 messages per 10 minutes from one address.
  const askLog = new Map();
  const tooMany = ip => {
    const now = Date.now(), list = (askLog.get(ip) || []).filter(t => now - t < 600_000);
    list.push(now); askLog.set(ip, list);
    if (askLog.size > 5000) askLog.delete(askLog.keys().next().value);
    return list.length > 20;
  };
  app.get('/api/assistant/config', (_req, res) => {
    const s = assistant.settings();
    res.json({ enabled: assistant.connected && s.enabled, greeting: s.greeting });
  });
  app.post('/api/assistant/chat', async (req, res) => {
    const owner = isOwner(req);
    if (!owner && tooMany(String(req.get('x-forwarded-for') || req.ip || '').split(',')[0].trim())) return res.status(429).json({ error: 'That\'s a lot of questions. Please wait a few minutes.' });
    try {
      const r = await assistant.chat((req.body || {}).messages, { owner });
      if (r.error) return res.status(r.status || 400).json({ error: r.error });
      res.json(r);
    } catch (e) {
      console.error('Assistant:', e.message);
      res.status(502).json({ error: e.message });
    }
  });
  app.get('/api/admin/assistant', requireAdmin, (_req, res) => res.json({
    connected: assistant.connected, model: assistant.model, settings: assistant.settings(),
    today: assistant.usageToday(), usage: assistant.usage(14),
    liveSources: storeSearch && storeSearch.sources ? storeSearch.sources : undefined,
  }));
  app.patch('/api/admin/assistant', requireAdmin, (req, res) => {
    const r = assistant.saveSettings(req.body || {});
    if (r.errors) return res.status(400).json({ errors: r.errors });
    res.json(r.settings);
  });
  // ---------- Home-page charts (server/home-charts.js): visitors by country and city (Google Analytics),
  // popular categories and stores (deal clicks). Managed on /assistant.html; shoppers see the published snapshot.
  const homeCharts = createHomeCharts(db, {
    analytics, clock, onChange, autoRun: homeChartsAutoRun,
    liveDeals: async () => (await allDeals()).deals.map(d => ({ key: d.own || prefixed(d.id) ? String(d.id) : `cuelinks-${d.id}`, category: d.category })),
  });
  app.get('/api/visitors', (_req, res) => {
    res.set('Cache-Control', 'public, max-age=300');
    res.json(homeCharts.forShoppers());
  });
  app.get('/api/admin/visitors', requireAdmin, (_req, res) => res.json(homeCharts.state()));
  // "Your visitors" (owner only): visitors by country and by city, last 7 days. ?fresh=1 rebuilds now.
  app.get('/api/admin/visitors/insights', requireAdmin, async (req, res) => {
    try { res.json(await homeCharts.insights({ fresh: req.query.fresh === '1' })); }
    catch (e) { console.error('Visitor insights:', e.message); res.status(502).json({ error: e.message }); }
  });
  app.post('/api/admin/visitors/preview', requireAdmin, async (req, res) => {
    try {
      const r = await homeCharts.preview(req.body || {});
      if (r.error) return res.status(r.status || 400).json({ error: r.error });
      res.json(r);
    } catch (e) { console.error('Home charts:', e.message); res.status(502).json({ error: e.message }); }
  });
  // Publishing builds the charts again on the server, so only real numbers reach the home page.
  app.post('/api/admin/visitors/publish', requireAdmin, async (req, res) => {
    try {
      const r = await homeCharts.publish(req.body || {});
      if (r.error) return res.status(r.status || 400).json({ error: r.error });
      res.json({ ...homeCharts.state(), errors: r.errors });
    } catch (e) { console.error('Home charts:', e.message); res.status(502).json({ error: e.message }); }
  });
  app.patch('/api/admin/visitors', requireAdmin, (req, res) => {
    const { hidden } = req.body || {};
    if (typeof hidden !== 'boolean') return res.status(400).json({ error: 'Send hidden: true or false.' });
    homeCharts.setHidden(hidden);
    res.json(homeCharts.state());
  });

  // ---------- Offer banner beside the Super Saver Deals heading (server/offer-banner.js), managed on /assistant.html.
  const banners = createOfferBanners(db, { clock });
  const bannerEdit = fn => (req, res) => {
    try { res.json(fn(req)); } catch (e) {
      if (e instanceof BannerError) return res.status(e.status).json({ error: e.message });
      throw e;
    }
  };
  app.get('/api/banner', (_req, res) => {
    res.set('Cache-Control', 'public, max-age=60');
    res.json({ banner: banners.current() });
  });
  app.get('/api/banner/:id/image', (req, res) => {
    const img = banners.image(Number(req.params.id));
    if (!img) return res.status(404).end();
    // The URL carries the picture's version, so browsers can keep it for good.
    res.set('Cache-Control', req.query.v === img.version ? 'public, max-age=31536000, immutable' : 'public, max-age=300');
    res.type(img.type).send(img.body);
  });
  app.get('/api/admin/banners', requireAdmin, (_req, res) => res.json({ banners: banners.list() }));
  app.post('/api/admin/banners', requireAdmin, bannerEdit(req => banners.add(req.body || {})));
  app.patch('/api/admin/banners/:id', requireAdmin, bannerEdit(req => banners.update(Number(req.params.id), req.body || {})));
  app.delete('/api/admin/banners/:id', requireAdmin, bannerEdit(req => { banners.remove(Number(req.params.id)); return { ok: true }; }));

  // Edit a product: send only the fields to change, or all of them (see updateProduct in catalog.js).
  app.patch('/api/admin/products/:id', requireAdmin, (req, res) => {
    const r = updateProduct(db, Number(req.params.id), req.body || {});
    if (r.notFound) return res.status(404).json({ error: 'Product not found.' });
    if (r.errors) return res.status(400).json({ errors: r.errors });
    res.json(manualProducts().find(p => p.id === r.id) || { id: r.id });
  });
  app.delete('/api/admin/products/:id', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const p = db.prepare('SELECT id FROM products WHERE id = ?').get(id);
    if (!p) return res.status(404).json({ error: 'Product not found.' });
    deleteProduct(db, id);   // keeps Linezo history
    res.json({ ok: true });
  });

  // Products that store feeds first showed us in the last N days (default 20).
  app.get('/api/new-arrivals', (req, res) => {
    const category = cats.findTop(db, req.query.category) ? req.query.category : null;
    const r = feeds.newArrivals(db, { days: req.query.days, store: req.query.store || null, category });
    // Like Buy, "View on store" goes through /api/go so the shopper gets the commission link.
    if (viaGo) r.items.forEach(p => { if (p.url && p.offer_id) p.url = `/api/go/${p.offer_id}`; });
    res.json(r);
  });
  app.get('/api/feeds', (_req, res) => res.json(feedRunner.status()));
  app.post('/api/admin/feeds/run', requireAdmin, async (_req, res) => res.json(await feedRunner.runAll()));

  // Deals and coupons: the owner's own (added on /products.html), Admitad (ADMITAD_* keys) and Cuelinks (CUELINKS_API_KEY).
  // Expired own deals are hidden. Every deal link goes through our server (/api/go/deal|admitad|cuelinks/<id>),
  // which counts the click (deal-clicks.js) and sends the shopper on with the commission link.
  const today = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 10);
  // Your own deals, in the order you arranged them on /products.html (drag cards, Save). Deals added since
  // then have no position yet and come first, newest first, like before.
  // Deals with no end date are deleted by the nightly clean-up (deal-cleanup.js); until then they still
  // hide on their last day, and the admin list shows when they go.
  const myDealRows = () => db.prepare('SELECT * FROM my_deals ORDER BY sort_order IS NOT NULL, sort_order, id DESC').all()
    .map(d => ({ ...d, auto_ends_at: autoEnd(d) }));
  const myDeal = d => ({ id: `my-${d.id}`, title: d.title, description: d.description, store: d.store, code: d.code || null,
    image: d.image || null, url: `/api/go/deal/${d.id}`, endsAt: d.ends_at || null, own: true,
    category: d.category || null, subCategory: d.sub_category || null });
  const dealCats = createDealCategories(db);
  const admitadDeal = d => ({ ...d, url: `/api/go/admitad/${encodeURIComponent(String(d.id).replace(/^admitad-/, ''))}` });
  const cuelinksDeal = d => ({ ...d, url: `/api/go/cuelinks/${encodeURIComponent(d.id)}` });
  const vcommissionDeal = d => ({ ...d, url: `/api/go/vcommission/${encodeURIComponent(String(d.id).replace(/^vcommission-/, ''))}` });
  const prefixed = id => /^(admitad|vcommission)-/.test(String(id));
  // Order: the owner's own deals, then Admitad, then Cuelinks.
  const dealChanges = createDealChanges(db, { onChange });
  const dealVotes = createDealVotes(db, { clock, onChange });
  const dealImages = createDealImages(db, { onChange, ...dealImageOptions });
  app.get('/api/admin/deal-images', requireAdmin, (_req, res) => res.json(dealImages.status()));
  async function allDeals({ forceCheck = false } = {}) {
    const [ad, r, vc] = await Promise.all([admitad.list(), deals.list(), vcommission.list()]);
    const mine = myDealRows().filter(d => (d.ends_at || d.auto_ends_at || '9999') >= indiaDay(clock())).map(d => ({ ...myDeal(d), page: d.url }));
    // Compare with what we saw last time, for the daily deal changes report in Linezo (deal-changes.js).
    try {
      dealChanges.observe({ mine: { connected: true, deals: mine }, admitad: ad, vcommission: vc,
        cuelinks: { ...r, deals: r.deals.map(d => ({ ...d, id: `cuelinks-${d.id}` })) } }, { force: forceCheck });
    } catch (e) { console.error('Deal changes check failed:', e.message); }
    // Feed deals get their Comparezo category from the remembered mapping (deal-categories.js).
    // Deals without a picture get one from their store page (deal-images.js); page is the store link to look at.
    const pics = dealImages.fill([...mine, ...dealCats.apply('admitad', ad.deals).map(d => ({ ...d, page: d.site })),
      ...dealCats.apply('vcommission', vc.deals).map(d => ({ ...d, page: d.site })),
      ...dealCats.apply('cuelinks', r.deals).map(d => ({ ...d, page: d.url }))]);
    // Network deals naming a sale that is over (Black Friday in December…) or meant for another country
    // are left out (deal-freshness.js). The deal changes report above still sees them all.
    const list = freshDeals(pics, clock()).map(d => d.own ? d : String(d.id).startsWith('admitad-') ? admitadDeal(d) : String(d.id).startsWith('vcommission-') ? vcommissionDeal(d) : cuelinksDeal(d));
    return { connected: r.connected || ad.connected || vc.connected || mine.length > 0,
      deals: withTrust(list, { admitad: ad.checkedAt, vcommission: vc.checkedAt, cuelinks: r.checkedAt }) };
  }
  // What each deal card shows to earn trust (public/app.js):
  //   key        the deal's id everywhere else (my-1, admitad-2, vcommission-3, cuelinks-4)
  //   checkedAt  when its network last listed it as active (own deals: verified, you added them)
  //   addedOn    the day it was added (deal changes report; deals there before tracking began have none)
  //   grabs      Get deal clicks, all time
  //   worked / failed   shoppers' "Did it work?" votes (deal-votes.js)
  function withTrust(list, checked) {
    const grabs = new Map(db.prepare('SELECT deal, SUM(clicks) AS n FROM deal_clicks GROUP BY deal').all().map(x => [x.deal, x.n]));
    const added = new Map(db.prepare("SELECT deal, MAX(day) AS day FROM deal_changes WHERE change IN ('added', 'back') GROUP BY deal").all().map(x => [x.deal, x.day]));
    const votes = dealVotes.all();
    return list.map(d => {
      const key = d.own || prefixed(d.id) ? String(d.id) : `cuelinks-${d.id}`;
      const net = key.slice(0, key.indexOf('-')), v = votes.get(key) || { worked: 0, failed: 0 };
      return { ...d, key, checkedAt: d.own ? null : checked[net] || null, addedOn: added.get(key) || null, grabs: grabs.get(key) || 0, worked: v.worked, failed: v.failed };
    });
  }
  const dealClicks = createDealClicks(db, { onClick: onChange });
  app.get('/api/deals', async (_req, res) => res.json(await allDeals()));

  // Weekly site check (site-check.js): every Monday morning, shown in Admin → Assistant and emailed.
  const siteCheck = createSiteCheck(db, { fetch: siteCheckFetch, mailer, clock, onChange, autoRun: siteCheckAutoRun, defaultEmail: siteCheckEmail,
    getDeals: () => allDeals(),
    getNetworks: async () => {
      const [ad, cl, vc] = await Promise.all([admitad.list(), deals.list(), vcommission.list()]);
      return { Admitad: ad, Cuelinks: cl, vCommission: vc };
    } });
  app.get('/api/admin/site-check', requireAdmin, (_req, res) => res.json(siteCheck.latest()));
  app.post('/api/admin/site-check/run', requireAdmin, async (req, res) => {
    try { await siteCheck.run({ email: req.body?.email !== false }); res.json(siteCheck.latest()); }
    catch (e) { res.status(500).json({ error: e.message }); }
  });
  const apiReqHits = new Map();
  const tooManyApiRequests = ip => { const now = clock(), h = (apiReqHits.get(ip) || []).filter(t => now - t < 3600000); h.push(now); apiReqHits.set(ip, h); return h.length > 5; };
  // ---------- Live counts for the welcome page (/welcome/): deals, stores and categories shoppers can see now ----------
  // Counted from the same list as Super Saver Deals; kept for 10 minutes so the page costs nothing to open.
  let statsCache = null;
  app.get('/api/stats', async (_req, res) => {
    try {
      if (!statsCache || clock() - statsCache.at > 10 * 60 * 1000) {
        const list = (await allDeals()).deals;
        const norm = x => String(x || '').trim().toLowerCase();
        const stores = new Set(list.map(d => norm(d.store)).filter(Boolean));
        const cats = new Set(list.map(d => d.category).filter(c => c && c !== 'Whole store'));
        statsCache = { at: clock(), body: { deals: list.length, stores: stores.size, categories: cats.size, updatedAt: new Date(clock()).toISOString() } };
      }
      res.set('Cache-Control', 'public, max-age=300').json(statsCache.body);
    } catch (e) { res.status(500).json({ error: 'Counts are not available right now.' }); }
  });
  // ---------- Visit counter for the welcome page's eye badge ----------
  // POST counts the visitor (once per India day per visitor id), GET just reads. Pages are a fixed list.
  const VISIT_PAGES = new Set(['welcome']);
  const visitHits = new Map();
  app.get('/api/visits/:page', (req, res) => {
    if (!VISIT_PAGES.has(req.params.page)) return res.status(404).json({ error: 'Unknown page.' });
    res.json({ total: db.prepare('SELECT total FROM page_visits WHERE page = ?').get(req.params.page)?.total || 0 });
  });
  app.post('/api/visits/:page', (req, res) => {
    const page = req.params.page;
    if (!VISIT_PAGES.has(page)) return res.status(404).json({ error: 'Unknown page.' });
    const vid = String(req.body?.id || '').replace(/[^\w-]/g, '').slice(0, 64) || clientIp(req);
    const now = clock(), ip = clientIp(req), h = (visitHits.get(ip) || []).filter(t => now - t < 60000);
    h.push(now); visitHits.set(ip, h);
    const day = indiaDay(now);
    if (h.length <= 20) {
      const added = db.prepare('INSERT OR IGNORE INTO page_visit_log (page, day, visitor) VALUES (?, ?, ?)').run(page, day, vid).changes;
      if (added) {
        db.prepare('INSERT INTO page_visits (page, total) VALUES (?, 1) ON CONFLICT(page) DO UPDATE SET total = total + 1').run(page);
        db.prepare('DELETE FROM page_visit_log WHERE day < ?').run(day);   // only today's log is needed
        if (onChange) onChange();
      }
    }
    res.json({ total: db.prepare('SELECT total FROM page_visits WHERE page = ?').get(page)?.total || 0 });
  });
  // ---------- Nightly clean-up of hand-added deals at 12:00 am (deal-cleanup.js) ----------
  const dealCleanup = createDealCleanup(db, { clock, onChange, autoRun: dealCleanupAutoRun });
  app.get('/api/admin/deal-cleanup', requireAdmin, (_req, res) => res.json(dealCleanup.status()));
  app.post('/api/admin/deal-cleanup/run', requireAdmin, (_req, res) => res.json(dealCleanup.run({ manual: true })));
  // ---------- Contact us form (contact.js): saved, and emailed to CONTACT_EMAIL ----------
  const contact = createContact(db, { mailer, to: contactEmail, clock, onChange });
  const contactHits = new Map();
  const tooManyMessages = ip => { const now = clock(), h = (contactHits.get(ip) || []).filter(t => now - t < 3600000); h.push(now); contactHits.set(ip, h); return h.length > 5; };
  app.post('/api/contact', async (req, res) => {
    if (tooManyMessages(clientIp(req))) return res.status(429).json({ error: 'Too many messages from here. Please try again in an hour, or email us directly.' });
    reply(res, await contact.submit(req.body || {}));
  });
  app.get('/api/admin/contact-messages', requireAdmin, (_req, res) => res.json({ to: contactEmail || null, messages: contact.list() }));
  // ---------- Partner API (api-partners.js; Admin → API Generator, /developers.html) ----------
  const apiPartners = createApiPartners(db, { mailer, ownerEmail: siteCheckEmail, clock, onChange });
  const reply = (res, r) => res.status(r.status || 200).json(r.status ? { error: r.error } : r);
  app.post('/api/developers/request', async (req, res) => {
    if (tooManyApiRequests(clientIp(req))) return res.status(429).json({ error: 'Too many requests from here. Please try again later.' });
    reply(res, await apiPartners.request(req.body || {}));
  });
  app.get('/api/developers/verify/:token', async (req, res) => {
    const r = await apiPartners.verify(req.params.token);
    res.redirect(302, `https://comparezo.giazonest.com/developers.html?${r.ok ? 'confirmed=1' : 'bad-link=1'}`);
  });
  app.get('/api/admin/api-partners', requireAdmin, (_req, res) => res.json(apiPartners.list()));
  app.post('/api/admin/api-partners/:id/approve', requireAdmin, async (req, res) => reply(res, await apiPartners.approve(req.params.id, req.body || {})));
  app.post('/api/admin/api-partners/:id/reject', requireAdmin, (req, res) => reply(res, apiPartners.decide(req.params.id, 'rejected')));
  app.post('/api/admin/api-partners/:id/revoke', requireAdmin, (req, res) => reply(res, apiPartners.decide(req.params.id, 'revoked')));
  app.post('/api/admin/api-partners/:id/limit', requireAdmin, (req, res) => reply(res, apiPartners.setLimit(req.params.id, req.body?.limit)));
  app.post('/api/admin/api-partners/networks', requireAdmin, (req, res) => reply(res, apiPartners.setNetworks(req.body?.networks)));

  // The partner API itself. Each call needs a key; deal links count the partner's click, then go through /api/go.
  const v1 = handler => async (req, res) => {
    const a = apiPartners.authorize(req);
    if (a.error) return res.status(a.status).json({ error: a.error });
    res.set({ 'X-RateLimit-Remaining': String(a.remaining), 'Cache-Control': 'no-store' });
    try { res.json(await handler(req, a.partner)); } catch (e) { res.status(500).json({ error: 'Something went wrong on our side.' }); }
  };
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  app.get('/v1/deals', v1(async (req, p) => {
    let list = apiPartners.sharable((await allDeals()).deals);
    if (req.query.store) list = list.filter(d => norm(d.store) === norm(req.query.store));
    if (req.query.category) list = list.filter(d => norm(d.category) === norm(req.query.category));
    if (req.query.q) { const q = String(req.query.q).toLowerCase(); list = list.filter(d => `${d.title} ${d.store} ${d.description || ''}`.toLowerCase().includes(q)); }
    const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 20)), offset = Math.max(0, Number(req.query.offset) || 0);
    return { total: list.length, limit, offset, deals: list.slice(offset, offset + limit).map(d => apiPartners.publicDeal(d, p.id)),
      attribution: 'Powered by Comparezo (https://comparezo.giazonest.com)' };
  }));
  app.get('/v1/stores', v1(async () => {
    const m = new Map();
    for (const d of apiPartners.sharable((await allDeals()).deals)) if (d.store) m.set(d.store, (m.get(d.store) || 0) + 1);
    return { stores: [...m].sort((a, b) => b[1] - a[1]).map(([name, deals]) => ({ name, deals })) };
  }));
  app.get('/v1/categories', v1(async () => {
    const m = new Map();
    for (const d of apiPartners.sharable((await allDeals()).deals)) if (d.category) m.set(d.category, (m.get(d.category) || 0) + 1);
    return { categories: [...m].sort((a, b) => b[1] - a[1]).map(([name, deals]) => ({ name, deals })) };
  }));
  // A partner's deal link: count the click for the partner, then on to Comparezo's own tracked link.
  app.get('/v1/go/:id', async (req, res) => {
    const d = apiPartners.sharable((await allDeals()).deals).find(x => String(x.id) === req.params.id);
    if (!d) return res.redirect(302, 'https://comparezo.giazonest.com/#deals');
    apiPartners.countClick(req.query.p);
    res.set('Cache-Control', 'no-store').redirect(302, d.url);
  });

  app.post('/api/admin/site-check/settings', requireAdmin, (req, res) => {
    try { siteCheck.setEmail(req.body?.email); res.json(siteCheck.latest()); }
    catch (e) { res.status(e.status || 500).json({ error: e.message }); }
  });
  // "Deals grabbed": all deal clicks on Super Saver Deals, Comparezo (price search) and Seller Catalog.
  app.get('/api/clicks/total', (_req, res) => { res.set('Cache-Control', 'public, max-age=60'); res.json({ total: dealClicks.total() }); });

  // Spin to win (see spin.js). The page asks /api/spin/config whether it is switched on, the shopper
  // verifies their number with a Firebase phone OTP, and POST /api/spin checks the Firebase ID token,
  // saves the number and picks which of the wheel's deals they win.
  const spins = createSpins(db);
  app.get('/api/spin/config', (_req, res) => res.json({ enabled: !!phoneAuth.connected, firebase: firebaseWebConfig }));
  app.post('/api/spin', async (req, res) => {
    if (!phoneAuth.connected) return res.status(503).json({ error: 'Spin to win is not switched on yet.' });
    const token = (String(req.get('authorization') || '').match(/^Bearer\s+(\S+)$/) || [])[1];
    if (!token) return res.status(401).json({ error: 'Please verify your mobile number first.' });
    let who;
    try { who = await phoneAuth.verify(token); } catch { return res.status(401).json({ error: 'Your verification expired. Please verify your number again.' }); }
    if (!who.phone) return res.status(401).json({ error: 'Please verify your mobile number first.' });
    if (req.body?.consent !== true) return res.status(400).json({ error: 'Please agree to the consent line to play.' });
    const ids = Array.isArray(req.body?.deals) ? [...new Set(req.body.deals.map(String))].slice(0, 4) : [];
    const { deals: live } = await allDeals();
    const onWheel = ids.map(id => live.find(d => d.id === id)).filter(Boolean);
    if (!onWheel.length) return res.status(400).json({ error: 'These deals have changed. Close the wheel and open Super Saver Deals again.' });
    const r = spins.spin({ phone: who.phone, uid: who.uid, deals: onWheel });
    const deal = live.find(d => d.id === r.dealId) || null;
    res.json({ already: r.already, index: ids.indexOf(r.dealId), deal });
  });
  app.get('/api/admin/spin-players', requireAdmin, (_req, res) => res.json(spins.list()));
  app.get('/api/admin/admitad/check', requireAdmin, async (_req, res) => res.json(await admitad.check()));
  const gone = res => res.status(404).type('text/plain').send('This deal is no longer available.');
  // ---------- "Compare prices for any product" (server/price-search.js), on the Comparezo tab ----------
  // Claude Haiku (same key and model as the assistant) reads sentences and picks one listing per store.
  const searchAi = priceSearchAi || createSearchAi({ apiKey: assistantOptions.apiKey || '', model: assistantOptions.model || 'claude-haiku-5-5', fetch: assistantOptions.fetch });
  const priceSearch = createPriceSearch(db, { search: q => publicSearch.search(q), web: priceSearchWeb || googleWeb, ai: searchAi,
    ownDeals: async () => (await allDeals()).deals, clock, onChange });
  const clientIp = req => String(req.get('x-forwarded-for') || req.ip || '').split(',')[0].trim();
  app.get('/api/price-search', async (req, res) => {
    try {
      const r = await priceSearch.find(req.query.q, { ip: clientIp(req), owner: isOwner(req), live: req.query.live === '1' });
      if (r.error) return res.status(r.status || 400).json({ error: r.error });
      res.json(r);
    } catch (e) { console.error('Price search:', e.message); res.status(502).json({ error: 'The price search is not answering right now. Please try again in a minute.' }); }
  });
  // For the daily build of the /price/<product>/ pages (scripts/seo-pages.js). No store links: Buy goes through /api/go/price/.
  app.get('/api/price-search/pages', (_req, res) => { res.set('Cache-Control', 'public, max-age=600'); res.json({ pages: priceSearch.pages() }); });
  app.get('/api/price-search/popular', (_req, res) => { res.set('Cache-Control', 'public, max-age=600'); res.json({ popular: priceSearch.popular(8) }); });
  app.get('/api/go/price/:key/:id', async (req, res) => {
    const l = priceSearch.link(req.params.key, req.params.id);
    if (!l) return res.status(404).type('text/plain').send('This price is no longer available. Please search again.');
    dealClicks.record(req, { deal: `price-${req.params.key}-${req.params.id}`, title: l.title, store: l.store });
    res.redirect(302, await commissionLink(l.url).catch(() => l.url) || l.url);
  });
  // ---------- Price-drop email alerts (server/price-alerts.js) ----------
  const priceAlerts = createPriceAlerts(db, { priceSearch, mailer, clock, onChange, autoRun: priceAlertsAutoRun, checksPerDay: alertChecksPerDay });
  app.post('/api/alerts', async (req, res) => {
    const { email, q } = req.body || {};
    try {
      const r = await priceAlerts.subscribe({ email, q, ip: clientIp(req) });
      if (r.error) return res.status(r.status || 400).json({ error: r.error });
      res.json(r);
    } catch (e) { console.error('Price alert:', e.message); res.status(500).json({ error: 'Could not save the alert. Please try again.' }); }
  });
  // The links in the emails open a small page with a button (POST), so a mail scanner opening links does nothing.
  const alertPage = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${title} · Comparezo</title><style>body{margin:0;background:#eef4f2;font-family:system-ui,Arial,sans-serif;color:#111816}main{max-width:480px;margin:12vh auto;background:#fff;border-radius:18px;padding:28px}
.wm{font-weight:800;font-size:24px;margin-bottom:12px}.wm b{color:#f2a516}button,a.b{display:inline-block;background:#0f5a4f;color:#fff;border:0;font:700 16px system-ui;padding:12px 20px;border-radius:10px;text-decoration:none;cursor:pointer}p{line-height:1.6}</style></head>
<body><main><div class="wm">Compare<b>zo</b></div><h1 style="font-size:22px">${title}</h1>${body}</main></body></html>`;
  const htmlEsc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const home = q => `https://comparezo.giazonest.com/?q=${encodeURIComponent(q)}#compare`;
  for (const [action, verb] of [['confirm', 'Turn on'], ['stop', 'Stop']]) {
    app.get(`/api/alerts/${action}/:id`, (req, res) => {
      const a = priceAlerts.find(req.params.id);
      res.set('Cache-Control', 'no-store');
      if (!a) return res.status(404).type('html').send(alertPage('Alert not found', '<p>This alert has ended or was never confirmed.</p><p><a class="b" href="https://comparezo.giazonest.com/">Open Comparezo</a></p>'));
      const doneAlready = action === 'confirm' ? a.status === 'on' : a.status === 'off';
      if (doneAlready) return res.type('html').send(alertPage(action === 'confirm' ? 'Your alert is on' : 'Alert stopped',
        `<p>${action === 'confirm' ? 'We\'ll email you when' : 'No more emails about'} <b>${htmlEsc(a.q)}</b>${action === 'confirm' ? ' gets cheaper' : ''}.</p><p><a class="b" href="${htmlEsc(home(a.q))}">See today's prices</a></p>`));
      res.type('html').send(alertPage(`${verb} your price alert?`, `<p>Product: <b>${htmlEsc(a.q)}</b>${action === 'confirm' ? `, lowest price now ₹${Number(a.base_price).toLocaleString('en-IN')}` : ''}.</p>
<form method="post"><button type="submit">${verb} alert</button></form>`));
    });
    app.post(`/api/alerts/${action}/:id`, (req, res) => {
      const a = action === 'confirm' ? priceAlerts.confirm(req.params.id) : priceAlerts.stop(req.params.id);
      if (!a) return res.status(404).type('html').send(alertPage('Alert not found', '<p>This alert has ended.</p>'));
      res.type('html').send(alertPage(action === 'confirm' ? 'Your alert is on' : 'Alert stopped',
        `<p>${action === 'confirm' ? 'We\'ll email you when' : 'No more emails about'} <b>${htmlEsc(a.q)}</b>${action === 'confirm' ? ' gets cheaper. One email at most every few days.' : '.'}</p><p><a class="b" href="${htmlEsc(home(a.q))}">See today's prices</a></p>`));
    });
  }
  app.get('/api/admin/price-alerts', requireAdmin, (_req, res) => res.json(priceAlerts.adminState()));
  app.post('/api/admin/price-alerts/check', requireAdmin, async (_req, res) => res.json({ ...(await priceAlerts.check()), state: priceAlerts.adminState() }));
  app.post('/api/admin/price-search/seed', requireAdmin, (req, res) => {
    const r = priceSearch.seed((req.body || {}).queries);
    if (r.error) return res.status(400).json({ error: r.error });
    res.json(r);
  });
  // ---------- "Did this deal work?" votes on deal cards (server/deal-votes.js) ----------
  app.get('/api/deal-votes', (req, res) => { res.set('Cache-Control', 'no-store'); res.json({ mine: dealVotes.mine(String(req.query.id || '')) }); });
  app.post('/api/deal-votes', (req, res) => {
    const r = dealVotes.vote(req.body || {}, clientIp(req));
    if (r.error) return res.status(r.status).json({ error: r.error });
    res.json(r);
  });
  // ---------- "Like Comparezo" thumb beside the logo (server/likes.js) ----------
  const likes = createLikes(db, { clock, onChange });
  app.get('/api/likes', (req, res) => { res.set('Cache-Control', 'no-store'); res.json(likes.get(String(req.query.id || ''))); });
  app.post('/api/likes', (req, res) => {
    const { id, like } = req.body || {};
    const r = likes.set(id, like, clientIp(req));
    if (r.error) return res.status(r.status).json({ error: r.error, ...likes.get(id) });
    res.json(r);
  });
  app.get('/api/admin/price-search', requireAdmin, (_req, res) => res.json(priceSearch.adminState()));
  app.patch('/api/admin/price-search', requireAdmin, (req, res) => {
    const r = priceSearch.setLimit((req.body || {}).dailyLimit);
    if (r.error) return res.status(400).json({ error: r.error });
    res.json(r);
  });

  app.get('/api/go/deal/:id', async (req, res) => {
    const d = db.prepare('SELECT id, title, store, url, category FROM my_deals WHERE id = ?').get(Number(req.params.id));
    if (!d) return gone(res);
    const deal = `my-${d.id}`;
    dealClicks.record(req, { deal, title: d.title, store: d.store, category: d.category });
    res.set('Cache-Control', 'no-store').redirect(302, await commissionLink(d.url, subidFor(deal)));
  });
  app.get('/api/go/admitad/:id', async (req, res) => {
    const deal = `admitad-${req.params.id}`;
    const d = (await admitad.list()).deals.find(x => x.id === deal);
    if (!d) return gone(res);
    dealClicks.record(req, { deal, title: d.title, store: d.store, category: dealCats.apply('admitad', [d])[0].category });
    res.set('Cache-Control', 'no-store').redirect(302, withSubid(d.url, subidFor(deal)));
  });
  app.get('/api/go/vcommission/:id', async (req, res) => {
    const deal = `vcommission-${req.params.id}`;
    const d = (await vcommission.list()).deals.find(x => x.id === deal);
    if (!d) return gone(res);
    dealClicks.record(req, { deal, title: d.title, store: d.store, category: dealCats.apply('vcommission', [d])[0].category });
    res.set('Cache-Control', 'no-store').redirect(302, d.url);
  });
  app.get('/api/go/cuelinks/:id', async (req, res) => {
    const d = (await deals.list()).deals.find(x => x.id === req.params.id);
    if (!d) return gone(res);
    const deal = `cuelinks-${d.id}`;
    dealClicks.record(req, { deal, title: d.title, store: d.store, category: dealCats.apply('cuelinks', [d])[0].category });
    res.set('Cache-Control', 'no-store').redirect(302, cuelinksOn ? cuelinksLink(d.url, subidFor(deal)) : d.url);
  });
  // Owner only: clicks on Super Saver Deals, and what each deal earned where a network reports sub IDs.
  app.get('/api/admin/deal-stats', requireAdmin, async (req, res) => {
    const refresh = req.query.refresh === '1';
    const [{ deals: live }, sub] = await Promise.all([allDeals(), admitad.subidEarnings ? admitad.subidEarnings({ refresh }) : { connected: false, bySubid: {} }]);
    const earned = Object.fromEntries(Object.entries(sub.bySubid || {}).filter(([k]) => k.startsWith('deals-')));
    // Clicks are kept as my-<id>, admitad-<id> and cuelinks-<id>; Cuelinks deal ids come without a prefix.
    const keyed = live.map(d => (d.url.startsWith('/api/go/cuelinks/') ? { ...d, id: `cuelinks-${d.id}` } : d));
    const r = dealClicks.report({ days: req.query.days, live: keyed, earned, detail: req.query.detail === '1' });
    const sumBy = (key, cur) => Object.values(earned).filter(e => e.currency === cur).reduce((a, e) => a + e[key], 0);
    res.json({ ...r,
      earnings: {
        admitad: { connected: !!sub.connected, error: sub.error || null, currency: 'INR',
          pending: Math.round(sumBy('pending', 'INR') * 100) / 100, confirmed: Math.round(sumBy('confirmed', 'INR') * 100) / 100,
          deals: Object.keys(earned).length },
        cuelinks: { connected: cuelinksOn },
        earnkaro: { connected: !!earnkaro.connected },
      } });
  });
  // Owner only (Linezo): deals added, paused or removed by the networks on a day (?day=) or range (?from=&to=).
  app.get('/api/admin/deal-changes', requireAdmin, async (req, res) => {
    await allDeals({ forceCheck: req.query.check === '1' });
    res.json(dealChanges.report({ from: req.query.from || req.query.day, to: req.query.to || req.query.day }));
  });
  app.get('/api/admin/my-deals', requireAdmin, (_req, res) => res.json(myDealRows()));
  const insertDeal = db.prepare("INSERT INTO my_deals (title, store, code, url, description, image, ends_at, category, sub_category, checked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))");
  const addDeal = d => Number(insertDeal.run(d.title, d.store, d.code, d.url, d.description, d.image, d.endsAt, d.category, d.subCategory).lastInsertRowid);
  app.post('/api/admin/my-deals', requireAdmin, (req, res) => {
    const r = checkDeal(req.body, db);
    if (r.errors) return res.status(400).json({ errors: r.errors });
    const id = addDeal(r.deal);
    res.status(201).json(db.prepare('SELECT * FROM my_deals WHERE id = ?').get(id));
  });
  // Many deals at once, from the spreadsheet the owner uploads. A deal with the same link and
  // coupon code as one already saved is skipped, so the same sheet can be uploaded twice.
  app.post('/api/admin/my-deals/bulk', requireAdmin, (req, res) => {
    const rows = Array.isArray(req.body && req.body.rows) ? req.body.rows : [];
    const defaults = (req.body && req.body.defaults) || {};
    if (!rows.length) return res.status(400).json({ error: 'The sheet has no deal rows.' });
    if (rows.length > 500) return res.status(400).json({ error: `Upload at most 500 deals at a time. This sheet has ${rows.length}.` });
    const have = new Set(myDealRows().map(d => `${d.url}|${d.code || ''}`));
    let added = 0, skipped = 0;
    const problems = [];
    db.exec('BEGIN');
    try {
      rows.forEach((row, i) => {
        const url = httpsLink(row.url), image = httpsLink(row.image);
        // Rows without a category use the one picked above the file box.
        const cat = String(row.category || '').trim() ? { category: row.category, subCategory: row.subCategory } : { category: defaults.category, subCategory: defaults.subCategory };
        const r = checkDeal({ ...row, ...cat, url, image, store: row.store || storeFromUrl(url) }, db);
        const rowNo = Number(row.row) || i + 2;
        if (r.errors) return problems.push({ row: rowNo, name: String(row.title || '').slice(0, 80), error: r.errors.join(' ') });
        const d = r.deal, k = `${d.url}|${d.code || ''}`;
        if (have.has(k)) { skipped++; return; }
        have.add(k);
        addDeal(d);
        added++;
      });
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    res.json({ added, skipped, problems });
  });
  // Edit a deal: fields not sent keep their saved value.
  app.patch('/api/admin/my-deals/:id', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    const old = db.prepare('SELECT * FROM my_deals WHERE id = ?').get(id);
    if (!old) return res.status(404).json({ error: 'Deal not found.' });
    const b = req.body || {};
    const pick = (k, saved) => (Object.prototype.hasOwnProperty.call(b, k) ? b[k] : saved);
    // A new category without a sub-category clears the old sub-category.
    const catChanged = Object.prototype.hasOwnProperty.call(b, 'category') && b.category !== old.category;
    const r = checkDeal({ title: pick('title', old.title), store: pick('store', old.store), code: pick('code', old.code), url: pick('url', old.url),
      description: pick('description', old.description), image: pick('image', old.image), endsAt: pick('endsAt', old.ends_at),
      category: pick('category', old.category), subCategory: pick('subCategory', catChanged ? null : old.sub_category) }, db);
    if (r.errors) return res.status(400).json({ errors: r.errors });
    const d = r.deal;
    db.prepare(`UPDATE my_deals SET title = ?, store = ?, code = ?, url = ?, description = ?, image = ?, ends_at = ?, category = ?, sub_category = ?,
        checked_at = datetime(? / 1000, 'unixepoch') WHERE id = ?`)
      .run(d.title, d.store, d.code, d.url, d.description, d.image, d.endsAt, d.category, d.subCategory, clock(), id);
    res.json(db.prepare('SELECT * FROM my_deals WHERE id = ?').get(id));
  });
  // Save the order of your own deals: { ids: [3, 1, 2, ...] } top to bottom. Deals left out keep no position.
  app.post('/api/admin/my-deals/order', requireAdmin, (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Number.isInteger) : null;
    if (!ids || !ids.length || new Set(ids).size !== ids.length) return res.status(400).json({ error: 'Send the deal ids in their new order.' });
    const known = new Set(db.prepare('SELECT id FROM my_deals').all().map(r => r.id));
    if (ids.some(id => !known.has(id))) return res.status(400).json({ error: 'Some of these deals no longer exist. Reload the page and try again.' });
    const set = db.prepare('UPDATE my_deals SET sort_order = ? WHERE id = ?');
    db.exec('BEGIN');
    try { db.prepare('UPDATE my_deals SET sort_order = NULL').run(); ids.forEach((id, i) => set.run(i + 1, id)); db.exec('COMMIT'); }
    catch (e) { db.exec('ROLLBACK'); throw e; }
    res.json(myDealRows());
  });
  app.delete('/api/admin/my-deals/:id', requireAdmin, (req, res) => {
    const r = db.prepare('DELETE FROM my_deals WHERE id = ?').run(Number(req.params.id));
    if (!r.changes) return res.status(404).json({ error: 'Deal not found.' });
    res.json({ ok: true });
  });
  // "Needs a category": feed-deal categories not mapped yet, and own deals without a category.
  app.get('/api/admin/deal-categories', requireAdmin, async (_req, res) => {
    const [ad, r, vc] = await Promise.all([admitad.list(), deals.list(), vcommission.list()]);
    res.json({ ...dealCats.pending({ admitad: dealCats.apply('admitad', ad.deals), vcommission: dealCats.apply('vcommission', vc.deals), cuelinks: dealCats.apply('cuelinks', r.deals) }), mapped: dealCats.list() });
  });
  app.post('/api/admin/deal-categories', requireAdmin, (req, res) => {
    const r = dealCats.save(req.body || {});
    if (r.error) return res.status(400).json({ error: r.error });
    res.json(r.saved);
  });
  app.delete('/api/admin/deal-categories/:source/:name', requireAdmin, (req, res) => {
    if (!dealCats.remove(req.params.source, req.params.name)) return res.status(404).json({ error: 'Mapping not found.' });
    res.json({ ok: true });
  });
  app.get('/api/admin/deals/check', requireAdmin, async (_req, res) => res.json(await deals.check()));
  // vCommission: what its API sends back (fields, two sample campaigns, how they map), to check the mapping.
  app.get('/api/admin/vcommission/check', requireAdmin, async (_req, res) => res.json(await vcommission.check()));
  app.post('/api/admin/vcommission/refresh', requireAdmin, async (_req, res) => {
    const r = await vcommission.list({ refresh: true });
    res.json({ connected: r.connected, count: r.deals.length, error: r.error || null });
  });
  app.post('/api/admin/deals/refresh', requireAdmin, async (_req, res) => res.json(await deals.list({ refresh: true })));

  // Earnings page: money earned per affiliate network (see earnings.js). Owner only.
  const earnings = createEarnings(db, { sources: { admitad, cuelinks: deals, partnerize }, connected: { amazon: !!amazonTag, earnkaro: !!earnkaro.connected, vcommission: !!vcommission.connected, affalliances: !!affalliances.connected, inrdeals: !!inrdeals.connected }, now: clock });
  // Owner only: store-by-store reports from the networks with a report API (Admitad, Cuelinks).
  app.get('/api/admin/network-reports', requireAdmin, async (req, res) => {
    const opts = { days: req.query.days, refresh: req.query.refresh === '1' };
    const safe = async fn => { try { return await fn(); } catch (e) { return { connected: true, error: e.message }; } };
    const [ad, cue] = await Promise.all([
      admitad.report ? safe(() => admitad.report(opts)) : { connected: false },
      deals.transactions ? safe(() => deals.transactions(opts)) : { connected: false },
    ]);
    res.json({ admitad: ad, cuelinks: cue, comparezo: await dealClickReport(opts.days) });
  });
  // Comparezo's own "Get deal" clicks over the same days: by store (our server's count) and by the
  // shopper's country (the deal_click event in Google Analytics). Shown in purple next to the networks' sales.
  async function dealClickReport(daysIn) {
    const days = [7, 30, 90].includes(Number(daysIn)) ? Number(daysIn) : 30;
    const end = todayIndia(clock()), start = addDays(end, -(days - 1));
    const stores = db.prepare(`SELECT store, SUM(clicks) AS clicks FROM deal_clicks WHERE day BETWEEN ? AND ? AND store IS NOT NULL AND store <> ''
      GROUP BY lower(store) ORDER BY clicks DESC, store`).all(start, end);
    let countries;
    if (!analytics.configured) countries = { connected: false };
    else {
      try {
        const r = analytics.dealClicksByCountry ? await analytics.dealClicksByCountry(start, end) : { error: 'not available' };
        countries = r.error ? { connected: true, error: r.error } : { connected: true, items: r.items, total: r.total };
      } catch (e) { countries = { connected: true, error: e.message }; }
    }
    return { days, start, end, stores, total: stores.reduce((t, s) => t + s.clicks, 0), countries };
  }
  app.get('/api/admin/earnings', requireAdmin, async (req, res) => res.json(await earnings.report({ refresh: req.query.refresh === '1' })));
  app.post('/api/admin/earnings', requireAdmin, (req, res) => {
    const r = earnings.save(req.body);
    if (r.errors) return res.status(400).json({ errors: r.errors });
    res.json(r.entry);
  });
  app.delete('/api/admin/earnings/:network/:month', requireAdmin, (req, res) => {
    if (!earnings.remove(req.params.network, req.params.month)) return res.status(404).json({ error: 'Entry not found.' });
    res.json({ ok: true });
  });

  // Linezo is the owner's sales tracker, so it needs the admin key too.
  app.get('/api/trends', requireAdmin, async (req, res) => {
    const category = cats.findTop(db, req.query.category) ? req.query.category : null;
    // The live deal list gives each clicked deal its category and current title.
    let live = [];
    try { live = (await allDeals()).deals; } catch (e) { console.error('Linezo: could not read deals:', e.message); }
    // Days follow India time, like the deal click counts (older Buy clicks are stored in UTC, a few hours apart).
    res.json(getTrends(db, { days: req.query.days, category, live, now: new Date(Date.now() + 5.5 * 3600 * 1000) }));
  });

  return app;
}

module.exports = { createApp, DEFAULT_ORIGINS };
