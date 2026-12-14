const { test } = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { openDb } = require('../server/db');
const { createApp } = require('../server/app');
const { createPriceSearch, keyOf } = require('../server/price-search');

const NOW = Date.parse('2026-12-10T06:00:00Z');
// A stand-in for the store search: counts calls and answers like createStoreSearch does.
function fakeSearch(calls = []) {
  return async q => {
    calls.push(q);
    return { q, sources: [{ name: 'Google Shopping', ok: true, count: 3 }], results: [
      { id: 1, store: 'Flipkart', title: 'Google Pixel 11 128GB Obsidian', price: 79999, mrp: 84999, url: 'https://www.flipkart.com/pixel-11/p/itm1', image: 'https://img/1.jpg', source: 'Google Shopping', match: 'exact' },
      { id: 2, store: 'Croma', title: 'Google Pixel 11 128GB', price: 78499, mrp: null, url: 'https://www.croma.com/pixel-11/p/2', image: null, source: 'Google Shopping', match: 'exact' },
      { id: 3, store: 'Amazon.in', title: 'Google Pixel 11 Pro 128GB', price: 69999, mrp: null, url: 'https://www.amazon.in/dp/B0X', image: null, source: 'Google Shopping', match: 'close', why: 'Pro, not the base model' },
    ] };
  };
}

test('same product, however typed, shares one saved answer for 6 hours', () => {
  assert.equal(keyOf('Google Pixel 11 128 GB'), keyOf('google  pixel 11 128gb'));
  assert.notEqual(keyOf('Pixel 11 128GB'), keyOf('Pixel 11 256GB'));
});

test('shopper results: cheapest exact match is the best price; store links stay on the server', async () => {
  const db = openDb(':memory:'), calls = [];
  let now = NOW;
  const ps = createPriceSearch(db, { search: fakeSearch(calls), clock: () => now });
  const r = await ps.find('Google Pixel 11 128GB', { ip: '1.1.1.1' });
  assert.equal(r.cached, false);
  assert.equal(r.best, 2, 'Croma ₹78,499 is the cheapest exact match (the cheaper Amazon one is a Pro)');
  assert.equal(r.stores, 3);
  assert.ok(r.results.every(x => !('url' in x)), 'no store links in the shopper answer');
  assert.deepEqual(ps.link(r.key, 1), { url: 'https://www.flipkart.com/pixel-11/p/itm1', store: 'Flipkart', title: 'Google Pixel 11 128GB Obsidian' });

  const again = await ps.find('google pixel 11 128 gb', { ip: '2.2.2.2' });
  assert.equal(again.cached, true); assert.equal(calls.length, 1);
  now += 7 * 3_600_000;
  assert.equal((await ps.find('Google Pixel 11 128GB', { ip: '3.3.3.3' })).cached, false);
  assert.equal(calls.length, 2, 'searched again after 6 hours');
});

test('daily limit: saved answers still served, then a friendly stop with popular searches', async () => {
  const db = openDb(':memory:'), calls = [];
  const ps = createPriceSearch(db, { search: fakeSearch(calls), clock: () => NOW });
  ps.setLimit(1);
  await ps.find('Pixel 11 128GB', { ip: 'a' });
  const cached = await ps.find('Pixel 11 128GB', { ip: 'b' });
  assert.equal(cached.cached, true);
  const stop = await ps.find('boAt Airdopes 141', { ip: 'c' });
  assert.equal(stop.limited, true);
  assert.deepEqual(stop.popular, ['Pixel 11 128GB']);
  const owner = await ps.find('boAt Airdopes 141', { ip: 'c', owner: true });
  assert.equal(owner.cached, false, 'the owner is never limited');
  assert.deepEqual({ ...ps.adminState().today }, { fresh: 1, cached: 1, limited: 1, owner: 1, ai: 0, web: 0 }, 'owner searches are counted apart');
  assert.equal(calls.length, 2);
  assert.match(ps.setLimit(-3).error, /0 to 500/);
});

test('per-IP limit and too-short searches', async () => {
  const db = openDb(':memory:');
  const ps = createPriceSearch(db, { search: fakeSearch(), clock: () => NOW });
  assert.equal((await ps.find('x', { ip: 'z' })).status, 400);
  for (let i = 0; i < 8; i++) assert.ok(!(await ps.find(`Pixel ${i} phone`, { ip: 'z' })).error);
  assert.equal((await ps.find('Pixel 9 phone', { ip: 'z' })).status, 429);
  assert.ok(!(await ps.find('Pixel 9 phone', { ip: 'other' })).error);
});

test('API: public search, Buy link redirects through a commission link and counts a click', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cz-ps-'));
  const db = openDb(':memory:');
  const server = createApp(db, { uploadsDir: path.join(dir, 'u'), adminKey: 'k', publicSearch: { search: fakeSearch() }, clock: () => NOW }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await fetch(base + '/api/price-search?q=a')).status, 400);
    const r = await (await fetch(base + '/api/price-search?q=' + encodeURIComponent('Google Pixel 11 128GB'))).json();
    assert.equal(r.results.length, 3);
    const go = await fetch(`${base}/api/go/price/${r.key}/2`, { redirect: 'manual' });
    assert.equal(go.status, 302);
    assert.match(go.headers.get('location'), /croma\.com/);
    assert.equal(db.prepare("SELECT SUM(clicks) AS n FROM deal_clicks WHERE store = 'Croma'").get().n, 1);
    assert.equal((await fetch(`${base}/api/go/price/nope/1`, { redirect: 'manual' })).status, 404);
    assert.deepEqual((await (await fetch(base + '/api/price-search/popular')).json()).popular, ['Google Pixel 11 128GB']);
    assert.equal((await fetch(base + '/api/admin/price-search')).status, 401);
    const st = await (await fetch(base + '/api/admin/price-search', { headers: { 'X-Admin-Key': 'k' } })).json();
    assert.equal(st.dailyLimit, 20); assert.equal(st.today.fresh, 1);
    const set = await fetch(base + '/api/admin/price-search', { method: 'PATCH', headers: { 'X-Admin-Key': 'k', 'Content-Type': 'application/json' }, body: JSON.stringify({ dailyLimit: 5 }) });
    assert.equal((await set.json()).dailyLimit, 5);
  } finally { server.close(); }
});

test('pages for the daily build: 3+ stores, one per product, no store links', async () => {
  const db = openDb(':memory:');
  const ps = createPriceSearch(db, { search: fakeSearch(), clock: () => NOW });
  await ps.find('Google Pixel 11 128GB', { ip: 'a' });
  await ps.find('google pixel 11 128gb', { ip: 'b' });
  const p = ps.pages();
  assert.equal(p.length, 1);
  assert.equal(p[0].stores, 3);
  assert.equal(p[0].results.length, 3);
  assert.ok(p[0].results.every(x => !('url' in x)));
});

test('admin page: the price searches / price pages / alerts box is not inside the hidden product-finder section', () => {
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'products.html'), 'utf8');
  const box = html.indexOf('id="psAdmin"'), find = html.indexOf('id="findWrap"');
  assert.ok(box > 0 && find > 0);
  assert.ok(box < find, 'psAdmin must come before findWrap, which is hidden');
  for (const id of ['seedForm', 'alertAdmin']) assert.ok(html.indexOf(`id="${id}"`) < find, id);
});
