const { test } = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { openDb } = require('../server/db');
const { createApp } = require('../server/app');
const { createHomeCharts, checkSettings } = require('../server/home-charts');
const { shapeReport, shapeCities } = require('../server/analytics');

const NOW = Date.parse('2026-12-07T12:00:00Z');   // 7 Dec, 5:30 pm India
const gaRow = (date, country, n) => ({ dimensionValues: [{ value: date.replace(/-/g, '') }, { value: country }], metricValues: [{ value: String(n) }] });
const cityRow = (city, n) => ({ dimensionValues: [{ value: city }], metricValues: [{ value: String(n) }] });

// A stand-in for the Google Analytics client that records the date ranges it was asked for.
function fakeAnalytics({ fail = false, asked = [] } = {}) {
  return {
    configured: !fail, email: 'sa@comparezo.iam.gserviceaccount.com',
    report: async (s, e) => { asked.push(['country', s, e]); return fail ? { error: 'Google Analytics is not connected.', status: 503 } : { report: shapeReport([gaRow(e, 'India', 3), gaRow(s, 'Germany', 1)], s, e) }; },
    cities: async (s, e) => { asked.push(['city', s, e]); return fail ? { error: 'Google Analytics is not connected.', status: 503 } : { report: shapeCities([cityRow('Pune', 8), cityRow('Surat', 1)], s, e) }; },
  };
}
function clicks(db, rows) {
  const st = db.prepare('INSERT INTO deal_clicks (deal, day, clicks, title, store, last_at, category) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (const r of rows) st.run(r.deal, r.day, r.clicks, 't', r.store, '2026-12-07T10:00:00Z', r.category ?? null);
}

test('settings: at least one chart; fixed dates are checked; refresh is 12 or 24 hours', () => {
  assert.match(checkSettings({ charts: [] }, NOW).error, /at least one/);
  assert.deepEqual(checkSettings({ charts: ['stores', 'nope', 'country'], mode: 'rolling', refreshHours: 5 }, NOW).settings,
    { charts: ['country', 'stores'], mode: 'rolling', start: null, end: null, refreshHours: 12 });
  assert.match(checkSettings({ charts: ['city'], mode: 'fixed', start: '2026-11-01', end: '2026-12-07' }, NOW).error, /at most 7 days/);
  assert.equal(checkSettings({ charts: ['city'], mode: 'fixed', start: '2026-12-01', end: '2026-12-02', refreshHours: 24 }, NOW).settings.refreshHours, 24);
});

test('builds all four charts over the rolling last 7 days', async () => {
  const db = openDb(':memory:'), asked = [];
  clicks(db, [
    { deal: 'my-1', day: '2026-12-05', clicks: 4, store: 'Myntra', category: 'Fashion' },
    { deal: 'admitad-2', day: '2026-12-06', clicks: 3, store: 'Ajio', category: 'Fashion' },
    { deal: 'cuelinks-3', day: '2026-12-07', clicks: 5, store: 'Flipkart', category: null },   // clicked before categories were saved
    { deal: 'cuelinks-4', day: '2026-12-07', clicks: 2, store: 'myntra', category: 'Whole store' },
    { deal: 'my-5', day: '2026-11-20', clicks: 50, store: 'Old', category: 'Old' },             // outside the 7 days
  ]);
  const hc = createHomeCharts(db, { analytics: fakeAnalytics({ asked }), clock: () => NOW, liveDeals: async () => [{ key: 'cuelinks-3', category: 'Electronics' }] });
  const r = await hc.preview({ charts: ['country', 'city', 'categories', 'stores'], mode: 'rolling' });
  assert.deepEqual(asked, [['country', '2026-12-01', '2026-12-07'], ['city', '2026-12-01', '2026-12-07']]);
  assert.equal(r.start, '2026-12-01'); assert.equal(r.end, '2026-12-07');
  const by = Object.fromEntries(r.charts.map(c => [c.id, c]));
  assert.equal(by.country.kind, 'line'); assert.equal(by.country.total, 4);
  assert.deepEqual(by.city.items, [{ label: 'Pune', value: 8 }]);
  assert.match(by.city.note, /fewer than 5/);
  assert.deepEqual(by.categories.items, [{ label: 'Fashion', value: 7 }, { label: 'Electronics', value: 5 }]);
  assert.deepEqual(by.stores.items.map(i => [i.label.toLowerCase(), i.value]), [['myntra', 6], ['flipkart', 5], ['ajio', 3]]);
  assert.deepEqual(r.errors, []);
});

test('without Google Analytics, the click charts still publish and the rest are reported', async () => {
  const db = openDb(':memory:');
  clicks(db, [{ deal: 'my-1', day: '2026-12-07', clicks: 2, store: 'Nykaa', category: 'Beauty' }]);
  const hc = createHomeCharts(db, { analytics: fakeAnalytics({ fail: true }), clock: () => NOW });
  const r = await hc.publish({ charts: ['country', 'stores'], mode: 'rolling' });
  assert.deepEqual(r.errors.map(e => e.id), ['country']);
  assert.deepEqual(hc.forShoppers().charts.map(c => c.id), ['stores']);
});

test('a rolling snapshot refreshes after 12 hours; fixed dates and hidden charts do not', async () => {
  const db = openDb(':memory:');
  let now = NOW; const asked = [];
  const hc = createHomeCharts(db, { analytics: fakeAnalytics({ asked }), clock: () => now });
  await hc.publish({ charts: ['country'], mode: 'rolling', refreshHours: 12 });
  assert.equal(hc.state().nextRefreshAt, '2026-12-08T00:00:00.000Z');
  now += 11 * 3_600_000; assert.equal(hc.maybeRefresh(), null);
  now += 2 * 3_600_000;                                  // 13 h later: 8 Dec in India
  await hc.maybeRefresh();
  assert.deepEqual(asked.at(-1), ['country', '2026-12-02', '2026-12-08']);
  assert.equal(hc.forShoppers().end, '2026-12-08');

  hc.setHidden(true); now += 13 * 3_600_000;
  assert.equal(hc.maybeRefresh(), null);
  assert.deepEqual(hc.forShoppers(), { show: false });

  hc.setHidden(false);
  await hc.publish({ charts: ['country'], mode: 'fixed', start: '2026-12-01', end: '2026-12-03' });
  now += 48 * 3_600_000;
  assert.equal(hc.state().nextRefreshAt, null);
  assert.equal(hc.maybeRefresh(), null);
});

test('home page API: nothing until published; empty charts are skipped; hide and unhide', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cz-hc-'));
  const db = openDb(':memory:');
  const server = createApp(db, { uploadsDir: path.join(dir, 'u'), adminKey: 'k', analytics: fakeAnalytics(), clock: () => NOW }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const req = (method, url, body, key = 'k') => fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...(key ? { 'X-Admin-Key': key } : {}) }, body: body ? JSON.stringify(body) : undefined });
  try {
    assert.deepEqual(await (await fetch(base + '/api/visitors')).json(), { show: false });
    assert.equal((await req('POST', '/api/admin/visitors/preview', { charts: ['country'] }, '')).status, 401);
    const st = await (await req('GET', '/api/admin/visitors')).json();
    assert.deepEqual(st.charts.map(c => c.id), ['country', 'city', 'categories', 'stores']);
    assert.equal(st.settings.mode, 'rolling');

    const all = { charts: ['country', 'city', 'categories', 'stores'], mode: 'rolling', refreshHours: 12 };
    assert.equal((await (await req('POST', '/api/admin/visitors/preview', all)).json()).charts.length, 4);
    assert.equal((await (await fetch(base + '/api/visitors')).json()).show, false, 'preview alone changes nothing');

    const pub = await (await req('POST', '/api/admin/visitors/publish', all)).json();
    assert.equal(pub.published.charts.length, 4);
    const home = await (await fetch(base + '/api/visitors')).json();
    assert.equal(home.show, true);
    assert.deepEqual(home.charts.map(c => c.id), ['country', 'city'], 'no clicks yet, so the click charts are skipped');

    await req('PATCH', '/api/admin/visitors', { hidden: true });
    assert.deepEqual(await (await fetch(base + '/api/visitors')).json(), { show: false });
    await req('PATCH', '/api/admin/visitors', { hidden: false });
    assert.equal((await (await fetch(base + '/api/visitors')).json()).show, true);
    assert.equal((await req('POST', '/api/admin/visitors/publish', { charts: [] })).status, 400);
  } finally { server.close(); }
});

test('an older single-chart snapshot still shows as the country chart', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO visitor_chart (key, value) VALUES ('published', ?)").run(JSON.stringify({ ...shapeReport([gaRow('2026-12-06', 'India', 2)], '2026-12-01', '2026-12-07'), publishedAt: '2026-12-07T17:40:00Z' }));
  const hc = createHomeCharts(db, { analytics: fakeAnalytics(), clock: () => NOW });
  const r = hc.forShoppers();
  assert.equal(r.show, true);
  assert.equal(r.charts[0].id, 'country');
  assert.equal(r.charts[0].total, 2);
});

test('publish right after a preview reuses it instead of asking Google again', async () => {
  const db = openDb(':memory:'), asked = [];
  const hc = createHomeCharts(db, { analytics: fakeAnalytics({ asked }), clock: () => NOW });
  const set = { charts: ['country', 'city'], mode: 'rolling', refreshHours: 12 };
  await hc.preview(set);
  assert.equal(asked.length, 2);
  await hc.publish(set);
  assert.equal(asked.length, 2, 'no second round of Google calls');
  await hc.publish({ ...set, refreshHours: 24 });   // different settings: built again
  assert.equal(asked.length, 4);
});

test('old clicks get their category from the deal list once, and a slow deal list is not waited on', async () => {
  const db = openDb(':memory:');
  clicks(db, [{ deal: 'cuelinks-9', day: '2026-12-07', clicks: 3, store: 'Flipkart', category: null }]);
  let lookups = 0;
  const hc = createHomeCharts(db, { analytics: fakeAnalytics(), clock: () => NOW, liveDeals: async () => { lookups++; return [{ key: 'cuelinks-9', category: 'Electronics' }]; } });
  const r = await hc.preview({ charts: ['categories'] });
  assert.deepEqual(r.charts[0].items, [{ label: 'Electronics', value: 3 }]);
  assert.equal(db.prepare("SELECT category FROM deal_clicks WHERE deal = 'cuelinks-9'").get().category, 'Electronics', 'saved on the click row');
  await hc.preview({ charts: ['categories'] });
  assert.equal(lookups, 1, 'not looked up again');

  const db2 = openDb(':memory:');
  clicks(db2, [{ deal: 'cuelinks-1', day: '2026-12-07', clicks: 2, store: 'Ajio', category: null }]);
  const slow = createHomeCharts(db2, { analytics: fakeAnalytics(), clock: () => NOW, liveDeals: () => new Promise(() => {}) });
  const t0 = Date.now();
  const r2 = await slow.preview({ charts: ['categories', 'stores'] });
  assert.ok(Date.now() - t0 < 6000, 'gave up on the deal list after a few seconds');
  assert.deepEqual(r2.charts.find(c => c.id === 'stores').items, [{ label: 'Ajio', value: 2 }]);
});
