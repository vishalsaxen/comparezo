// Visitors-by-country line chart: dates along the bottom, visitors up the side, one line per country.
// window.czVisitorsChart(el, chart) draws a report from /api/visitors or /api/admin/visitors/report.
// On the home page it also loads the published chart into #visitorsCard (hidden when the owner hides it).
(() => {
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COLORS = ['#0f5a4f', '#f2a516', '#2563eb', '#d6336c', '#7c3aed', '#94a3b8'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dayLabel = d => { const t = new Date(d + 'T00:00:00Z'); return [DAYS[t.getUTCDay()], `${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]}`]; };
const rangeLabel = (a, b) => { const [, x] = dayLabel(a), [, y] = dayLabel(b); return a === b ? x : `${x} – ${y} ${b.slice(0, 4)}`; };
const n = x => Number(x || 0).toLocaleString('en-IN');

// A "nice" top for the y-axis and 4 steps under it.
function niceMax(v) {
  if (v <= 20) return Math.max(4, Math.ceil(v / 4) * 4);       // whole-number steps
  const p = 10 ** Math.floor(Math.log10(v)), f = v / p;
  return (f <= 2 ? 2 : f <= 4 ? 4 : f <= 8 ? 8 : 10) * p;
}

function draw(el, chart) {
  if (!chart || !chart.dates || !chart.dates.length) { el.innerHTML = '<p class="sub">No data.</p>'; return; }
  const W = 520, H = 290, L = 46, R = 18, T = 14, B = 50;
  const series = chart.series || [];
  const max = niceMax(Math.max(1, ...series.flatMap(s => s.values)));
  const nx = chart.dates.length;
  const x = i => L + (nx === 1 ? (W - L - R) / 2 : i * (W - L - R) / (nx - 1));
  const y = v => T + (H - T - B) * (1 - v / max);
  let svg = `<svg class="vc-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Line chart of visitors per day by country, ${esc(rangeLabel(chart.start, chart.end))}">`;
  for (let k = 0; k <= 4; k++) {
    const v = max * k / 4, yy = y(v);
    svg += `<line class="vc-grid" x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}"/><text class="vc-ax" x="${L - 8}" y="${yy + 4}" text-anchor="end">${esc(n(Math.round(v)))}</text>`;
  }
  chart.dates.forEach((d, i) => {
    const [wd, dm] = dayLabel(d);
    svg += `<text class="vc-ax" x="${x(i)}" y="${H - B + 20}" text-anchor="middle">${esc(dm)}</text><text class="vc-ax vc-ax2" x="${x(i)}" y="${H - B + 37}" text-anchor="middle">${esc(wd)}</text>`;
  });
  svg += `<text class="vc-ax vc-title-y" transform="translate(12 ${(T + H - B) / 2}) rotate(-90)" text-anchor="middle">Visitors</text>`;
  series.forEach((s, k) => {
    const c = COLORS[k % COLORS.length];
    const pts = s.values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    svg += `<polyline fill="none" stroke="${c}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${pts}"/>`;
    s.values.forEach((v, i) => { svg += `<circle cx="${x(i)}" cy="${y(v)}" r="3.5" fill="${c}"><title>${esc(s.country)}, ${esc(dayLabel(chart.dates[i]).join(' '))}: ${n(v)} visitor${v === 1 ? '' : 's'}</title></circle>`; });
  });
  svg += '</svg>';
  const legend = series.length
    ? `<ul class="vc-legend">${series.map((s, k) => `<li><span class="vc-dot" style="background:${COLORS[k % COLORS.length]}"></span>${esc(s.country)} <b>${n(s.total)}</b></li>`).join('')}</ul>`
    : '<p class="sub">No visitors in these dates.</p>';
  el.innerHTML = `<div class="vc-head"><div><div class="eyebrow">Visitors by country</div><div class="vc-range">${esc(rangeLabel(chart.start, chart.end))}</div></div><div class="vc-total"><b>${n(chart.total)}</b><span>visitors</span></div></div>${svg}${legend}`;
}
window.czVisitorsChart = draw;

// Home page: show the published chart, if any and not hidden.
const card = document.getElementById('visitorsCard');
if (card) {
  fetch((window.CZ_API || '') + '/api/visitors').then(r => r.ok ? r.json() : null).then(d => {
    if (!d || !d.show) return;
    draw(card, d.chart);
    card.hidden = false;
    card.closest('.cz-hero')?.classList.add('has-visits');
  }).catch(() => {});
}
})();
