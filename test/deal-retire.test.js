const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { openDb } = require('../server/db');
const { seed } = require('../server/seed');
const { createApp } = require('../server/app');

const noDeals = { list: async () => ({ connected: false, deals: [] }) };
const fakeNet = () => ({ list: async () => ({ connected: false, deals: [] }), connected: false });

async function titlesOn(db, dir, days) {
  const server = createApp(db, { uploadsDir: dir, adminKey: 'k', deals: noDeals, admitad: fakeNet(), vcommission: fakeNet(), clock: () => Date.now() + days * 86400000 }).listen(0);
  try {
    const r = await (await fetch(`http://127.0.0.1:${server.address().port}/api/deals`)).json();
    return r.deals.filter(d => d.own).map(d => d.title).sort();
  } finally { server.close(); }
}

test('hand-added deals with no end date retire: Amazon after 7 days, others after 30; store-wide links and dated deals do not', async () => {
  const db = openDb(':memory:'); seed(db);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cz-'));
  const server = createApp(db, { uploadsDir: dir, adminKey: 'k', deals: noDeals, admitad: fakeNet(), vcommission: fakeNet() }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`, H = { 'X-Admin-Key': 'k', 'Content-Type': 'application/json' };
  const add = b => fetch(`${base}/api/admin/my-deals`, { method: 'POST', headers: H, body: JSON.stringify({ category: 'Fashion & Clothing', subCategory: 'Footwear', ...b }) }).then(r => r.json());
  const far = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
  const amz = await add({ title: 'Amazon shoe', store: 'Amazon', url: 'https://www.amazon.in/dp/B000000001?tag=comparezodeal-21' });
  await add({ title: 'Myntra shoe', store: 'Myntra', url: 'https://www.myntra.com/x' });
  await add({ title: 'Dated shoe', store: 'Amazon', url: 'https://www.amazon.in/dp/B000000002', endsAt: far });
  await add({ title: 'Bewakoof store', store: 'Bewakoof', url: 'https://www.bewakoof.com/', category: 'Whole store', subCategory: null });
  const rows = await (await fetch(`${base}/api/admin/my-deals`, { headers: H })).json();
  assert.ok(rows.find(r => r.title === 'Amazon shoe').auto_ends_at, 'admin list shows when it will hide');
  server.close();
  try {
    assert.deepEqual(await titlesOn(db, dir, 0), ['Amazon shoe', 'Bewakoof store', 'Dated shoe', 'Myntra shoe']);
    assert.deepEqual(await titlesOn(db, dir, 8), ['Bewakoof store', 'Dated shoe', 'Myntra shoe']);
    assert.deepEqual(await titlesOn(db, dir, 31), ['Bewakoof store', 'Dated shoe']);
    // Saving the Amazon deal again counts as re-checking it: it comes back for another 7 days.
    db.prepare("UPDATE my_deals SET checked_at = datetime('now', '+8 days') WHERE id = ?").run(amz.id);
    assert.ok((await titlesOn(db, dir, 8)).includes('Amazon shoe'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
