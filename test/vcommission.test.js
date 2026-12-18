const { test } = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { openDb } = require('../server/db');
const { createApp } = require('../server/app');
const { createVcommission, toDeal, listOf, storeName } = require('../server/vcommission');

const NOW = Date.parse('2026-12-18T10:00:00Z');
const CAMPAIGNS = [
  { id: 101, name: 'Myntra - CPS (India)', status: 'Active', approval_status: 'approved', tracking_link: 'https://tracking.vcommission.com/click?campaign=101&pub=9&aff_sub={aff_sub}',
    preview_url: 'https://www.myntra.com/', logo: 'https://img.vcommission.com/myntra.png', category: 'Fashion', description: '<p>Up to 80% off on fashion</p>' },
  { campaign_id: 'ajio-7', campaign_name: 'AJIO CPS', trackingUrl: 'https://tracking.vcommission.com/click?campaign=7', categories: [{ name: 'Fashion & Clothing' }] },
  { id: 3, name: 'Paused Store', status: 'Paused', tracking_link: 'https://tracking.vcommission.com/click?campaign=3' },
  { id: 4, name: 'Not approved yet', approval_status: 'Pending', tracking_link: 'https://tracking.vcommission.com/click?campaign=4' },
  { id: 5, name: 'No link store' },
  { id: 6, name: 'Old Sale', tracking_link: 'https://tracking.vcommission.com/click?campaign=6', end_date: '2026-11-30' },
];

test('mapping: store names, tracking links without placeholders, skipped campaigns', () => {
  assert.equal(storeName('Myntra - CPS (India)'), 'Myntra');
  assert.equal(storeName('AJIO CPS'), 'AJIO');
  assert.equal(storeName('Lenskart [App + Web]'), 'Lenskart');
  const d = toDeal(CAMPAIGNS[0]);
  assert.deepEqual([d.id, d.store, d.title, d.sourceCategory, d.description], ['vcommission-101', 'Myntra', 'Latest offers on Myntra', 'Fashion', 'Up to 80% off on fashion']);
  assert.equal(d.url, 'https://tracking.vcommission.com/click?campaign=101&pub=9', 'the {aff_sub} placeholder is dropped');
  assert.equal(d.site, 'https://www.myntra.com/');
  assert.equal(toDeal(CAMPAIGNS[1]).id, 'vcommission-ajio-7');
  assert.equal(toDeal(CAMPAIGNS[1]).sourceCategory, 'Fashion & Clothing');
  for (const k of [2, 3, 4]) assert.equal(toDeal(CAMPAIGNS[k]), null, CAMPAIGNS[k].name);
  assert.equal(listOf({ data: { campaigns: CAMPAIGNS } }).length, 6);
  assert.equal(listOf({ campaigns: CAMPAIGNS }).length, 6);
});

test('list: key in the query, expired dropped, cached for an hour, last good list kept on errors', async () => {
  const urls = []; let fail = false, now = NOW;
  const fetch = async url => { urls.push(url); if (fail) return { ok: false, status: 500, json: async () => ({ message: 'down' }) }; return { ok: true, json: async () => ({ success: true, data: CAMPAIGNS }) }; };
  const vc = createVcommission({ apiKey: 'K123', fetch, now: () => now });
  const r = await vc.list();
  assert.equal(urls[0], 'https://api.vcommission.com/v2/publisher/campaigns?apiKey=K123');
  assert.deepEqual(r.deals.map(d => d.store), ['Myntra', 'AJIO']);
  await vc.list(); assert.equal(urls.length, 1, 'cached');
  now += 61 * 60_000; fail = true;
  const r2 = await vc.list();
  assert.match(r2.error, /vCommission 500: down/);
  assert.equal(r2.deals.length, 2, 'last good list kept');
  assert.deepEqual(await createVcommission().list(), { connected: false, deals: [] });
});

test('check never returns the key', async () => {
  const fetch = async () => ({ ok: true, json: async () => ({ data: [{ ...CAMPAIGNS[0], api_key: 'SECRET' }] }) });
  const c = await createVcommission({ apiKey: 'K', fetch }).check();
  assert.ok(!JSON.stringify(c).includes('SECRET'));
  assert.ok(c.campaignFields.includes('tracking_link'));
  assert.equal(c.shown, 1);
});

test('Super Saver Deals: vCommission campaigns listed, clicks counted and sent to the tracking link', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cz-vc-'));
  const db = openDb(':memory:');
  const vcommission = createVcommission({ apiKey: 'K', fetch: async () => ({ ok: true, json: async () => ({ data: CAMPAIGNS }) }) });
  const server = createApp(db, { uploadsDir: path.join(dir, 'u'), adminKey: 'k', vcommission }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const { deals } = await (await fetch(base + '/api/deals')).json();
    const my = deals.find(d => d.store === 'Myntra');
    assert.equal(my.url, '/api/go/vcommission/101');
    assert.equal(my.id, 'vcommission-101');
    const go = await fetch(base + my.url, { redirect: 'manual' });
    assert.equal(go.status, 302);
    assert.equal(go.headers.get('location'), 'https://tracking.vcommission.com/click?campaign=101&pub=9');
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM deal_clicks WHERE deal = 'vcommission-101'").get().n, 1);
    assert.equal((await fetch(base + '/api/go/vcommission/999', { redirect: 'manual' })).status !== 302, true);
    assert.equal((await fetch(base + '/api/admin/vcommission/check')).status, 401);
    const c = await (await fetch(base + '/api/admin/vcommission/check', { headers: { 'X-Admin-Key': 'k' } })).json();
    assert.equal(c.shown, 2);
  } finally { server.close(); }
});

test('vCommission cards show the brand name and its own blurb, not the internal brief', () => {
  const { toDeal } = require('../server/vcommission');
  const d = toDeal({
    id: 14715,
    title: 'LetsBeco.com Ecommerce CPS - India',
    description: '<p>Name:&nbsp;LetsBeco.com Ecommerce CPS - India<br>Channel: Web+mWeb<br>Incentive: Incent<br>Description:&nbsp;<span>BECO is an Indian sustainable home and personal care brand.</span><br>Conversion Flow:<br>* User clicks on the tracking URL</p>',
    tracking_link: 'https://track.vcommission.com/click?campaign_id=14715&pub_id=134547',
    preview_url: 'https://www.letsbeco.com/',
  });
  assert.equal(d.store, 'LetsBeco');
  assert.equal(d.title, 'Latest offers on LetsBeco');
  assert.equal(d.description, 'BECO is an Indian sustainable home and personal care brand.');
});
