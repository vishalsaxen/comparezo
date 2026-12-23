const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { openDb } = require('../server/db');
const { createApp } = require('../server/app');
const { createVcommission } = require('../server/vcommission');

const CAMPAIGNS = [
  { id: 101, title: 'Myntra - CPS (India)', status: 'active', tracking_link: 'https://tracking.vcommission.com/click?campaign=101&pub=9', preview_url: 'https://www.myntra.com', countries: ['IN'] },
  { id: 102, title: 'Ajio CPS - India', status: 'active', tracking_link: 'https://tracking.vcommission.com/click?campaign=102&pub=9', preview_url: 'https://www.ajio.com', countries: ['IN'] },
];

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cz-api-'));
  const db = openDb(':memory:');
  const vcommission = createVcommission({ apiKey: 'K', fetch: async () => ({ ok: true, json: async () => ({ data: CAMPAIGNS }) }) });
  const sent = [];
  const mailer = { configured: true, send: async m => { sent.push(m); return { ok: true }; } };
  const server = createApp(db, { uploadsDir: path.join(dir, 'u'), adminKey: 'k', vcommission, mailer, siteCheckEmail: 'owner@example.com' }).listen(0);
  return { db, sent, server, base: `http://127.0.0.1:${server.address().port}` };
}
const post = (base, url, body, admin) => fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json', ...(admin ? { 'X-Admin-Key': 'k' } : {}) }, body: JSON.stringify(body || {}) });

test('request → email check → approval → calls → revoke', async () => {
  const { db, sent, server, base } = setup();
  try {
    // 1. request (bad input refused)
    assert.equal((await post(base, '/api/developers/request', { email: 'nope', name: 'X', purpose: 'Show deals on my blog every day' })).status, 400);
    const r = await post(base, '/api/developers/request', { email: 'dev@example.com', name: 'Deal Blog', site: 'https://blog.example', purpose: 'Show Comparezo deals on my deals blog' });
    assert.equal(r.status, 200);
    assert.equal(sent[0].to, 'dev@example.com');
    const token = sent[0].text.match(/verify\/([a-f0-9]+)/)[1];
    // approving before the email check is refused
    const id = db.prepare('SELECT id FROM api_partners').get().id;
    assert.equal((await post(base, `/api/admin/api-partners/${id}/approve`, {}, true)).status, 400);
    // 2. email check: redirect to the developers page, owner told
    const v = await fetch(`${base}/api/developers/verify/${token}`, { redirect: 'manual' });
    assert.equal(v.status, 302); assert.match(v.headers.get('location'), /developers\.html\?confirmed=1/);
    assert.equal(sent[1].to, 'owner@example.com');
    // admin needs the key
    assert.equal((await fetch(base + '/api/admin/api-partners')).status, 401);
    // 3. approval: key returned once, emailed, only the hash kept
    const a = await (await post(base, `/api/admin/api-partners/${id}/approve`, { limit: 50 }, true)).json();
    assert.match(a.key, /^cz_[a-f0-9]{40}$/);
    assert.equal(sent[2].to, 'dev@example.com'); assert.ok(sent[2].text.includes(a.key));
    const row = db.prepare('SELECT key_hash, key_prefix, daily_limit FROM api_partners WHERE id = ?').get(id);
    assert.notEqual(row.key_hash, a.key); assert.equal(row.daily_limit, 50);
    // 4. calls
    assert.equal((await fetch(base + '/v1/deals')).status, 401);
    const h = { headers: { 'X-API-Key': a.key } };
    const deals = await (await fetch(base + '/v1/deals?store=myntra', h)).json();
    assert.equal(deals.total, 1);
    assert.match(deals.deals[0].url, new RegExp(`/v1/go/vcommission-101\\?p=${id}$`));
    const stores = await (await fetch(base + '/v1/stores', h)).json();
    assert.deepEqual(stores.stores.map(s => s.name).sort(), ['Ajio', 'Myntra']);
    // the deal link counts the partner's click, then goes through Comparezo's own tracking
    const go = await fetch(base + `/v1/go/vcommission-101?p=${id}`, { redirect: 'manual' });
    assert.equal(go.headers.get('location'), '/api/go/vcommission/101');
    assert.equal(db.prepare('SELECT clicks FROM api_partners WHERE id = ?').get(id).clicks, 1);
    // owner turns a network off: its deals leave the API
    await post(base, '/api/admin/api-partners/networks', { networks: ['own', 'admitad', 'cuelinks'] }, true);
    assert.equal((await (await fetch(base + '/v1/deals', h)).json()).total, 0);
    // list shows usage
    const list = await (await fetch(base + '/api/admin/api-partners', { headers: { 'X-Admin-Key': 'k' } })).json();
    assert.equal(list.partners[0].status, 'approved'); assert.ok(list.partners[0].total_calls >= 3);
    // 5. revoke
    await post(base, `/api/admin/api-partners/${id}/revoke`, {}, true);
    assert.equal((await fetch(base + '/v1/deals', h)).status, 401);
  } finally { server.close(); }
});

test('daily limit and CORS', async () => {
  const { db, sent, server, base } = setup();
  try {
    await post(base, '/api/developers/request', { email: 'a@example.com', name: 'A', purpose: 'A Telegram bot posting deals' });
    await fetch(`${base}/api/developers/verify/${sent[0].text.match(/verify\/([a-f0-9]+)/)[1]}`, { redirect: 'manual' });
    const id = db.prepare('SELECT id FROM api_partners').get().id;
    const { key } = await (await post(base, `/api/admin/api-partners/${id}/approve`, { limit: 10 }, true)).json();
    for (let i = 0; i < 10; i++) assert.equal((await fetch(base + '/v1/categories', { headers: { 'X-API-Key': key } })).status, 200);
    const over = await fetch(base + '/v1/categories', { headers: { 'X-API-Key': key, Origin: 'https://someone.example' } });
    assert.equal(over.status, 429);
    assert.equal(over.headers.get('access-control-allow-origin'), '*');
    // a second request from the same email while one is open is refused
    assert.equal((await post(base, '/api/developers/request', { email: 'a@example.com', name: 'A', purpose: 'Again, a Telegram bot' })).status, 409);
  } finally { server.close(); }
});
