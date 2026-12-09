const { test } = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { openDb } = require('../server/db');
const { createApp } = require('../server/app');
const { createAnalytics, shapeReport, checkRange } = require('../server/analytics');

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const SA = JSON.stringify({ type: 'service_account', client_email: 'comparezo-analytics@comparezo.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), token_uri: 'https://oauth2.googleapis.com/token' });
const NOW = Date.parse('2026-12-07T12:00:00Z');
const row = (date, country, users) => ({ dimensionValues: [{ value: date.replace(/-/g, '') }, { value: country }], metricValues: [{ value: String(users) }] });

// A fake Google: checks the signed sign-in token, then answers runReport with `rows` (or an error).
function fakeGoogle({ rows = [], reportStatus = 200, calls = [] } = {}) {
  return async (url, init) => {
    calls.push({ url, init });
    if (url === 'https://oauth2.googleapis.com/token') {
      const jwt = new URLSearchParams(init.body).get('assertion');
      const [h, p, sig] = jwt.split('.');
      assert.ok(crypto.createVerify('RSA-SHA256').update(`${h}.${p}`).verify(publicKey, Buffer.from(sig, 'base64url')), 'JWT is signed with the service account key');
      const claims = JSON.parse(Buffer.from(p, 'base64url').toString());
      assert.equal(claims.iss, 'comparezo-analytics@comparezo.iam.gserviceaccount.com');
      assert.equal(claims.scope, 'https://www.googleapis.com/auth/analytics.readonly');
      return { ok: true, status: 200, json: async () => ({ access_token: 'tok-1', expires_in: 3600 }) };
    }
    assert.equal(url, 'https://analyticsdata.googleapis.com/v1beta/properties/563502956:runReport');
    assert.equal(init.headers.Authorization, 'Bearer tok-1');
    if (reportStatus !== 200) return { ok: false, status: reportStatus, json: async () => ({ error: { message: 'User does not have sufficient permissions for this property' } }) };
    return { ok: true, status: 200, json: async () => ({ rows }) };
  };
}

test('date ranges: up to 7 days, start before end, not in the future', () => {
  assert.equal(checkRange('2026-12-01', '2026-12-07', NOW), null);
  assert.equal(checkRange('2026-12-01', '2026-12-01', NOW), null);
  assert.match(checkRange('2026-11-30', '2026-12-07', NOW), /at most 7 days/);
  assert.match(checkRange('2026-12-05', '2026-12-01', NOW), /on or before/);
  assert.match(checkRange('2026-12-06', '2026-12-08', NOW), /future/);
  assert.match(checkRange('', '2026-12-01', NOW), /Pick a start/);
});

test('report: every day on the x-axis, top 5 countries as lines, the rest as Others', () => {
  const rows = [
    row('2026-12-01', 'India', 10), row('2026-12-03', 'India', 4),
    row('2026-12-01', 'United States', 3), row('2026-12-02', 'Germany', 1),
    row('2026-12-02', 'Japan', 2), row('2026-12-03', 'Brazil', 2), row('2026-12-03', 'Canada', 1), row('2026-12-03', 'France', 1),
    row('2026-11-20', 'India', 99),  // outside the range: ignored
  ];
  const r = shapeReport(rows, '2026-12-01', '2026-12-03');
  assert.deepEqual(r.dates, ['2026-12-01', '2026-12-02', '2026-12-03']);
  assert.deepEqual(r.series.map(s => s.country), ['India', 'United States', 'Brazil', 'Japan', 'Canada', 'Others (2)']);
  assert.deepEqual(r.series[0].values, [10, 0, 4]);
  assert.deepEqual(r.series[5].values, [0, 1, 1]);
  assert.equal(r.total, 24);
});

test('analytics client signs in with the service account and asks for users by date and country', async () => {
  const calls = [];
  const a = createAnalytics({ credentials: SA, propertyId: '563502956', clock: () => NOW, fetch: fakeGoogle({ rows: [row('2026-12-06', 'India', 2)], calls }) });
  assert.equal(a.configured, true);
  const r = await a.report('2026-12-01', '2026-12-07');
  assert.equal(r.report.total, 2);
  assert.equal(r.report.dates.length, 7);
  const body = JSON.parse(calls[1].init.body);
  assert.deepEqual(body.dimensions, [{ name: 'date' }, { name: 'country' }]);
  assert.deepEqual(body.metrics, [{ name: 'activeUsers' }]);
  assert.deepEqual(body.dateRanges, [{ startDate: '2026-12-01', endDate: '2026-12-07' }]);
  await a.report('2026-12-01', '2026-12-02');
  assert.equal(calls.filter(c => c.url.includes('oauth2')).length, 1, 'the access token is reused');
});

test('analytics: missing settings and permission errors explain what to do', async () => {
  const off = createAnalytics({ credentials: '', propertyId: '563502956' });
  assert.equal(off.configured, false);
  assert.match((await off.report('2026-12-01', '2026-12-02')).error, /GA_SERVICE_ACCOUNT_JSON/);
  const denied = createAnalytics({ credentials: SA, propertyId: '563502956', clock: () => NOW, fetch: fakeGoogle({ reportStatus: 403 }) });
  const r = await denied.report('2026-12-01', '2026-12-02');
  assert.equal(r.status, 502);
  assert.match(r.error, /Viewer in Google Analytics/);
});

test('city report leaves out cities with fewer than 5 visitors and (not set)', () => {
  const { shapeCities } = require('../server/analytics');
  const rows = [['Pune', 12], ['Mumbai', 7], ['Delhi', 5], ['Nashik', 2], ['(not set)', 9]].map(([c, v]) => ({ dimensionValues: [{ value: c }], metricValues: [{ value: String(v) }] }));
  const r = shapeCities(rows, '2026-12-01', '2026-12-07');
  assert.deepEqual(r.items, [{ label: 'Pune', value: 12 }, { label: 'Mumbai', value: 7 }, { label: 'Delhi', value: 5 }]);
  assert.equal(r.smallCities, 1);
});

test('a Google call that never answers ends with a clear error', async () => {
  const hang = async (url, init) => {
    if (url.includes('oauth2')) return { ok: true, status: 200, json: async () => ({ access_token: 'tok-1', expires_in: 3600 }) };
    return new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('timed out'), { name: 'TimeoutError' }))));
  };
  const a = createAnalytics({ credentials: SA, propertyId: '563502956', clock: () => NOW, fetch: (u, i) => hang(u, { ...i, signal: i.signal }) });
  const t0 = Date.now();
  const keepAlive = setInterval(() => {}, 1000);   // like the running server; the timeout timer alone doesn't hold the process
  let r;
  try { r = await a.report('2026-12-01', '2026-12-02'); } finally { clearInterval(keepAlive); }
  assert.match(r.error, /took too long/);
  assert.ok(Date.now() - t0 < 20000);
});

test('deal clicks by country: asks Google for deal_click events, up to 90 days', async () => {
  const calls = [];
  const rows = [{ dimensionValues: [{ value: 'India' }], metricValues: [{ value: '9' }] }, { dimensionValues: [{ value: 'United States' }], metricValues: [{ value: '2' }] }];
  const a = createAnalytics({ credentials: SA, propertyId: '563502956', clock: () => NOW, fetch: fakeGoogle({ rows, calls }) });
  const r = await a.dealClicksByCountry('2026-09-09', '2026-12-07');
  assert.deepEqual(r, { items: [{ label: 'India', value: 9 }, { label: 'United States', value: 2 }], total: 11 });
  const body = JSON.parse(calls[1].init.body);
  assert.deepEqual(body.metrics, [{ name: 'eventCount' }]);
  assert.deepEqual(body.dimensions, [{ name: 'country' }]);
  assert.deepEqual(body.dimensionFilter, { filter: { fieldName: 'eventName', stringFilter: { matchType: 'EXACT', value: 'deal_click' } } });
  assert.match((await a.dealClicksByCountry('2026-08-01', '2026-12-07')).error, /at most 90 days/);
});

test('store reports include Comparezo deal clicks by store and by country', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cz-dc-'));
  const db = openDb(':memory:');
  const st = db.prepare('INSERT INTO deal_clicks (deal, day, clicks, title, store, last_at) VALUES (?, ?, ?, ?, ?, ?)');
  st.run('my-1', '2026-12-06', 4, 't', 'Myntra', 'x'); st.run('cuelinks-2', '2026-12-07', 2, 't', 'myntra', 'x'); st.run('admitad-3', '2026-12-05', 3, 't', 'Ajio', 'x');
  st.run('my-9', '2026-10-01', 50, 't', 'Old', 'x');   // outside 30 days
  const analytics = { configured: true, email: 'sa@x', report: async () => ({}), cities: async () => ({}),
    dealClicksByCountry: async (s, e) => { assert.equal(s, '2026-11-08'); assert.equal(e, '2026-12-07'); return { items: [{ label: 'India', value: 5 }], total: 5 }; } };
  const server = createApp(db, { uploadsDir: path.join(dir, 'u'), adminKey: 'k', analytics, clock: () => NOW }).listen(0);
  try {
    const r = await (await fetch(`http://127.0.0.1:${server.address().port}/api/admin/network-reports?days=30`, { headers: { 'X-Admin-Key': 'k' } })).json();
    assert.equal(r.comparezo.days, 30);
    assert.deepEqual(r.comparezo.stores.map(s => [s.store.toLowerCase(), s.clicks]), [['myntra', 6], ['ajio', 3]]);
    assert.equal(r.comparezo.total, 9);
    assert.deepEqual(r.comparezo.countries, { connected: true, items: [{ label: 'India', value: 5 }], total: 5 });
  } finally { server.close(); }
});
