// "Compare prices for any product": the shopper-facing price search on the Comparezo tab.
//
// Order of work for a search:
//   1. Comparezo's own Super Saver Deals. If one clearly matches, it is shown first and the live store
//      search waits until the shopper taps "Check every store" (saves paid searches).
//   2. Claude Haiku (search-ai.js) turns a sentence ("boat earbuds under 1500") into a store search and
//      a price cap. Plain product names go through as typed.
//   3. The same store search as "Find in stores" on /products.html (Google Shopping India through
//      SerpApi with Bright Data as the backup, plus Admitad product feeds; quick commerce only if the
//      owner allows it). If that finds fewer than 3 stores, normal Google results (store pages only)
//      are added, through SerpApi or Bright Data.
//   4. Claude picks one listing per store that is really the product, and writes a line on the
//      cheapest option (prices only from the listings).
// Guards so strangers can't use up the paid plans:
//   - Answers are saved for CACHE_HOURS. The same product asked again in that time costs nothing.
//   - At most `dailyLimit` live searches a day (owner setting, default 20). After that, saved answers
//     are still shown (even older ones) and shoppers are offered recent searches instead.
//   - At most PER_IP searches per IP in 10 minutes.
// Buy links point to /api/go/price/:key/:id, which turns the store link into a commission link only
// when someone actually clicks (and counts the click like any "Get deal").
const crypto = require('node:crypto');
const { words, score } = require('./store-search');
const { onePerStore, BROAD_PER_STORE } = require('./search-ai');
const { parseQuery } = require('./variant');

const CACHE_HOURS = 6;
const KEEP = 300;               // saved answers kept (oldest dropped)
const SHOW = 12;                // listings shown to shoppers
const PER_IP = 8, IP_WINDOW = 10 * 60_000;
const DEFAULT_LIMIT = 20;
const SEED_MAX = 30;             // products per seeding list
const MIN_STORES = 3;            // a /price/ page needs this many different stores
const RESULT_VERSION = 4;       // bump when the search rules change, so saved answers are redone
const WEB_BELOW = 3;             // fewer stores than this from Google Shopping: add normal Google results
const DEAL_SHOW = 4, DEAL_STRONG = 0.75;   // own deals shown; a deal this close holds back the live search
const indiaDay = t => new Date(t + 5.5 * 3_600_000).toISOString().slice(0, 10);

// The same product however it is typed: "Pixel 11 128 GB" and "pixel 11 128gb" share one saved answer.
const keyOf = q => { const w = words(q); return w.length ? crypto.createHash('sha1').update(w.join(' ')).digest('hex').slice(0, 16) : null; };

function createPriceSearch(db, { search, web = null, ai = null, ownDeals = null, clock = () => Date.now(), onChange = null } = {}) {
  const get = k => { const r = db.prepare('SELECT value FROM price_search_settings WHERE key = ?').get(k); return r ? JSON.parse(r.value) : null; };
  const put = (k, v) => db.prepare('INSERT INTO price_search_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, JSON.stringify(v));
  const dailyLimit = () => { const v = get('dailyLimit'); return Number.isInteger(v) && v >= 0 ? v : DEFAULT_LIMIT; };
  const today = () => db.prepare('SELECT fresh, cached, limited, owner, ai, web FROM price_search_usage WHERE day = ?').get(indiaDay(clock())) || { fresh: 0, cached: 0, limited: 0, owner: 0, ai: 0, web: 0 };
  const count = col => db.prepare(`INSERT INTO price_search_usage (day, ${col}) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET ${col} = ${col} + 1`).run(indiaDay(clock()));
  const saved = key => { const r = db.prepare('SELECT q, result, at FROM price_searches WHERE key = ?').get(key); return r ? { q: r.q, result: JSON.parse(r.result), at: r.at } : null; };

  // Searches per IP in the last 10 minutes (memory only; resets on restart, which is fine).
  const ips = new Map();
  function tooMany(ip) {
    const now = clock(), list = (ips.get(ip) || []).filter(t => now - t < IP_WINDOW);
    if (list.length >= PER_IP) { ips.set(ip, list); return true; }
    list.push(now); ips.set(ip, list);
    if (ips.size > 5000) ips.clear();
    return false;
  }

  // What a shopper sees: one listing per store, exact matches first, then close ones, then store pages
  // from Google web results (price may be unknown), cheapest first; no internal fields.
  const RANK = { exact: 0, close: 1, web: 2 };
  function shape(rows, extra = {}) {
    rows = rows.slice().sort((a, b) => (RANK[a.match] - RANK[b.match]) || ((a.price || Infinity) - (b.price || Infinity))).slice(0, SHOW)
      .map(x => ({ id: x.id, store: x.store, title: x.title, price: x.price || null, mrp: x.mrp || null,
        image: x.image || null, match: x.match, ...(x.why ? { why: x.why } : {}) }));
    const priced = rows.filter(x => x.price);
    const exact = priced.filter(x => x.match === 'exact');
    const best = (exact.length ? exact : priced).reduce((b, x) => (!b || x.price < b.price ? x : b), null);
    return { results: rows, best: best ? best.id : null, stores: new Set(rows.map(x => x.store.toLowerCase())).size, ...extra };
  }

  // Super Saver Deals that match the search (title, store, description), best match first.
  async function matchingDeals(q) {
    if (!ownDeals) return [];
    let list = [];
    try { list = await ownDeals(); } catch (e) { console.error('Price search: deals not read:', e.message); return []; }
    return list.map(d => ({ d, s: Math.max(score(q, d.title), score(q, `${d.title} ${d.store} ${d.description || ''}`) * 0.9) }))
      .filter(x => x.s >= 0.5).sort((a, b) => b.s - a.s).slice(0, DEAL_SHOW)
      .map(({ d, s }) => ({ id: String(d.id), title: d.title, store: d.store, image: d.image || null, code: d.code || null, url: d.url, strong: s >= DEAL_STRONG }));
  }

  async function find(query, { ip = '', owner = false, live = false } = {}) {
    const q = String(query || '').replace(/\s+/g, ' ').trim().slice(0, 100);
    const key = keyOf(q);
    if (!key || words(q).length < 2 && !/\d/.test(q)) return { status: 400, error: 'Type a product name, for example "Google Pixel 11 128GB".' };
    if (!owner && tooMany(ip)) return { status: 429, error: 'That\'s a lot of searches. Please wait a few minutes.' };
    // 1. Comparezo's own deals first. A clear match is shown on its own until the shopper asks for every store.
    const deals = await matchingDeals(q);
    const old = saved(key);
    // Answers saved before RESULT_VERSION (older search rules) are searched again, unless the daily limit is reached.
    const age = old && old.result.v === RESULT_VERSION ? clock() - Date.parse(old.at) : Infinity;
    // An empty answer is kept for only an hour: it may have been a bad moment for the store search.
    if (old && age < (old.result.results && old.result.results.length ? CACHE_HOURS : 1) * 3_600_000) {
      count('cached');
      db.prepare('UPDATE price_searches SET hits = hits + 1 WHERE key = ?').run(key);
      return { q: old.q, key, cached: true, checkedAt: old.at, ...old.result, deals };
    }
    if (!live && deals.some(d => d.strong)) return { q, key, dealsOnly: true, deals, results: [] };
    if (!owner && today().fresh >= dailyLimit()) {
      count('limited');
      if (old) return { q: old.q, key, cached: true, stale: true, checkedAt: old.at, ...old.result, deals };
      return { q, limited: true, popular: popular(8), deals };
    }
    count(owner ? 'owner' : 'fresh');   // the owner's searches don't use up the shoppers' daily allowance
    // 2. A sentence becomes a store search and a price cap (Claude), a product name goes as typed.
    const plan = ai ? await ai.plan(q) : { search: q, maxPrice: null, by: 'as typed' };
    if (plan.by === 'claude') count('ai');
    if (!plan.search) return { q, key, results: [], deals, notProduct: true };
    // 3. Google Shopping (+ feeds), then normal Google results when few stores turned up.
    // A kind of product ("redmi 5g phone", no model number) shows several models per store, not one.
    const broad = !parseQuery(plan.search).applies;
    const r = await search(plan.search);
    let rows = (r.results || []).map(x => ({ ...x }));
    let capped = 0;
    if (plan.maxPrice) { const before = rows.length; rows = rows.filter(x => x.price <= plan.maxPrice); capped = before - rows.length; }
    if (web && new Set(rows.map(x => x.store.toLowerCase())).size < WEB_BELOW) {
      try {
        count('web');
        const have = new Set(rows.map(x => x.store.toLowerCase())), urls = new Set(rows.map(x => x.url));
        let next = rows.reduce((m, x) => Math.max(m, x.id), 0);
        for (const w of await web(plan.search)) {
          if (have.has(w.store.toLowerCase()) || urls.has(w.url) || score(plan.search, w.title) < 0.5) continue;
          if (plan.maxPrice && w.price && w.price > plan.maxPrice) continue;
          have.add(w.store.toLowerCase()); urls.add(w.url);
          rows.push({ id: ++next, store: w.store, title: w.title, price: w.price, mrp: null, url: w.url, image: null, match: 'web' });
        }
      } catch (e) { console.error('Price search: Google web results failed:', e.message); }
    }
    // 4. One listing per store that is really the product, and a line on the cheapest (Claude).
    let summary = null;
    if (ai && rows.length) {
      const p = await ai.pick(plan.search, rows, { broad });
      if (p.by === 'claude') count('ai');
      const keep = new Set(p.ids);
      rows = rows.filter(x => keep.has(x.id));
      summary = p.summary;
    } else rows = onePerStore(rows, broad ? BROAD_PER_STORE : 1);
    console.log(`Price search "${q}" -> "${plan.search}"${plan.maxPrice ? ` under ${plan.maxPrice}` : ''}${broad ? ' (kind of product)' : ''}: ${(r.results || []).length} listings from the stores, ${capped} over the cap, ${rows.length} shown. Sources: ${(r.sources || []).map(s => `${s.name} ${s.ok ? s.count : 'failed: ' + s.error}${s.note ? ` (${s.note})` : ''}`).join('; ').slice(0, 800)}`);
    // Nothing found because the store search itself failed (searches used up, provider down): say so and
    // don't save it, so the next try searches again instead of repeating "no prices" for 6 hours.
    if (!rows.length && (r.sources || []).some(s => !s.ok)) return { q, key, results: [], deals, unavailable: true };
    const suggest = (r.sources || []).map(s => s.suggest).find(Boolean) || null;
    const result = shape(rows, { v: RESULT_VERSION, ...(suggest ? { suggest } : {}), ...(summary ? { summary } : {}),
      ...(plan.search.toLowerCase() !== q.toLowerCase() ? { searched: plan.search } : {}),
      ...(plan.maxPrice ? { maxPrice: plan.maxPrice, overCap: capped } : {}) });
    // Keep the store links on the server only; shoppers get /api/go/price/... links.
    const links = Object.fromEntries(rows.map(x => [x.id, { url: x.url, store: x.store, title: x.title }]));
    const at = new Date(clock()).toISOString();
    db.prepare(`INSERT INTO price_searches (key, q, result, links, at, hits) VALUES (?, ?, ?, ?, ?, 1)
      ON CONFLICT(key) DO UPDATE SET q = excluded.q, result = excluded.result, links = excluded.links, at = excluded.at, hits = hits + 1`)
      .run(key, q, JSON.stringify(result), JSON.stringify(links), at);
    const n = db.prepare('SELECT COUNT(*) AS n FROM price_searches').get().n;
    if (n > KEEP) db.prepare('DELETE FROM price_searches WHERE key IN (SELECT key FROM price_searches ORDER BY at ASC LIMIT ?)').run(n - KEEP);
    if (onChange) onChange();
    return { q, key, cached: false, checkedAt: at, ...result, deals };
  }

  // The store link behind a result, for /api/go/price/:key/:id.
  function link(key, id) {
    const r = db.prepare('SELECT links FROM price_searches WHERE key = ?').get(String(key));
    if (!r) return null;
    return JSON.parse(r.links || '{}')[String(id)] || null;
  }

  // Products shoppers searched lately that found something, most asked first.
  function popular(n = 8) {
    return db.prepare(`SELECT q, result FROM price_searches WHERE at >= ? ORDER BY hits DESC, at DESC LIMIT ?`)
      .all(new Date(clock() - 7 * 86_400_000).toISOString(), n * 2)
      .filter(r => (JSON.parse(r.result).results || []).length).slice(0, n).map(r => r.q);
  }

  // Saved searches worth their own page (/price/<slug>/, built daily by scripts/seo-pages.js): at least
  // MIN_STORES different stores, checked in the last 30 days. One per product name, the most asked kept.
  function pages(n = 300) {
    const since = new Date(clock() - 30 * 86_400_000).toISOString();
    const seen = new Set(), out = [];
    for (const r of db.prepare('SELECT key, q, result, at, hits FROM price_searches WHERE at >= ? ORDER BY hits DESC, at DESC').all(since)) {
      const res = JSON.parse(r.result);
      const stores = new Set((res.results || []).map(x => String(x.store || '').toLowerCase())).size;
      const name = words(r.q).join(' ');
      if (stores < MIN_STORES || seen.has(name)) continue;
      seen.add(name);
      out.push({ key: r.key, q: r.q, checkedAt: r.at, hits: r.hits, results: res.results, best: res.best, stores });
      if (out.length >= n) break;
    }
    return out;
  }

  // Seeding the /price/ pages: the owner pastes product names and they are searched one after another in
  // the background (a search can take 20 s, so a long list would time out as one request). Owner searches
  // skip the shoppers' daily limit; each one that isn't already saved spends one Google Shopping search.
  let seedJob = null;
  function seed(list) {
    if (seedJob && seedJob.running) return { error: 'A list is already being searched. Wait for it to finish.' };
    const seen = new Set(), queries = [];
    for (const raw of Array.isArray(list) ? list : String(list || '').split(/\r?\n|,/)) {
      const q = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 100), k = keyOf(q);
      if (q && k && !seen.has(k)) { seen.add(k); queries.push(q); }
    }
    if (!queries.length) return { error: 'Type at least one product name, one per line.' };
    if (queries.length > SEED_MAX) return { error: `At most ${SEED_MAX} products at a time (you sent ${queries.length}).` };
    seedJob = { running: true, startedAt: new Date(clock()).toISOString(), total: queries.length, done: [] };
    const job = seedJob;
    (async () => {
      for (const q of queries) {
        try {
          const r = await find(q, { owner: true });
          const stores = r.error ? 0 : r.stores || 0;
          job.done.push({ q, stores, results: (r.results || []).length, cached: !!r.cached, page: stores >= MIN_STORES, ...(r.error ? { error: r.error } : {}) });
        } catch (e) { job.done.push({ q, stores: 0, results: 0, page: false, error: e.message }); }
      }
      job.running = false;
    })();
    return seedState();
  }
  const seedState = () => seedJob ? { running: seedJob.running, total: seedJob.total, startedAt: seedJob.startedAt, done: seedJob.done } : null;

  function adminState() {
    return { dailyLimit: dailyLimit(), today: today(), cacheHours: CACHE_HOURS, ai: ai ? { connected: ai.connected, model: ai.model } : null, web: !!web, seed: seedState(), seedMax: SEED_MAX, pages: pages().length,
      recent: db.prepare('SELECT q, at, hits FROM price_searches ORDER BY at DESC LIMIT 15').all() };
  }
  function setLimit(n) {
    const v = Number(n);
    if (!Number.isInteger(v) || v < 0 || v > 500) return { error: 'Daily limit must be a whole number from 0 to 500.' };
    put('dailyLimit', v); if (onChange) onChange();
    return adminState();
  }

  return { find, link, popular, pages, adminState, setLimit, seed, saved: key => saved(key) };
}

module.exports = { createPriceSearch, keyOf, CACHE_HOURS, DEFAULT_LIMIT };
