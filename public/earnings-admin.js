// Owner's Earnings page: one row per affiliate network, plus a form to type in earnings
// for networks with no earnings API. Uses the same admin key as Add products and Linezo.
(() => {
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SYMBOL = { INR: '₹', USD: '$', EUR: '€' };
const fmt = (n, cur = 'INR') => n == null ? '—' : (SYMBOL[cur] || cur + ' ') + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const monthName = m => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo - 1, 1)).toLocaleString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' }); };
const keyStore = {
  get() { try { return localStorage.getItem('cz-admin-key') || ''; } catch { return ''; } },
  set(v) { try { localStorage.setItem('cz-admin-key', v); } catch { /* private mode */ } },
  clear() { try { localStorage.removeItem('cz-admin-key'); } catch { /* private mode */ } },
};
let key = keyStore.get(), report = null, netDays = 30, netReports = null, dealDays = 30, dealStats = null, dealNewestFirst = true;

let toastTimer;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 3200); }
async function call(method, url, body) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Admin-Key': key }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error((data.errors || []).join(' ') || data.error || 'Request failed'), { status: r.status });
  return data;
}

function locked(msg) {
  $('board').hidden = true; $('controls').hidden = true; $('keyForm').hidden = false;
  $('keyStatus').textContent = msg || '';
}

function status(n) {
  if (n.id === 'extrape') return ['No API', 'muted'];
  if (n.id === 'amazon') return n.connected ? ['Links connected', 'good'] : ['Type it in', 'muted'];
  if (n.id === 'meesho') return ['Type it in', 'muted'];
  if (n.id === 'vcommission') return n.connected ? ['Links connected', 'good'] : ['Not connected', 'muted'];
  if (n.id === 'earnkaro') return n.connected ? ['Links connected', 'good'] : ['Not connected', 'muted'];
  if (n.id === 'inrdeals') return n.connected ? ['Links set, type it in', 'good'] : ['Type it in', 'muted'];
  if (n.id === 'affalliances') return n.connected ? ['Links set, no API', 'good'] : ['No API, type it in', 'muted'];
  if (!n.connected) return ['Not connected', 'muted'];
  return n.apiError ? ['Connected, report failed', 'warn'] : ['Connected', 'good'];
}

function cell(label, f, part, cur) {
  return `<div class="earn-fig"><span class="sub">${label}</span><span class="num">${f ? fmt(f[part], cur) : '—'}</span></div>`;
}

function render() {
  const r = report, t = r.totals;
  $('kpis').innerHTML = [
    ['This month, pending', t.thisMonth.pending], ['This month, confirmed', t.thisMonth.confirmed],
    ['All time, confirmed', t.total.confirmed], ['All time, paid to you', t.total.paid],
  ].map(([l, v]) => `<div class="kpi"><div class="sub">${l}</div><div class="v num">${fmt(v)}</div></div>`).join('');
  $('totalsNote').textContent = `This month is ${monthName(r.month)} (India time). Totals add up rupee amounts only` +
    (r.notInTotals.length ? `; ${r.notInTotals.join(', ')} reported in another currency and is not included.` : '.');

  $('networks').innerHTML = r.networks.map(n => {
    const [label, tone] = status(n);
    const cur = n.figures ? n.figures.currency : 'INR';
    const src = n.source === 'api' ? '<span class="pill good">From API</span>' : n.source === 'manual' ? '<span class="pill">Typed in</span>' : '';
    const notes = [
      n.apiError ? `<p class="sub warn-text">${esc(n.apiError)}${n.entries.length ? ' Showing your typed-in numbers instead.' : ''}</p>` : '',
      n.source === 'api' && n.apiNote ? `<p class="sub">${esc(n.apiNote)}</p>` : '',
      !n.figures ? `<p class="sub">${esc(n.auto ? (n.connected ? 'No earnings reported yet.' : n.how + ' Its keys are not on the server yet, so type the numbers in for now.') : n.how)}</p>` : '',
    ].join('');
    return `<article class="panel pad earn-row">
      <div class="earn-name">
        <h3>${esc(n.name)}</h3>
        <div class="earn-tags"><span class="pill ${tone}">${label}</span>${src}</div>
        <div class="earn-tags"><a class="btn btn-ghost small" href="${esc(n.dashboard)}" target="_blank" rel="noopener">Open dashboard ↗</a>
        <button type="button" class="btn btn-ghost small" data-enter="${n.id}">Type in</button></div>
      </div>
      <div class="earn-figs">
        <div class="earn-grp"><div class="eyebrow">This month</div><div class="earn-trio">${cell('Pending', n.figures && n.figures.thisMonth, 'pending', cur)}${cell('Confirmed', n.figures && n.figures.thisMonth, 'confirmed', cur)}${cell('Paid', n.figures && n.figures.thisMonth, 'paid', cur)}</div></div>
        <div class="earn-grp"><div class="eyebrow">All time</div><div class="earn-trio">${cell('Pending', n.figures && n.figures.total, 'pending', cur)}${cell('Confirmed', n.figures && n.figures.total, 'confirmed', cur)}${cell('Paid', n.figures && n.figures.total, 'paid', cur)}</div></div>
        ${notes}
      </div>
    </article>`;
  }).join('');

  const all = r.networks.flatMap(n => n.entries.map(e => ({ ...e, name: n.name })))
    .sort((a, b) => b.month.localeCompare(a.month) || a.name.localeCompare(b.name));
  $('entries').innerHTML = all.length ? all.map(e => `<tr>
      <td class="nowrap">${esc(monthName(e.month))}</td><td>${esc(e.name)}</td>
      <td class="r num">${fmt(e.pending)}</td><td class="r num">${fmt(e.confirmed)}</td><td class="r num">${fmt(e.paid)}</td>
      <td>${esc(e.note)}</td>
      <td class="r"><button type="button" class="btn btn-ghost small" data-edit="${esc(e.network)}|${esc(e.month)}">Edit</button>
        <button type="button" class="btn btn-ghost small danger" data-del="${esc(e.network)}|${esc(e.month)}">Delete</button></td>
    </tr>`).join('') : '<tr><td colspan="7" class="sub">Nothing typed in yet.</td></tr>';

  if (!$('e-network').options.length) {
    $('e-network').innerHTML = r.networks.map(n => `<option value="${n.id}">${esc(n.name)}</option>`).join('');
    $('e-month').value = r.month;
  }
}

// Super Saver Deals: clicks per deal, and what each deal earned where the network reports sub IDs.
const dayName = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const when = iso => iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '—';
// Deals sorted by last click: newest first by default, deals never clicked at the bottom.
const byLastClick = (a, b) => {
  const ta = a.lastAt ? Date.parse(a.lastAt) : NaN, tb = b.lastAt ? Date.parse(b.lastAt) : NaN;
  if (isNaN(ta) || isNaN(tb)) return isNaN(ta) - isNaN(tb);
  return dealNewestFirst ? tb - ta : ta - tb;
};
function renderDeals(s) {
  dealStats = s;
  const e = s.earnings, ad = e.admitad;
  const earned = ad.connected && !ad.error ? fmt(ad.pending + ad.confirmed) : '—';
  $('dealKpis').innerHTML = [
    ['Clicks today', s.totals.today], ['Last 7 days', s.totals.last7], ['Last 30 days', s.totals.last30],
  ].map(([l, v]) => `<div class="kpi"><div class="sub">${l}</div><div class="v num">${Number(v).toLocaleString('en-IN')}</div></div>`).join('') +
    `<div class="kpi"><div class="sub">Earned from deals (Admitad)</div><div class="v num">${earned}</div>${ad.connected && !ad.error ? `<span class="sub">${fmt(ad.confirmed)} confirmed</span>` : ''}</div>`;

  const max = Math.max(1, ...s.perDay.map(d => d.clicks));
  $('dealChart').innerHTML = s.perDay.map(d => `<span class="${d.clicks ? '' : 'zero'}" style="height:${(d.clicks / max * 100).toFixed(1)}%" title="${dayName(d.day)}: ${d.clicks} click${d.clicks === 1 ? '' : 's'}"></span>`).join('');
  $('dealChart').setAttribute('aria-label', `Deal clicks per day, ${dayName(s.from)} to ${dayName(s.to)}: ${s.perDay.reduce((a, d) => a + d.clicks, 0)} in total`);
  $('dealRangeHead').textContent = `Last ${s.days} days`;

  const n = v => Number(v || 0).toLocaleString('en-IN');
  // Hovering a row shows its clicks for today and each range.
  const tip = d => `Today: ${n(d.today)} · Last 7 days: ${n(d.last7)} · Last 30 days: ${n(d.last30)} · Last 90 days: ${n(d.last90)} · All time: ${n(d.allTime)}${d.firstDay ? ` · First click: ${dayName(d.firstDay)}` : ''}`;
  $('dealRows').innerHTML = s.deals.length ? [...s.deals].sort(byLastClick).map(d => `<tr title="${esc(tip(d))}">
      <td><div class="t${d.live ? '' : ' gone'}">${esc(d.title)}</div><div class="sub">${esc(d.store)}${d.live ? '' : (d.store ? ' · ' : '') + 'no longer listed'}</div></td>
      <td class="nowrap">${esc(d.network)}</td>
      <td class="r num${d.today ? ' today' : ' zero'}">${n(d.today)}</td>
      <td class="r num">${d.clicks.toLocaleString('en-IN')}</td>
      <td class="r num">${d.allTime.toLocaleString('en-IN')}</td>
      <td class="r num">${d.earned ? `${fmt(d.earned.pending + d.earned.confirmed, d.earned.currency)}<div class="sub">${fmt(d.earned.confirmed, d.earned.currency)} confirmed</div>` : '—'}</td>
      <td class="nowrap sub">${when(d.lastAt)}</td>
    </tr>`).join('') : `<tr><td colspan="7" class="sub">No deal clicks yet. ${s.liveDeals} deal${s.liveDeals === 1 ? ' is' : 's are'} on the Super Saver Deals tab; clicks show here from now on.</td></tr>`;

  $('dealNote').innerHTML = [
    '<strong>Earned per deal</strong> comes from Admitad, which reports money by the sub ID we add to each deal link.',
    ad.error ? `<span class="warn-text">Admitad sub-ID report: ${esc(ad.error)}</span>` : !ad.connected ? 'Admitad keys are not on the server, so no per-deal earnings yet.' : '',
    e.cuelinks.connected ? 'Cuelinks deal links carry the same sub ID (deals-…), so Cuelinks’ own reports can tell those apart; their API here only gives totals.' : '',
    e.earnkaro.connected ? 'Your own deals that go through EarnKaro can’t be split per deal, since EarnKaro links carry no sub ID; they are in EarnKaro’s total below.' : '',
    'Clicks from bots, link previews and double clicks within 30 seconds are not counted.',
  ].filter(Boolean).join(' ');
}
async function loadDeals(refresh = false) {
  try { renderDeals(await call('GET', `/api/admin/deal-stats?days=${dealDays}` + (refresh ? '&refresh=1' : ''))); }
  catch (e) { if (e.status !== 401 && e.status !== 403) $('dealNote').textContent = 'Could not load deal clicks: ' + e.message; }
}
// Download: every deal with all its numbers, plus a second sheet of clicks per deal per day (the chosen range).
const indiaTime = iso => iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
function dealSheetRows(s) {
  const head = ['Deal', 'Store', 'Via', 'Deal ID', 'Sub ID', 'Listed now', 'Today', 'Last 7 days', 'Last 30 days', 'Last 90 days', `Chosen range (${s.days} days)`, 'All time',
    'Days with clicks', 'First click day', 'Last click (India time)', 'Earned pending', 'Earned confirmed', 'Earned currency'];
  const rows = [...s.deals].sort(byLastClick).map(d => [d.title, d.store, d.network, d.deal, d.subid || '', d.live ? 'Yes' : 'No',
    d.today || 0, d.last7 || 0, d.last30 || 0, d.last90 || 0, d.clicks || 0, d.allTime || 0, d.daysClicked || 0, d.firstDay || '', indiaTime(d.lastAt),
    d.earned ? d.earned.pending : '', d.earned ? d.earned.confirmed : '', d.earned ? d.earned.currency : '']);
  return [head, ...rows];
}
async function downloadDeals(kind) {
  const btn = $(kind === 'csv' ? 'dealCsv' : 'dealExcel'), label = btn.textContent;
  btn.disabled = true; btn.textContent = 'Preparing…';
  try {
    const s = await call('GET', `/api/admin/deal-stats?days=${dealDays}&detail=1`);
    const stamp = `${s.to}-last-${s.days}-days`;
    let blob, name;
    if (kind === 'csv') { blob = Sheet.writeCsv(dealSheetRows(s)); name = `comparezo-deal-clicks-${stamp}.csv`; }
    else {
      const byId = new Map(s.deals.map(d => [d.deal, d]));
      const daily = [['Day', 'Deal', 'Store', 'Via', 'Deal ID', 'Clicks', 'Last click that day (India time)'],
        ...(s.daily || []).map(r => { const d = byId.get(r.deal) || {}; return [r.day, d.title || r.deal, d.store || '', d.network || '', r.deal, r.clicks, indiaTime(r.lastAt)]; })];
      const perDay = [['Day', 'Clicks (all deals)'], ...s.perDay.map(d => [d.day, d.clicks])];
      blob = Sheet.writeXlsxBook([
        { name: 'Deals', rows: dealSheetRows(s), widths: [50, 18, 14, 22, 24, 10, 8, 10, 11, 11, 14, 9, 12, 13, 22, 13, 15, 12] },
        { name: 'Clicks per day', rows: daily, widths: [12, 50, 18, 14, 22, 8, 26] },
        { name: 'Daily totals', rows: perDay, widths: [12, 16] },
      ]);
      name = `comparezo-deal-clicks-${stamp}.xlsx`;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  } catch (e) { $('dealNote').textContent = 'Could not download: ' + e.message; }
  finally { btn.disabled = false; btn.textContent = label; }
}
$('dealExcel').addEventListener('click', () => downloadDeals('xlsx'));
$('dealCsv').addEventListener('click', () => downloadDeals('csv'));
$('dealSort').addEventListener('click', () => {
  dealNewestFirst = !dealNewestFirst;
  $('dealSortHead').setAttribute('aria-sort', dealNewestFirst ? 'descending' : 'ascending');
  $('dealSort').title = dealNewestFirst ? 'Newest first. Click for oldest first.' : 'Oldest first. Click for newest first.';
  $('dealSort').querySelector('span').textContent = dealNewestFirst ? '↓' : '↑';
  if (dealStats) renderDeals(dealStats);
});
$('dealRange').addEventListener('click', ev => {
  const b = ev.target.closest('[data-days]');
  if (!b) return;
  dealDays = Number(b.dataset.days);
  $('dealRange').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  loadDeals();
});


// Store reports: Admitad per store + latest orders, Cuelinks transactions. Read from /api/admin/network-reports.
const pct = v => `${Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}%`;
const shortDate = d => { const t = Date.parse(String(d).replace(' ', 'T')); return isNaN(t) ? esc(d || '—') : new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }); };
const statusPill = st => { const s = String(st || '').toLowerCase(); const tone = /reject|declin|cancel/.test(s) ? 'warn' : /approv|confirm|valid|payable|paid/.test(s) ? 'good' : ''; return `<span class="pill ${tone}">${esc(st || '—')}</span>`; };
const kpiRow = items => `<div class="kpis">${items.map(([l, v]) => `<div class="kpi"><div class="sub">${l}</div><div class="v num">${v}</div></div>`).join('')}</div>`;
// Comparezo's own Get deal clicks (purple). Store names differ a little between networks and our deals
// ("Myntra" vs "Myntra IN"), so they are matched on letters and digits, by prefix.
const skey = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function czClicksFor(store) {
  const c = netReports && netReports.comparezo; if (!c || !c.stores) return null;
  const k = skey(store); if (k.length < 3) return null;
  let n = 0;
  for (const s of c.stores) { const j = skey(s.store); if (j.length >= 3 && (j === k || j.startsWith(k) || k.startsWith(j))) n += s.clicks; }
  return n;
}
const czCell = store => { const n = czClicksFor(store); return `<td class="r num dc">${n == null ? '—' : n.toLocaleString('en-IN')}</td>`; };
function countryNote(name, orders, fields) {
  if (!orders || !orders.length) return '';
  if (orders.some(o => o.country)) return '';
  return `<p class="sub">${name} did not send the buyer's country with these orders${fields && fields.length ? ` (fields sent: ${esc(fields.join(', '))})` : ''}. ${name === 'Admitad' ? 'Admitad’s own dashboard shows it as a flag under each action ID.' : 'Check the Cuelinks dashboard for it.'}</p>`;
}
function renderComparezo(c) {
  const head = '<div class="net-report-head"><h3>Comparezo deal clicks <span class="dc-tag">deal_click</span></h3></div>';
  if (!c) return head + '<p class="sub">Loading…</p>';
  const stores = c.stores.length ? c.stores.slice(0, 15).map(s => `<tr><td>${esc(s.store)}</td><td class="r num">${s.clicks.toLocaleString('en-IN')}</td></tr>`).join('')
    : `<tr><td colspan="2" class="sub">No Get deal clicks in the last ${c.days} days.</td></tr>`;
  const g = c.countries || {};
  const countries = !g.connected ? '<p class="sub">Connect Google Analytics (Assistant tab) to see clicks by country.</p>'
    : g.error ? `<p class="sub warn-text">Google Analytics: ${esc(g.error)}</p>`
    : g.items.length ? `<div class="tablebox"><table class="top-table"><thead><tr><th>Country</th><th class="r">Clicks</th></tr></thead><tbody>${g.items.slice(0, 15).map(x => `<tr><td>${esc(x.label)}</td><td class="r num">${x.value.toLocaleString('en-IN')}</td></tr>`).join('')}</tbody></table></div>`
    : '<p class="sub">No deal_click events in Google Analytics for these days yet. They start from 9 Dec 2026, when the event was added, and appear in reports within a day.</p>';
  return head + kpiRow([['Get deal clicks', c.total.toLocaleString('en-IN')], ['Stores clicked', c.stores.length], ['Countries (Analytics)', g.items ? g.items.length : '—']]) +
    `<div class="dc-cols"><div><h4>By store <span class="sub">(our server's count)</span></h4><div class="tablebox"><table class="top-table"><thead><tr><th>Store</th><th class="r">Clicks</th></tr></thead><tbody>${stores}</tbody></table></div></div>
     <div><h4>By shopper's country <span class="sub">(Google Analytics)</span></h4>${countries}</div></div>
     <p class="sub">Clicks show interest; a store's <strong>Sales</strong> below are the purchases. The purple <strong>Comparezo clicks</strong> column in each store table is this count for that store.</p>`;
}
function netHead(name, dash, extra = '') {
  return `<div class="net-report-head"><h3>${name}</h3><a class="btn btn-ghost small" href="${dash}" target="_blank" rel="noopener">Open ${name} dashboard ↗</a>${extra}</div>`;
}
function renderAdmitad(r) {
  const dash = 'https://store.admitad.com/';
  if (!r || !r.connected) return netHead('Admitad', dash) + '<p class="sub">Admitad keys are not on the server, so there is no report.</p>';
  if (r.error) return netHead('Admitad', dash) + `<p class="sub warn-text">Admitad did not send the report: ${esc(r.error)}</p>`;
  const t = r.totals, cur = (r.stores[0] && r.stores[0].currency) || 'INR';
  const stores = r.stores.length ? r.stores.map(s => `<tr><td>${esc(s.store)}</td>${czCell(s.store)}<td class="r num">${s.clicks.toLocaleString('en-IN')}</td><td class="r num">${s.sales}</td><td class="r num">${pct(s.conversion)}</td>
      <td class="r num">${fmt(s.pending, s.currency)}</td><td class="r num">${fmt(s.approved, s.currency)}</td><td class="r num">${fmt(s.declined, s.currency)}</td></tr>`).join('')
    : `<tr><td colspan="8" class="sub">No clicks or sales in the last ${r.days} days.</td></tr>`;
  const adCountry = r.orders.some(o => o.country);
  const orders = r.orders.length ? `<h4>Latest orders</h4><div class="tablebox"><table class="top-table"><thead><tr><th>Date</th><th>Store</th>${adCountry ? '<th>Country</th>' : ''}<th>Status</th><th class="r">Order</th><th class="r">Commission</th></tr></thead><tbody>${
    r.orders.slice(0, 20).map(o => `<tr><td class="nowrap">${shortDate(o.date)}</td><td>${esc(o.store)}</td>${adCountry ? `<td>${esc(o.country || '—')}</td>` : ''}<td>${statusPill(o.status)}</td><td class="r num">${fmt(o.amount, o.currency)}</td><td class="r num">${fmt(o.commission, o.currency)}</td></tr>`).join('')}</tbody></table></div>${countryNote('Admitad', r.orders, r.orderFields)}` : '';
  return netHead('Admitad', dash) + kpiRow([['Clicks', t.clicks.toLocaleString('en-IN')], ['Sales', t.sales], ['Conversion', pct(t.conversion)], ['Pending + approved', fmt(t.pending + t.approved, cur)]]) +
    `<div class="tablebox"><table class="top-table"><thead><tr><th>Store</th><th class="r dc">Comparezo clicks</th><th class="r">Admitad clicks</th><th class="r">Sales</th><th class="r">Conv.</th><th class="r">Pending</th><th class="r">Approved</th><th class="r">Declined</th></tr></thead><tbody>${stores}</tbody></table></div>` + orders +
    (r.ordersError ? `<p class="sub warn-text">Latest orders did not load: ${esc(r.ordersError)}</p>` : '');
}
function renderCuelinks(r) {
  const dash = 'https://www.cuelinks.com/dashboard';
  if (!r || !r.connected) return netHead('Cuelinks', dash) + '<p class="sub">The Cuelinks key is not on the server, so there is no report.</p>';
  if (r.error) return netHead('Cuelinks', dash) + `<p class="sub warn-text">Cuelinks did not send transactions: ${esc(r.error)}</p>`;
  const t = r.totals;
  const missing = r.rows.length && r.rows.every(x => !x.store && !x.commission);
  const cueCountry = r.rows.some(x => x.country);
  const rows = r.rows.length ? r.rows.slice(0, 30).map(x => `<tr><td class="nowrap">${shortDate(x.date)}</td><td>${esc(x.store || '—')}</td>${cueCountry ? `<td>${esc(x.country || '—')}</td>` : ''}<td>${statusPill(x.status)}</td><td class="r num">${fmt(x.amount)}</td><td class="r num">${fmt(x.commission)}</td></tr>`).join('')
    : `<tr><td colspan="${cueCountry ? 6 : 5}" class="sub">No sales in the last ${r.days} days. Clicks are only on the Cuelinks dashboard.</td></tr>`;
  const byStore = r.stores.length >= 1 ? `<h4>By store</h4><div class="tablebox"><table class="top-table"><thead><tr><th>Store</th><th class="r dc">Comparezo clicks</th><th class="r">Sales</th><th class="r">Order value</th><th class="r">Commission</th></tr></thead><tbody>${
    r.stores.map(s => `<tr><td>${esc(s.store)}</td>${czCell(s.store)}<td class="r num">${s.sales}</td><td class="r num">${fmt(s.amount)}</td><td class="r num">${fmt(s.commission)}</td></tr>`).join('')}</tbody></table></div>` : '';
  return netHead('Cuelinks', dash) + kpiRow([['Sales', t.sales], ['Order value', fmt(t.amount)], ['Pending', fmt(t.pending)], ['Confirmed', fmt(t.confirmed)]]) +
    (missing ? `<p class="sub warn-text">Cuelinks sent sales in a shape we don't read yet (fields: ${esc(r.fields.join(', '))}). Send this line to Claude to fix it.</p>` : '') +
    (r.rows.length && !missing && r.rows.every(x => x.amount == null) ? `<p class="sub">Cuelinks did not send the order amount for these sales, so Order shows "—" (fields sent: ${esc((r.fields || []).join(', '))}).</p>` : '') +
    `<h4>Latest sales</h4><div class="tablebox"><table class="top-table"><thead><tr><th>Date</th><th>Store</th>${cueCountry ? '<th>Country</th>' : ''}<th>Status</th><th class="r">Order</th><th class="r">Commission</th></tr></thead><tbody>${rows}</tbody></table></div>` + countryNote('Cuelinks', r.rows, r.fields) + byStore;
}
function renderNet() {
  $('netRange').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.days) === netDays)));
  if (!netReports) { $('czReport').innerHTML = renderComparezo(null); $('adReport').innerHTML = '<p class="sub">Loading…</p>'; $('cueReport').innerHTML = ''; return; }
  $('czReport').innerHTML = netReports.comparezo ? renderComparezo(netReports.comparezo) : '';
  $('adReport').innerHTML = renderAdmitad(netReports.admitad);
  $('cueReport').innerHTML = renderCuelinks(netReports.cuelinks);
}
async function loadNet(refresh = false) {
  netReports = null; renderNet();
  try { netReports = await call('GET', `/api/admin/network-reports?days=${netDays}${refresh ? '&refresh=1' : ''}`); }
  catch (e) { netReports = { admitad: { connected: true, error: e.message }, cuelinks: { connected: true, error: e.message } }; }
  renderNet();
}
$('netRange').addEventListener('click', ev => {
  const b = ev.target.closest('[data-days]');
  if (b && Number(b.dataset.days) !== netDays) { netDays = Number(b.dataset.days); loadNet(); }
});

async function load(refresh = false) {
  if (!key) return locked();
  $('refresh').disabled = true;
  try {
    const deals = loadDeals(refresh);
    report = await call('GET', '/api/admin/earnings' + (refresh ? '?refresh=1' : ''));
    await deals;
    $('keyForm').hidden = true; $('board').hidden = false; $('controls').hidden = false;
    render();
    loadNet(refresh);
    if (refresh) toast('Earnings refreshed.');
  } catch (e) {
    if (e.status === 401 || e.status === 403) { keyStore.clear(); key = ''; return locked(e.message); }
    toast(e.message === 'Failed to fetch' ? 'The server is waking up. Try Refresh in a moment.' : e.message);
  } finally { $('refresh').disabled = false; }
}

function fill(network, month) {
  const e = report && report.networks.flatMap(n => n.entries).find(x => x.network === network && x.month === month);
  $('e-network').value = network;
  $('e-month').value = month || report.month;
  $('e-pending').value = e ? e.pending : '';
  $('e-confirmed').value = e ? e.confirmed : '';
  $('e-paid').value = e ? e.paid : '';
  $('e-note').value = e ? e.note : '';
  $('entryForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
  $('e-pending').focus({ preventScroll: true });
}

$('keyForm').addEventListener('submit', async ev => {
  ev.preventDefault();
  key = $('adminKey').value.trim();
  if (!key) return;
  try { await call('POST', '/api/admin/check'); keyStore.set(key); $('keyStatus').textContent = ''; load(); }
  catch (e) { key = ''; $('keyStatus').textContent = e.message; }
});
$('refresh').addEventListener('click', () => load(true));
$('logout').addEventListener('click', () => { keyStore.clear(); key = ''; location.href = '/'; });

$('networks').addEventListener('click', ev => {
  const b = ev.target.closest('[data-enter]');
  if (b) fill(b.dataset.enter, report.month);
});
$('entries').addEventListener('click', async ev => {
  const ed = ev.target.closest('[data-edit]'), del = ev.target.closest('[data-del]');
  if (ed) { const [n, m] = ed.dataset.edit.split('|'); fill(n, m); }
  if (del) {
    const [n, m] = del.dataset.del.split('|');
    try { await call('DELETE', `/api/admin/earnings/${encodeURIComponent(n)}/${encodeURIComponent(m)}`); toast('Entry deleted.'); load(); }
    catch (e) { toast(e.message); }
  }
});
$('e-network').addEventListener('change', () => fill($('e-network').value, $('e-month').value));
$('e-month').addEventListener('change', () => fill($('e-network').value, $('e-month').value));

$('entryForm').addEventListener('submit', async ev => {
  ev.preventDefault();
  const body = { network: $('e-network').value, month: $('e-month').value, pending: $('e-pending').value, confirmed: $('e-confirmed').value, paid: $('e-paid').value, note: $('e-note').value };
  $('entryStatus').textContent = 'Saving…';
  try { await call('POST', '/api/admin/earnings', body); $('entryStatus').textContent = 'Saved.'; load(); }
  catch (e) { $('entryStatus').textContent = e.message; }
});

load();
})();
