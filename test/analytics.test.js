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

test('publish, hide and unhide the home-page chart', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cz-vc-'));
  const analytics = createAnalytics({ credentials: SA, propertyId: '563502956', clock: () => NOW, fetch: fakeGoogle({ rows: [row('2026-12-06', 'India', 2), row('2026-12-07', 'India', 1)] }) });
  const server = createApp(openDb(':memory:'), { uploadsDir: path.join(dir, 'u'), adminKey: 'k', analytics, clock: () => NOW }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const req = (method, url, body, key = 'k') => fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...(key ? { 'X-Admin-Key': key } : {}) }, body: body ? JSON.stringify(body) : undefined });
  try {
    assert.deepEqual(await (await fetch(base + '/api/visitors')).json(), { show: false });
    assert.equal((await req('GET', '/api/admin/visitors/report?start=2026-12-01&end=2026-12-07', null, '')).status, 401);

    const state = await (await req('GET', '/api/admin/visitors')).json();
    assert.equal(state.connected, true);
    assert.equal(state.serviceAccount, 'comparezo-analytics@comparezo.iam.gserviceaccount.com');

    const preview = await req('GET', '/api/admin/visitors/report?start=2026-12-01&end=2026-12-07');
    assert.equal((await preview.json()).total, 3);
    assert.equal((await req('GET', '/api/admin/visitors/report?start=2026-11-01&end=2026-12-07')).status, 400);

    // Loading alone doesn't change the home page; publishing does.
    assert.equal((await (await fetch(base + '/api/visitors')).json()).show, false);
    const pub = await (await req('POST', '/api/admin/visitors/publish', { start: '2026-12-01', end: '2026-12-07' })).json();
    assert.equal(pub.published.total, 3);
    let home = await (await fetch(base + '/api/visitors')).json();
    assert.equal(home.show, true);
    assert.deepEqual(home.chart.series[0], { country: 'India', values: [0, 0, 0, 0, 0, 2, 1], total: 3 });

    assert.equal((await (await req('PATCH', '/api/admin/visitors', { hidden: true })).json()).hidden, true);
    assert.deepEqual(await (await fetch(base + '/api/visitors')).json(), { show: false });
    assert.equal((await req('PATCH', '/api/admin/visitors', { hidden: 'yes' })).status, 400);
    await req('PATCH', '/api/admin/visitors', { hidden: false });
    home = await (await fetch(base + '/api/visitors')).json();
    assert.equal(home.show, true);
    assert.equal(home.chart.start, '2026-12-01');
  } finally { server.close(); }
});
