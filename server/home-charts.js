// The charts that flip on the home page (beside the search box), managed in Admin → Assistant.
//
//   country     Visitors per day by country (line)   Google Analytics
//   city        Shoppers by city (bars)               Google Analytics; cities under 5 visitors left out
//   categories  Most popular categories (bars)        Comparezo's own deal clicks
//   stores      Most-clicked stores (bars)            Comparezo's own deal clicks
//
// The owner ticks the charts, picks "rolling: last 7 days" or fixed dates, and publishes. Shoppers only
// ever see the published snapshot. A rolling snapshot is rebuilt when it is older than refreshHours:
// on an hourly timer while the server is awake, and when the home page asks for it (Render's free plan
// sleeps, so the timer alone can't be trusted). Shoppers get the old snapshot while the new one builds.
const { createVisitorChart, checkRange, addDays, todayIndia, TOP_ITEMS } = require('./analytics');

const CHARTS = [
  { id: 'country', title: 'Visitors by country', source: 'Google Analytics' },
  { id: 'city', title: 'Shoppers by city', source: 'Google Analytics' },
  { id: 'categories', title: 'Most popular categories', source: 'deal clicks' },
  { id: 'stores', title: 'Most-clicked stores', source: 'deal clicks' },
];
const IDS = CHARTS.map(c => c.id);
const REFRESH = [12, 24];
const DEFAULTS = { charts: IDS, mode: 'rolling', start: null, end: null, refreshHours: 12 };
const RETRY_MS = 30 * 60_000;   // after a failed refresh, wait before trying again

function checkSettings(s, now) {
  const charts = Array.isArray(s?.charts) ? IDS.filter(id => s.charts.includes(id)) : [];
  if (!charts.length) return { error: 'Tick at least one chart.' };
  const mode = s.mode === 'fixed' ? 'fixed' : 'rolling';
  const refreshHours = REFRESH.includes(Number(s.refreshHours)) ? Number(s.refreshHours) : 12;
  if (mode === 'fixed') {
    const bad = checkRange(s.start, s.end, now);
    if (bad) return { error: bad };
    return { settings: { charts, mode, start: s.start, end: s.end, refreshHours } };
  }
  return { settings: { charts, mode, start: null, end: null, refreshHours } };
}

// liveDeals() → today's deals as [{ key: 'my-12' | 'admitad-3' | 'cuelinks-9', category }].
function createHomeCharts(db, { analytics, liveDeals = async () => [], clock = () => Date.now(), onChange = null, autoRun = false } = {}) {
  const store = createVisitorChart(db);
  let building = null, lastTry = 0;

  const settings = () => ({ ...DEFAULTS, ...(store.settings() || {}) });
  const rangeOf = s => {
    if (s.mode === 'fixed') return { start: s.start, end: s.end };
    const end = todayIndia(clock());
    return { start: addDays(end, -6), end };
  };
  // Older snapshots (one country chart, no list) are shown as a list of one.
  const published = () => {
    const p = store.published();
    if (p && !p.charts && p.series) return { start: p.start, end: p.end, publishedAt: p.publishedAt, charts: [{ id: 'country', kind: 'line', title: 'Visitors by country', ...p }] };
    return p;
  };
  const hasData = c => c.kind === 'line' ? c.total > 0 : c.items.length > 0;

  // Clicks between two days, summed by store or by category. Clicks recorded before categories were
  // saved take the deal's category from today's deal list.
  async function clickBars(start, end, by) {
    if (by === 'stores') {
      const rows = db.prepare(`SELECT store AS label, SUM(clicks) AS value FROM deal_clicks
        WHERE day BETWEEN ? AND ? AND store IS NOT NULL AND store <> '' GROUP BY lower(store) ORDER BY value DESC, label LIMIT ?`).all(start, end, TOP_ITEMS);
      return rows.map(r => ({ label: r.label, value: r.value }));
    }
    const rows = db.prepare('SELECT deal, MAX(category) AS category, SUM(clicks) AS n FROM deal_clicks WHERE day BETWEEN ? AND ? GROUP BY deal').all(start, end);
    let live = null;
    const sums = new Map();
    for (const r of rows) {
      let cat = r.category;
      if (!cat) {
        if (!live) live = new Map((await liveDeals()).map(d => [d.key, d.category]));
        cat = live.get(r.deal) || null;
      }
      if (!cat || cat === 'Whole store') continue;
      sums.set(cat, (sums.get(cat) || 0) + r.n);
    }
    return [...sums.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label)).slice(0, TOP_ITEMS);
  }

  // Builds the ticked charts. Returns { start, end, charts, errors } — one failing chart doesn't stop the rest.
  async function build(s) {
    const { start, end } = rangeOf(s);
    const charts = [], errors = [];
    for (const id of s.charts) {
      const meta = CHARTS.find(c => c.id === id);
      try {
        if (id === 'country' || id === 'city') {
          const r = id === 'country' ? await analytics.report(start, end) : await analytics.cities(start, end);
          if (r.error) { errors.push({ id, title: meta.title, error: r.error }); continue; }
          charts.push(id === 'country'
            ? { id, kind: 'line', title: meta.title, unit: 'visitors', ...r.report }
            : { id, kind: 'bar', title: meta.title, unit: 'visitors', items: r.report.items, total: r.report.total,
                note: r.report.smallCities ? `Cities with fewer than 5 visitors aren't shown.` : '' });
        } else {
          const items = await clickBars(start, end, id);
          charts.push({ id, kind: 'bar', title: meta.title, unit: 'clicks', items, total: items.reduce((t, x) => t + x.value, 0), note: 'From clicks on Super Saver Deals.' });
        }
      } catch (e) { errors.push({ id, title: meta.title, error: e.message }); }
    }
    return { start, end, charts, errors };
  }

  async function preview(input) {
    const c = checkSettings(input, clock());
    if (c.error) return { error: c.error, status: 400 };
    return build(c.settings);
  }

  async function publish(input) {
    const c = checkSettings(input, clock());
    if (c.error) return { error: c.error, status: 400 };
    const r = await build(c.settings);
    if (!r.charts.length) return { error: r.errors.map(e => `${e.title}: ${e.error}`).join(' ') || 'Nothing to publish.', status: 502 };
    store.saveSettings(c.settings);
    store.publish({ start: r.start, end: r.end, charts: r.charts }, new Date(clock()).toISOString());
    lastTry = clock();
    if (onChange) onChange();
    return { errors: r.errors };
  }

  const nextRefreshAt = () => {
    const p = published(), s = settings();
    if (!p || s.mode !== 'rolling') return null;
    return new Date(Date.parse(p.publishedAt) + s.refreshHours * 3_600_000).toISOString();
  };

  // Rebuilds a rolling snapshot once it is older than refreshHours. Safe to call often.
  function maybeRefresh() {
    const p = published(), s = settings(), due = nextRefreshAt();
    if (!p || !due || building || store.hidden()) return building;
    if (clock() < Date.parse(due) || clock() - lastTry < RETRY_MS) return null;
    lastTry = clock();
    building = build(s).then(r => {
      if (r.charts.length) {
        store.publish({ start: r.start, end: r.end, charts: r.charts }, new Date(clock()).toISOString());
        if (onChange) onChange();
      }
      if (r.errors.length) console.error('Home charts refresh:', r.errors.map(e => `${e.title}: ${e.error}`).join(' | '));
    }).catch(e => console.error('Home charts refresh failed:', e.message)).finally(() => { building = null; });
    return building;
  }
  if (autoRun) setInterval(maybeRefresh, 3_600_000).unref();

  function forShoppers() {
    maybeRefresh();
    const p = published();
    if (!p || store.hidden()) return { show: false };
    const charts = p.charts.filter(hasData);
    return charts.length ? { show: true, start: p.start, end: p.end, publishedAt: p.publishedAt, charts } : { show: false };
  }

  function state() {
    return { connected: analytics.configured, serviceAccount: analytics.email, charts: CHARTS, settings: settings(),
      published: published(), hidden: store.hidden(), nextRefreshAt: nextRefreshAt() };
  }

  return { preview, publish, maybeRefresh, forShoppers, state, setHidden: h => store.setHidden(h), CHARTS };
}

module.exports = { createHomeCharts, checkSettings, CHARTS };
