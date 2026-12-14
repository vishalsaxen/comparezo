// Charts for the home page and the admin page.
//   czHomeCharts(el, data)  one card that flips between charts with ‹ › arrows and dots
//   czChartStack(el, data)  every chart shown at once, compact, one under the other (the home page uses this)
//   line  Visitors per day by country: dates along the bottom, visitors up the side, one line per country.
//   bar   Shoppers by city, popular categories, most-clicked stores: one bar per item.
// window.czHomeCharts(el, { start, end, charts }) draws them; on the home page this file also loads
// the published charts into #visitorsCard (nothing shows when the owner hides them).
(() => {
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COLORS = ['#0f5a4f', '#f2a516', '#2563eb', '#d6336c', '#7c3aed', '#94a3b8'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dayLabel = d => { const t = new Date(d + 'T00:00:00Z'); return [DAYS[t.getUTCDay()], `${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]}`]; };
const rangeLabel = (a, b) => { const [, x] = dayLabel(a), [, y] = dayLabel(b); return a === b ? x : `${x} – ${y} ${b.slice(0, 4)}`; };
const n = x => Number(x || 0).toLocaleString('en-IN');
const plural = (v, unit) => v === 1 ? unit.replace(/s$/, '') : unit;

function niceMax(v) {
  if (v <= 20) return Math.max(4, Math.ceil(v / 4) * 4);       // whole-number steps
  const p = 10 ** Math.floor(Math.log10(v)), f = v / p;
  return (f <= 2 ? 2 : f <= 4 ? 4 : f <= 8 ? 8 : 10) * p;
}

function lineChart(c) {
  const W = 520, H = 260, L = 50, R = 30, T = 12, B = 56;
  const series = c.series || [];
  const max = niceMax(Math.max(1, ...series.flatMap(s => s.values)));
  const nx = c.dates.length;
  const x = i => L + (nx === 1 ? (W - L - R) / 2 : i * (W - L - R) / (nx - 1));
  const y = v => T + (H - T - B) * (1 - v / max);
  let svg = `<svg class="vc-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Line chart of visitors per day by country, ${esc(rangeLabel(c.start, c.end))}">`;
  for (let k = 0; k <= 4; k++) {
    const v = max * k / 4, yy = y(v);
    svg += `<line class="vc-grid" x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}"/><text class="vc-ax" x="${L - 8}" y="${yy + 4}" text-anchor="end">${esc(n(Math.round(v)))}</text>`;
  }
  c.dates.forEach((d, i) => {
    const [wd, dm] = dayLabel(d);
    svg += `<text class="vc-ax" x="${x(i)}" y="${H - B + 24}" text-anchor="middle">${esc(dm)}</text><text class="vc-ax vc-ax2" x="${x(i)}" y="${H - B + 44}" text-anchor="middle">${esc(wd)}</text>`;
  });
  svg += `<text class="vc-ax vc-title-y" transform="translate(14 ${(T + H - B) / 2}) rotate(-90)" text-anchor="middle">Visitors</text>`;
  series.forEach((s, k) => {
    const col = COLORS[k % COLORS.length];
    svg += `<polyline fill="none" stroke="${col}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${s.values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}"/>`;
    s.values.forEach((v, i) => { svg += `<circle cx="${x(i)}" cy="${y(v)}" r="3.5" fill="${col}"><title>${esc(s.country)}, ${esc(dayLabel(c.dates[i]).join(' '))}: ${n(v)} ${plural(v, 'visitors')}</title></circle>`; });
  });
  svg += '</svg>';
  const legend = series.length
    ? `<ul class="vc-legend">${series.map((s, k) => `<li><span class="vc-dot" style="background:${COLORS[k % COLORS.length]}"></span>${esc(s.country)} <b>${n(s.total)}</b></li>`).join('')}</ul>`
    : '<p class="sub vc-empty">No visitors in these dates yet.</p>';
  return svg + legend;
}

function barChart(c) {
  const note = c.note ? `<p class="sub vc-note">${esc(c.note)}</p>` : '';
  if (!c.items || !c.items.length) return `<p class="sub vc-empty">Nothing to show for these dates yet.</p>${note}`;
  const max = Math.max(...c.items.map(i => i.value), 1);
  return `<ol class="vc-bars" aria-label="${esc(c.title)}">${c.items.map((it, k) => `<li><span class="vc-bl" title="${esc(it.label)}">${esc(it.label)}</span><span class="vc-bt"><span class="vc-bf${k === 0 ? ' top' : ''}" style="width:${Math.max(3, it.value / max * 100).toFixed(1)}%"></span></span><b>${n(it.value)}</b></li>`).join('')}</ol>${note}`;
}

// One card that flips between charts with arrows, dots or the arrow keys.
function homeCharts(el, data) {
  const charts = (data && data.charts) || [];
  if (!charts.length) { el.innerHTML = '<p class="sub">No charts.</p>'; return; }
  let i = 0;
  const show = () => {
    const c = charts[i];
    const nav = charts.length > 1
      ? `<div class="vc-nav"><button type="button" class="vc-arrow" data-d="-1" aria-label="Previous chart">‹</button><span class="vc-dots">${charts.map((x, k) => `<button type="button" class="vc-pip" data-k="${k}" aria-label="${esc(x.title)}"${k === i ? ' aria-current="true"' : ''}></button>`).join('')}</span><button type="button" class="vc-arrow" data-d="1" aria-label="Next chart">›</button></div>`
      : '';
    el.innerHTML = `<div class="vc-head"><div><div class="eyebrow">${esc(c.title)}</div><div class="vc-range">${esc(rangeLabel(data.start || c.start, data.end || c.end))}</div></div><div class="vc-total"><b>${n(c.total)}</b><span>${esc(plural(c.total, c.unit || 'visitors'))}</span></div></div><div class="vc-body" aria-live="polite">${c.kind === 'line' ? lineChart(c) : barChart(c)}</div>${nav}`;
  };
  el.onclick = e => {
    const b = e.target.closest('button'); if (!b || !el.contains(b)) return;
    const arrow = b.dataset.d;
    if (arrow) i = (i + Number(arrow) + charts.length) % charts.length;
    else if (b.dataset.k) i = Number(b.dataset.k);
    else return;
    show();
    el.querySelector(arrow ? `.vc-arrow[data-d="${arrow}"]` : `.vc-pip[data-k="${i}"]`)?.focus();
  };
  el.onkeydown = e => {
    if (charts.length < 2 || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    i = (i + (e.key === 'ArrowRight' ? 1 : -1) + charts.length) % charts.length; show();
  };
  show();
}
window.czHomeCharts = homeCharts;

// Every chart at once, compact: the home page shows "Most popular categories" and "Most-clicked stores"
// one under the other in the space beside the search box. Notes repeated by each chart show once at the end.
// Two bar charts side by side in one compact card (the home page: categories | stores).
// Each row: name and number on one line, a slim bar under it.
function duo(el, data, charts) {
  const notes = [...new Set(charts.map(c => c.note).filter(Boolean))];
  const col = c => {
    const max = Math.max(1, ...c.items.map(i => i.value));
    return `<section class="vd-col"><div class="vd-head"><span class="vd-title">${esc(c.title)}</span><span class="vd-total"><b>${n(c.total)}</b> ${esc(plural(c.total, c.unit || 'clicks'))}</span></div>`
      + (c.items.length ? `<ol class="vd-list">${c.items.map((it, k) => `<li><span class="vd-row"><span class="vd-name" title="${esc(it.label)}">${esc(it.label)}</span><b>${n(it.value)}</b></span><span class="vd-bar"><span class="${k === 0 ? 'top' : ''}" style="width:${Math.max(4, it.value / max * 100).toFixed(1)}%"></span></span></li>`).join('')}</ol>`
        : '<p class="sub vc-empty">Nothing yet.</p>') + '</section>';
  };
  el.innerHTML = `<div class="vd-top"><span class="eyebrow">This week on Comparezo</span><span class="vc-range">${esc(rangeLabel(data.start || charts[0].start, data.end || charts[0].end))}</span></div><div class="vd-grid">${charts.map(col).join('')}</div>`
    + (notes.length ? `<p class="sub vc-note">${notes.map(esc).join(' ')}</p>` : '');
}

function chartStack(el, data) {
  const charts = (data && data.charts) || [];
  if (!charts.length) { el.innerHTML = '<p class="sub">No charts.</p>'; return; }
  if (charts.length === 2 && charts.every(c => c.kind !== 'line')) { el.classList.add('vc-duo'); duo(el, data, charts); return; }
  el.classList.remove('vc-duo');
  const notes = [...new Set(charts.map(c => c.note).filter(Boolean))];
  el.innerHTML = charts.map((c, k) => `<section class="vc-part"><div class="vc-head"><div><div class="eyebrow">${esc(c.title)}</div>${k === 0 ? `<div class="vc-range">${esc(rangeLabel(data.start || c.start, data.end || c.end))}</div>` : ''}</div><div class="vc-total"><b>${n(c.total)}</b><span>${esc(plural(c.total, c.unit || 'visitors'))}</span></div></div><div class="vc-body">${c.kind === 'line' ? lineChart(c) : barChart({ ...c, note: '' })}</div></section>`).join('')
    + (notes.length ? `<p class="sub vc-note">${notes.map(esc).join(' ')}</p>` : '');
}
window.czChartStack = chartStack;

// Home page: show the published charts (popular categories, most-clicked stores), if any and not hidden.
const card = document.getElementById('visitorsCard');
if (card) {
  fetch((window.CZ_API || '') + '/api/visitors').then(r => r.ok ? r.json() : null).then(d => {
    if (!d || !d.show) return;
    card.classList.add('vc-stack');
    chartStack(card, d);
    card.hidden = false;
    card.closest('.cz-hero')?.classList.add('has-visits');
  }).catch(() => {});
}
})();
