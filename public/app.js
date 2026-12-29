// Comparezo front end. Public tabs: Comparezo (compare prices) and Super Saver Deals.
// Owner-only tabs: Seller Catalog (GiaZoNest shop products) and Linezo (your sales tracker).
// Comparezo, Super Saver Deals and Seller Catalog can be browsed by category (cat-icons.js draws the menu).
(() => {
const STORE_COLORS = {
  'Amazon.in': '#e08a00', 'Flipkart': '#2f6fdc', 'Meesho': '#b0307a', 'Myntra': '#e2445c',
  'JioMart': '#1f7a8c', 'Snapdeal': '#d23b3b', 'Ajio': '#2c4152', 'BigBasket': '#689f38', 'FirstCry': '#f2711c', 'Nykaa': '#e80071', 'Individual seller': '#0f5a4f'
};
const CATS = {
  Electronics: { c: '#2f5d8a', i: '<path d="M5 14a7 7 0 0114 0v4a2 2 0 01-2 2h-1v-6h3M5 14v4a2 2 0 002 2h1v-6H5" stroke="currentColor" stroke-width="2" fill="none" stroke-linejoin="round"/>' },
  'Fashion & Clothing': { c: '#a23e5e', i: '<path d="M9 3l3 2 3-2 5 3-2 4-2-1v12H8V9L6 10 4 6z" stroke="currentColor" stroke-width="2" fill="none" stroke-linejoin="round"/>' },
  Kitchen: { c: '#9a5b14', i: '<path d="M4 11h16v3a6 6 0 01-6 6h-4a6 6 0 01-6-6zM8 11V8a4 4 0 018 0v3" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>' },
  Home: { c: '#3d7a52', i: '<path d="M4 11l8-7 8 7v9H4zM10 20v-5h4v5" stroke="currentColor" stroke-width="2" fill="none" stroke-linejoin="round"/>' },
  Beauty: { c: '#7a4ba0', i: '<path d="M9 9h6v11H9zM10 9V5l4-2v6" stroke="currentColor" stroke-width="2" fill="none" stroke-linejoin="round"/>' },
  Mobiles: { c: '#335a6e', i: '<rect x="7" y="3" width="10" height="18" rx="2" stroke="currentColor" stroke-width="2" fill="none"/><path d="M11 18h2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' }
};
// The starter categories were merged into these GiaZoNest ones; they keep the same pictures.
Object.assign(CATS, { 'Electrical & Electronics': CATS.Electronics, 'Home & Kitchen': CATS.Home,
  'Beauty & Personal Care': CATS.Beauty, 'Mobile & Computer': CATS.Mobiles });

const $ = id => document.getElementById(id);
const inr = n => '₹' + Math.round(n).toLocaleString('en-IN');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Categories added at run time get a tag icon and a colour picked from their name.
const TAG_ICON = '<path d="M3 12V4h8l10 10-8 8zM7.5 8.5h.01" stroke="currentColor" stroke-width="2" fill="none" stroke-linejoin="round" stroke-linecap="round"/>';
const EXTRA_COLORS = ['#2f5d8a', '#9a5b14', '#3d7a52', '#7a4ba0', '#335a6e', '#8a3f2f', '#5a6b1f'];
function catStyle(cat) {
  if (CATS[cat]) return CATS[cat];
  let h = 0; for (const ch of String(cat || '')) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return { c: EXTRA_COLORS[h % EXTRA_COLORS.length], i: TAG_ICON };
}
const catLabel = (...names) => names.filter(Boolean).join(' › ');
// A product from a store feed shows the store's own photo (the feed gives its URL); sample products show a category icon.
const thumb = (cat, image) => /^https:\/\//.test(image || '')
  ? `<div class="thumb photo" style="background-image:url('${esc(image)}')" role="img" aria-label=""></div>`
  : `<div class="thumb" style="background:${catStyle(cat).c}"><svg viewBox="0 0 24 24" aria-hidden="true">${catStyle(cat).i}</svg></div>`;
const sdot = s => `<span class="sdot" style="background:${STORE_COLORS[s] || '#888'}"></span>`;
// The admin key saved by the "Add products" page. With it, product pages show a Delete button.
const adminKey = () => { try { return localStorage.getItem('cz-admin-key') || ''; } catch { return ''; } };
async function api(url, opts) {
  const r = await fetch(url, opts && opts.body ? { method: 'POST', ...opts, headers: { 'Content-Type': 'application/json', ...opts.headers }, body: JSON.stringify(opts.body) } : opts);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || 'Request failed'), { data });
  return data;
}
let toastTimer;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 3200); }

// Links to Cuelinks itself have no href, so the Cuelinks script on the page doesn't rewrite them
// into commission links (which sends you to cuelinks.com/broken-links). They open on click instead.
document.querySelectorAll('a[data-open]').forEach(a => {
  a.style.cursor = 'pointer'; a.style.textDecoration = 'underline';
  const go = () => window.open(a.dataset.open, '_blank', 'noopener');
  a.addEventListener('click', go);
  a.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
});
/* ---------- Tabs ---------- */
let linezoLoaded = false;
// Everyone sees Comparezo, Super Saver Deals and Seller Catalog. Linezo and Earnings are only for
// the owner: those tabs show only in a browser that has the admin key.
const TABS = { compare: 'Comparezo', deals: 'Super Saver Deals', seller: 'Seller Catalog', linezo: 'Linezo' };
const OWNER_TABS = ['linezo'];
// The home page keeps the search-friendly <title> from index.html; other tabs get their own name in front.
const HOME_TITLE = document.title;
function route() {
  const owner = !!adminKey();
  document.querySelectorAll('#tabs [data-owner]').forEach(a => { a.hidden = !owner; });
  // #deals, #deals/fashion-and-clothing/footwear, #deals/store/myntra, #seller/food, #compare/home-and-kitchen …
  let [tab, ...rest] = location.hash.slice(1).split('/');
  if (!TABS[tab] || (OWNER_TABS.includes(tab) && !owner)) { tab = 'compare'; rest = []; }
  for (const t of Object.keys(TABS)) {
    $('view-' + t).hidden = t !== tab;
    $('tab-' + t).setAttribute('aria-selected', t === tab);
  }
  document.title = tab === 'compare' ? HOME_TITLE : `${TABS[tab]} · Comparezo`;
  closeSheet();
  if (tab === 'linezo' && !linezoLoaded) { linezoLoaded = true; loadTrends(); loadDealChanges(true); }
  if (tab === 'deals') { pick.deals = rest; if (dealsLoaded) renderDeals(); }
  if (tab === 'deals' && dealsLoaded) offerSpin();
  if (tab === 'seller') { pick.seller = rest; if (!sellerLoaded) loadSeller(); else renderSeller(); }
  if (tab === 'compare') setCompareCategory(rest);
}
// Spin to win pops up the first time Super Saver Deals is opened in a session (see spin.js).
let dealsLoaded = null;
const offerSpin = () => { if (window.czSpin && dealsLoaded) window.czSpin.offer(dealsLoaded).catch(() => {}); };
window.addEventListener('hashchange', route);
// Log out: forget the admin key in this browser, hide Linezo and go back to Comparezo.
// To log in again, enter the key on the Add deals page.
$('lzLogout').addEventListener('click', () => {
  try { localStorage.removeItem('cz-admin-key'); } catch { /* private mode */ }
  linezoLoaded = false;
  if (OWNER_TABS.includes(location.hash.slice(1).split('/')[0])) history.replaceState(null, '', '#compare');
  route();
  toast('Logged out of Linezo. Enter your admin key on Add deals to log in again.');
});

/* ---------- Comparezo: compare stores' deals (from Super Saver Deals) ---------- */
// The Comparezo tab has no products of its own any more. It reads the same deals as Super Saver Deals
// (the owner's own, Admitad, Cuelinks), filters them by search and category, and groups them by store,
// so shoppers can compare what each store offers. Every Get deal button uses the deal's /api/go/... link.
const state = { q: '', cat: null, sub: null, type: null, sel: null, listSort: 'best' };
// Phones and small tablets show the store list first; tapping a store opens its deals full screen.
const narrow = () => matchMedia('(max-width: 899px)').matches;
const goHref = u => (u.startsWith('/api/') ? (window.CZ_API || '') : '') + u;
// "Up to 70% off", "Flat 40% OFF", discount "25%" -> 70 / 40 / 25. Rupee amounts ("₹500 off") count separately.
function dealPct(d) {
  const txt = `${d.discount || ''} ${d.title || ''}`;
  let best = 0;
  for (const m of txt.matchAll(/(\d{1,2}(?:\.\d+)?)\s*%/g)) best = Math.max(best, Number(m[1]));
  return best;
}
function dealRs(d) {
  const m = `${d.discount || ''} ${d.title || ''}`.match(/(?:₹|rs\.?|inr)\s*([\d,]{2,7})\s*(?:off|cashback|discount)/i);
  return m ? Number(m[1].replace(/,/g, '')) : 0;
}
const offLabel = d => dealPct(d) ? `${dealPct(d)}% off` : dealRs(d) ? `${inr(dealRs(d))} off` : '';
const dealScore = d => dealPct(d) * 1000 + Math.min(dealRs(d), 999) + (d.code ? 0.5 : 0);
function matchDeal(d, words) {
  if (!words.length) return true;
  const hay = `${d.title} ${d.description || ''} ${d.store || ''} ${d.category || ''} ${d.subCategory || ''} ${d.code || ''}`.toLowerCase();
  return words.every(w => hay.includes(w));
}
// Deals that match the search and category, grouped by store (best deal first in each store).
function compareGroups() {
  const words = state.q.toLowerCase().split(/\s+/).filter(Boolean);
  const inCat = d => !state.cat || (d.category === state.cat && (!state.sub || d.subCategory === state.sub));
  const list = allDeals.filter(d => d.store && inCat(d) && matchDeal(d, words));
  const by = new Map();
  for (const d of list) { if (!by.has(d.store)) by.set(d.store, []); by.get(d.store).push(d); }
  // In a category, a store's whole-store sales also apply, so they are listed with that store.
  const whole = state.cat && state.cat !== WHOLE ? allDeals.filter(d => d.category === WHOLE && by.has(d.store) && matchDeal(d, words.filter(w => !d.store.toLowerCase().includes(w)))) : [];
  const groups = [...by].map(([store, deals]) => {
    deals.sort((x, y) => lowRated(x) - lowRated(y) || dealScore(y) - dealScore(x));
    const extra = whole.filter(d => d.store === store && !deals.includes(d));
    return { store, deals, whole: extra, best: deals[0], pct: Math.max(...deals.map(dealPct)), codes: deals.filter(d => d.code).length };
  });
  const sorts = {
    best: (x, y) => dealScore(y.best) - dealScore(x.best) || y.deals.length - x.deals.length,
    most: (x, y) => y.deals.length - x.deals.length || dealScore(y.best) - dealScore(x.best),
    codes: (x, y) => y.codes - x.codes || y.deals.length - x.deals.length,
    az: (x, y) => x.store.localeCompare(y.store),
  };
  return groups.sort(sorts[state.listSort] || sorts.best);
}
const storeTile = store => `<span class="st-tile" style="background:${dealTile(store)}" aria-hidden="true">${esc(String(store).trim().slice(0, 1).toUpperCase())}</span>`;
let groups = [];
function renderCompare() {
  groups = compareGroups();
  if (!groups.some(g => g.store === state.sel)) state.sel = groups[0]?.store ?? null;
  const nDeals = groups.reduce((a, g) => a + g.deals.length, 0);
  const label = state.q ? 'for “' + esc(state.q) + '”' : esc(state.cat ? catLabel(state.cat, state.sub) : 'across all categories');
  const clear = state.q || state.cat ? `<a class="r-clear" href="#compare" data-clear>Clear</a>` : '';
  $('results').innerHTML = `<div class="results-head">
      <div><strong>${groups.length} store${groups.length === 1 ? '' : 's'}</strong> <span class="sub">· ${nDeals.toLocaleString('en-IN')} deal${nDeals === 1 ? '' : 's'} ${label}</span> ${clear}</div>
      ${groups.length > 1 ? `<label class="r-sort"><span class="sub">Sort</span><select id="listSort" aria-label="Sort stores">
        ${[['best', 'Biggest discount'], ['most', 'Most deals'], ['codes', 'Most coupon codes'], ['az', 'Store A to Z']].map(([v, t]) => `<option value="${v}"${state.listSort === v ? ' selected' : ''}>${t}</option>`).join('')}
      </select></label>` : ''}
    </div>` +
    (groups.length ? `<div class="plist">${groups.map(g => `<button class="pcard" data-store="${esc(g.store)}" aria-current="${g.store === state.sel}">
        ${storeTile(g.store)}
        <span class="pc-body">
          <span class="t">${esc(g.store)}</span>
          <span class="pc-price">${g.pct ? `<span class="num">Up to ${g.pct}% off</span>` : offLabel(g.best) ? `<span class="num">${esc(offLabel(g.best))}</span>` : ''}<span class="sub pc-best">${esc(g.best.title)}</span></span>
          <span class="pc-meta"><span>${g.deals.length} deal${g.deals.length === 1 ? '' : 's'}</span>${g.codes ? `<span class="pc-save">${g.codes} coupon code${g.codes === 1 ? '' : 's'}</span>` : ''}</span>
        </span>
        <span class="pc-go" aria-hidden="true">›</span>
      </button>`).join('')}</div>`
      : `<div class="panel empty">${!dealsLoaded ? 'Loading deals…' : state.q || state.cat ? 'No deals match. Try another word or category.' : 'No deals right now. Check back soon.'}</div>`);
  renderStore();
  window.czOpenGate?.();   // first load: open the shutter as soon as the list is on screen (gate.js)
}
function getBtn(d, cls) {
  return `<a class="btn ${cls} go" href="${esc(goHref(d.url))}" target="_blank" rel="noopener sponsored" data-get-deal="${esc(d.store)}" data-deal-cat="${esc(d.category || '')}">Get deal ↗</a>`;
}
function dealRow(d, isBest) {
  const img = d.image ? `<img src="${esc(d.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : dealTileHtml(d.store || d.title);
  const ends = d.endsAt ? `Ends ${esc(fmtDay(d.endsAt.slice(0, 10)))}` : '';
  const off = offLabel(d);
  return `<li class="offer deal-offer${isBest ? ' best' : ''}">
    <div class="do-img deal-img${d.image && d.imageKind === 'logo' ? ' logo' : ''}" data-name="${esc(d.store || d.title)}">${img}</div>
    <div class="do-body">
      <div class="o-tags">${isBest ? '<span class="tag tag-best">Best deal</span>' : ''}${off ? `<span class="o-off">${esc(off)}</span>` : ''}${d.category === WHOLE ? '<span class="tag tag-fast">Whole store</span>' : ''}</div>
      <div class="do-t">${esc(d.title)}</div>
      <div class="sub">${[d.category && d.category !== WHOLE ? esc(catLabel(d.category, d.subCategory)) : '', ends].filter(Boolean).join(' · ')}</div>
      ${trustLine(d)}${voteBox(d)}
    </div>
    <div class="do-code">${d.code ? `<button type="button" class="code-chip" data-copy="${esc(d.code)}" title="Copy coupon code">${esc(d.code)} <span aria-hidden="true">⧉</span></button>` : '<span class="sub">No code needed</span>'}</div>
    <div class="o-buy">${getBtn(d, isBest ? 'btn-brand' : 'btn-ghost')}</div>
  </li>`;
}
function renderStore() {
  const g = groups.find(x => x.store === state.sel);
  if (!g) { $('detail').innerHTML = `<div class="d-bar"><button type="button" class="d-back" data-close-detail>‹ Back</button></div><div class="empty">${dealsLoaded ? 'Pick a store to see its deals.' : 'Loading deals…'}</div>`; return; }
  const b = g.best, where = state.cat ? catLabel(state.cat, state.sub) : '';
  $('detail').innerHTML = `
    <div class="d-bar"><button type="button" class="d-back" data-close-detail aria-label="Back to stores">‹ Back</button><span class="d-bar-t">${esc(g.store)} deals</span></div>
    <div class="dhead">${storeTile(g.store)}<div class="info"><div class="eyebrow">${esc(where || (state.q ? 'Search: ' + state.q : 'All categories'))}</div><h2>${esc(g.store)}</h2><div class="sub">${g.deals.length} deal${g.deals.length === 1 ? '' : 's'}${g.codes ? ` · ${g.codes} with a coupon code` : ''}</div>${shareStore(g.store, (dealsLoaded || []).filter(d => d.store === g.store))}</div></div>
    <div class="verdict">
      <div class="v-main">
        <div class="eyebrow">Best deal at ${esc(g.store)}</div>
        <div class="v-price">${offLabel(b) ? `<span class="big num">${esc(offLabel(b))}</span>` : ''}<span class="v-store">${esc(b.title)}</span></div>
        <div class="sub">${b.code ? `Use code <button type="button" class="code-chip" data-copy="${esc(b.code)}">${esc(b.code)} ⧉</button> at checkout.` : 'No code needed, the price drops on the store.'}${b.endsAt ? ` Ends ${esc(fmtDay(b.endsAt.slice(0, 10)))}.` : ''}</div>
      </div>
      ${getBtn(b, 'btn-brand v-buy')}${shareDeal(b, 'v-share')}
    </div>
    <div class="toolbar"><h3 class="o-title">${g.deals.length === 1 ? 'The only deal here' : `All ${g.deals.length} deals at ${esc(g.store)}`}</h3></div>
    <ul class="olist">${g.deals.map((d, i) => dealRow(d, i === 0)).join('')}</ul>
    ${g.whole.length ? `<div class="toolbar"><h3 class="o-title">Also on: whole-store sales at ${esc(g.store)}</h3></div><ul class="olist">${g.whole.map(d => dealRow(d, false)).join('')}</ul>` : ''}
    <p class="foot-note">Deals and codes are set by the store and can change. Check the final price on the store before you pay.</p>`;
}

/* On phones the deals open full screen over the store list. The browser's Back button closes them. */
function openDetail() {
  if (!narrow() || document.body.classList.contains('detail-open')) return;
  document.body.classList.add('detail-open');
  $('detail').scrollTop = 0;
  history.pushState({ czDetail: 1 }, '', location.hash || '#compare');
}
function closeDetail(fromPop) {
  if (!document.body.classList.contains('detail-open')) return;
  document.body.classList.remove('detail-open');
  if (!fromPop && history.state && history.state.czDetail) history.back();
}
// The laptop deals panel sticks just under the header, whatever height the header wraps to.
const setTopH = () => document.documentElement.style.setProperty('--top-h', (document.querySelector('header.top')?.offsetHeight || 64) + 'px');
setTopH(); window.addEventListener('resize', setTopH);
window.addEventListener('resize', () => { if (!narrow()) closeDetail(); });
window.addEventListener('popstate', () => closeDetail(true));
window.addEventListener('hashchange', () => closeDetail(true));
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDetail(); });

$('searchForm').addEventListener('submit', e => { e.preventDefault(); clearTimeout(qTimer); state.q = $('q').value.trim(); $('q').blur(); renderCompare(); $('results').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
// The shopping assistant's "All prices" button (assistant-widget.js): show deals for that product's name.
window.czShowProduct = (_id, name) => {
  state.q = name || ''; $('q').value = state.q; state.cat = state.sub = null;
  if (location.hash.slice(1).split('/')[0] !== 'compare') location.hash = '#compare';
  renderCompare(); $('results').scrollIntoView({ behavior: 'smooth', block: 'start' });
};
let qTimer;
$('q').addEventListener('input', e => { clearTimeout(qTimer); qTimer = setTimeout(() => { state.q = e.target.value.trim(); renderCompare(); }, 200); });
$('results').addEventListener('click', e => {
  if (e.target.closest('[data-clear]')) {
    state.q = ''; $('q').value = '';
    if (!state.cat) { e.preventDefault(); renderCompare(); }   // the link clears the category through #compare
    return;
  }
  const b = e.target.closest('[data-store]'); if (!b) return;
  state.sel = b.dataset.store;
  $('results').querySelectorAll('.pcard').forEach(x => x.setAttribute('aria-current', x === b));
  renderStore();
  if (narrow()) openDetail(); else $('detail').scrollTop = 0;
});
$('results').addEventListener('change', e => { if (e.target.id === 'listSort') { state.listSort = e.target.value; renderCompare(); } });
$('detail').addEventListener('click', e => {
  if (e.target.closest('[data-close-detail]')) { closeDetail(); return; }
  const c = e.target.closest('[data-copy]');
  if (c) {
    const code = c.dataset.copy;
    (navigator.clipboard ? navigator.clipboard.writeText(code) : Promise.reject()).then(() => toast(`Copied code ${code}.`), () => toast(`Code: ${code}`));
    return;
  }
  const a = e.target.closest('a[data-get-deal]');
  if (a) toast(`Opening ${a.dataset.getDeal} in a new tab.`);   // the click is counted on the server (/api/go)
});

/* ---------- Comparezo: new arrivals from store feeds ---------- */
async function loadNewArrivals() {
  const [data, feeds] = await Promise.all([api('/api/new-arrivals?days=20'), api('/api/feeds')]);
  const ago = t => { const d = Math.floor((Date.now() - new Date(t.replace(' ', 'T') + 'Z')) / 86400000); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d + ' days ago'; };
  $('newNote').textContent = feeds.connected.length
    ? `New products from ${feeds.connected.join(' and ')}, dated by the store's release date or when Comparezo first saw them.`
    : 'Store feeds are not connected yet. New products from Amazon.in and Flipkart appear here once their partner API keys are added.';
  $('newGrid').innerHTML = data.items.map(p => {
    const c = catStyle(p.category);
    const img = p.image ? `<div class="img" style="background-image:url('${esc(p.image)}');background-size:contain;background-repeat:no-repeat;background-color:#fff"></div>` : `<div class="img" style="background:${c.c}"><svg viewBox="0 0 24 24" aria-hidden="true">${c.i}</svg></div>`;
    const link = p.url ? `<a class="btn" href="${esc((p.url.startsWith('/api/') ? (window.CZ_API || '') : '') + p.url)}" target="_blank" rel="noopener sponsored">View on ${esc(p.store)}</a>` : '';
    return `<article class="lcard">${img}${shareDeal(d, 'icon-only on-img')}<div class="body"><div class="price num">${inr(p.price)}</div><div class="t">${esc(p.name)}</div><div class="sub">${sdot(p.store)}${esc(p.store)} · ${ago(p.arrived_at)}</div><div class="row"><span class="sub">${esc(catLabel(p.category, p.sub_category))}</span>${link}</div></div></article>`;
  }).join('');
  // Only show the section once a store feed is connected and has something new.
  $('new').hidden = !data.items.length;
}
/* ---------- Category menus (Comparezo tab, Super Saver Deals, Seller Catalog; see cat-icons.js) ---------- */
const WHOLE = 'Whole store';
const pick = { deals: [], seller: [] };             // the #hash parts after the tab name
const menuOpen = { deals: new Set(), seller: new Set(), compare: new Set() };
const iconOf = name => (categories.find(c => c.name === name) || {}).icon || 'tag';
const catBySlug = (list, sl) => list.find(x => CzCat.slug(x) === sl) || null;
// Counts per category and sub-category: { [cat]: { n, subs: { [sub]: n } } }
function countByCat(items, cat = x => x.category, sub = x => x.subCategory) {
  const out = {};
  for (const x of items) {
    const c = cat(x); if (!c) continue;
    const o = out[c] = out[c] || { n: 0, subs: {} };
    o.n++;
    const sb = sub(x); if (sb) o.subs[sb] = (o.subs[sb] || 0) + 1;
  }
  return out;
}
// The site's categories (in their order) with counts, for a drawer.
const catRows = (counts, { onlyUsed = false } = {}) => {
  const rows = categories.map(c => ({ name: c.name, icon: c.icon, count: (counts[c.name] || {}).n || 0,
    subs: c.subcategories.map(sb => ({ name: sb.name, count: ((counts[c.name] || {}).subs || {})[sb.name] || 0 })).filter(sb => !onlyUsed || sb.count) }));
  // Categories an item uses that the site doesn't have (e.g. from GiaZoNest) still get a row.
  for (const [name, o] of Object.entries(counts)) if (name !== WHOLE && !categories.some(c => c.name === name)) rows.push({ name, icon: 'tag', count: o.n, subs: Object.entries(o.subs).map(([n, k]) => ({ name: n, count: k })) });
  return onlyUsed ? rows.filter(r => r.count) : rows;
};
const crumbHtml = parts => parts.map(([label, href], i) => (i < parts.length - 1 && href ? `<a href="${href}">${esc(label)}</a>` : `<b>${esc(label)}</b>`)).join('<span aria-hidden="true">›</span>');

// Phone sheet: the same drawer slides in from the left.
let sheetKind = null;
function openSheet(kind) { sheetKind = kind; renderSheet(); $('catSheet').hidden = false; document.body.classList.add('sheet-open'); }
function closeSheet() { if ($('catSheet')) { $('catSheet').hidden = true; document.body.classList.remove('sheet-open'); sheetKind = null; } }
function renderSheet() { if (sheetKind) $('catSheetPanel').innerHTML = menuHtml(sheetKind, true); }
function menuHtml(kind, close = false) {
  if (kind === 'deals') return dealMenu(close);
  if (kind === 'seller') return sellerMenu(close);
  return compareMenu(close);
}
// A pick from a drawer becomes a #link, so the back button and shared links work.
function onPick(kind, p, fromSheet) {
  const tops = { deals: 'stores', seller: 'sellers' };
  if (p.top && p.top === tops[kind] && !p.val) { toggleOpen(kind, 'top:' + p.top, fromSheet); return; }
  let h = '#' + kind;
  if (p.top && p.val) h += `/${kind === 'deals' ? 'store' : 'seller'}/${CzCat.slug(p.val)}`;
  else if (p.cat) { h += '/' + CzCat.slug(p.cat) + (p.sub ? '/' + CzCat.slug(p.sub) : ''); menuOpen[kind].add('cat:' + p.cat); }
  if (location.hash === h) route(); else location.hash = h;
}
function toggleOpen(kind, id, fromSheet) {
  const o = menuOpen[kind];
  if (o.has(id)) o.delete(id); else o.add(id);
  if (fromSheet) renderSheet();
  else if (kind === 'deals') $('dealMenu').innerHTML = dealMenu();
  else if (kind === 'seller') $('scMenu').innerHTML = sellerMenu();
}
for (const [kind, el] of [['deals', 'dealMenu'], ['seller', 'scMenu']]) CzCat.bind($(el), { pick: p => onPick(kind, p, false), toggle: id => toggleOpen(kind, id, false) });
CzCat.bind($('catSheetPanel'), { pick: p => onPick(sheetKind, p, true), toggle: id => toggleOpen(sheetKind, id, true), close: closeSheet });
$('catSheet').addEventListener('click', e => { if (e.target.id === 'catSheet') closeSheet(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });
document.addEventListener('click', e => { const b = e.target.closest('[data-open-menu]'); if (b) openSheet(b.dataset.openMenu); });

/* ---------- Super Saver Deals (the owner's own, then Admitad, then Cuelinks), by category ---------- */
let allDeals = [];
// Where the deals view is: { cat, sub, store } resolved from the #deals/... link.
function dealPlace() {
  const [a, b] = pick.deals;
  if (a === 'store') { const st = [...new Set(allDeals.map(d => d.store).filter(Boolean))].find(x => CzCat.slug(x) === b); return { store: st || null }; }
  const counts = countByCat(allDeals);
  const names = [...categories.map(c => c.name), ...Object.keys(counts)];
  const cat = a ? names.find(n => CzCat.slug(n) === a) || null : null;
  const subs = cat ? [...(categories.find(c => c.name === cat) || { subcategories: [] }).subcategories.map(x => x.name), ...Object.keys((counts[cat] || {}).subs || {})] : [];
  const sub = cat && b ? subs.find(n => CzCat.slug(n) === b) || null : null;
  return { cat, sub };
}
function dealMenu(close = false) {
  const at = dealPlace();
  const stores = Object.entries(allDeals.reduce((m, d) => { if (d.store) m[d.store] = (m[d.store] || 0) + 1; return m; }, {})).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
  if (at.store) menuOpen.deals.add('top:stores');
  if (at.cat) menuOpen.deals.add('cat:' + at.cat);
  return CzCat.drawer({ title: 'Category', close, open: menuOpen.deals,
    current: at.store ? { top: 'stores', val: at.store } : at.cat ? { cat: at.cat, sub: at.sub } : { top: 'all' },
    top: [{ id: 'all', label: "Today's best deals", icon: 'deals', count: allDeals.length },
      { id: 'stores', label: 'Stores', icon: 'stores', rows: stores.map(([n, k]) => ({ id: n, label: n, count: k })) }],
    cats: catRows(countByCat(allDeals)) });
}
// A deal with no picture yet (or one that won't load) shows a coloured tile with the store's name.
const TILE_COLORS = ['#0f766e', '#b45309', '#7c3aed', '#be123c', '#1d4ed8', '#15803d', '#a16207', '#0e7490'];
const dealTile = name => { let h = 0; for (const ch of String(name || '')) h = (h * 31 + ch.codePointAt(0)) >>> 0; return TILE_COLORS[h % TILE_COLORS.length]; };
const dealTileHtml = name => {
  const n = String(name || 'Deal').trim() || 'Deal';
  const size = n.length <= 8 ? 'l' : n.length <= 18 ? 'm' : 's';
  return `<span class="deal-tile ${size}" style="background:${dealTile(n)}"><span>${esc(n)}</span></span>`;
};
document.addEventListener('error', e => {
  const img = e.target;
  if (img.tagName !== 'IMG' || !img.closest('.deal-img')) return;
  const box = img.parentElement;
  box.classList.remove('logo');
  img.outerHTML = dealTileHtml(box.dataset.name);
}, true);
// WhatsApp sharing. Links go to the store's share page, /s/<store>/ (made by scripts/seo-pages.js), whose
// preview shows that store's name, deal count and a deal picture, and which opens #deals/store/<store>.
const SITE = 'https://comparezo.giazonest.com';
const storeShareUrl = store => `${SITE}/s/${CzCat.slug(store)}/`;
// "Share on WhatsApp" for a deal: the message names the deal and links to that store's deals on Comparezo.
function shareDeal(d, cls = '') {
  if (!window.czShare || !d.store) return '';
  const off = offLabel(d), url = storeShareUrl(d.store);
  const text = `${off ? off + ': ' : ''}${d.title} at ${d.store}${d.code ? ` (code ${d.code})` : ''}. Found on Comparezo:`;
  return `<a class="wa-btn ${cls}" href="${esc(window.czShare(text, url))}" target="_blank" rel="noopener" data-share="deal" data-share-id="${esc(d.store)}" aria-label="Share this deal on WhatsApp" title="Share on WhatsApp">${window.czWaIcon}<span>Share</span></a>`;
}
// "Share <store> on WhatsApp" + "Copy link" for a whole store: every deal listed under it, for sending to customers.
function shareStore(store, list) {
  if (!window.czShare || !store || !list.length) return '';
  const pct = Math.max(0, ...list.map(dealPct)), codes = list.filter(d => d.code).length;
  const text = `${store} deals on Comparezo: ${list.length} offer${list.length === 1 ? '' : 's'}${pct ? `, up to ${pct}% off` : ''}${codes ? `, ${codes} with a coupon code` : ''}. See them all here:`;
  return `<div class="store-share"><a class="wa-btn" href="${esc(window.czShare(text, storeShareUrl(store)))}" target="_blank" rel="noopener" data-share="store" data-share-id="${esc(store)}">${window.czWaIcon}<span>Share ${esc(store)} on WhatsApp</span></a>`
    + `<button type="button" class="btn btn-ghost small" data-copy-link="${esc(storeShareUrl(store))}">Copy link</button></div>`;
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-copy-link]');
  if (!b) return;
  const url = b.dataset.copyLink;
  (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => toast('Link copied. Paste it in WhatsApp.'), () => toast(url));
});
// ---------- Trust on deal cards: "Checked today", New, grabbed, and "Did it work?" votes ----------
// The server adds key, checkedAt, addedOn, grabs, worked and failed to every deal (withTrust in server/app.js).
const indiaToday = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const dayShift = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const NEW_DAYS = 3, ENDING_DAYS = 3;
const isNew = d => !!d.addedOn && d.addedOn >= dayShift(indiaToday(), -NEW_DAYS);
const endingSoon = d => !!d.endsAt && d.endsAt.slice(0, 10) <= dayShift(indiaToday(), ENDING_DAYS);
const votes = d => (d.worked || 0) + (d.failed || 0);
const workedPct = d => votes(d) ? Math.round(100 * (d.worked || 0) / votes(d)) : null;
// A code most shoppers say failed (3+ votes, under 40% worked) moves to the bottom of the list.
const lowRated = d => votes(d) >= 3 && d.worked / votes(d) < 0.4;
function checkedLabel(d) {
  if (d.own) return 'Verified by Comparezo';
  if (!d.checkedAt) return '';
  const day = new Date(Date.parse(d.checkedAt) + 5.5 * 3600e3).toISOString().slice(0, 10), today = indiaToday();
  return day === today ? 'Checked today' : day === dayShift(today, -1) ? 'Checked yesterday' : `Checked ${fmtDay(day)}`;
}
function trustLine(d) {
  const checked = checkedLabel(d);
  const bits = [checked ? `<span class="tr-ok" title="${d.own ? 'Added and checked by Comparezo' : 'The store’s affiliate network lists this offer as active'}">✓ ${esc(checked)}</span>` : '',
    isNew(d) ? '<span class="tr-new">New</span>' : '',
    d.grabs ? `<span class="tr-grab" title="Times shoppers tapped Get deal">🔥 ${d.grabs.toLocaleString('en-IN')} grabbed</span>` : ''].filter(Boolean);
  return bits.length ? `<div class="trust">${bits.join('')}</div>` : '';
}
// This browser's votes, kept on the server by a random id (the same one the Like thumb uses).
const voteStore = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
function visitorId() {
  let id = voteStore.get('cz-like-id');
  if (!id) {
    id = (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)).replace(/[^a-z0-9-]/gi, '');
    voteStore.set('cz-like-id', id);
  }
  return id;
}
let myVotes = {};
function voteBox(d) {
  if (!d.key) return '';
  const mine = myVotes[d.key], pct = workedPct(d), n = votes(d);
  // With 3+ votes the question becomes the score ("91% say it worked"); the buttons stay for voting.
  const q = n >= 3 ? `<span class="v-q v-score${pct < 40 ? ' low' : ''}">${pct}% say it worked</span>` : `<span class="v-q">${d.code ? 'Code worked?' : 'Deal worked?'}</span>`;
  return `<div class="vote" data-vote-deal="${esc(d.key)}">${q}
    <button type="button" class="v-btn" data-vote="worked" aria-pressed="${mine === 'worked'}" aria-label="It worked${d.worked ? `, ${d.worked} said so` : ''}">👍<span class="num">${d.worked || ''}</span></button>
    <button type="button" class="v-btn" data-vote="failed" aria-pressed="${mine === 'failed'}" aria-label="It didn't work${d.failed ? `, ${d.failed} said so` : ''}">👎<span class="num">${d.failed || ''}</span></button></div>`;
}
const redrawVotes = d => document.querySelectorAll(`[data-vote-deal="${CSS.escape(d.key)}"]`).forEach(el => { el.outerHTML = voteBox(d); });
let voteBusy = false;
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-vote]');
  if (!b || voteBusy) return;
  const key = b.closest('[data-vote-deal]').dataset.voteDeal, d = allDeals.find(x => x.key === key);
  if (!d) return;
  const was = myVotes[key], v = was === b.dataset.vote ? null : b.dataset.vote;
  const before = { worked: d.worked, failed: d.failed };
  // Show it straight away; the server's counts replace these when it answers.
  if (was) d[was] = Math.max(0, (d[was] || 0) - 1);
  if (v) d[v] = (d[v] || 0) + 1;
  if (v) myVotes[key] = v; else delete myVotes[key];
  redrawVotes(d);
  voteBusy = true;
  try {
    const r = await api('/api/deal-votes', { body: { id: visitorId(), deal: key, vote: v } });
    d.worked = r.worked; d.failed = r.failed; redrawVotes(d);
    if (v) toast(v === 'worked' ? 'Thanks! Glad it worked.' : 'Thanks for telling us. Other shoppers will see it.');
  } catch (err) {
    Object.assign(d, before); if (was) myVotes[key] = was; else delete myVotes[key]; redrawVotes(d);
    toast(err.message);
  } finally { voteBusy = false; }
});
async function loadMyVotes() {
  try { myVotes = (await api('/api/deal-votes?id=' + encodeURIComponent(visitorId()))).mine || {}; } catch { return; }
  allDeals.forEach(d => { if (myVotes[d.key]) redrawVotes(d); });
}
// Filter buttons above the deal cards. Each keeps the store or category you are in.
const DEAL_FILTERS = [
  ['all', 'All', () => true, null],
  ['ending', 'Ending soon', endingSoon, (x, y) => x.endsAt.localeCompare(y.endsAt)],
  ['new', 'New', isNew, (x, y) => y.addedOn.localeCompare(x.addedOn)],
  ['codes', 'Codes only', d => !!d.code, null],
  ['grabbed', 'Most grabbed', d => d.grabs > 0, (x, y) => y.grabs - x.grabs],
];
let dealFilter = 'all';
function filterDeals(list) {
  const [, , keep, order] = DEAL_FILTERS.find(f => f[0] === dealFilter) || DEAL_FILTERS[0];
  const out = list.filter(keep);
  if (order) out.sort(order);
  // Codes most shoppers say failed go last (sort is stable, so the order is otherwise kept).
  return out.sort((x, y) => lowRated(x) - lowRated(y));
}
function dealFilterChips(list) {
  return DEAL_FILTERS.map(([k, label, keep]) => {
    const n = k === 'all' ? list.length : list.filter(keep).length;
    return `<button type="button" class="chip${n ? '' : ' zero'}" data-deal-filter="${k}" aria-pressed="${dealFilter === k}">${label} <span class="n">${n}</span></button>`;
  }).join('');
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-deal-filter]');
  if (!b) return;
  dealFilter = b.dataset.dealFilter;
  renderDeals();
});
const dealCard = d => {
  const img = `<div class="img deal-img${d.image && d.imageKind === 'logo' ? ' logo' : ''}" data-name="${esc(d.store || d.title)}">${d.image
    ? `<img src="${esc(d.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : dealTileHtml(d.store || d.title)}</div>`;
  const ends = d.endsAt ? ` · ends ${esc(fmtDay(d.endsAt.slice(0, 10)))}` : '';
  const code = d.code ? `<span class="chip" title="Coupon code">${esc(d.code)}</span>` : '<span class="sub">No code needed</span>';
  const path = d.category ? `<div class="card-path">${esc(d.category === WHOLE ? 'Whole store sale' : catLabel(d.category, d.subCategory))}</div>` : '';
  return `<article class="lcard">${img}${shareDeal(d, 'icon-only on-img')}<div class="body">${path}<div class="t">${esc(d.title)}</div><div class="sub">${d.store ? sdot(d.store) + esc(d.store) : ''}${ends}</div>${trustLine(d)}<div class="row">${code}<a class="btn" href="${esc((d.url.startsWith('/api/') ? (window.CZ_API || '') : '') + d.url)}" target="_blank" rel="noopener sponsored" data-get-deal="${esc(d.store || '')}" data-deal-cat="${esc(d.category || '')}">Get deal</a></div>${voteBox(d)}</div></article>`;
};
// Deal cards are drawn only while Super Saver Deals is open, a page at a time: drawing all of them
// (over a thousand) on the home page made phones freeze while it loaded. More are added as you scroll.
const DEAL_PAGE = 48;
let dealPager = null;
function pagedGrid(grid, list, onDone) {
  if (dealPager) dealPager.disconnect();
  let shown = 0;
  const more = () => {
    grid.insertAdjacentHTML('beforeend', list.slice(shown, shown + DEAL_PAGE).map(dealCard).join(''));
    shown += DEAL_PAGE;
    if (shown >= list.length) { dealPager.disconnect(); if (onDone) onDone(); return; }
    dealPager.observe(grid.lastElementChild);
  };
  dealPager = new IntersectionObserver(entries => {
    if (!entries.some(e => e.isIntersecting)) return;
    dealPager.disconnect();
    more();
  }, { rootMargin: '800px 0px' });
  grid.innerHTML = '';
  more();
}
function renderDeals() {
  // route() calls this again when the tab opens.
  if ($('view-deals').hidden) return;
  const at = dealPlace();
  let list = allDeals, whole = [];
  if (at.store) list = allDeals.filter(d => d.store === at.store);
  else if (at.cat) {
    list = allDeals.filter(d => d.category === at.cat && (!at.sub || d.subCategory === at.sub));
    // Store-wide sales of the stores in this list also cover it, so they show underneath.
    const stores = new Set(list.map(d => d.store).filter(Boolean));
    if (at.cat !== WHOLE) whole = allDeals.filter(d => d.category === WHOLE && stores.has(d.store));
  }
  $('dealMenu').innerHTML = dealMenu();
  if (sheetKind === 'deals') renderSheet();
  $('dealCrumb').innerHTML = at.store ? crumbHtml([['All deals', '#deals'], ['Stores'], [at.store]])
    : at.cat ? crumbHtml([['All deals', '#deals'], [at.cat, '#deals/' + CzCat.slug(at.cat)], ...(at.sub ? [[at.sub]] : [])]) : '';
  // Link to the store's or category's own page (made by scripts/seo-pages.js for 3+ deals), which Google can index.
  const pageHref = list.length < 3 ? '' : at.store ? `/stores/${CzCat.slug(at.store.trim().replace(/\.in$/i, ''))}/`
    : at.cat && at.cat !== WHOLE && at.sub !== 'Other' ? `/deals/${CzCat.slug(at.cat)}/${at.sub ? CzCat.slug(at.sub) + '/' : ''}` : '';
  if (pageHref) $('dealCrumb').innerHTML += ` <a class="crumb-page" href="${pageHref}">All ${esc(at.store || at.sub || at.cat)} ${at.store ? 'coupons' : 'deals'} on one page →</a>`;
  $('dealHeading').textContent = at.store ? `${at.store} deals` : at.cat ? `${at.sub || at.cat} deals` : 'Number of deals now';
  $('dealShare').innerHTML = at.store ? shareStore(at.store, list) : '';
  $('dealShare').hidden = !at.store || !list.length;
  // Sub-category chips under a category.
  const subs = at.cat ? Object.entries((countByCat(allDeals)[at.cat] || { subs: {} }).subs) : [];
  $('dealSubs').hidden = !subs.length;
  $('dealSubs').innerHTML = subs.length ? `<a class="chip" href="#deals/${CzCat.slug(at.cat)}" aria-pressed="${!at.sub}">All ${esc(at.cat)}</a>` +
    subs.map(([n, k]) => `<a class="chip" href="#deals/${CzCat.slug(at.cat)}/${CzCat.slug(n)}" aria-pressed="${at.sub === n}">${esc(n)} <span class="n">${k}</span></a>`).join('') : '';
  // Whole-store sales sit under the list, so they show once the last page of deals is in.
  $('dealWhole').hidden = true;
  $('dealFilter').innerHTML = list.length ? dealFilterChips(list) : '';
  const shown = filterDeals(list);
  if (dealFilter !== 'all') whole = [];
  pagedGrid($('dealGrid'), shown, () => { $('dealWhole').hidden = !whole.length; });
  countUp($('dealCount'), list.length);
  $('dealEmpty').hidden = shown.length > 0;
  $('dealEmpty').textContent = list.length ? 'No deals match this filter here. Try All.' : at.cat || at.store ? 'No deals here right now. Try another category.' : 'No deals right now. Check back soon.';
  $('dealWholeGrid').innerHTML = whole.map(dealCard).join('');
}
// The offer banner beside the Super Saver Deals heading, if the owner has published one for today.
async function loadBanner() {
  const { banner } = await api('/api/banner');
  const box = $('offerBanner');
  box.hidden = !banner;
  box.closest('.deals-hero').classList.toggle('has-banner', !!banner);
  if (!banner) return;
  const img = box.querySelector('img');
  img.src = (window.CZ_API || '') + banner.image;
  img.alt = banner.alt || 'Offer';
  if (banner.link) {
    box.href = banner.link;
    if (/^https?:/.test(banner.link)) { box.target = '_blank'; box.rel = 'noopener sponsored'; }
  } else box.removeAttribute('href');
}
// Three of today's deals right under the home search box: the owner's own first, then the most grabbed,
// preferring deals with a coupon or a number in the title. Shown on phones (styles.css), so the first
// screen has a real offer on it.
function renderTopDeals() {
  const box = $('topDeals'); if (!box) return;
  const score = d => (d.own ? 1e6 : 0) + (d.grabs || 0) * 10 + (d.code ? 5 : 0) + (/\d+\s*%|₹\s*\d|rs\.?\s*\d|flat|buy\s*\d/i.test(d.title) ? 3 : 0);
  const seen = new Set();
  const pick = [...allDeals].filter(d => d.category !== WHOLE).sort((a, b) => score(b) - score(a))
    .filter(d => { const k = (d.store || '').toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 3);
  if (!pick.length) { box.hidden = true; return; }
  box.innerHTML = `<div class="td-head">🔥 Top deals today <a href="#deals">See all ${allDeals.length.toLocaleString('en-IN')} →</a></div>`
    + pick.map(d => `<a class="td" href="${esc((d.url.startsWith('/api/') ? (window.CZ_API || '') : '') + d.url)}" target="_blank" rel="noopener sponsored" data-get-deal="${esc(d.store || '')}" data-deal-cat="${esc(d.category || '')}">`
      + `<span class="td-store">${d.store ? sdot(d.store) + esc(d.store) : ''}</span><span class="td-t">${esc(d.title)}</span>`
      + `<span class="td-go">${d.code ? `Code <b>${esc(d.code)}</b> · ` : ''}Get deal ↗</span></a>`).join('');
  box.hidden = false;
}
async function loadDeals() {
  const data = await api('/api/deals');
  allDeals = data.deals;
  dealsLoaded = data.deals;
  renderDeals();
  renderTopDeals();
  loadMyVotes();
  loadCompareCounts(); renderCompare();
  if (location.hash.startsWith('#deals')) offerSpin();
}

/* ---------- Seller Catalog: live products from the GiaZoNest shop (public; Sync now is owner only) ---------- */
let sellerLoaded = false, catalog = { items: [] };
const scState = { q: '', sort: 'new' };
async function loadSeller(refresh = false) {
  sellerLoaded = true;
  $('scSync').innerHTML = '<span class="sub">Reading GiaZoNest…</span>';
  try {
    catalog = refresh ? await api('/api/admin/seller-catalog/refresh', { method: 'POST', headers: { 'X-Admin-Key': adminKey() } }) : await api('/api/seller-catalog');
  } catch (err) { catalog = { items: catalog.items || [], error: err.message }; sellerLoaded = false; }
  renderSeller();
}
// Seller names typed in capitals ("TWISTED IMLI CANDY") read better in title case. The seller's text isn't changed.
const tidy = s => (s && s === s.toUpperCase() && /[A-Z]{3}/.test(s) ? s.toLowerCase().replace(/(^|[\s(/&-])([a-z])/g, (m, a, b) => a + b.toUpperCase()) : s);
function sellerPlace() {
  const [a, b] = pick.seller;
  if (a === 'seller') return { seller: [...new Set(catalog.items.map(x => x.seller))].find(x => CzCat.slug(x) === b) || null };
  const counts = countByCat(catalog.items);
  const cat = a ? Object.keys(counts).find(n => CzCat.slug(n) === a) || null : null;
  const sub = cat && b ? Object.keys(counts[cat].subs).find(n => CzCat.slug(n) === b) || null : null;
  return { cat, sub };
}
function sellerMenu(close = false) {
  const at = sellerPlace(), items = catalog.items;
  const sellers = Object.entries(items.reduce((m, x) => { m[x.seller] = (m[x.seller] || 0) + 1; return m; }, {})).sort((x, y) => y[1] - x[1]);
  if (at.cat) menuOpen.seller.add('cat:' + at.cat);
  if (at.seller) menuOpen.seller.add('top:sellers');
  return CzCat.drawer({ title: 'Category', close, open: menuOpen.seller, dimEmpty: false,
    current: at.seller ? { top: 'sellers', val: at.seller } : at.cat ? { cat: at.cat, sub: at.sub } : { top: 'all' },
    top: [{ id: 'all', label: 'All products', icon: 'all', count: items.length },
      { id: 'sellers', label: 'By seller', icon: 'shop', rows: sellers.map(([n, k]) => ({ id: n, label: n, count: k })) }],
    cats: catRows(countByCat(items), { onlyUsed: true }) });
}
const agoMin = iso => { const m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
function renderSeller() {
  const items = catalog.items || [], at = sellerPlace();
  const sellers = new Set(items.map(x => x.seller)), cities = new Set(items.map(x => x.city).filter(Boolean));
  $('scSync').innerHTML = (catalog.syncedAt ? `<span class="live">Synced ${esc(agoMin(catalog.syncedAt))}</span>` : '')
    + `<span><b class="num">${items.length}</b> live product${items.length === 1 ? '' : 's'}</span><span><b class="num">${sellers.size}</b> seller${sellers.size === 1 ? '' : 's'}</span>`
    + (cities.size ? `<span><b class="num">${cities.size}</b> cit${cities.size === 1 ? 'y' : 'ies'}</span>` : '')
    + (adminKey() ? `<button type="button" class="btn btn-ghost small" id="scRefresh">${CzCat.icon('sync')} Sync now</button>` : '')
    + (catalog.error ? `<span class="err">${adminKey() ? `GiaZoNest could not be read: ${esc(catalog.error)}` : 'Some products may be out of date. Please check back soon.'}</span>` : '');
  $('scMenu').innerHTML = sellerMenu();
  if (sheetKind === 'seller') renderSheet();
  let list = items;
  if (at.seller) list = list.filter(x => x.seller === at.seller);
  if (at.cat) list = list.filter(x => x.category === at.cat && (!at.sub || x.subCategory === at.sub));
  const q = scState.q.toLowerCase();
  if (q) list = list.filter(x => [x.name, x.seller, x.city, x.category, x.subCategory, x.type].some(v => String(v || '').toLowerCase().includes(q)));
  const off = x => (x.price ? x.discount / x.price : 0);
  if (scState.sort === 'low') list = list.slice().sort((a, b) => a.sellingPrice - b.sellingPrice);
  if (scState.sort === 'off') list = list.slice().sort((a, b) => off(b) - off(a));
  if (scState.sort === 'sold') list = list.slice().sort((a, b) => b.sold - a.sold);
  $('scCrumb').innerHTML = crumbHtml([['Seller Catalog', '#seller'], ...(at.seller ? [[at.seller]] : at.cat ? [[at.cat, '#seller/' + CzCat.slug(at.cat)], ...(at.sub ? [[at.sub]] : [])] : [['All categories']])])
    + ` <span class="sub">· ${list.length} product${list.length === 1 ? '' : 's'}</span>`;
  const sc = Object.entries(items.reduce((m, x) => { m[x.seller] = (m[x.seller] || 0) + 1; return m; }, {}));
  $('scSellers').innerHTML = sc.length > 1 ? `<a class="chip" href="#seller" aria-pressed="${!at.seller}">All sellers</a>` + sc.map(([n, k]) => `<a class="chip" href="#seller/seller/${CzCat.slug(n)}" aria-pressed="${at.seller === n}">${CzCat.icon('shop', 'ci sm')}${esc(n)} <span class="n">${k}</span></a>`).join('') : '';
  const api0 = window.CZ_API || '';
  $('scGrid').innerHTML = list.map(x => {
    const pct = x.price && x.discount ? Math.round(x.discount * 100 / x.price) : 0;
    const fb = x.hasThumb ? `${api0}/api/seller-catalog/thumb/${encodeURIComponent(x.id)}` : '';
    return `<article class="lcard sc-card"><div class="img sc-img"><img src="${esc(x.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-fb="${esc(fb)}" data-tile="${esc(catStyle(x.category).c)}|${esc(iconOf(x.category))}">${pct ? `<span class="badge-off">${pct}% off</span>` : ''}</div>
      <div class="body"><div class="card-path">${esc(catLabel(x.category, x.subCategory, x.type))}</div><div class="t">${esc(tidy(x.name))}</div>
        <div class="price num">${inr(x.sellingPrice)}${x.discount ? ` <s class="strike">${inr(x.price)}</s>` : ''}</div>
        <div class="sub sc-seller">${CzCat.icon('shop', 'ci sm')}${esc(x.seller)}${x.city ? ' · ' + esc(x.city) : ''}</div>
        <div class="sub${x.stock <= 10 ? ' low' : ''}">${x.stock ? `${x.stock} in stock` : 'Out of stock'}${x.sold ? ` · ${x.sold} sold` : ''}</div>
        <div class="row"><a class="btn btn-brand small" href="${esc(`${api0}/api/go/seller/${encodeURIComponent(x.id)}`)}" target="_blank" rel="noopener" data-get-deal="GiaZoNest">View on GiaZoNest ${CzCat.icon('ext', 'ci sm')}</a></div></div></article>`;
  }).join('');
  renderBrochures();
  $('scEmpty').hidden = list.length > 0;
  $('scEmpty').textContent = items.length ? 'No products match. Try another category or word.' : catalog.error ? 'GiaZoNest could not be read just now. Try Sync now in a minute.' : 'No live products on GiaZoNest yet.';
}
// Premium sellers' e-Brochures: a row of covers above the products. Each opens GiaZoNest's flip book in a window.
function renderBrochures() {
  const api0 = window.CZ_API || '', at = sellerPlace(), q = scState.q.toLowerCase();
  let list = catalog.brochures || [];
  if (at.seller) list = list.filter(x => x.seller === at.seller);
  if (q) list = list.filter(x => [x.title, x.seller, x.city].some(v => String(v || '').toLowerCase().includes(q)));
  // The e-Brochure Design sample (shoes) always comes first, so anyone can see what the feature looks like.
  const demo = at.seller ? '' : `<button type="button" class="eb-card eb-demo" data-eb-demo>
      <span class="cv"><img src="/ebrochure-design/shoe-1.jpg" alt="" loading="lazy"></span>
      <span class="t">e-Brochure Design</span>
      <span class="sub">Sample · Step Up Shoes</span>
      <span class="sub">8 pages · see how it looks</span>
    </button><button type="button" class="eb-card eb-demo" data-eb-video>
      <span class="cv eb-play"><img src="/ebrochure-design/flipbook-video-poster.jpg" alt="" loading="lazy"></span>
      <span class="t">Flip book video</span>
      <span class="sub">The e-Brochure Design in slow motion</span>
      <span class="sub">40 seconds · watch the pages turn</span>
    </button>`;
  $('scBooks').hidden = !list.length && !demo;
  $('scBookList').innerHTML = demo + list.map(x => `<button type="button" class="eb-card" data-book="${esc(x.id)}">
      <span class="cv">${x.hasCover ? `<img src="${esc(`${api0}/api/seller-catalog/brochure-cover/${encodeURIComponent(x.id)}`)}" alt="" loading="lazy">` : CzCat.icon('shop')}</span>
      <span class="t">${esc(tidy(x.title))}</span>
      <span class="sub">${CzCat.icon('shop', 'ci sm')}${esc(x.seller)}${x.city ? ' · ' + esc(x.city) : ''}</span>
      <span class="sub">${x.pages} page${x.pages === 1 ? '' : 's'}${x.from != null ? ` · from ${inr(x.from)}` : ''}</span>
    </button>`).join('');
}
function openBrochure(id) {
  const x = (catalog.brochures || []).find(b => b.id === id);
  if (!x || !/^https:\/\//.test(x.embed)) return;
  $('ebTitle').textContent = tidy(x.title);
  $('ebSeller').textContent = `${x.seller}${x.city ? ', ' + x.city : ''}`;
  $('ebOpen').href = x.url;
  $('ebOpen').textContent = 'Open on GiaZoNest';
  $('ebFrame').src = x.embed;
  $('ebOverlay').hidden = false;
  $('ebClose').focus();
}
// The e-Brochure Design sample opens in the same window as a real e-Brochure.
function openBrochureDemo() {
  $('ebTitle').textContent = 'e-Brochure Design';
  $('ebSeller').textContent = 'Sample shoe catalog';
  $('ebOpen').href = '/ebrochure-design.html';
  $('ebOpen').textContent = 'Open full page';
  $('ebFrame').src = '/ebrochure-design.html?embed=1';
  $('ebOverlay').hidden = false;
  $('ebClose').focus();
}
// The slow-motion video of the sample flip book plays in the same window.
const EB_VIDEO = '/ebrochure-design/flipbook-slow-motion.mp4?v=2';
function openBrochureVideo() {
  $('ebTitle').textContent = 'Flip book video';
  $('ebSeller').textContent = 'e-Brochure Design in slow motion';
  $('ebOpen').href = EB_VIDEO;
  $('ebOpen').textContent = 'Open video link';
  $('ebFrame').hidden = true;
  const v = $('ebVideo');
  v.hidden = false; v.src = EB_VIDEO; v.play().catch(() => {});
  $('ebOverlay').hidden = false;
  $('ebClose').focus();
}
document.addEventListener('click', e => {
  const d = e.target.closest && e.target.closest('[data-eb-demo],[data-eb-video]');
  if (!d || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  if (d.hasAttribute('data-eb-video')) openBrochureVideo(); else openBrochureDemo();
});
function closeBrochure() {
  $('ebOverlay').hidden = true; $('ebFrame').src = 'about:blank'; $('ebFrame').hidden = false;
  const v = $('ebVideo'); v.pause(); v.removeAttribute('src'); v.load(); v.hidden = true;
}
$('scBookList').addEventListener('click', e => { const b = e.target.closest('[data-book]'); if (b) openBrochure(b.dataset.book); });
$('ebClose').addEventListener('click', closeBrochure);
$('ebOverlay').addEventListener('click', e => { if (e.target.id === 'ebOverlay') closeBrochure(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('ebOverlay').hidden) closeBrochure(); });

// A GiaZoNest photo that isn't published yet falls back to the saved thumbnail, then to a category tile.
document.addEventListener('error', e => {
  const img = e.target;
  if (img.tagName !== 'IMG' || !img.closest('.sc-img')) return;
  if (img.dataset.fb) { const u = img.dataset.fb; img.dataset.fb = ''; img.src = u; return; }
  const [color, ic] = (img.dataset.tile || '#5b6b66|tag').split('|');
  const box = img.parentElement;
  box.classList.add('tile'); box.style.background = color;
  img.replaceWith(Object.assign(document.createElement('span'), { innerHTML: CzCat.icon(ic) }));
}, true);
$('scQ').addEventListener('input', e => { scState.q = e.target.value.trim(); renderSeller(); });
$('scSort').addEventListener('change', e => { scState.sort = e.target.value; renderSeller(); });
$('scSync').addEventListener('click', e => { if (e.target.closest('#scRefresh')) loadSeller(true); });

/* ---------- Comparezo tab: category icons under the search, and the full menu ---------- */
let compareCounts = {};
function compareMenu(close = false) {
  if (state.cat) menuOpen.compare.add('cat:' + state.cat);
  const total = Object.values(compareCounts).reduce((a, o) => a + o.n, 0);
  return CzCat.drawer({ title: 'Category', close, open: menuOpen.compare,
    current: state.cat ? { cat: state.cat, sub: state.sub } : { top: 'all' },
    top: [{ id: 'all', label: 'All deals', icon: 'all', count: total }], cats: catRows(compareCounts) });
}
function renderStrip() {
  $('catStrip').innerHTML = `<button type="button" class="cs-btn" data-open-menu="compare">${CzCat.icon('all')}<span>All categories</span></button>`
    + categories.map(c => `<a class="cs-btn${(compareCounts[c.name] || {}).n ? '' : ' zero'}" href="#compare${state.cat === c.name ? '' : '/' + CzCat.slug(c.name)}" aria-pressed="${state.cat === c.name}">${CzCat.icon(c.icon)}<span>${esc(c.name)}</span></a>`).join('');
}
function setCompareCategory([a, b] = []) {
  const c = a ? categories.find(x => CzCat.slug(x.name) === a) : null;
  const sb = c && b ? c.subcategories.find(x => CzCat.slug(x.name) === b) : null;
  const cat = c ? c.name : null, sub = sb ? sb.name : null;
  if (cat === state.cat && sub === state.sub) { renderStrip(); return; }
  Object.assign(state, { cat, sub, type: null });
  renderStrip();
  if (booted) renderCompare();
}
let booted = false;
function loadCompareCounts() {
  compareCounts = countByCat(allDeals);
  renderStrip();
}
/* ---------- Deal count: counts up 1, 2, 3 … to the total ---------- */
// Runs from the number on screen (0 on first load) to the new total in about 1.2 s, fast at first and
// slowing near the end, so big totals don't take ages. People who ask for less motion see the total at once.
const fmtCount = n => n.toLocaleString('en-IN');
function countUp(el, to) {
  cancelAnimationFrame(el._czCount || 0);
  const from = Number(el.dataset.n || 0);
  el.dataset.n = to;
  el.setAttribute('aria-label', fmtCount(to));
  const still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (still || from === to || document.hidden) { el.textContent = fmtCount(to); return; }
  const ms = Math.min(1600, 600 + Math.abs(to - from) * 2), t0 = performance.now();
  const step = now => {
    const p = Math.min(1, (now - t0) / ms), eased = 1 - Math.pow(1 - p, 3);
    el.textContent = fmtCount(Math.round(from + (to - from) * eased));
    if (p < 1) el._czCount = requestAnimationFrame(step);
  };
  el._czCount = requestAnimationFrame(step);
}

/* ---------- Linezo: trends ---------- */
const lz = { days: 30, category: '' };
async function loadTrends() {
  document.querySelectorAll('#lzRange button').forEach(b => b.setAttribute('aria-pressed', Number(b.dataset.days) === lz.days));
  const p = new URLSearchParams({ days: lz.days });
  if (lz.category) p.set('category', lz.category);
  let t;
  try { t = await api('/api/trends?' + p, { headers: { 'X-Admin-Key': adminKey() } }); }
  catch (err) {
    $('lzKpis').innerHTML = `<div class="empty">Linezo is only for the owner. ${esc(err.message)} Enter the admin key again on the <a href="/products.html">Add deals</a> page.</div>`;
    linezoLoaded = false;
    return;
  }
  renderKpis(t); renderChart(t); renderBars(t); renderTop(t);
}
function delta(v) {
  if (v === null) return '<span class="sub">No earlier data</span>';
  const up = v >= 0;
  return `<span class="delta ${up ? 'up' : 'down'}">${up ? '▲' : '▼'} ${Math.abs(v)}%</span> <span class="sub">vs previous ${lz.days} days</span>`;
}
function renderKpis(t) {
  const best = t.byStore[0], cat = t.byCategory[0], share = r => r && t.totals.units ? Math.round(r.units / t.totals.units * 100) + '% of clicks' : '';
  $('lzKpis').innerHTML = `
    <div class="kpi"><div class="eyebrow">Clicks</div><div class="v num">${t.totals.units.toLocaleString('en-IN')}</div>${delta(t.totals.unitsChangePct)}</div>
    <div class="kpi"><div class="eyebrow">Deals clicked</div><div class="v num">${(t.totals.dealsClicked || 0).toLocaleString('en-IN')}</div><span class="sub">different deals</span></div>
    <div class="kpi"><div class="eyebrow">Top store</div><div class="v" style="font-size:22px;display:flex;align-items:center">${best ? sdot(best.store) + esc(best.store) : '–'}</div><span class="sub">${share(best)}</span></div>
    <div class="kpi"><div class="eyebrow">Top category</div><div class="v" style="font-size:22px">${cat ? esc(cat.category) : '–'}</div><span class="sub">${share(cat)}</span></div>`;
  $('lzRangeLbl').textContent = `${fmtDay(t.from)} to ${fmtDay(t.to)}${t.category ? ' · ' + t.category : ''}`;
}
function fmtDay(s) { return new Date(s + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }); }
function niceMax(v) { if (v <= 5) return 5; const p = 10 ** Math.floor(Math.log10(v)); const m = v / p; return (m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; }
function renderChart(t) {
  const W = 900, H = 280, L = 44, R = 14, T = 14, B = 30;
  const data = t.daily, max = niceMax(Math.max(1, ...data.map(d => d.units)));
  const x = i => L + (data.length === 1 ? 0 : i * (W - L - R) / (data.length - 1));
  const y = v => T + (1 - v / max) * (H - T - B);
  // 7-day moving average to show the trend through daily noise
  const avg = data.map((_, i) => { const s = data.slice(Math.max(0, i - 6), i + 1); return s.reduce((a, d) => a + d.units, 0) / s.length; });
  const line = (arr) => arr.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join(' ');
  const units = data.map(d => d.units);
  const ticks = [0, 1, 2, 3, 4, 5].map(k => (k * max) / 5);
  const step = Math.ceil(data.length / 6);
  const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Get deal clicks per day, ${fmtDay(t.from)} to ${fmtDay(t.to)}">
    ${ticks.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)" stroke-width="1"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${Math.round(v)}</text>`).join('')}
    ${data.map((d, i) => i % step === 0 || i === data.length - 1 ? `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${fmtDay(d.day)}</text>` : '').join('')}
    <path d="${line(units)} L${x(data.length - 1)} ${y(0)} L${x(0)} ${y(0)}Z" fill="var(--brand-soft)"/>
    <path d="${line(units)}" fill="none" stroke="var(--brand)" stroke-width="1.5" opacity=".55"/>
    <path d="${line(avg)}" fill="none" stroke="var(--marigold)" stroke-width="3" stroke-linejoin="round"/>
    <circle cx="${x(data.length - 1)}" cy="${y(avg[avg.length - 1])}" r="5" fill="var(--marigold)"/>
    <rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" id="lzHit"/>
  </svg><div class="tip" hidden></div>
  <div class="sub" style="display:flex;gap:16px;margin-top:6px;flex-wrap:wrap"><span><span class="sdot" style="background:var(--brand)"></span>Daily clicks</span><span><span class="sdot" style="background:var(--marigold)"></span>7-day average</span></div>`;
  $('lzChart').innerHTML = svg;
  const hit = $('lzChart').querySelector('#lzHit'), tip = $('lzChart').querySelector('.tip'), el = $('lzChart').querySelector('svg');
  hit.addEventListener('mousemove', e => {
    const rect = el.getBoundingClientRect(), sx = (e.clientX - rect.left) * W / rect.width;
    const i = Math.max(0, Math.min(data.length - 1, Math.round((sx - L) / ((W - L - R) / Math.max(1, data.length - 1)))));
    tip.hidden = false; tip.style.left = (x(i) * rect.width / W) + 'px'; tip.style.top = (y(units[i]) * rect.height / H) + 'px';
    tip.textContent = `${fmtDay(data[i].day)}: ${units[i]} click${units[i] === 1 ? '' : 's'}`;
  });
  hit.addEventListener('mouseleave', () => (tip.hidden = true));
}
function bars(rows, key, label) {
  const total = rows.reduce((a, r) => a + r.units, 0) || 1, max = Math.max(1, ...rows.map(r => r.units));
  return rows.map(r => `<div class="bar-row"><div class="name">${label(r)}</div><div class="bar"><span style="width:${(r.units / max * 100).toFixed(1)}%"></span></div><div class="num r">${Math.round(r.units / total * 100)}%</div></div>`).join('') || '<p class="sub">No clicks in this range yet.</p>';
}
function renderBars(t) {
  $('lzStores').innerHTML = bars(t.byStore, 'store', r => sdot(r.store) + esc(r.store));
  $('lzCats').innerHTML = bars(t.byCategory, 'category', r => esc(r.category));
}
function renderTop(t) {
  $('lzTop').innerHTML = t.topProducts.map((p, i) => `<tr><td class="num">${i + 1}</td><td><strong>${esc(p.name)}</strong>${p.deal ? '' : ' <span class="sub">(old product Buy click)</span>'}</td><td>${p.store ? sdot(p.store) + esc(p.store) : '<span class="sub">–</span>'}</td><td>${esc(p.category || '')}</td><td class="r num">${p.units.toLocaleString('en-IN')}</td></tr>`).join('')
    || '<tr><td colspan="5" class="sub">No clicks in this range yet.</td></tr>';
}
$('lzRange').addEventListener('click', e => { const b = e.target.closest('[data-days]'); if (b) { lz.days = Number(b.dataset.days); loadTrends(); } });
$('lzCat').addEventListener('change', e => { lz.category = e.target.value; loadTrends(); });

/* ---------- Linezo: deal changes (added / paused / removed per day) ---------- */
const DC_LABEL = { added: 'Added', back: 'Back (un-paused)', paused: 'Paused or removed', expired: 'Expired (end date)', deleted: 'Deleted by you' };
const dc = { day: '', span: 1, filter: '', data: null };
const isoDay = d => d.toISOString().slice(0, 10);
const shiftDay = (s, n) => isoDay(new Date(Date.parse(s + 'T00:00:00Z') + n * 86400000));
async function loadDealChanges(check = false) {
  document.querySelectorAll('#dcRange button').forEach(b => b.setAttribute('aria-pressed', Number(b.dataset.span) === dc.span));
  const p = new URLSearchParams({ to: dc.day || '', from: dc.day ? shiftDay(dc.day, 1 - dc.span) : '' });
  if (check) p.set('check', '1');
  try { dc.data = await api('/api/admin/deal-changes?' + p, { headers: { 'X-Admin-Key': adminKey() } }); }
  catch (err) { $('dcRows').innerHTML = `<tr><td colspan="7" class="sub">${esc(err.message)}</td></tr>`; return; }
  const r = dc.data;
  if (!dc.day) { dc.day = r.to; if (dc.span > 1) return loadDealChanges(); }
  $('dcDay').value = dc.day; $('dcDay').max = r.today;
  $('dcNext').disabled = dc.day >= r.today;
  const c = r.counts;
  $('dcKpis').innerHTML = `
    <div class="kpi"><div class="eyebrow">Added</div><div class="v num">${c.added}</div><span class="sub">new deals</span></div>
    <div class="kpi"><div class="eyebrow">Paused or removed</div><div class="v num">${c.paused}</div><span class="sub">by the network, before the end date</span></div>
    <div class="kpi"><div class="eyebrow">Back</div><div class="v num">${c.back}</div><span class="sub">un-paused again</span></div>
    <div class="kpi"><div class="eyebrow">Expired or deleted</div><div class="v num">${c.expired + c.deleted}</div><span class="sub">end date passed, or you deleted it</span></div>`;
  $('dcDays').innerHTML = r.recentDays.length ? '<span class="sub">Days with changes:</span>' + r.recentDays.slice(0, 10).map(d =>
    `<button class="chip" data-day="${d.day}" aria-pressed="${dc.span === 1 && d.day === dc.day}">${fmtDay(d.day)} <span class="n">+${d.added} −${d.removed}</span></button>`).join('') : '';
  const live = Object.entries(r.liveNow).map(([n, k]) => `${esc(n)} ${k}`).join(' · ');
  const starts = Object.values(r.trackingSince).sort(), since = starts[0];
  const later = Object.entries(r.trackingSince).filter(([, d]) => d > since).map(([n, d]) => `${esc(n)} since ${fmtDay(d)}`).join(', ');
  $('dcNote').innerHTML = (live ? `Live now: ${live}. ` : '') + (since ? `Tracking since ${fmtDay(since)}; deals that were already there that day are not counted as added. ` : '')
    + (later ? `Connected later: ${later} (its deals count as added that day). ` : '')
    + 'The networks only list active deals, so a paused deal and a removed one look the same. The site notices changes when it is opened, so a change made while nobody visited is dated the next day someone does.';
  renderDealChanges();
}
const dcRows = () => (dc.data ? dc.data.rows : []).filter(x => !dc.filter || (dc.filter === 'added' ? ['added', 'back'].includes(x.change) : !['added', 'back'].includes(x.change)));
function renderDealChanges() {
  document.querySelectorAll('#dcFilter [data-f]').forEach(b => b.setAttribute('aria-pressed', b.dataset.f === dc.filter));
  document.querySelector('.dc-table').classList.toggle('one-day', dc.span === 1);
  $('dcRows').innerHTML = dcRows().map(x => `<tr><td class="num day">${fmtDay(x.day)}</td><td><span class="dc-tag ${x.change}">${DC_LABEL[x.change] || x.change}</span></td>
    <td class="deal"><strong>${esc(x.title)}</strong></td><td class="net">${esc(x.network)}</td><td>${x.store ? sdot(x.store) + esc(x.store) : ''}</td><td>${esc(x.code || '')}</td><td class="num">${x.endsAt ? fmtDay(x.endsAt) : ''}</td></tr>`).join('')
    || `<tr><td colspan="7" class="sub">No deals were added, paused or removed ${dc.span === 1 ? 'on this day' : 'in these days'}.</td></tr>`;
}
$('dcRange').addEventListener('click', e => { const b = e.target.closest('[data-span]'); if (b) { dc.span = Number(b.dataset.span); loadDealChanges(); } });
$('dcDay').addEventListener('change', e => { if (e.target.value) { dc.day = e.target.value; loadDealChanges(); } });
$('dcPrev').addEventListener('click', () => { dc.day = shiftDay(dc.day, -1); loadDealChanges(); });
$('dcNext').addEventListener('click', () => { dc.day = shiftDay(dc.day, 1); loadDealChanges(); });
$('dcDays').addEventListener('click', e => { const b = e.target.closest('[data-day]'); if (b) { dc.day = b.dataset.day; dc.span = 1; loadDealChanges(); } });
$('dcFilter').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (b) { dc.filter = b.dataset.f; renderDealChanges(); } });
$('dcJump')?.addEventListener('click', e => { e.preventDefault(); $('deal-changes').scrollIntoView({ behavior: 'smooth' }); });
$('dcExcel').addEventListener('click', () => {
  const r = dc.data; if (!r) return;
  const rows = [['Day', 'Change', 'Deal', 'Affiliate network', 'Store', 'Code', 'Ends', 'Noticed at (India time)'],
    ...dcRows().map(x => [x.day, DC_LABEL[x.change] || x.change, x.title, x.network, x.store, x.code || '', x.endsAt || '',
      new Date(x.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })])];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(Sheet.writeXlsx(rows, 'Deal changes', [12, 20, 50, 18, 18, 14, 12, 22]));
  a.download = `comparezo-deal-changes-${r.from === r.to ? r.to : r.from + '-to-' + r.to}.xlsx`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
});

/* ---------- Categories (edited at run time on /categories.html) ---------- */
let categories = [];
const subsOf = name => (categories.find(c => c.name === name) || { subcategories: [] }).subcategories;
const subNames = name => subsOf(name).map(s => s.name);
const typesOf = (name, sub) => (subsOf(name).find(s => s.name === sub) || { types: [] }).types.map(t => t.name);
const opt = (v, label = v) => `<option value="${esc(v)}">${esc(label)}</option>`;
async function loadCategories(preloaded) {
  const fresh = preloaded || await api('/api/categories');
  if (JSON.stringify(fresh) === JSON.stringify(categories)) return false;
  categories = fresh;
  // Keep what the user picked if it still exists.
  if (state.cat && !categories.some(c => c.name === state.cat)) { state.cat = null; state.sub = null; }
  if (state.sub && !subNames(state.cat).includes(state.sub)) state.sub = null;
  if (state.type && !typesOf(state.cat, state.sub).includes(state.type)) state.type = null;
  const lzc = $('lzCat').value;
  $('lzCat').innerHTML = opt('', 'All categories') + categories.map(c => opt(c.name)).join('');
  if (categories.some(c => c.name === lzc)) $('lzCat').value = lzc; else lz.category = '';
  return true;
}
// Pick up category changes made elsewhere without a page reload.
window.addEventListener('focus', () => loadCategories().then(changed => { if (changed) { loadCompareCounts(); renderCompare(); } }).catch(() => {}));

/* ---------- Boot ---------- */
(async () => {
  // The gate stays down until the server is awake (gate.js); its categories answer is reused here.
  await loadCategories(await window.czReady);
  route();
  booted = true;
  renderCompare();
  await Promise.all([loadDeals(), loadNewArrivals().catch(() => {}), loadBanner().catch(() => {})]);
  window.czOpenGate();
})().catch(err => {
  $('detail').innerHTML = `<div class="empty">Could not load data: ${esc(err.message)}. Is the server running?</div>`;
  window.czOpenGate(`The shop could not open: ${err.message}. Please refresh the page.`);
});
})();
