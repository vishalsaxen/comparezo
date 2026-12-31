const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { openDb } = require('../server/db');
const { seed } = require('../server/seed');
const { createApp } = require('../server/app');

function fakeMailer() { const sent = []; return { sent, configured: true, send: async m => { sent.push(m); return { ok: true }; }, check: async () => ({ ok: true }) }; }

test('Contact us: saved, emailed to the owner with Reply-To the customer, from any site', async () => {
  const db = openDb(':memory:'); seed(db);
  const mailer = fakeMailer();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cz-'));
  const server = createApp(db, { uploadsDir: dir, adminKey: 'k', mailer, contactEmail: 'gizee@giazonest.com' }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (body, h = {}) => fetch(`${base}/api/contact`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://shop.giazonest.com', ...h }, body: JSON.stringify(body) });
  try {
    const pre = await fetch(`${base}/api/contact`, { method: 'OPTIONS', headers: { Origin: 'https://shop.giazonest.com' } });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-origin'), '*');

    const r = await post({ name: 'Asha', email: 'Asha@Example.com', topic: 'Partnership', message: 'Hello <b>team</b>, can we work together?', page: 'landing' });
    assert.equal(r.status, 200);
    assert.equal(mailer.sent.length, 1);
    const m = mailer.sent[0];
    assert.equal(m.to, 'gizee@giazonest.com');
    assert.deepEqual(m.replyTo, { email: 'asha@example.com', name: 'Asha' });
    assert.match(m.subject, /Partnership/);
    assert.ok(m.html.includes('&lt;b&gt;team&lt;/b&gt;'));   // customer text is escaped
    const row = db.prepare('SELECT * FROM contact_messages').get();
    assert.equal(row.emailed, 1);

    assert.equal((await post({ name: 'A', email: 'bad', message: 'hello there' })).status, 400);
    assert.equal((await post({ name: '', email: 'a@b.com', message: 'hello there' })).status, 400);
    // a bot filling the hidden field gets "ok" but nothing is saved or sent
    assert.equal((await post({ name: 'Bot', email: 'b@b.com', message: 'buy now', website: 'x' })).status, 200);
    assert.equal(mailer.sent.length, 1);
    // 5 tries an hour from one address (the four above count too)
    assert.equal((await post({ name: 'B', email: 'b@b.com', message: 'hello again' })).status, 200);
    assert.equal((await post({ name: 'B', email: 'b@b.com', message: 'hello again' })).status, 429);

    assert.equal((await fetch(`${base}/api/admin/contact-messages`)).status, 401);
    const list = await (await fetch(`${base}/api/admin/contact-messages`, { headers: { 'X-Admin-Key': 'k' } })).json();
    assert.equal(list.to, 'gizee@giazonest.com');
    assert.equal(list.messages.length, 2);
  } finally { server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Contact us: a message is still saved when email fails', async () => {
  const db = openDb(':memory:'); seed(db);
  const { createContact } = require('../server/contact');
  const c = createContact(db, { to: 'gizee@giazonest.com', mailer: { send: async () => ({ ok: false, error: 'Brevo 401' }) } });
  assert.equal((await c.submit({ name: 'R', email: 'r@x.in', message: 'please call me' })).ok, true);
  const row = db.prepare('SELECT * FROM contact_messages').get();
  assert.equal(row.emailed, 0);
  assert.equal(row.email_error, 'Brevo 401');
});

test('GET /api/stats: live counts of deals, stores and categories for the welcome page, from any site', async () => {
  const db = openDb(':memory:'); seed(db);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cz-'));
  const server = createApp(db, { uploadsDir: dir, adminKey: 'k' }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const H = { 'X-Admin-Key': 'k', 'Content-Type': 'application/json' };
  try {
    for (const [t, store, category, sub] of [['A', 'Myntra', 'Fashion & Clothing', 'Footwear'], ['B', 'myntra', 'Fashion & Clothing', 'Footwear'], ['C', 'Ajio', 'Whole store', null]])
      await fetch(`${base}/api/admin/my-deals`, { method: 'POST', headers: H, body: JSON.stringify({ title: t, store, category, subCategory: sub, url: 'https://x.in/' + t }) });
    const r = await fetch(`${base}/api/stats`, { headers: { Origin: 'https://example.com' } });
    assert.equal(r.headers.get('access-control-allow-origin'), '*');
    const c = await r.json();
    assert.deepEqual([c.deals, c.stores, c.categories], [3, 2, 1]);
  } finally { server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('welcome page visit counter: counts a visitor once a day, reads without counting, any site may call it', async () => {
  const db = openDb(':memory:'); seed(db);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cz-'));
  let now = Date.parse('2027-01-01T06:00:00Z');
  const server = createApp(db, { uploadsDir: dir, adminKey: 'k', clock: () => now }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const hit = id => fetch(`${base}/api/visits/welcome`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://x.test' }, body: JSON.stringify({ id }) });
  try {
    let r = await hit('a'); assert.equal(r.headers.get('access-control-allow-origin'), '*'); assert.equal((await r.json()).total, 1);
    assert.equal((await (await hit('a')).json()).total, 1);            // same visitor, same day
    assert.equal((await (await hit('b')).json()).total, 2);
    assert.equal((await (await fetch(`${base}/api/visits/welcome`)).json()).total, 2);   // GET doesn't count
    now += 86400000;
    assert.equal((await (await hit('a')).json()).total, 3);            // next day counts again
    assert.equal((await fetch(`${base}/api/visits/other`)).status, 404);
  } finally { server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
