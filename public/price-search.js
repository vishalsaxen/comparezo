// "Compare prices for any product" on the Comparezo tab: the shopper types a product and sees each
// store's price, cheapest first, with Buy links (server/price-search.js does the searching and limits).
(() => {
const form = document.getElementById('psForm');
if (!form) return;
const API = window.CZ_API || '';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rs = n => '₹' + Number(n).toLocaleString('en-IN');
const ago = iso => {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  return m < 2 ? 'just now' : m < 60 ? `${m} minutes ago` : m < 120 ? 'an hour ago' : m < 1440 ? `${Math.round(m / 60)} hours ago` : `${Math.round(m / 1440)} days ago`;
};
let busy = false;

function chips(list, label) {
  $('psPopular').innerHTML = list && list.length
    ? `<span class="sub">${esc(label)}</span>${list.map(q => `<button type="button" class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join('')}` : '';
}
function loadPopular() {
  fetch(API + '/api/price-search/popular').then(r => r.ok ? r.json() : null).then(d => { if (d && !$('psOut').innerHTML) chips(d.popular, 'Popular:'); }).catch(() => {});
}

// Super Saver Deals that match the search, shown above the store prices.
function dealsHtml(d) {
  const list = d.deals || [];
  if (!list.length) return '';
  const href = u => (/^https?:/.test(u) ? u : API + u);
  return `<div class="ps-deals">
    <div class="eyebrow">On Comparezo: Super Saver Deals</div>
    <ul>${list.map(x => `<li>
      <span class="ps-img">${x.image ? `<img src="${esc(x.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}</span>
      <span class="ps-info"><b>${esc(x.store)}</b>${x.code ? ` <span class="ps-badge exact">Code ${esc(x.code)}</span>` : ''}<span class="sub ps-t">${esc(x.title)}</span></span>
      <a class="btn btn-brand small" href="${esc(href(x.url))}" target="_blank" rel="noopener sponsored" data-get-deal="${esc(x.store)}">Get deal ↗</a>
    </li>`).join('')}</ul>
    ${d.dealsOnly ? `<div class="ps-more"><span class="sub">Want to see every store's price too?</span> <button type="button" class="btn btn-ghost small" data-q="${esc(d.q)}" data-live="1">Check every store</button></div>` : ''}
  </div>`;
}

function render(d) {
  if (d.limited) {
    $('psOut').innerHTML = dealsHtml(d) + `<div class="ps-note">Today's live price searches are used up. Please try again tomorrow${d.popular && d.popular.length ? ', or pick a product other shoppers checked recently:' : '.'}</div>`;
    chips(d.popular, 'Recently checked:');
    return;
  }
  if (d.dealsOnly) { $('psOut').innerHTML = dealsHtml(d); return; }
  const rows = d.results || [];
  if (d.notProduct) {
    $('psOut').innerHTML = dealsHtml(d) + `<div class="ps-note">Type the product you want to buy, for example “boAt Airdopes 141” or “phone under 15000”.</div>`;
    return;
  }
  if (d.unavailable) {
    $('psOut').innerHTML = dealsHtml(d) + `<div class="ps-note">The store price check isn't answering right now. Please try again in a few minutes.</div>`;
    return;
  }
  if (!rows.length) {
    $('psOut').innerHTML = dealsHtml(d) + `<div class="ps-note">No store prices found for “${esc(d.q)}”${d.maxPrice ? ` under ${rs(d.maxPrice)}` : ''}. Check the spelling, or try fewer words${d.suggest ? `, for example <button type="button" class="linkish" data-q="${esc(d.suggest)}">${esc(d.suggest)}</button>` : ''}.</div>`;
    return;
  }
  const priced = rows.filter(r => r.price);
  const best = rows.find(r => r.id === d.best) || priced[0] || rows[0];
  const go = r => `${API}/api/go/price/${encodeURIComponent(d.key)}/${r.id}`;
  const exactN = rows.filter(r => r.match === 'exact').length;
  const searched = d.searched || d.maxPrice
    ? `<div class="ps-searched sub">Searched stores for <b>${esc(d.searched || d.q)}</b>${d.maxPrice ? ` under ${rs(d.maxPrice)}` : ''}${d.overCap ? ` · ${d.overCap} pricier listing${d.overCap === 1 ? '' : 's'} left out` : ''}</div>` : '';
  $('psOut').innerHTML = dealsHtml(d) + searched + `
    <div class="ps-best">
      ${best.image ? `<img src="${esc(best.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
      <div class="ps-best-txt">
        <div class="eyebrow">Lowest price${best.match === 'exact' ? '' : ' (close match)'}</div>
        <div class="ps-best-price">${best.price ? rs(best.price) : 'See price'} <span class="sub">at</span> ${esc(best.store)}</div>
        <div class="sub ps-t">${esc(best.title)}</div>
      </div>
      <a class="btn btn-brand" href="${esc(go(best))}" target="_blank" rel="noopener sponsored" data-get-deal="${esc(best.store)}">Buy at ${esc(best.store)} ↗</a>
    </div>
    ${d.summary ? `<p class="ps-summary"><span class="ps-ai" title="Written by Comparezo's AI from the prices below">✨ AI pick</span> ${esc(d.summary)}</p>` : ''}
    <div class="ps-meta sub">${d.stores} store${d.stores === 1 ? '' : 's'}, best listing each · ${exactN ? `${exactN} exact match${exactN === 1 ? '' : 'es'}` : 'no exact match, showing close ones'} · checked ${esc(ago(d.checkedAt))}${d.stale ? ' (today\'s live searches are used up, so this is an earlier check)' : ''}</div>
    <div class="ps-actions"${best.price ? "" : " hidden"}>
      <form class="ps-alert" id="psAlert" novalidate>
        <label for="psEmail">🔔 <b>Get an email when it drops below ${rs(best.price)}</b></label>
        <span class="ps-alert-row"><input id="psEmail" type="email" placeholder="you@example.com" autocomplete="email" required maxlength="120"><button class="btn btn-ghost small" type="submit">Alert me</button></span>
        <span class="sub" id="psAlertMsg">One email at most every few days. Stop any time.</span>
      </form>
      ${window.czShare ? `<a class="wa-btn" href="${esc(window.czShare(`${d.q}: ${rs(best.price)} at ${best.store}, cheapest of ${d.stores} store${d.stores === 1 ? '' : 's'}. Compare every store's price on Comparezo:`, `https://comparezo.giazonest.com/?q=${encodeURIComponent(d.q)}&utm_source=whatsapp&utm_medium=share#compare`))}" target="_blank" rel="noopener" data-share="price" data-share-id="${esc(d.q)}">${window.czWaIcon}<span>Share on WhatsApp</span></a>` : ''}
    </div>
    <ol class="ps-list">${rows.map(r => `<li class="${r.id === best.id ? 'is-best' : ''}">
      <span class="ps-img">${r.image ? `<img src="${esc(r.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}</span>
      <span class="ps-info"><b>${esc(r.store)}</b> <span class="ps-badge ${r.match}">${r.match === 'exact' ? 'Exact match' : r.match === 'web' ? 'From Google' : 'Close match'}</span>${r.why ? ` <span class="sub">${esc(r.why)}</span>` : ''}<span class="sub ps-t">${esc(r.title)}</span></span>
      <span class="ps-price">${r.price ? `<b>${rs(r.price)}</b>${r.mrp ? `<s class="sub">${rs(r.mrp)}</s>` : ''}` : '<span class="sub">Price on store</span>'}</span>
      <a class="btn btn-ghost small" href="${esc(go(r))}" target="_blank" rel="noopener sponsored" data-get-deal="${esc(r.store)}">${r.price ? 'Buy' : 'See price'} ↗</a>
    </li>`).join('')}</ol>
    <p class="sub ps-foot">Prices from Google Shopping India, Google search and store feeds; the AI pick is written from these prices. The store's own page has the final price, delivery and offers. Comparezo may earn a commission when you buy.</p>`;
}

// Price-drop alert: the server checks the product about once a day and emails when it gets cheaper.
let lastQ = '';
document.getElementById('priceSearch').addEventListener('submit', async e => {
  if (e.target.id !== 'psAlert') return;
  e.preventDefault();
  const msg = $('psAlertMsg'), email = $('psEmail').value.trim(), btn = e.target.querySelector('button');
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) { msg.textContent = 'Please type a valid email address.'; return; }
  btn.disabled = true; msg.textContent = 'Saving…';
  try {
    const r = await fetch(API + '/api/alerts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, q: lastQ }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { msg.textContent = d.error || 'Could not save the alert. Please try again.'; btn.disabled = false; return; }
    msg.textContent = d.already ? (d.status === 'on' ? 'You already have this alert. We\'ll email you when it drops.' : 'Check your inbox: we sent a link to turn this alert on.')
      : d.mailed ? 'Almost done: open the email we just sent and tap "Yes, turn on my alert".' : 'Saved. We\'ll email you a link to turn it on shortly.';
    $('psEmail').disabled = true;
    if (window.gtag) window.gtag('event', 'price_alert_signup', { search_term: lastQ });
  } catch { msg.textContent = 'Could not reach Comparezo. Please try again.'; btn.disabled = false; }
});

async function run(q, live = false) {
  q = String(q || '').trim();
  if (!q || busy) return;
  $('psQ').value = q;
  busy = true; $('psGo').disabled = true;
  chips([], '');
  const t0 = Date.now();
  const tick = () => { $('psOut').innerHTML = `<div class="ps-note ps-loading">Checking store prices for “${esc(q)}”… ${Math.round((Date.now() - t0) / 1000)} s</div>`; };
  tick(); const timer = setInterval(tick, 1000);
  const ctl = new AbortController(), stop = setTimeout(() => ctl.abort(), 90000);
  try {
    const r = await fetch(`${API}/api/price-search?q=${encodeURIComponent(q)}${live ? '&live=1' : ''}`, { signal: ctl.signal });
    const d = await r.json().catch(() => ({}));
    clearInterval(timer);
    if (!r.ok) { $('psOut').innerHTML = `<div class="ps-note">${esc(d.error || 'Something went wrong. Please try again.')}</div>`; return; }
    lastQ = d.q || q;
    render(d);
    if (window.gtag) window.gtag('event', 'price_search', { search_term: q, results: (d.results || []).length, cached: !!d.cached });
  } catch (e) {
    clearInterval(timer);
    $('psOut').innerHTML = `<div class="ps-note">${e.name === 'AbortError' ? 'The stores took too long to answer. Please try again.' : 'Could not reach Comparezo. Check your connection and try again.'}</div>`;
  } finally { clearTimeout(stop); busy = false; $('psGo').disabled = false; }
}

form.addEventListener('submit', e => { e.preventDefault(); run($('psQ').value); });
document.getElementById('priceSearch').addEventListener('click', e => {
  const b = e.target.closest('[data-q]'); if (b) run(b.dataset.q, b.dataset.live === '1');
});
// A shared link (?q=...) opens the search straight away.
const shared = new URLSearchParams(location.search).get('q');
if (shared) {
  run(shared.slice(0, 100));
  setTimeout(() => document.getElementById('priceSearch').scrollIntoView({ behavior: 'smooth', block: 'start' }), 400);
} else loadPopular();
})();
