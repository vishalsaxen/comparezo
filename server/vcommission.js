// Campaigns (offers) from vCommission, shown in Super Saver Deals.
// Turns on when VCOMMISSION_API_KEY is set; the key stays on the server.
//
// API, as given in the vCommission publisher panel (Tools → API):
//   GET https://api.vcommission.com/v2/publisher/campaigns?apiKey=<key>
// The response format isn't documented publicly and could not be fetched while building this, so
// the mapping accepts the usual field names, and /api/admin/vcommission/check shows the fields
// vCommission actually sends, so the mapping can be fixed in one go if needed.
//
// Each campaign is one store's affiliate offer. Only campaigns with a tracking link are shown
// (that's the link that earns); campaigns marked paused / pending / rejected are left out.
const BASE = 'https://api.vcommission.com/v2/publisher';
const TTL_MS = 60 * 60 * 1000;

const pick = (o, ...keys) => { for (const k of keys) { const v = k.split('.').reduce((a, p) => (a == null ? a : a[p]), o); if (v != null && v !== '') return v; } return null; };
const https = u => (typeof u === 'string' && /^https:\/\//.test(u.trim()) ? u.trim() : null);
const plain = s => String(s || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

function listOf(body) {
  if (Array.isArray(body)) return body;
  for (const k of ['campaigns', 'data', 'offers', 'results', 'items', 'records']) {
    const v = body && body[k];
    if (Array.isArray(v)) return v;
    if (v && typeof v === 'object') for (const k2 of ['campaigns', 'data', 'offers', 'items', 'records']) if (Array.isArray(v[k2])) return v[k2];
  }
  return [];
}

// "Myntra - CPS (India)" → "Myntra". Network campaign names often carry the payout model and country.
function storeName(name) {
  return plain(name)
    .replace(/\s*[\[(][^\])]*[\])]\s*/g, ' ')
    .replace(/\s*[-–|:]\s*(cps|cpa|cpl|cpi|cpr|cpo|cpv|app|web|india|in|new user|all users?)\b.*$/i, '')
    .replace(/\b(cps|cpa|cpl|cpi)\b/ig, '')
    .replace(/\s+(e-?commerce|fashion|beauty|travel|finance|food|grocery|electronics|lifestyle|health|education|gaming|app|web|india)\b.*$/i, '')
    .replace(/\.(co\.in|com|in|co|shop|store|net|org|io)$/i, '')
    .replace(/\s+/g, ' ').trim().slice(0, 60);
}

// vCommission descriptions are an internal brief ("Name: … Channel: … Description: … Conversion Flow: …").
// Shoppers only see the brand's own blurb from the "Description:" part; the rest is left out.
function shopperBlurb(text) {
  const t = plain(text);
  const m = t.match(/Description:\s*(.+?)(?=\s*(Conversion Flow|Tracking Information|Promotion Methods|Payout|Detailed KPI)\s*:|$)/i);
  if (m) return m[1].trim();
  return /\b(Channel|Conversion Type|Incentive)\s*:/i.test(t) ? '' : t;
}

// Tracking links may hold placeholders like aff_sub={aff_sub}; those are dropped so the link stays valid.
function cleanLink(u) {
  try {
    const x = new URL(u);
    for (const [k, v] of [...x.searchParams]) if (/^\{.*\}$|^\[.*\]$|^#.*#$/.test(v)) x.searchParams.delete(k);
    return x.toString();
  } catch { return null; }
}

const OFF = /pause|pend|reject|declin|inactive|disabl|expire|stop|block|not.?approved/i;
function toDeal(o) {
  const status = String(pick(o, 'approval_status', 'approvalStatus', 'my_status', 'publisher_status', 'status', 'state') || '');
  if (status && OFF.test(status)) return null;
  const link = https(pick(o, 'tracking_link', 'trackingLink', 'tracking_url', 'trackingUrl', 'click_url', 'clickUrl', 'affiliate_link', 'affiliateLink', 'tracking.link', 'links.tracking'));
  const url = link && cleanLink(link);
  const name = pick(o, 'name', 'title', 'campaign_name', 'campaignName', 'offer_name', 'offerName', 'advertiser_name', 'advertiser.name', 'brand');
  if (!url || !name) return null;
  const store = storeName(name) || plain(name).slice(0, 60);
  const desc = shopperBlurb(pick(o, 'short_description', 'shortDescription', 'description', 'offer_description', 'details'));
  const ends = pick(o, 'end_date', 'endDate', 'expiry_date', 'expiryDate', 'expires_at', 'valid_till');
  const cat = pick(o, 'category', 'categories', 'vertical', 'verticals', 'category_name', 'categoryName');
  return {
    id: `vcommission-${String(pick(o, 'id', 'campaign_id', 'campaignId', 'offer_id', 'offerId') ?? store).slice(0, 60)}`,
    title: `Latest offers on ${store}`.slice(0, 160),
    description: desc.slice(0, 300),
    store,
    code: null,
    image: https(pick(o, 'logo', 'logo_url', 'logoUrl', 'thumbnail', 'thumbnail_url', 'image', 'image_url', 'icon', 'advertiser.logo')),
    url,
    site: https(pick(o, 'preview_url', 'previewUrl', 'landing_page', 'landingPage', 'website', 'website_url', 'url')),
    endsAt: ends ? String(ends) : null,
    sourceCategory: (v => { const x = Array.isArray(v) ? v[0] : v; const n = x && typeof x === 'object' ? x.name || x.title : x; return typeof n === 'string' && n.trim() ? n.trim().slice(0, 120) : null; })(cat),
    // Countries the campaign is for, e.g. ['IN'] (deal-freshness.js keeps only India).
    regions: Array.isArray(o.countries) && o.countries.length ? o.countries.map(String) : null,
  };
}

function createVcommission({ apiKey = '', fetch = globalThis.fetch, now = () => Date.now(), maxPages = 20 } = {}) {
  let cache = null;   // { at, deals, error }

  async function get(params = {}) {
    const q = new URLSearchParams({ apiKey, ...params });
    const r = await fetch(`${BASE}/campaigns?${q}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
    const body = await r.json().catch(() => null);
    if (!r.ok) {
      const msg = body && (body.message || body.error || (body.errors && JSON.stringify(body.errors))) || 'request failed';
      throw new Error(`vCommission ${r.status}: ${String(typeof msg === 'string' ? msg : JSON.stringify(msg)).slice(0, 200)}`);
    }
    if (body && body.success === false) throw new Error(`vCommission: ${String(body.message || body.error || 'request failed').slice(0, 200)}`);
    return body;
  }

  async function list({ refresh = false } = {}) {
    if (!apiKey) return { connected: false, deals: [] };
    if (!refresh && cache && now() - cache.at < TTL_MS) return { connected: true, deals: cache.deals, error: cache.error, checkedAt: cache.okAt ? new Date(cache.okAt).toISOString() : null };
    try {
      const today = new Date(now()).toISOString().slice(0, 10);
      const seen = new Set(), deals = [];
      for (let page = 1; page <= maxPages; page++) {
        const body = await get(page > 1 ? { page: String(page) } : {});
        const raw = listOf(body);
        let fresh = 0;
        for (const d of raw.map(toDeal)) {
          if (!d || seen.has(d.id)) continue;
          seen.add(d.id); fresh++;
          if (!(d.endsAt && d.endsAt.slice(0, 10) < today)) deals.push(d);
        }
        // Next page only when the response says there is one (or a full page came back with new items).
        const meta = (body && (body.meta || body.pagination || body.pageInfo || (body.data && !Array.isArray(body.data) && body.data))) || {};
        const last = Number(meta.total_pages || meta.totalPages || meta.last_page || meta.lastPage || meta.pages);
        const hasNext = meta.next_page || meta.nextPage || meta.has_more || meta.hasMore || (last && page < last);
        if (!raw.length || !fresh || !hasNext) break;
      }
      cache = { at: now(), okAt: now(), deals };
    } catch (e) {
      cache = { at: now() - TTL_MS + 5 * 60 * 1000, deals: cache ? cache.deals : [], okAt: cache ? cache.okAt : null, error: e.message };
    }
    return { connected: true, deals: cache.deals, error: cache.error, checkedAt: cache.okAt ? new Date(cache.okAt).toISOString() : null };
  }

  // For the admin: what vCommission sends back, to check the mapping. The key is never included.
  async function check() {
    if (!apiKey) return { connected: false, error: 'VCOMMISSION_API_KEY is not set on the server.' };
    try {
      const body = await get();
      const raw = listOf(body);
      const strip = o => JSON.parse(JSON.stringify(o || {}, (k, v) => (/api.?key|token|secret/i.test(k) ? undefined : v)));
      return { connected: true, topLevel: body && typeof body === 'object' && !Array.isArray(body) ? Object.keys(body) : ['(array)'],
        count: raw.length, campaignFields: raw[0] ? Object.keys(raw[0]) : [], sample: raw.slice(0, 2).map(strip),
        mapped: raw.slice(0, 5).map(toDeal), shown: raw.map(toDeal).filter(d => d && !(d.endsAt && d.endsAt.slice(0, 10) < new Date(now()).toISOString().slice(0, 10))).length };
    } catch (e) { return { connected: true, error: e.message }; }
  }

  return { list, check, connected: !!apiKey };
}

module.exports = { createVcommission, toDeal, listOf, storeName, shopperBlurb };
