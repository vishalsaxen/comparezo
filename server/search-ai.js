// Claude (Haiku) helpers for the shoppers' price search ("Compare prices for any product").
//
// 1. plan(q): turns what the shopper typed ("boat earbuds under 1500 for gym") into a store search
//    ("boAt Airdopes earbuds") and a price cap (1500). Plain product names skip the call.
// 2. pick(q, rows): from the listings the stores returned, picks the one listing per store that is
//    the product the shopper asked for, and writes one or two sentences on the cheapest option.
//
// Prices and stores always come from the listings, never from the model: pick() may only choose ids
// that exist, and a sentence that names a rupee amount not in the listings is thrown away.
// Without ANTHROPIC_API_KEY (or if Claude is slow or down) both fall back to simple rules, so the
// search keeps working. Uses the same key and model as the "Ask Comparezo" assistant.

const API = 'https://api.anthropic.com/v1/messages';

// Words that show a sentence rather than a product name, so it's worth asking Claude to rewrite it.
const CHATTY = /\b(under|below|less than|upto|up to|within|around|budget|cheap|cheapest|best|good|for (my|a|an|gym|kids|men|women|office|school|home|gaming)|suggest|need|want|which|me)\b|₹|\brs\.?\s*\d|\d\s*(rs|rupees|k)\b/i;

// "under 1500", "below ₹2,000", "under 15k" -> 1500 / 2000 / 15000
function priceCap(q) {
  const m = String(q || '').match(/\b(?:under|below|less than|upto|up to|within|max(?:imum)?|budget(?: of)?)\s*(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d+)?)\s*(k)?\b/i);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, '')) * (m[2] ? 1000 : 1);
  return Number.isFinite(n) && n >= 10 ? Math.round(n) : null;
}
// The same sentence without the price part, for when Claude isn't available.
const withoutCap = q => String(q || '').replace(/\b(?:under|below|less than|upto|up to|within|max(?:imum)?|budget(?: of)?)\s*(?:₹|rs\.?|inr)?\s*[\d,]+(?:\.\d+)?\s*k?\b/ig, ' ')
  .replace(/\b(cheapest|cheap|best|price of|price)\b/ig, ' ').replace(/\s+/g, ' ').trim();

const rupeeAmounts = s => [...String(s || '').matchAll(/₹\s*([\d,]+)/g)].map(m => Number(m[1].replace(/,/g, '')));

// One listing per store: the cheapest exact match, else the cheapest close one. Listings without a
// price (web results) come after the priced ones.
// For a kind of product ("redmi 5g phone") rather than one model, up to `perStore` listings per store.
function onePerStore(rows, perStore = 1) {
  const rank = r => (r.match === 'exact' ? 0 : r.match === 'close' ? 1 : 2);
  const sorted = [...rows].sort((a, b) => rank(a) - rank(b) || (a.price || Infinity) - (b.price || Infinity));
  const n = new Map(), out = [];
  for (const r of sorted) {
    const k = String(r.store || '').toLowerCase();
    if ((n.get(k) || 0) >= perStore) continue;
    n.set(k, (n.get(k) || 0) + 1); out.push(r);
  }
  return out;
}
const BROAD_PER_STORE = 3, BROAD_MAX = 12;

function createSearchAi({ apiKey = '', model = 'claude-haiku-5-5', fetch = globalThis.fetch, timeoutMs = 12000, onUse = null } = {}) {
  const connected = Boolean(apiKey);

  async function ask(system, user, maxTokens = 300) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await fetch(API, {
        method: 'POST',
        headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }] }),
        signal: ctl.signal,
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error((data.error && data.error.message) || `Anthropic API answered ${r.status}`);
      if (onUse) onUse(data.usage || {});
      const text = (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
      const m = text.match(/\{[\s\S]*\}/);
      return m ? JSON.parse(m[0]) : null;
    } finally { clearTimeout(t); }
  }

  async function plan(q) {
    const fallback = { search: withoutCap(q) || q, maxPrice: priceCap(q), by: 'rules' };
    if (!connected || !CHATTY.test(q)) return { search: q, maxPrice: priceCap(q), by: 'as typed' };
    try {
      const j = await ask([
        'You turn an Indian shopper\'s request into a Google Shopping India search.',
        'Reply with JSON only: {"search": string, "maxPrice": number|null}.',
        '"search": the product words a store listing would contain (brand, model, size, type), at most 8 words, no price words, no "best"/"cheap".',
        '"maxPrice": the rupee budget the shopper gave, else null. "15k" is 15000.',
        'If the request is not about buying a product, reply {"search": "", "maxPrice": null}.',
      ].join('\n'), String(q).slice(0, 200), 120);
      const search = String(j && j.search || '').replace(/\s+/g, ' ').trim().slice(0, 100);
      if (!search) return { search: '', maxPrice: null, by: 'claude' };
      const cap = Number(j.maxPrice);
      return { search, maxPrice: Number.isFinite(cap) && cap > 0 ? Math.round(cap) : priceCap(q), by: 'claude' };
    } catch (e) {
      console.error('Price search AI (plan):', e.message);
      return fallback;
    }
  }

  // rows: [{ id, store, title, price, match }]. Returns { ids, summary, by }.
  // broad: the shopper asked for a kind of product (no model number), so several models per store are fine.
  async function pick(q, rows, { broad = false } = {}) {
    const perStore = broad ? BROAD_PER_STORE : 1;
    const simple = onePerStore(rows, perStore).slice(0, broad ? BROAD_MAX : undefined);
    const fallback = { ids: simple.map(r => r.id), summary: null, by: 'rules' };
    if (!connected || rows.length < 2) return fallback;
    try {
      const list = rows.slice(0, 30).map(r => ({ id: r.id, store: r.store, title: r.title, price: r.price || null }));
      const j = await ask([
        'You help an Indian price-comparison site. You get what the shopper searched for and store listings (price in rupees, null = price not shown).',
        'Reply with JSON only: {"ids": [numbers], "summary": string}.',
        broad
          ? `"ids": the shopper asked for a kind of product, not one model. Choose up to ${BROAD_MAX} listings that fit what they asked (different models are welcome), at most ${BROAD_PER_STORE} per store, good value first. Never use accessories, cases, refurbished or listings that do not fit.`
          : '"ids": for each store, the id of the ONE listing that is the product asked for (same model, size and pack). Leave a store out if none of its listings is that product. Never use accessories, cases, refurbished or other models.',
        broad
          ? '"summary": one or two short sentences for the shopper: the cheapest good option (model, store, price) and one other worth a look. Use only the stores, models and prices in the listings, written like ₹1,299. No links.'
          : '"summary": one or two short sentences for the shopper: which store is cheapest for this product and by how much versus the next store, plus anything worth checking (e.g. seller, colour). Use only the stores and prices in the listings, written like ₹1,299. No links.',
      ].join('\n'), JSON.stringify({ searched: q, listings: list }), 400);
      const known = new Set(rows.map(r => r.id));
      const ids = [...new Set((j && Array.isArray(j.ids) ? j.ids : []).map(Number).filter(id => known.has(id)))];
      // At most perStore listings per store, even if Claude picked more.
      const perStoreN = new Map(), kept = [];
      for (const id of ids) {
        const s = String(rows.find(r => r.id === id).store).toLowerCase();
        if ((perStoreN.get(s) || 0) < perStore) { perStoreN.set(s, (perStoreN.get(s) || 0) + 1); kept.push(id); }
      }
      if (!kept.length) return fallback;
      let summary = String(j.summary || '').replace(/\s+/g, ' ').trim().slice(0, 320) || null;
      const prices = new Set(rows.map(r => r.price).filter(Boolean));
      const diffs = new Set();
      for (const a of prices) for (const b of prices) if (a > b) diffs.add(a - b);
      // A rupee amount that is neither a listed price nor a difference between two of them: don't show it.
      if (summary && rupeeAmounts(summary).some(n => !prices.has(n) && !diffs.has(n))) summary = null;
      return { ids: kept, summary, by: 'claude' };
    } catch (e) {
      console.error('Price search AI (pick):', e.message);
      return fallback;
    }
  }

  return { connected, model, plan, pick };
}

module.exports = { createSearchAi, priceCap, onePerStore, CHATTY, BROAD_PER_STORE, BROAD_MAX };
