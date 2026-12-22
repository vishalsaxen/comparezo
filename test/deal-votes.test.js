const { test } = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../server/db');
const { createApp } = require('../server/app');
const { createDeals } = require('../server/deals');
const { createDealVotes } = require('../server/deal-votes');
const { TABLES } = require('../server/firestore-sync');

test('Deal votes: one per browser per deal, change or take back, limits', () => {
  const db = openDb(':memory:');
  const v = createDealVotes(db);
  const a = 'browser-aaaa-1', b = 'browser-bbbb-2';
  assert.deepEqual(v.vote({ id: a, deal: 'cuelinks-7', vote: 'worked' }, '1.1.1.1'), { deal: 'cuelinks-7', vote: 'worked', worked: 1, failed: 0 });
  v.vote({ id: a, deal: 'cuelinks-7', vote: 'worked' }, '1.1.1.1');   // same vote again: still one
  v.vote({ id: b, deal: 'cuelinks-7', vote: 'failed' }, '2.2.2.2');
  assert.deepEqual(v.counts('cuelinks-7'), { worked: 1, failed: 1 });
  v.vote({ id: b, deal: 'cuelinks-7', vote: 'worked' }, '2.2.2.2');   // changed mind
  assert.deepEqual(v.counts('cuelinks-7'), { worked: 2, failed: 0 });
  v.vote({ id: a, deal: 'cuelinks-7', vote: null }, '1.1.1.1');       // taken back
  assert.deepEqual(v.counts('cuelinks-7'), { worked: 1, failed: 0 });
  assert.deepEqual(v.mine(b), { 'cuelinks-7': 'worked' });
  assert.equal(v.vote({ id: a, deal: 'evil-1', vote: 'worked' }).status, 400);
  assert.equal(v.vote({ id: 'x', deal: 'my-1', vote: 'worked' }).status, 400);
  assert.equal(v.vote({ id: a, deal: 'my-1', vote: 'maybe' }).status, 400);
  let last;
  for (let i = 0; i < 25; i++) last = v.vote({ id: a, deal: `my-${i}`, vote: 'worked' }, '9.9.9.9');
  assert.equal(last.status, 429);   // too many taps from one IP
  assert.ok(TABLES.some(([n]) => n === 'deal_votes'));   // kept in Firestore
});

test('/api/deals adds key, checked time, grabs and votes; /api/deal-votes records a vote', async () => {
  const deals = createDeals({ apiKey: 'c', fetch: async () => ({ ok: true, status: 200, json: async () => ({ offers: [{ id: 7, title: 'Ajio 30% off', url: 'https://www.ajio.com/sale', store: 'Ajio', coupon_code: 'AJ30' }] }) }) });
  const db = openDb(':memory:');
  db.prepare("INSERT INTO deal_clicks (deal, day, clicks, title, store) VALUES ('cuelinks-7', '2026-12-20', 4, 'Ajio', 'Ajio'), ('cuelinks-7', '2026-12-21', 2, 'Ajio', 'Ajio')").run();
  const server = createApp(db, { uploadsDir: '/tmp/cz-dv', adminKey: 'k', deals }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = body => fetch(`${base}/api/deal-votes`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    let d = (await (await fetch(`${base}/api/deals`)).json()).deals[0];
    assert.equal(d.key, 'cuelinks-7');
    assert.ok(d.checkedAt && !Number.isNaN(Date.parse(d.checkedAt)));
    assert.equal(d.grabs, 6);
    assert.deepEqual([d.worked, d.failed], [0, 0]);
    const r = await post({ id: 'browser-aaaa-1', deal: 'cuelinks-7', vote: 'failed' });
    assert.deepEqual(await r.json(), { deal: 'cuelinks-7', vote: 'failed', worked: 0, failed: 1 });
    assert.equal((await post({ id: 'browser-aaaa-1', deal: 'nope', vote: 'failed' })).status, 400);
    d = (await (await fetch(`${base}/api/deals`)).json()).deals[0];
    assert.equal(d.failed, 1);
    assert.deepEqual((await (await fetch(`${base}/api/deal-votes?id=browser-aaaa-1`)).json()).mine, { 'cuelinks-7': 'failed' });
  } finally { server.close(); }
});
