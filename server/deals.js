// Deals and coupons from the Cuelinks Publisher API (https://developers.cuelinks.com/docs).
// Turns on when CUELINKS_API_KEY is set. The key is sent as "Authorization: Token <key>" and never
// leaves the server. Offers are cached for an hour so the free server doesn't call Cuelinks on every visit.
// Cuelinks doesn't publish its offer fields in detail, so the mapping below accepts the common names.
const BASE = 'https://developers.cuelinks.com/pub_api/v3';
const TTL_MS = 60 * 60 * 1000;

const pick = (o, ...keys) => { for (const k of keys) { const v = k.split('.').reduce((a, p) => (a == null ? a : a[p]), o); if (v != null && v !== '') return v; } return null; };
const https = u => (typeof u === 'string' && /^https:\/\//.test(u) ? u : null);

function listOf(body) {
  if (Array.isArray(body)) return body;
  for (const k of ['offers', 'data', 'results', 'items']) {
    if (Array.isArray(body && body[k])) return body[k];
    if (body && body[k] && Array.isArray(body[k].offers)) return body[k].offers;
  }
  return [];
}

// Cuelinks offer links are linksredirect.com/?cid=…&url=<store page>. Those redirects showed
// "this link is broken" for shoppers, so we link to the store page itself. The Cuelinks script on
// the page (CUELINKS_CID) turns it into a commission link when it is clicked, like the Buy buttons.
function storeUrl(u) {
  try {
    const x = new URL(u);
    if (/(^|\.)linksredirect\.com$/.test(x.hostname)) {
      // The store link may come encoded, or raw with its own & parameters (then it runs to the end).
      const m = x.search.match(/[?&]url=(https?:\/\/.*)$/);
      return https(m ? m[1] : x.searchParams.get('url')) || u;
    }
  } catch { /* not a URL */ }
  return u;
}

function toDeal(o) {
  const tracked = https(pick(o, 'affiliate_url', 'tracking_url', 'tracking_link', 'url', 'link', 'offer_url', 'landing_url'));
  const url = tracked && https(storeUrl(tracked));
  const title = pick(o, 'title', 'name', 'offer_title', 'description');
  if (!url || !title) return null;
  const ends = pick(o, 'end_date', 'ends_at', 'expiry_date', 'expires_at', 'valid_till', 'end_at');
  return {
    id: String(pick(o, 'id', 'offer_id') ?? url),
    title: String(title).slice(0, 160),
    description: String(pick(o, 'description', 'details', 'terms') || '').slice(0, 300),
    store: String(pick(o, 'campaign.name', 'campaign_name', 'store', 'store_name', 'merchant', 'merchant_name', 'advertiser') || '').slice(0, 60),
    code: pick(o, 'coupon_code', 'code', 'promo_code') ? String(pick(o, 'coupon_code', 'code', 'promo_code')).slice(0, 40) : null,
    image: https(pick(o, 'image_url', 'image', 'banner_url', 'campaign.image_url', 'campaign.logo_url', 'logo_url')),
    url,
    endsAt: ends ? String(ends) : null,
    // Cuelinks' own category for the offer (mapped to a Comparezo category, see deal-categories.js).
    sourceCategory: categoryName(pick(o, 'categories', 'category', 'category_name', 'campaign.categories', 'campaign.category')),
    // Countries the offer is for, when Cuelinks says (deal-freshness.js keeps only India).
    regions: (v => Array.isArray(v) ? v.map(x => typeof x === 'string' ? x : x && (x.code || x.iso || x.name)).filter(Boolean) : typeof v === 'string' && v.trim() ? v.split(/[,|]/).map(x => x.trim()) : null)(pick(o, 'countries', 'country', 'campaign.countries', 'geo')),
  };
}
// The first name in a list like [{ id, name }] or ['Fashion'], or a plain string.
function categoryName(v) {
  const x = Array.isArray(v) ? v[0] : v;
  const n = x && typeof x === 'object' ? x.name || x.title : x;
  return typeof n === 'string' && n.trim() ? n.trim().slice(0, 120) : null;
}

function createDeals({ apiKey = '', fetch = globalThis.fetch, now = () => Date.now(), perPage = 50, maxPages = 60 } = {}) {
  let cache = null;   // { at, deals, error }
  const headers = { Authorization: `Token ${apiKey}`, Accept: 'application/json' };

  async function get(path) {
    const r = await fetch(BASE + path, { headers });
    const body = await r.json().catch(() => null);
    if (!r.ok) throw new Error(`Cuelinks ${r.status}: ${(body && body.error) || 'request failed'}`);
    return body;
  }

  async function list({ refresh = false } = {}) {
    if (!apiKey) return { connected: false, deals: [] };
    if (!refresh && cache && now() - cache.at < TTL_MS) return { connected: true, deals: cache.deals, error: cache.error, checkedAt: cache.okAt ? new Date(cache.okAt).toISOString() : null };
    try {
      // Read every page Cuelinks has. Stop on an empty page, a page with nothing new (some APIs
      // repeat the last page), the last page named in meta, or maxPages as a safety limit.
      const today = new Date(now()).toISOString().slice(0, 10);
      const seen = new Set(), deals = [];
      for (let page = 1; page <= maxPages; page++) {
        const body = await get(`/offers?per_page=${perPage}&page=${page}`);
        const raw = listOf(body);
        let fresh = 0;
        for (const d of raw.map(toDeal)) {
          if (!d || seen.has(d.id)) continue;
          seen.add(d.id); fresh++;
          if (!(d.endsAt && d.endsAt.slice(0, 10) < today)) deals.push(d);
        }
        const meta = (body && (body.meta || body.pagination)) || {};
        const last = Number(meta.total_pages || meta.last_page || meta.pages);
        if (!raw.length || !fresh || (last && page >= last) || meta.next_page === null) break;
      }
      cache = { at: now(), okAt: now(), deals };
    } catch (e) {
      // Keep showing the last good list if Cuelinks is down; try again in 5 minutes.
      cache = { at: now() - TTL_MS + 5 * 60 * 1000, deals: cache ? cache.deals : [], okAt: cache ? cache.okAt : null, error: e.message };
    }
    return { connected: true, deals: cache.deals, error: cache.error, checkedAt: cache.okAt ? new Date(cache.okAt).toISOString() : null };
  }

  // For the admin: checks the key and shows what Cuelinks sends back, so the field mapping can be checked.
  async function check() {
    if (!apiKey) return { connected: false, error: 'CUELINKS_API_KEY is not set on the server.' };
    try {
      const ping = await get('/ping');
      const body = await get('/offers?per_page=3');
      const raw = listOf(body);
      return { connected: true, ping, offerFields: raw[0] ? Object.keys(raw[0]) : [], sample: raw.slice(0, 2), mapped: raw.slice(0, 2).map(toDeal) };
    } catch (e) { return { connected: true, error: e.message }; }
  }

  // Money earned, for the Earnings page, from GET /reports/earnings (documented at
  // developers.cuelinks.com/docs/reference/reports/earnings). One row per month with pending,
  // validated, payable, claimed and rejected, plus totals; amounts come as strings.
  // We show validated + payable as "confirmed" and claimed as "paid". Needs the read:reports scope.
  let earned = null;   // { at, result }
  async function earnings({ month, refresh = false } = {}) {
    if (!apiKey) return { connected: false };
    if (!refresh && earned && now() - earned.at < TTL_MS) return earned.result;
    let result;
    try {
      const end = new Date(now());
      const start = new Date(Date.UTC(end.getUTCFullYear() - 2, end.getUTCMonth() + 1, 1));   // 24 months, the API's limit
      const body = await get(`/reports/earnings?start_date=${start.toISOString().slice(0, 10)}&end_date=${end.toISOString().slice(0, 10)}&per_page=100`);
      const n = v => Math.round((Number(v) || 0) * 100) / 100;
      const fig = r => r ? { pending: n(r.pending), confirmed: n(Number(r.validated || 0) + Number(r.payable || 0)), paid: n(r.claimed) } : { pending: 0, confirmed: 0, paid: 0 };
      const rows = Array.isArray(body && body.data) ? body.data : [];
      const want = month || end.toISOString().slice(0, 7);
      result = { connected: true, figures: { currency: String((body && body.totals && body.totals.currency) || (body && body.meta && body.meta.currency) || 'INR'),
        thisMonth: fig(rows.find(r => r.month === want)), total: fig(body && body.totals) }, note: 'Total covers the last 24 months.' };
    } catch (e) { result = { connected: true, error: e.message }; }
    earned = { at: result.error ? now() - TTL_MS + 5 * 60 * 1000 : now(), result };
    return result;
  }

  // Recent sales for the Earnings page, from Cuelinks' transactions API. Cuelinks documents that
  // the API has transactions, but its reference (an Apiary page) could not be read, so the path
  // and field names below are our best reading of their v3 API: GET /transactions with
  // start_date / end_date / page / per_page. Several likely field names are accepted, and the
  // field names Cuelinks actually sent are passed back so the mapping can be fixed in one go.
  const txCache = new Map();   // days -> { at, result }
  const pick = (o, keys) => { for (const k of keys) if (o && o[k] != null && o[k] !== '') return o[k]; return null; };
  async function transactions({ days = 30, refresh = false } = {}) {
    if (!apiKey) return { connected: false };
    days = [7, 30, 90].includes(Number(days)) ? Number(days) : 30;
    const hit = txCache.get(days);
    if (!refresh && hit && now() - hit.at < TTL_MS) return hit.result;
    let result;
    try {
      const end = new Date(now()), start = new Date(now() - (days - 1) * 86400000);
      const raw = [];
      for (let page = 1; page <= 5; page++) {
        const body = await get(`/transactions?start_date=${start.toISOString().slice(0, 10)}&end_date=${end.toISOString().slice(0, 10)}&page=${page}&per_page=100`);
        const rows = listOf(body).length ? listOf(body) : (Array.isArray(body && body.transactions) ? body.transactions : []);
        raw.push(...rows);
        if (rows.length < 100) break;
      }
      const n = v => Math.round((Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0) * 100) / 100;
      const store = t => { const s = pick(t, ['store_name', 'campaign_name', 'store', 'campaign', 'merchant', 'advertiser']); return String(s && typeof s === 'object' ? (s.name || '') : s || '').trim(); };
      const rows = raw.map(t => ({
        date: String(pick(t, ['transaction_date', 'sale_date', 'order_date', 'created_at', 'date']) || ''),
        store: store(t),
        // null when Cuelinks sends no order amount (common for international stores), so it shows as "—" not ₹0.
        amount: (v => v == null ? null : n(v))(pick(t, ['sale_amount', 'order_amount', 'amount', 'transaction_amount', 'order_value', 'sale_value', 'cart_value'])),
        commission: n(pick(t, ['user_commission', 'commission', 'earning', 'earnings', 'payout'])),
        country: (v => v ? String(v).trim() : null)(pick(t, ['country', 'country_code', 'user_country', 'geo', 'buyer_country'])),
        status: String(pick(t, ['status', 'state']) || '').toLowerCase(),
        subid: String(pick(t, ['subid', 'sub_id', 'aff_sub', 'subid1']) || ''),
      })).sort((a, b) => String(b.date).localeCompare(String(a.date)));
      const byStore = {};
      for (const r of rows) {
        const s = byStore[r.store || 'Unknown store'] || (byStore[r.store || 'Unknown store'] = { store: r.store || 'Unknown store', sales: 0, amount: 0, commission: 0 });
        s.sales++; s.amount = n(s.amount + (r.amount || 0)); s.commission = n(s.commission + r.commission);
      }
      const statusSum = re => n(rows.filter(r => re.test(r.status)).reduce((t, r) => t + r.commission, 0));
      result = { connected: true, days, rows: rows.slice(0, 100), stores: Object.values(byStore).sort((a, b) => b.commission - a.commission),
        totals: { sales: rows.length, amount: rows.some(r => r.amount != null) ? n(rows.reduce((t, r) => t + (r.amount || 0), 0)) : null, commission: n(rows.reduce((t, r) => t + r.commission, 0)),
          pending: statusSum(/pend/), confirmed: statusSum(/valid|approv|payable|confirm/), rejected: statusSum(/reject|declin|cancel/) },
        fields: raw[0] ? Object.keys(raw[0]) : [] };
    } catch (e) { result = { connected: true, days, error: e.message }; }
    txCache.set(days, { at: result.error ? now() - TTL_MS + 5 * 60 * 1000 : now(), result });
    return result;
  }

  return { list, check, earnings, transactions, connected: !!apiKey };
}

module.exports = { createDeals, toDeal, listOf };
