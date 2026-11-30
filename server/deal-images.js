// A picture for every Super Saver Deal.
//
// Many deals arrive without an image (for example "Chubak Black Friday" from Cuelinks). For those we
// look at the deal's own store page in the background, the way a chat app builds a link preview:
//   1. the deal's own image, if the network or the owner gave one
//   2. the store page's og:image / twitter:image (the picture the store picked for sharing that page)
//   3. the store's home page og:image, or its app icon / logo
//   4. only when the store site can't be read at all: a free-to-reuse picture from Google Images
//      through SerpApi (usage rights: Creative Commons), a few per day so the SerpApi plan lasts
//   5. the store's small icon (Google's favicon service) so the card is never empty
// Results are kept in deal_images (synced to Firestore), so each page is read once every couple of weeks.
// Nothing here slows down /api/deals: a deal we haven't looked at yet shows a store-initial tile on the
// page, and its picture appears on a later visit once the background check has run.
//
// Safety: only https pages on public host names are read (no IP addresses or local names, also after
// redirects), at most MAX_BYTES of each page, with a timeout. Affiliate tracking links are never opened,
// since that would count as a click; the store link inside them (url= / ulp=) is used instead.

const DAY = 24 * 60 * 60 * 1000;
const KEEP_FOUND_MS = 14 * DAY;
const KEEP_MISSED_MS = 3 * DAY;
const MAX_BYTES = 512 * 1024;
const UA = 'Mozilla/5.0 (compatible; ComparezoBot/1.0; +https://comparezo.giazonest.com)';
// Link hosts that count a click when opened. Their store link is read from the query, or the link is skipped.
const TRACKERS = /(^|\.)(linksredirect\.com|admitad\.com|lenkmio\.com|alitems\.com|ekaro\.in|earnkaro\.com|linkinr\.com|extp\.in|bitli\.in|fktr\.in|amzn\.to|bit\.ly|tinyurl\.com|clnk\.in|inr\.deals|affalliances\.com|prf\.hn|partnerize\.com)$/i;

const httpsUrl = u => {
  if (typeof u !== 'string') return null;
  u = u.trim();
  if (u.startsWith('//')) u = 'https:' + u;
  if (u.startsWith('http://')) u = 'https://' + u.slice(7);
  return /^https:\/\/\S+$/.test(u) ? u : null;
};

// A host name we may read: a real public name, not an IP address or a local/internal name.
function publicHost(host) {
  host = String(host || '').toLowerCase();
  if (!host || !host.includes('.') || host.endsWith('.')) return false;
  if (/^[\d.]+$/.test(host) || host.includes(':') || host.startsWith('[')) return false;
  return !/(^|\.)(localhost|local|internal|lan|home|intranet|corp|onrender\.com)$/.test(host) && !/^metadata\./.test(host);
}

// The store page behind a deal link: tracking links give up the store link inside them, or nothing.
function pageFor(link, depth = 0) {
  let u;
  try { u = new URL(httpsUrl(link) || ''); } catch { return null; }
  if (!publicHost(u.hostname)) return null;
  if (TRACKERS.test(u.hostname)) {
    if (depth > 2) return null;
    for (const k of ['url', 'ulp', 'u', 'dest', 'destination', 'redirect', 'r', 'murl']) {
      const v = u.searchParams.get(k);
      if (v && /^https?:\/\//i.test(v)) return pageFor(v, depth + 1);
    }
    return null;
  }
  u.hash = '';
  return u.toString();
}

const decode = s => String(s).replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0*39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#x2F;/gi, '/');
function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([a-zA-Z_:.-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) out[m[1].toLowerCase()] = decode(m[3] ?? m[4] ?? m[5] ?? '');
  return out;
}
const resolve = (u, base) => { try { return httpsUrl(new URL(u, base).toString()); } catch { return null; } };

// From a page's HTML: its share picture (og:image...) and its best icon (apple-touch-icon, icon).
function readHtml(html, base) {
  const head = html.slice(0, MAX_BYTES);
  let photo = null, icon = null, iconSize = -1;
  const metas = {};
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const k = (a.property || a.name || a.itemprop || '').toLowerCase();
    if (k && a.content && !metas[k]) metas[k] = a.content;
  }
  for (const k of ['og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src', 'image']) {
    if (metas[k] && (photo = resolve(metas[k], base))) break;
  }
  for (const m of head.matchAll(/<link\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const rel = (a.rel || '').toLowerCase().split(/\s+/);
    if (!a.href) continue;
    if (!photo && rel.includes('image_src')) photo = resolve(a.href, base);
    if (!rel.some(r => r === 'icon' || r === 'apple-touch-icon' || r === 'apple-touch-icon-precomposed')) continue;
    if (/\.ico(\?|$)/i.test(a.href)) continue;   // tiny and often not shown by browsers as an image
    const size = (rel.includes('apple-touch-icon') || rel.includes('apple-touch-icon-precomposed') ? 1000 : 0) + (Number(String(a.sizes || '').split('x')[0]) || (/\.svg(\?|$)/i.test(a.href) ? 500 : 16));
    const r = resolve(a.href, base);
    if (r && size > iconSize) { icon = r; iconSize = size; }
  }
  return { photo, icon };
}

const favicon = host => `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=128`;

function createDealImages(db, { fetch = globalThis.fetch, now = () => Date.now(), onChange = null, serpApiKey = '', searchesPerDay = 10,
  timeoutMs = 8000, concurrency = 2, maxQueue = 400, autoRun = true } = {}) {
  db.exec(`CREATE TABLE IF NOT EXISTS deal_images (key TEXT PRIMARY KEY, image TEXT, kind TEXT, checked_at TEXT NOT NULL)`);
  const save = db.prepare(`INSERT INTO deal_images (key, image, kind, checked_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET image = excluded.image, kind = excluded.kind, checked_at = excluded.checked_at`);
  const known = new Map(db.prepare('SELECT * FROM deal_images').all().map(r => [r.key, r]));
  const queue = new Map();   // key -> job
  let running = 0, searchesDay = '', searchesUsed = 0, dirty = false;

  const fresh = r => r && now() - Date.parse(r.checked_at) < (r.image ? KEEP_FOUND_MS : KEEP_MISSED_MS);
  function remember(key, image, kind) {
    const r = { key, image: image || null, kind: kind || null, checked_at: new Date(now()).toISOString() };
    save.run(r.key, r.image, r.kind, r.checked_at);
    known.set(key, r); dirty = true;
    return r;
  }

  // Reads a page by hand, one redirect at a time, so a redirect can't lead to a private address.
  async function getHtml(url) {
    for (let hop = 0; hop < 5; hop++) {
      const u = new URL(url);
      if (u.protocol !== 'https:' || !publicHost(u.hostname)) return null;
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), timeoutMs);
      try {
        const r = await fetch(url, { redirect: 'manual', signal: ctl.signal, headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'en-IN,en;q=0.8' } });
        if (r.status >= 300 && r.status < 400) {
          const next = r.headers.get('location');
          if (!next) return null;
          url = resolve(next, url);
          if (!url) return null;
          continue;
        }
        if (!r.ok || !/html/i.test(r.headers.get('content-type') || '')) return null;
        // Read only the start of the page: the tags we want are in <head>.
        let html = '';
        if (r.body && r.body.getReader) {
          const reader = r.body.getReader(), dec = new TextDecoder();
          while (html.length < MAX_BYTES) {
            const { done, value } = await reader.read();
            if (done) break;
            html += dec.decode(value, { stream: true });
            if (/<\/head>/i.test(html)) break;
          }
          reader.cancel().catch(() => {});
        } else html = (await r.text()).slice(0, MAX_BYTES);
        return { html, url };
      } catch { return null; } finally { clearTimeout(timer); }
    }
    return null;
  }

  // A free-to-reuse picture from Google Images (SerpApi, Creative Commons licences), for a store whose site can't be read.
  async function searchImage(q) {
    if (!serpApiKey || !q) return null;
    const day = new Date(now()).toISOString().slice(0, 10);
    if (searchesDay !== day) { searchesDay = day; searchesUsed = 0; }
    if (searchesUsed >= searchesPerDay) return undefined;   // try again tomorrow
    searchesUsed++;
    try {
      const qs = new URLSearchParams({ engine: 'google_images', q, gl: 'in', hl: 'en', safe: 'active', tbs: 'il:cl', api_key: serpApiKey });
      const r = await fetch('https://serpapi.com/search.json?' + qs, { headers: { Accept: 'application/json' } });
      const body = await r.json().catch(() => null);
      const hit = ((body && body.images_results) || []).map(x => httpsUrl(x.original) || httpsUrl(x.thumbnail)).find(Boolean);
      return hit || null;
    } catch { return null; }
  }

  // The store's home page: its share picture, else its logo/icon, else Google Images, else its small icon.
  async function site(host, storeName) {
    const key = 'site:' + host, old = known.get(key);
    if (fresh(old)) return old;
    const got = await getHtml(`https://${host}/`);
    if (got) {
      const { photo, icon } = readHtml(got.html, got.url);
      if (photo) return remember(key, photo, 'site');
      if (icon) return remember(key, icon, 'logo');
    }
    const found = await searchImage(`${storeName || host.replace(/^www\./, '')} logo`);
    if (found) return remember(key, found, 'web');
    if (found === undefined && old) return old;   // daily searches used up: keep the old answer
    return remember(key, favicon(host), 'logo');
  }

  async function run(job) {
    if (job.page) {
      const key = 'page:' + job.page;
      if (!fresh(known.get(key))) {
        const got = await getHtml(job.page);
        const { photo } = got ? readHtml(got.html, got.url) : {};
        remember(key, photo, photo ? 'photo' : null);
      }
    }
    if (job.host) await site(job.host, job.store);
  }

  function pump() {
    while (running < concurrency && queue.size) {
      const [key, job] = queue.entries().next().value;
      queue.delete(key);
      running++;
      run(job).catch(e => console.error('Deal image check failed:', e.message)).finally(() => {
        running--;
        if (!queue.size && !running && dirty && onChange) { dirty = false; onChange(); }
        pump();
      });
    }
  }
  function want(key, job) {
    if (queue.has(key) || queue.size >= maxQueue) return;
    queue.set(key, job);
  }

  // deals: [{ ...deal, image, page (store link, optional), store }]. Returns the same deals with
  // image + imageKind filled where we know one, and queues a check for those we don't.
  function fill(deals) {
    const byStore = new Map();
    const out = deals.map(d => {
      const { page: link, ...deal } = d;
      if (deal.image) return { ...deal, imageKind: deal.imageKind || 'photo' };
      const page = pageFor(link);
      let host = null;
      try { host = page ? new URL(page).hostname.toLowerCase() : null; } catch { /* no page */ }
      const p = page && known.get('page:' + page), s = host && known.get('site:' + host);
      // Store home pages first (one check covers every deal of that store), then each deal's own page.
      if (host && !fresh(s)) want('site:' + host, { host, store: deal.store });
      if (page && !fresh(p) && page.replace(/\/$/, '') !== `https://${host}`) want('page:' + page, { page });
      const hit = (p && p.image && p) || (s && s.image && s);
      if (hit && deal.store) byStore.set(deal.store.toLowerCase(), byStore.get(deal.store.toLowerCase()) || s || hit);
      return hit ? { ...deal, image: hit.image, imageKind: hit.kind || 'photo' } : deal;
    });
    // Deals whose link we can't read (an EarnKaro short link...) borrow the picture of another deal from the same store.
    for (const d of out) {
      if (d.image || !d.store) continue;
      const s = byStore.get(d.store.toLowerCase());
      if (s && s.image) { d.image = s.image; d.imageKind = s.kind === 'photo' ? 'site' : s.kind; }
    }
    if (autoRun) {
      // Store home pages go to the front of the line.
      const sorted = [...queue.entries()].sort(([a], [b]) => (a.startsWith('site:') ? 0 : 1) - (b.startsWith('site:') ? 0 : 1));
      queue.clear(); sorted.forEach(([k, j]) => queue.set(k, j));
      pump();
    }
    return out;
  }

  // For tests and the admin: wait until the queue is empty.
  async function drain() {
    pump();
    while (queue.size || running) await new Promise(r => setTimeout(r, 5));
  }
  const status = () => ({ known: known.size, withImage: [...known.values()].filter(r => r.image).length, waiting: queue.size + running,
    googleImages: serpApiKey ? { searchesToday: searchesDay === new Date(now()).toISOString().slice(0, 10) ? searchesUsed : 0, perDay: searchesPerDay } : null });

  return { fill, drain, status };
}

module.exports = { createDealImages, readHtml, pageFor, publicHost };
