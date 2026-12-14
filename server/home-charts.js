// Charts from Google Analytics and Comparezo's deal clicks.
//
//   Owner only (Admin → Assistant, "Your visitors"; never sent to shoppers):
//     country     Visitors per day by country (line)   Google Analytics
//     city        Shoppers by city (bars)               Google Analytics; cities under 5 visitors left out
//   Home page, beside the search box (both shown together), managed in Admin → Assistant:
//     categories  Most popular categories (bars)        Comparezo's own deal clicks
//     stores      Most-clicked stores (bars)            Comparezo's own deal clicks
//
// The owner ticks the charts, picks "rolling: last 7 days" or fixed dates, and publishes. Shoppers only
// ever see the published snapshot. A rolling snapshot is rebuilt when it is older than refreshHours:
// on an hourly timer while the server is awake, and when the home page asks for it (Render's free plan
// sleeps, so the timer alone can't be trusted). Shoppers get the old snapshot while the new one builds.
const { createVisitorChart, checkRange, addDays, todayIndia, TOP_ITEMS } = require('./analytics');

const ALL = [
  { id: 'country', title: 'Visitors by country', source: 'Google Analytics' },
  { id: 'city', title: 'Shoppers by city', source: 'Google Analytics' },
  { id: 'categories', title: 'Most popular categories', source: 'deal clicks' },
  { id: 'stores', title: 'Most-clicked stores', source: 'deal clicks' },
];
const OWNER_IDS = ['country', 'city'];                       // only on the admin page
const CHARTS = ALL.filter(c => !OWNER_IDS.includes(c.id));   // the ones that can go on the home page
const IDS = CHARTS.map(c => c.id);
const INSIGHTS_MS = 60 * 60_000;                             // the owner's visitor charts are rebuilt at most hourly
const REFRESH = [12, 24];
const DEFAULTS = { charts: IDS, mode: 'rolling', start: null, end: null, refreshHours: 12 };
const RETRY_MS = 30 * 60_000;   // after a failed refresh, wait before trying again
const LOOKUP_MS = 4000;         // longest wait for today's deal list when old clicks need a category
const REUSE_MS = 10 * 60_000;   // Publish reuses a Preview of the same settings built this recently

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

  const settings = () => {
    const s = { ...DEFAULTS, ...(store.settings() || {}) };
    const charts = (s.charts || []).filter(id => IDS.includes(id));   // older settings may still list country/city
    return { ...s, charts: charts.length ? charts : IDS };
  };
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
    // Clicks saved before categories were recorded: look them up in today's deal list once (at most
    // LOOKUP_MS, since the feeds can be slow right after a restart) and save the answer on those rows.
    if (rows.some(r => !r.category)) {
      let timer;
      const live = await Promise.race([liveDeals().catch(() => []), new Promise(r => { timer = setTimeout(() => r(null), LOOKUP_MS); })]);
      clearTimeout(timer);
      if (live) {
        const cats = new Map(live.map(d => [d.key, d.category]));
        const save = db.prepare('UPDATE deal_clicks SET category = ? WHERE deal = ? AND category IS NULL');
        for (const r of rows) if (!r.category && cats.get(r.deal)) { r.category = cats.get(r.deal); save.run(r.category, r.deal); }
      }
    }
    const sums = new Map();
    for (const r of rows) {
      const cat = r.category;
      if (!cat || cat === 'Whole store') continue;
      sums.set(cat, (sums.get(cat) || 0) + r.n);
    }
    return [...sums.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label)).slice(0, TOP_ITEMS);
  }

  // Builds the ticked charts. Returns { start, end, charts, errors } — one failing chart doesn't stop the rest.
  async function build(s) {
    const { start, end } = rangeOf(s);
    const one = async id => {
      const meta = ALL.find(c => c.id === id);
      try {
        if (id === 'country' || id === 'city') {
          const r = id === 'country' ? await analytics.report(start, end) : await analytics.cities(start, end);
          if (r.error) return { error: { id, title: meta.title, error: r.error } };
          return { chart: id === 'country'
            ? { id, kind: 'line', title: meta.title, unit: 'visitors', ...r.report }
            : { id, kind: 'bar', title: meta.title, unit: 'visitors', items: r.report.items, total: r.report.total,
                note: r.report.smallCities ? `Cities with fewer than 5 visitors aren't shown.` : '' } };
        }
        const items = await clickBars(start, end, id);
        return { chart: { id, kind: 'bar', title: meta.title, unit: 'clicks', items, total: items.reduce((t, x) => t + x.value, 0), note: 'From clicks on Super Saver Deals.' } };
      } catch (e) { return { error: { id, title: meta.title, error: e.message } }; }
    };
    // All charts at once (Google answers each in about a second; deal clicks are local).
    const done = await Promise.all(s.charts.map(one));
    const charts = done.filter(d => d.chart).map(d => d.chart), errors = done.filter(d => d.error).map(d => d.error);
    return { start, end, charts, errors };
  }

  let lastPreview = null;   // { key, at, result }
  async function preview(input) {
    const c = checkSettings(input, clock());
    if (c.error) return { error: c.error, status: 400 };
    const result = await build(c.settings);
    lastPreview = { key: JSON.stringify(c.settings), at: clock(), result };
    return result;
  }

  async function publish(input) {
    const c = checkSettings(input, clock());
    if (c.error) return { error: c.error, status: 400 };
    const fresh = lastPreview && lastPreview.key === JSON.stringify(c.settings) && clock() - lastPreview.at < REUSE_MS;
    const r = fresh ? lastPreview.result : await build(c.settings);
    lastPreview = null;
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
    const charts = p.charts.filter(c => IDS.includes(c.id) && hasData(c));   // never country/city
    return charts.length ? { show: true, start: p.start, end: p.end, publishedAt: p.publishedAt, charts } : { show: false };
  }

  // "Your visitors" on the admin page: country and city for the last 7 days, cached for an hour.
  let insightsCache = null, insightsBuilding = null;
  async function insights({ fresh = false } = {}) {
    if (!fresh && insightsCache && clock() - insightsCache.at < INSIGHTS_MS) return insightsCache.result;
    if (!insightsBuilding) {
      insightsBuilding = build({ charts: OWNER_IDS, mode: 'rolling' })
        .then(r => { insightsCache = { at: clock(), result: { ...r, builtAt: new Date(clock()).toISOString() } }; return insightsCache.result; })
        .finally(() => { insightsBuilding = null; });
    }
    return insightsBuilding;
  }

  function state() {
    return { connected: analytics.configured, serviceAccount: analytics.email, charts: CHARTS, settings: settings(),
      published: published(), hidden: store.hidden(), nextRefreshAt: nextRefreshAt() };
  }

  return { preview, publish, maybeRefresh, forShoppers, insights, state, setHidden: h => store.setHidden(h), CHARTS };
}

module.exports = { createHomeCharts, checkSettings, CHARTS };
