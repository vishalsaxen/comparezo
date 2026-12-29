const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { openDb } = require('../server/db');
const { seed } = require('../server/seed');
const { createApp } = require('../server/app');
const { createDealCleanup } = require('../server/deal-cleanup');

const noDeals = { list: async () => ({ connected: false, deals: [] }) };
const fakeNet = () => ({ list: async () => ({ connected: false, deals: [] }), connected: false });
const DAY = 86400000;

async function setup() {
  const db = openDb(':memory:'); seed(db);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cz-'));
  const server = createApp(db, { uploadsDir: dir, adminKey: 'k', deals: noDeals, admitad: fakeNet(), vcommission: fakeNet() }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`, H = { 'X-Admin-Key': 'k', 'Content-Type': 'application/json' };
  const add = b => fetch(`${base}/api/admin/my-deals`, { method: 'POST', headers: H, body: JSON.stringify({ category: 'Fashion & Clothing', subCategory: 'Footwear', ...b }) }).then(r => r.json());
  const yesterday = new Date(Date.now() - 2 * DAY).toISOString().slice(0, 10), far = new Date(Date.now() + 60 * DAY).toISOString().slice(0, 10);
  await add({ title: 'Amazon shoe', store: 'Amazon', url: 'https://www.amazon.in/dp/B000000001?tag=comparezodeal-21' });
  await add({ title: 'Myntra shoe', store: 'Myntra', url: 'https://www.myntra.com/x' });
  await add({ title: 'Dated shoe', store: 'Amazon', url: 'https://www.amazon.in/dp/B000000002', endsAt: far });
  await add({ title: 'Bewakoof store', store: 'Bewakoof', url: 'https://www.bewakoof.com/', category: 'Whole store', subCategory: null });
  // an already-ended deal (end date in the past; the add form refuses past dates, so set it directly)
  const ended = await add({ title: 'Ended shoe', store: 'Myntra', url: 'https://www.myntra.com/y', endsAt: far });
  db.prepare('UPDATE my_deals SET ends_at = ? WHERE id = ?').run(yesterday, ended.id);
  return { db, dir, server, base, H };
}
const titles = db => db.prepare('SELECT title FROM my_deals ORDER BY title').all().map(r => r.title);

test('12:00 am clean-up deletes ended deals, and no-end-date deals once too old (Amazon 7 days, others 30); keeps store links and dated deals', async () => {
  const { db, dir, server, base, H } = await setup();
  try {
    // tonight's preview, from the admin page
    const st = await (await fetch(`${base}/api/admin/deal-cleanup`, { headers: H })).json();
    assert.deepEqual(st.upcoming.map(u => u.title), ['Ended shoe']);
    // day 0: only the ended deal goes
    createDealCleanup(db, { clock: () => Date.now() }).run();
    assert.deepEqual(titles(db), ['Amazon shoe', 'Bewakoof store', 'Dated shoe', 'Myntra shoe']);
    // day 9: the Amazon deal with no end date goes
    const r9 = createDealCleanup(db, { clock: () => Date.now() + 9 * DAY }).run();
    assert.deepEqual(r9.deleted.map(x => x.title), ['Amazon shoe']);
    // day 32: the Myntra deal goes too; the store link and the dated deal stay
    createDealCleanup(db, { clock: () => Date.now() + 32 * DAY }).run();
    assert.deepEqual(titles(db), ['Bewakoof store', 'Dated shoe']);
  } finally { server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the automatic run happens once per India day, and re-saving a deal restarts its count', async () => {
  const { db, dir, server, base, H } = await setup();
  try {
    const later = createDealCleanup(db, { clock: () => Date.now() + 9 * DAY });
    // re-save the Amazon deal "on day 5": its count restarts, so on day 9 it stays
    const amz = db.prepare("SELECT id FROM my_deals WHERE title = 'Amazon shoe'").get().id;
    db.prepare("UPDATE my_deals SET checked_at = datetime('now', '+5 days') WHERE id = ?").run(amz);
    assert.ok(later.tick(), 'first tick of the day runs');
    assert.equal(later.tick(), null, 'second tick the same day does nothing');
    assert.ok(titles(db).includes('Amazon shoe'));
    assert.ok(!titles(db).includes('Ended shoe'));
  } finally { server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
