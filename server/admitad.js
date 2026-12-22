// Deals and coupons from Admitad (now part of Mitgo), for the stores the owner joined in Admitad.
// Turns on when ADMITAD_CLIENT_ID, ADMITAD_CLIENT_SECRET and ADMITAD_WEBSITE_ID are set. They stay on the server.
// Token:   POST https://api.admitad.com/token/  (Basic base64(id:secret), grant_type=client_credentials, scope=coupons_for_website)
// Coupons: GET  https://api.admitad.com/coupons/website/<website id>/?limit=&offset=   (Bearer token)
// Each coupon's goto_link is already an Admitad tracking link, so it earns commission as it is.
// Links:   deeplink(url) turns a store product link into an Admitad tracking link, for stores
//          (programs) the website has joined. It signs in separately with the scopes
//          advcampaigns_for_website + deeplink_generator, so coupons keep working if those are off.
//          GET /advcampaigns/website/<website id>/?connection_status=active  -> joined stores
//          GET /deeplink/<website id>/advcampaign/<campaign id>/?ulp=<link>  -> ["https://ad.admitad.com/g/…"]
// Products: findProducts(q) reads the product feeds of joined stores (feeds_info[].csv_link, or
//          products_csv_link, in the same joined-stores list) and keeps the rows whose name matches.
//          Each feed is read as a stream and stopped early, so a big feed doesn't fill the free
//          server's memory. Admitad documents those link fields; the CSV columns (name, price,
//          oldprice, picture, url, currencyId) follow the usual Admitad/YML feed layout and are
//          not yet checked against a real feed.
// Earnings: GET /statistics/campaigns/?website=<id>&date_start=dd.mm.yyyy&date_end=dd.mm.yyyy
//          (scope "statistics"). Each row has payment_sum_open (pending), payment_sum_approved
//          (confirmed), payment_sum_declined and currency. The field names are from Admitad's
//          "Publisher reports" docs; the scope name is not confirmed there, so check it with the real keys.
// Coupons are cached for an hour so the free server doesn't call Admitad on every visit.
const { storeFromUrl } = require('./bulk');
const API = 'https://api.admitad.com';
const TTL_MS = 60 * 60 * 1000;

const httpsUrl = u => {
  if (typeof u !== 'string' || !u) return null;
  if (u.startsWith('//')) u = 'https:' + u;
  if (u.startsWith('http://')) u = 'https://' + u.slice(7);
  return /^https:\/\/\S+$/.test(u) ? u : null;
};

// The first name in a list like [{ id, name }] or ['Fashion'], or a plain string.
function firstName(v) {
  const x = Array.isArray(v) ? v[0] : v;
  const n = x && typeof x === 'object' ? x.name || x.title : x;
  return typeof n === 'string' && n.trim() ? n.trim().slice(0, 120) : null;
}

// Admitad gives regions as ['IN', 'RU'] or [{ region: 'IN' }].
function regionList(v) {
  if (!Array.isArray(v)) return null;
  const out = v.map(x => typeof x === 'string' ? x : x && (x.region || x.code || x.name)).filter(Boolean).map(String);
  return out.length ? out : null;
}

function toDeal(c) {
  const url = httpsUrl(c && c.goto_link);
  if (!url || !c.name) return null;
  const discount = c.discount ? String(c.discount) : '';
  return {
    id: `admitad-${c.id}`,
    title: String(c.name).slice(0, 160),
    description: String(c.description || '').replace(/<[^>]*>/g, '').slice(0, 300),
    store: String((c.campaign && c.campaign.name) || '').slice(0, 60),
    code: c.promocode && !/^not\s*required$/i.test(String(c.promocode).trim()) ? String(c.promocode).slice(0, 40) : null,
    image: httpsUrl(c.image),
    // The store's own site, used to find a picture for coupons that come without one (deal-images.js).
    site: httpsUrl(c.campaign && c.campaign.site_url),
    url,
    endsAt: c.date_end ? String(c.date_end) : null,
    discount: discount.slice(0, 20) || null,
    // Admitad's own category for the coupon (mapped to a Comparezo category, see deal-categories.js).
    sourceCategory: firstName(c.categories),
    // Countries the coupon is for, e.g. ['IN'] (deal-freshness.js keeps only India).
    regions: regionList(c.regions),
  };
}

// Admitad's error text: OAuth errors use error/error_description, bad request parameters come back as
// { field: ["message"] } (or non_field_errors), which used to show only as "request failed".
function apiError(body) {
  if (!body || typeof body !== 'object') return 'request failed';
  const direct = body.error_description || body.error || body.detail;
  if (direct) return String(typeof direct === 'object' ? JSON.stringify(direct) : direct);
  const parts = Object.entries(body).filter(([k]) => k !== 'status_code')
    .map(([k, v]) => `${k === 'non_field_errors' ? '' : k + ': '}${Array.isArray(v) ? v.join(' ') : typeof v === 'object' ? JSON.stringify(v) : v}`);
  return parts.length ? parts.join('; ').slice(0, 300) : 'request failed';
}

function createAdmitad({ clientId = '', clientSecret = '', websiteId = '', fetch = globalThis.fetch, now = () => Date.now(), perPage = 500, maxPages = 10,
  feedMaxBytes = 40 * 1024 * 1024, feedTimeoutMs = 12000 } = {}) {
  const connected = !!(clientId && clientSecret && websiteId);
  const tokens = {};   // scope -> { value, until }
  let cache = null;   // { at, deals, error }

  async function getToken(scope = 'coupons_for_website') {
    const token = tokens[scope];
    if (token && now() < token.until) return token.value;
    const r = await fetch(`${API}/token/`, {
      method: 'POST',
      headers: { Authorization: 'Basic ' + Buffer.from(`${clientId}:${clientSecret}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, scope }).toString(),
    });
    const body = await r.json().catch(() => null);
    if (!r.ok || !body || !body.access_token) throw new Error(`Admitad sign-in failed (${r.status}): ${(body && (body.error_description || body.error)) || 'check the client ID and secret'}`);
    tokens[scope] = { value: body.access_token, until: now() + Math.max(60, (Number(body.expires_in) || 3600) - 60) * 1000 };
    return tokens[scope].value;
  }

  async function page(offset, limit) {
    const r = await fetch(`${API}/coupons/website/${encodeURIComponent(websiteId)}/?limit=${limit}&offset=${offset}`, { headers: { Authorization: `Bearer ${await getToken()}`, Accept: 'application/json' } });
    const body = await r.json().catch(() => null);
    if (r.status === 401) delete tokens.coupons_for_website;   // sign in again next time
    if (!r.ok) throw new Error(`Admitad ${r.status}: ${apiError(body)}`);
    return body || {};
  }

  async function list({ refresh = false } = {}) {
    if (!connected) return { connected: false, deals: [] };
    if (!refresh && cache && now() - cache.at < TTL_MS) return { connected: true, deals: cache.deals, error: cache.error, checkedAt: cache.okAt ? new Date(cache.okAt).toISOString() : null };
    try {
      const today = new Date(now()).toISOString().slice(0, 10);
      const seen = new Set(), deals = [];
      for (let p = 0; p < maxPages; p++) {
        const body = await page(p * perPage, perPage);
        const raw = Array.isArray(body.results) ? body.results : [];
        for (const d of raw.filter(c => !c.status || c.status === 'active').map(toDeal)) {
          if (!d || seen.has(d.id)) continue;
          seen.add(d.id);
          if (!(d.endsAt && d.endsAt.slice(0, 10) < today)) deals.push(d);
        }
        const count = Number(body._meta && body._meta.count);
        if (raw.length < perPage || (count && (p + 1) * perPage >= count)) break;
      }
      cache = { at: now(), okAt: now(), deals };
    } catch (e) {
      // Keep showing the last good list if Admitad is down; try again in 5 minutes.
      cache = { at: now() - TTL_MS + 5 * 60 * 1000, deals: cache ? cache.deals : [], okAt: cache ? cache.okAt : null, error: e.message };
    }
    return { connected: true, deals: cache.deals, error: cache.error, checkedAt: cache.okAt ? new Date(cache.okAt).toISOString() : null };
  }

  // For the admin: checks the keys and shows what Admitad sends back.
  async function check() {
    if (!connected) return { connected: false, error: 'Set ADMITAD_CLIENT_ID, ADMITAD_CLIENT_SECRET and ADMITAD_WEBSITE_ID on the server.' };
    try {
      const body = await page(0, 3);
      const raw = Array.isArray(body.results) ? body.results : [];
      return { connected: true, total: body._meta ? body._meta.count : null, sample: raw.slice(0, 2), mapped: raw.slice(0, 2).map(toDeal) };
    } catch (e) { return { connected: true, error: e.message }; }
  }

  // Product links through Admitad, for stores the website has joined.
  const LINK_SCOPE = 'advcampaigns_for_website deeplink_generator';
  let joined = null;   // { at, list: [{ id, name, host }], error }
  const hostOf = u => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
  async function get(path) {
    const r = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${await getToken(LINK_SCOPE)}`, Accept: 'application/json' } });
    const body = await r.json().catch(() => null);
    if (r.status === 401) delete tokens[LINK_SCOPE];
    if (!r.ok) throw new Error(`Admitad ${r.status}: ${apiError(body)}`);
    return body;
  }
  async function joinedStores() {
    if (joined && now() - joined.at < TTL_MS) return joined;
    try {
      const body = await get(`/advcampaigns/website/${encodeURIComponent(websiteId)}/?connection_status=active&limit=500`);
      const list = (Array.isArray(body && body.results) ? body.results : [])
        .map(c => {
          const site = httpsUrl(c.site_url) || '';
          const feeds = [...(Array.isArray(c.feeds_info) ? c.feeds_info.map(f => f && f.csv_link) : []), c.products_csv_link]
            .map(httpsUrl).filter(Boolean);
          return { id: c.id, name: String(c.name || ''), host: hostOf(site), store: storeFromUrl(site) || String(c.name || ''), feeds: [...new Set(feeds)] };
        }).filter(c => c.id && c.host);
      joined = { at: now(), list };
    } catch (e) { joined = { at: now() - TTL_MS + 5 * 60 * 1000, list: joined ? joined.list : [], error: e.message }; }
    return joined;
  }
  // Returns { link, store } or { error }.
  async function deeplink(url) {
    if (!connected) return { error: 'Admitad is not set up.' };
    const host = hostOf(url);
    const { list, error } = await joinedStores();
    const c = list.find(x => host === x.host || host.endsWith('.' + x.host) || x.host.endsWith('.' + host));
    if (!c) return { error: error || 'Your Admitad website has not joined this store.' };
    try {
      const body = await get(`/deeplink/${encodeURIComponent(websiteId)}/advcampaign/${c.id}/?ulp=${encodeURIComponent(url)}`);
      const link = (JSON.stringify(body || '').replace(/\\\//g, '/').match(/https:\/\/[^\s"'<>\\]+/g) || []).find(l => l !== url);
      return link ? { link, store: c.name } : { error: 'Admitad sent no link back.' };
    } catch (e) { return { error: e.message }; }
  }

  // Product search over the joined stores' product feeds. Returns listings for store-search.js.
  async function findProducts(q, { limit = 20, matches = () => true, maxStores = 10, maxFeedsPerStore = 2 } = {}) {
    if (!connected) return [];
    const { list, error } = await joinedStores();
    const withFeeds = list.filter(c => c.feeds.length).slice(0, maxStores);
    if (!withFeeds.length) {
      // Admitad answers 404 for a website that has no approved ad space or no joined stores yet.
      if (error && !/\b404\b/.test(error)) throw new Error(error);
      return { results: [], note: list.length
        ? `None of your ${list.length} joined Admitad store${list.length === 1 ? '' : 's'} share a product feed, so there is nothing to search yet.`
        : 'No joined stores yet. Admitad shows products once your ad space is approved and you join stores (programs) that share product feeds.' };
    }
    const found = [];
    await Promise.all(withFeeds.map(async c => {
      let mine = 0;
      for (const feed of c.feeds.slice(0, maxFeedsPerStore)) {
        if (mine >= limit) break;
        try {
          for (const row of await readFeed(feed, { matches, limit: limit - mine })) { found.push({ ...row, store: c.store }); mine++; }
        } catch { /* one broken feed shouldn't stop the others */ }
      }
    }));
    return found;
  }

  async function readFeed(url, { matches, limit, maxBytes = feedMaxBytes, timeoutMs = feedTimeoutMs }) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    const out = [];
    try {
      const r = await fetch(url, { signal: ctl.signal });
      if (!r.ok || !r.body) throw new Error(`feed ${r.status}`);
      const parser = feedParser();
      const decoder = new TextDecoder();
      let bytes = 0;
      for await (const chunk of r.body) {
        bytes += chunk.length;
        for (const row of parser.push(decoder.decode(chunk, { stream: true }))) {
          const item = feedItem(row);
          if (item && matches(item.title)) { out.push(item); if (out.length >= limit) break; }
        }
        if (out.length >= limit || bytes >= maxBytes) break;
      }
    } catch (e) { if (!out.length && e.name !== 'AbortError') throw e; }
    finally { clearTimeout(t); ctl.abort(); }
    return out;
  }

  // Money earned, for the Earnings page: this month and since 2020, summed over every store.
  const STATS_SCOPE = 'statistics';
  let stats = null;   // { at, result }
  const ddmmyyyy = d => `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${d.getUTCFullYear()}`;
  async function sums(from, to) {
    const token = await getToken(STATS_SCOPE);
    const q = new URLSearchParams({ website: websiteId, date_start: ddmmyyyy(from), date_end: ddmmyyyy(to), limit: '500' });
    const r = await fetch(`${API}/statistics/campaigns/?${q}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
    const body = await r.json().catch(() => null);
    if (r.status === 401) delete tokens[STATS_SCOPE];
    if (!r.ok) throw new Error(`Admitad statistics ${r.status}: ${apiError(body)}`);
    const byCurrency = {};
    for (const row of Array.isArray(body && body.results) ? body.results : []) {
      const c = String(row.currency || 'INR').toUpperCase();
      const s = byCurrency[c] || (byCurrency[c] = { pending: 0, confirmed: 0, paid: null });
      s.pending += Number(row.payment_sum_open) || 0;
      s.confirmed += Number(row.payment_sum_approved) || 0;
    }
    return byCurrency;
  }
  async function earnings({ month, refresh = false } = {}) {
    if (!connected) return { connected: false };
    if (!refresh && stats && now() - stats.at < TTL_MS) return stats.result;
    let result;
    try {
      const today = new Date(now());
      const [y, m] = (month || today.toISOString().slice(0, 7)).split('-').map(Number);
      const [mon, all] = await Promise.all([sums(new Date(Date.UTC(y, m - 1, 1)), today), sums(new Date(Date.UTC(2020, 0, 1)), today)]);
      const currencies = [...new Set([...Object.keys(all), ...Object.keys(mon)])];
      const currency = currencies.includes('INR') || !currencies.length ? 'INR' : currencies[0];
      const empty = { pending: 0, confirmed: 0, paid: null };
      const round = s => ({ pending: Math.round(s.pending * 100) / 100, confirmed: Math.round(s.confirmed * 100) / 100, paid: null });
      result = { connected: true, figures: { currency, thisMonth: round(mon[currency] || empty), total: round(all[currency] || empty) },
        note: 'Paid-out amounts are not in this report; see your Admitad balance.' + (currencies.length > 1 ? ` Also earned in ${currencies.filter(c => c !== currency).join(', ')}, not shown.` : '') };
    } catch (e) { result = { connected: true, error: e.message }; }
    stats = { at: result.error ? now() - TTL_MS + 5 * 60 * 1000 : now(), result };
    return result;
  }

  // Earnings split by sub ID, so the Earnings page can show what each Super Saver Deal earned.
  // Deal links carry subid=deals-<deal id> (see deal-clicks.js). GET /statistics/sub_ids/ with the
  // same "statistics" scope; each row has subid, payment_sum_open, payment_sum_approved and currency.
  // Field names follow Admitad's "Statistics by sub-IDs" docs; not yet checked with the real keys.
  let bySub = null;   // { at, result }
  async function subidEarnings({ refresh = false } = {}) {
    if (!connected) return { connected: false, bySubid: {} };
    if (!refresh && bySub && now() - bySub.at < TTL_MS) return bySub.result;
    let result;
    try {
      const token = await getToken(STATS_SCOPE);
      const out = {};
      for (let p = 0; p < 10; p++) {
        const q = new URLSearchParams({ website: websiteId, date_start: ddmmyyyy(new Date(Date.UTC(2020, 0, 1))), date_end: ddmmyyyy(new Date(now())), limit: '500', offset: String(p * 500) });
        const r = await fetch(`${API}/statistics/sub_ids/?${q}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
        const body = await r.json().catch(() => null);
        if (r.status === 401) delete tokens[STATS_SCOPE];
        if (!r.ok) throw new Error(`Admitad sub-ID report ${r.status}: ${apiError(body)}`);
        const rows = Array.isArray(body && body.results) ? body.results : [];
        for (const row of rows) {
          const id = String(row.subid || row.sub_id || '');
          if (!id) continue;
          const e = out[id] || (out[id] = { pending: 0, confirmed: 0, currency: String(row.currency || 'INR').toUpperCase(), network: 'Admitad' });
          e.pending = Math.round((e.pending + (Number(row.payment_sum_open) || 0)) * 100) / 100;
          e.confirmed = Math.round((e.confirmed + (Number(row.payment_sum_approved) || 0)) * 100) / 100;
        }
        if (rows.length < 500) break;
      }
      result = { connected: true, bySubid: out };
    } catch (e) { result = { connected: true, bySubid: bySub ? bySub.result.bySubid : {}, error: e.message }; }
    bySub = { at: result.error ? now() - TTL_MS + 5 * 60 * 1000 : now(), result };
    return result;
  }

  // Store-by-store report for the Earnings page, like the network's own dashboard: clicks, sales,
  // conversion and money per store (GET /statistics/campaigns/), plus the latest orders
  // (GET /statistics/actions/). Field names follow Admitad's "Publisher reports" docs
  // (advcampaign_name, clicks, leads_sum, sales_sum, cr, payment_sum_open/approved/declined;
  // action_date, status, cart, payment, subid); not yet checked with real keys showing money.
  const reports = new Map();   // days -> { at, result }
  async function statsGet(path, params) {
    const token = await getToken(STATS_SCOPE);
    const r = await fetch(`${API}${path}?${new URLSearchParams(params)}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
    const body = await r.json().catch(() => null);
    if (r.status === 401) delete tokens[STATS_SCOPE];
    if (!r.ok) throw new Error(`Admitad report ${r.status}: ${apiError(body)}`);
    return Array.isArray(body && body.results) ? body.results : [];
  }
  async function report({ days = 30, refresh = false } = {}) {
    if (!connected) return { connected: false };
    days = [7, 30, 90].includes(Number(days)) ? Number(days) : 30;
    const hit = reports.get(days);
    if (!refresh && hit && now() - hit.at < TTL_MS) return hit.result;
    let result;
    try {
      const to = new Date(now()), from = new Date(now() - (days - 1) * 86400000);
      const range = { website: websiteId, date_start: ddmmyyyy(from), date_end: ddmmyyyy(to) };
      // No order_by: Admitad answers 400 to some sort values, and both lists are sorted here anyway.
      // The latest-orders list is optional, so its failure is shown without hiding the store table.
      const [camp, actsOrErr] = await Promise.all([
        statsGet('/statistics/campaigns/', { ...range, limit: '500' }),
        statsGet('/statistics/actions/', { ...range, limit: '100' }).catch(e => e),
      ]);
      const acts = actsOrErr instanceof Error ? [] : actsOrErr;
      const n = v => Math.round((Number(v) || 0) * 100) / 100;
      const stores = camp.map(r => {
        const clicks = Number(r.clicks) || 0, sales = (Number(r.leads_sum) || 0) + (Number(r.sales_sum) || 0);
        return { store: String(r.advcampaign_name || r.name || `Program ${r.advcampaign_id || ''}`).trim(), clicks, sales,
          conversion: clicks ? Math.round(sales / clicks * 10000) / 100 : 0,
          pending: n(r.payment_sum_open), approved: n(r.payment_sum_approved), declined: n(r.payment_sum_declined),
          currency: String(r.currency || 'INR').toUpperCase() };
      }).sort((a, b) => b.clicks - a.clicks || b.approved + b.pending - a.approved - a.pending);
      const orders = acts.map(a => ({ date: String(a.action_date || a.datetime || a.click_date || ''), store: String(a.advcampaign_name || '').trim(),
        status: String(a.status || '').replace(/_/g, ' '), amount: n(a.cart), commission: n(a.payment),
        currency: String(a.currency || 'INR').toUpperCase(), subid: String(a.subid || ''),
        country: String(a.country_code || a.action_country || a.country || a.geo || '').trim() || null }))
        .sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 50);
      const sum = k => n(stores.reduce((t, s) => t + (s[k] || 0), 0));
      const clicks = stores.reduce((t, s) => t + s.clicks, 0), sales = stores.reduce((t, s) => t + s.sales, 0);
      result = { connected: true, days, stores, orders, orderFields: acts[0] ? Object.keys(acts[0]) : [], ...(actsOrErr instanceof Error ? { ordersError: actsOrErr.message } : {}),
        totals: { clicks, sales, conversion: clicks ? Math.round(sales / clicks * 10000) / 100 : 0, pending: sum('pending'), approved: sum('approved'), declined: sum('declined') } };
    } catch (e) { result = { connected: true, days, error: e.message }; }
    reports.set(days, { at: result.error ? now() - TTL_MS + 5 * 60 * 1000 : now(), result });
    return result;
  }

  return { list, check, deeplink, earnings, subidEarnings, report, findProducts, connected };
}

// Reads CSV text piece by piece and gives back rows as { column: value } objects.
// Admitad feeds are usually separated by ";"; "," and tabs work too. Quoted values may hold the separator or line breaks.
function feedParser() {
  let buf = '', header = null, sep = ';';
  function split(line) {
    const cells = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) {
        if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === sep) { cells.push(cur); cur = ''; }
      else cur += ch;
    }
    cells.push(cur);
    return cells;
  }
  return {
    push(text) {
      buf += text;
      const rows = [];
      let start = 0, q = false;
      for (let i = 0; i < buf.length; i++) {
        const ch = buf[i];
        if (ch === '"') q = !q;
        else if (ch === '\n' && !q) {
          const line = buf.slice(start, i).replace(/\r$/, '');
          start = i + 1;
          if (!line.trim()) continue;
          if (!header) {
            const counts = [';', ',', '\t'].map(c => [c, line.split(c).length]);
            sep = counts.sort((a, b) => b[1] - a[1])[0][0];
            header = split(line).map(h => h.trim().toLowerCase().replace(/^\ufeff/, ''));
            continue;
          }
          const cells = split(line);
          rows.push(Object.fromEntries(header.map((h, k) => [h, cells[k] ?? ''])));
        }
      }
      buf = buf.slice(start);
      return rows;
    },
  };
}

// A feed row -> a listing, or null if it is out of stock, not in rupees, or has no name, price or link.
function feedItem(row) {
  const pick = (...keys) => { for (const k of keys) if (row[k] !== undefined && String(row[k]).trim() !== '') return String(row[k]).trim(); return ''; };
  const title = pick('name', 'title', 'model', 'product_name');
  const price = Number(pick('price', 'sale_price').replace(/[^\d.]/g, ''));
  const url = httpsUrl(pick('url', 'link', 'deeplink', 'product_url'));
  if (!title || !(price > 0) || !url) return null;
  if (/^(false|0|no|out of stock)$/i.test(pick('available', 'availability', 'in_stock'))) return null;
  const currency = pick('currencyid', 'currency').toUpperCase();
  if (currency && currency !== 'INR' && currency !== 'RS') return null;
  const image = httpsUrl(pick('picture', 'image', 'image_link', 'imageurl', 'picture_url').split(/[,|]\s*(?=https?:)/)[0]);
  const mrp = Number(pick('oldprice', 'old_price', 'mrp', 'list_price').replace(/[^\d.]/g, ''));
  return { title, price, mrp: mrp > price ? mrp : null, url, image };
}

module.exports = { createAdmitad, toDeal, feedParser, feedItem };
