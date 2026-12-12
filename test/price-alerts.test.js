const { test } = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { openDb } = require('../server/db');
const { createApp } = require('../server/app');
const { createPriceSearch } = require('../server/price-search');
const { createPriceAlerts, validEmail, mask } = require('../server/price-alerts');
const { createMailer } = require('../server/mailer');

const NOW = Date.parse('2026-12-12T06:00:00Z');
const H = 3_600_000;
// A store search whose Croma price can be changed between checks.
function store(state, calls = []) {
  return async q => {
    calls.push(q);
    return { q, sources: [], results: [
      { id: 1, store: 'Flipkart', title: 'Milton Duo DLX 1000 Silver', price: 949, url: 'https://www.flipkart.com/m/p/1', match: 'exact' },
      { id: 2, store: 'Croma', title: 'Milton Duo DLX 1000', price: state.croma, url: 'https://www.croma.com/m/p/2', match: 'exact' },
      { id: 3, store: 'Pepperfry', title: 'Milton Duo DLX 1000', price: 1365, url: 'https://www.pepperfry.com/m/3', match: 'exact' },
    ] };
  };
}
const fakeMailer = sent => ({ configured: true, from: 'alerts@giazonest.com', send: async m => { sent.push(m); return { ok: true }; } });

function setup({ mailer, croma = 1100 } = {}) {
  const db = openDb(':memory:'), state = { croma }, calls = [];
  let now = NOW;
  const clock = () => now;
  const ps = createPriceSearch(db, { search: store(state, calls), clock });
  const sent = [];
  const alerts = createPriceAlerts(db, { priceSearch: ps, mailer: mailer === undefined ? fakeMailer(sent) : mailer, clock });
  return { db, ps, alerts, state, calls, sent, tick: ms => { now += ms; } };
}

test('emails: valid addresses only, masked in the admin view', () => {
  assert.ok(validEmail('vishal@gmail.com'));
  for (const bad of ['', 'x', 'a@b', 'a b@c.com', 'a@b.c', '<a@b.com>']) assert.ok(!validEmail(bad), bad);
  assert.equal(mask('vishalsaxen@gmail.com'), 'vi***@gmail.com');
});

test('sign-up needs a searched product; confirm email first, duplicates are not repeated', async () => {
  const t = setup();
  assert.match((await t.alerts.subscribe({ email: 'a@x.com', q: 'milton duo dlx 1000' })).error, /Search the product first/);
  await t.ps.find('Milton Duo DLX 1000', { ip: '1' });
  assert.match((await t.alerts.subscribe({ email: 'nope', q: 'milton duo dlx 1000' })).error, /valid email/);
  const r = await t.alerts.subscribe({ email: ' A@X.com ', q: 'milton  duo dlx 1000', ip: '1' });
  assert.deepEqual([r.ok, r.status, r.mailed, r.price], [true, 'pending', true, 949]);
  assert.equal(t.sent.length, 1);
  assert.match(t.sent[0].subject, /^Confirm your price alert: Milton Duo DLX 1000$/);
  assert.equal(t.sent[0].to, 'a@x.com');
  const id = t.db.prepare('SELECT id FROM price_alerts').get().id;
  assert.ok(t.sent[0].html.includes(`/api/alerts/confirm/${id}`));
  assert.deepEqual(await t.alerts.subscribe({ email: 'a@x.com', q: 'Milton Duo DLX 1000', ip: '1' }), { ok: true, already: true, status: 'pending' });
  assert.equal(t.sent.length, 1);
});

test('limits: 5 sign-ups per network a day, 10 alerts per email', async () => {
  const t = setup();
  for (let i = 0; i < 12; i++) await t.ps.find(`Milton Duo DLX ${1000 + i}`, { owner: true });
  for (let i = 0; i < 5; i++) assert.ok((await t.alerts.subscribe({ email: `p${i}@x.com`, q: `Milton Duo DLX ${1000 + i}`, ip: '9' })).ok);
  assert.equal((await t.alerts.subscribe({ email: 'p9@x.com', q: 'Milton Duo DLX 1000', ip: '9' })).status, 429);
  for (let i = 0; i < 10; i++) assert.ok((await t.alerts.subscribe({ email: 'same@x.com', q: `Milton Duo DLX ${1000 + i}`, ip: `ip${i}` })).ok);
  assert.match((await t.alerts.subscribe({ email: 'same@x.com', q: 'Milton Duo DLX 1011', ip: 'z' })).error, /already have 10/);
});

test('daily check: only confirmed alerts, email on a real drop, then quiet for 3 days', async () => {
  const t = setup({ croma: 1100 });
  await t.ps.find('Milton Duo DLX 1000', { ip: '1' });
  await t.alerts.subscribe({ email: 'a@x.com', q: 'Milton Duo DLX 1000', ip: '1' });
  const id = t.db.prepare('SELECT id FROM price_alerts').get().id;
  t.sent.length = 0;
  t.tick(21 * H); t.state.croma = 899;
  assert.deepEqual(await t.alerts.check(), { products: 0, searches: 0, emails: 0 }, 'pending alerts are not checked');
  assert.equal(t.alerts.confirm(id).status, 'on');
  const r = await t.alerts.check();
  assert.deepEqual(r, { products: 1, searches: 1, emails: 1 });
  assert.match(t.sent[0].subject, /^Price drop: Milton Duo DLX 1000 now ₹899 at Croma$/);
  assert.ok(t.sent[0].html.includes(`/api/go/price/`), 'Buy goes through the commission link');
  assert.ok(t.sent[0].html.includes(`/api/alerts/stop/${id}`));
  assert.equal(t.sent[0].headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.equal(t.db.prepare('SELECT base_price FROM price_alerts').get().base_price, 899);
  // Next day: a further drop, but within 3 days of the last email, so no email.
  t.tick(21 * H); t.state.croma = 850;
  assert.equal((await t.alerts.check()).emails, 0);
  // Checked again the same day: nothing is due, no search spent.
  const n = t.calls.length;
  assert.deepEqual(await t.alerts.check(), { products: 0, searches: 0, emails: 0 });
  assert.equal(t.calls.length, n);
  // 3 days later the drop from ₹899 to ₹850 is emailed.
  t.tick(3 * 24 * H); t.state.croma = 850;
  assert.equal((await t.alerts.check()).emails, 1);
  // Stopped alerts get nothing.
  t.alerts.stop(id);
  t.tick(5 * 24 * H); t.state.croma = 700;
  assert.equal((await t.alerts.check()).products, 0);
});

test('a tiny drop (under ₹10 or 2%) is not emailed; no email setup means no checks', async () => {
  const t = setup({ croma: 960 });
  await t.ps.find('Milton Duo DLX 1000', { ip: '1' });
  await t.alerts.subscribe({ email: 'a@x.com', q: 'Milton Duo DLX 1000' });
  t.alerts.confirm(t.db.prepare('SELECT id FROM price_alerts').get().id);
  t.sent.length = 0;
  t.tick(21 * H); t.state.croma = 940;   // ₹9 below ₹949
  assert.equal((await t.alerts.check()).emails, 0);
  const off = setup({ mailer: createMailer() });
  await off.ps.find('Milton Duo DLX 1000', { ip: '1' });
  const r = await off.alerts.subscribe({ email: 'a@x.com', q: 'Milton Duo DLX 1000' });
  assert.deepEqual([r.ok, r.mailed], [true, false], 'saved even without email');
  assert.deepEqual(await off.alerts.check(), { skipped: true });
});

test('owner seeding: background searches that skip the shoppers\' daily limit', async () => {
  const t = setup();
  assert.match(t.ps.seed('').error, /at least one/);
  assert.match(t.ps.seed(Array.from({ length: 31 }, (_, i) => `Milton ${i} litre`)).error, /At most 30/);
  const s = t.ps.seed('Milton Duo DLX 1000\nmilton duo dlx 1000\nPhilips mixer 750W');
  assert.equal(s.total, 2, 'same product typed twice is searched once');
  while (t.ps.adminState().seed.running) await new Promise(r => setImmediate(r));
  const st = t.ps.adminState();
  assert.deepEqual(st.seed.done.map(x => [x.q, x.stores, x.page]), [['Milton Duo DLX 1000', 3, true], ['Philips mixer 750W', 3, true]]);
  assert.deepEqual([st.today.fresh, st.today.owner], [0, 2]);
  assert.equal(st.pages, 2);
});

test('routes: sign up, confirm page needs a button press, stop', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cz-alerts-'));
  const db = openDb(':memory:'), sent = [];
  const server = createApp(db, { uploadsDir: path.join(dir, 'u'), adminKey: 'k', publicSearch: { search: store({ croma: 1100 }) }, mailer: fakeMailer(sent), clock: () => NOW }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (u, body) => fetch(base + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  try {
    await fetch(base + '/api/price-search?q=' + encodeURIComponent('Milton Duo DLX 1000'));
    assert.equal((await post('/api/alerts', { email: 'bad', q: 'Milton Duo DLX 1000' })).status, 400);
    const r = await (await post('/api/alerts', { email: 'a@x.com', q: 'Milton Duo DLX 1000' })).json();
    assert.equal(r.status, 'pending');
    const id = db.prepare('SELECT id FROM price_alerts').get().id;
    const page = await (await fetch(`${base}/api/alerts/confirm/${id}`)).text();
    assert.match(page, /<form method="post"><button type="submit">Turn on alert<\/button>/);
    assert.equal(db.prepare('SELECT status FROM price_alerts').get().status, 'pending', 'opening the link alone changes nothing');
    assert.match(await (await fetch(`${base}/api/alerts/confirm/${id}`, { method: 'POST' })).text(), /Your alert is on/);
    assert.equal(db.prepare('SELECT status FROM price_alerts').get().status, 'on');
    assert.match(await (await fetch(`${base}/api/alerts/stop/${id}`, { method: 'POST' })).text(), /Alert stopped/);
    assert.equal(db.prepare('SELECT status FROM price_alerts').get().status, 'off');
    assert.equal((await fetch(`${base}/api/alerts/stop/nope`)).status, 404);
    assert.equal((await fetch(base + '/api/admin/price-alerts')).status, 401);
    const st = await (await fetch(base + '/api/admin/price-alerts', { headers: { 'X-Admin-Key': 'k' } })).json();
    assert.deepEqual([st.mail, st.counts.off, st.recent[0].email], [true, 1, 'a***@x.com']);
    const seed = await fetch(base + '/api/admin/price-search/seed', { method: 'POST', headers: { 'X-Admin-Key': 'k', 'content-type': 'application/json' }, body: JSON.stringify({ queries: ['Philips mixer 750W'] }) });
    assert.equal((await seed.json()).total, 1);
  } finally { server.close(); }
});

test('mailer: Brevo request, and not configured without a key', async () => {
  const seen = [];
  const m = createMailer({ apiKey: 'xk', from: 'alerts@giazonest.com', fetch: async (url, o) => { seen.push([url, o]); return { ok: true }; } });
  assert.deepEqual(await m.send({ to: 'a@x.com', subject: 'S', html: '<p>h</p>', text: 't' }), { ok: true });
  assert.equal(seen[0][0], 'https://api.brevo.com/v3/smtp/email');
  assert.equal(seen[0][1].headers['api-key'], 'xk');
  assert.deepEqual(JSON.parse(seen[0][1].body).sender, { email: 'alerts@giazonest.com', name: 'Comparezo' });
  assert.equal(createMailer().configured, false);
  assert.equal((await createMailer().send({})).ok, false);
});
