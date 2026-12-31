const { test } = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { openDb } = require('../server/db');
const { createApp } = require('../server/app');
const { createAdmitad } = require('../server/admitad');
const { createDeals } = require('../server/deals');
const { TABLES } = require('../server/firestore-sync');

const NOW = Date.UTC(2026, 10, 14, 9, 0, 0);   // 14 Nov 2026

async function withServer(fn, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cz-'));
  const db = openDb(':memory:');
  const server = createApp(db, { uploadsDir: path.join(dir, 'uploads'), adminKey: 'k', ...opts }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Admin-Key': 'k' }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() };
  };
  try { await fn(call, base, db); } finally { server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}

test('Earnings: owner only, typed-in entries are saved, replaced, summed and deleted', async () => {
  await withServer(async (call, base, db) => {
    assert.equal((await fetch(`${base}/api/admin/earnings`)).status, 401);
    let r = await call('GET', '/api/admin/earnings');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.networks.map(n => n.id), ['earnkaro', 'admitad', 'cuelinks', 'extrape', 'affalliances', 'inrdeals', 'amazon', 'meesho', 'vcommission', 'partnerize']);
    assert.ok(r.body.networks.every(n => n.figures === null && n.dashboard.startsWith('https://')));

    assert.equal((await call('POST', '/api/admin/earnings', { network: 'nope', month: '2026-11' })).status, 400);
    assert.equal((await call('POST', '/api/admin/earnings', { network: 'extrape', month: '2026-13' })).status, 400);
    assert.equal((await call('POST', '/api/admin/earnings', { network: 'extrape', month: '2026-11', pending: -5 })).status, 400);

    const month = r.body.month;
    await call('POST', '/api/admin/earnings', { network: 'extrape', month, pending: '100', confirmed: 50.5 });
    await call('POST', '/api/admin/earnings', { network: 'extrape', month, pending: 120, confirmed: 60, note: 'app' });   // replaces
    await call('POST', '/api/admin/earnings', { network: 'extrape', month: '2026-01', confirmed: 40, paid: 300 });
    await call('POST', '/api/admin/earnings', { network: 'earnkaro', month, pending: 10 });
    r = await call('GET', '/api/admin/earnings');
    const ex = r.body.networks.find(n => n.id === 'extrape');
    assert.equal(ex.source, 'manual');
    assert.deepEqual(ex.figures.thisMonth, { pending: 120, confirmed: 60, paid: 0 });
    assert.deepEqual(ex.figures.total, { pending: 120, confirmed: 100, paid: 300 });
    assert.equal(ex.entries.length, 2);
    assert.deepEqual(r.body.totals.thisMonth, { pending: 130, confirmed: 60, paid: 0 });

    assert.equal((await call('DELETE', '/api/admin/earnings/extrape/2026-01')).status, 200);
    assert.equal((await call('DELETE', '/api/admin/earnings/extrape/2026-01')).status, 404);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM earnings_manual').get().n, 2);
  });
  assert.ok(TABLES.some(([t]) => t === 'earnings_manual'));   // kept in Firestore
});

test('Earnings: Admitad statistics and Cuelinks earnings report are read and mapped', async () => {
  const calls = [];
  const admitadFetch = async (url, opts = {}) => {
    calls.push({ url, body: opts.body });
    if (url.endsWith('/token/')) return { ok: true, status: 200, json: async () => ({ access_token: 'tok', expires_in: 3600 }) };
    const monthly = url.includes('date_start=01.11.2026');
    return { ok: true, status: 200, json: async () => ({ results: monthly
      ? [{ payment_sum_open: '12.5', payment_sum_approved: '7', currency: 'INR' }]
      : [{ payment_sum_open: '12.5', payment_sum_approved: '7', currency: 'INR' }, { payment_sum_open: 3, payment_sum_approved: '100', currency: 'INR' }] }) };
  };
  const cueFetch = async url => {
    calls.push({ url });
    return { ok: true, status: 200, json: async () => ({
      data: [{ month: '2026-11', pending: '50', validated: '20', payable: '5', claimed: '0', rejected: '1', total: '76', currency: 'INR' },
             { month: '2026-10', pending: '0', validated: '100', payable: '0', claimed: '300', rejected: '0', total: '400', currency: 'INR' }],
      totals: { pending: '50', validated: '120', payable: '5', claimed: '300', rejected: '1', total: '476', currency: 'INR' } }) };
  };
  const admitad = createAdmitad({ clientId: 'id', clientSecret: 'sec', websiteId: '42', fetch: admitadFetch, now: () => NOW });
  const deals = createDeals({ apiKey: 'ck', fetch: cueFetch, now: () => NOW });
  await withServer(async call => {
    const r = await call('GET', '/api/admin/earnings');
    const ad = r.body.networks.find(n => n.id === 'admitad');
    assert.equal(ad.source, 'api');
    assert.deepEqual(ad.figures.thisMonth, { pending: 12.5, confirmed: 7, paid: null });
    assert.deepEqual(ad.figures.total, { pending: 15.5, confirmed: 107, paid: null });
    const cue = r.body.networks.find(n => n.id === 'cuelinks');
    assert.deepEqual(cue.figures.thisMonth, { pending: 50, confirmed: 25, paid: 0 });
    assert.deepEqual(cue.figures.total, { pending: 50, confirmed: 125, paid: 300 });
    assert.ok(calls.some(c => /scope=statistics/.test(c.body || '')));
    assert.ok(calls.some(c => /\/statistics\/campaigns\/\?website=42&date_start=01\.11\.2026&date_end=14\.11\.2026/.test(c.url)));
    assert.ok(calls.some(c => /\/reports\/earnings\?start_date=2024-12-01&end_date=2026-11-14/.test(c.url)));
    assert.ok(!JSON.stringify(r.body).includes('sec'));
  }, { admitad, deals, clock: () => NOW });
});

test('Earnings: a failing API falls back to typed-in numbers and shows the error', async () => {
  const admitad = createAdmitad({ clientId: 'id', clientSecret: 'sec', websiteId: '42', now: () => NOW,
    fetch: async () => ({ ok: false, status: 400, json: async () => ({ error: 'invalid_scope' }) }) });
  await withServer(async call => {
    const month = (await call('GET', '/api/admin/earnings')).body.month;
    await call('POST', '/api/admin/earnings', { network: 'admitad', month, confirmed: 9 });
    const ad = (await call('GET', '/api/admin/earnings?refresh=1')).body.networks.find(n => n.id === 'admitad');
    assert.equal(ad.connected, true);
    assert.match(ad.apiError, /invalid_scope/);
    assert.equal(ad.source, 'manual');
    assert.equal(ad.figures.thisMonth.confirmed, 9);
  }, { admitad });
});

const { createPartnerize } = require('../server/partnerize');
test('Earnings: Partnerize conversions are summed by status, following next pages', async () => {
  const calls = [];
  const fetch = async (url, opts) => {
    calls.push({ url, auth: opts.headers.Authorization });
    const conv = (status, amount, currency = 'INR') => ({ conversion_data: { currency, conversion_value: { conversion_status: status, publisher_commission: amount } } });
    if (url.includes('cursor_id=2')) return { ok: true, status: 200, json: async () => ({ conversions: [conv('approved', '30')] }) };
    return { ok: true, status: 200, json: async () => ({ conversions: [conv('pending', 10.5), conv('approved', 20), conv('rejected', 99)],
      hypermedia: { pagination: { next_page: '/reporting/report_publisher/publisher/p1/conversion.json?cursor_id=2' } } }) };
  };
  const partnerize = createPartnerize({ appKey: 'app', apiKey: 'usr', publisherId: 'p1', fetch, now: () => NOW });
  await withServer(async call => {
    const pz = (await call('GET', '/api/admin/earnings')).body.networks.find(n => n.id === 'partnerize');
    assert.equal(pz.source, 'api');
    assert.deepEqual(pz.figures.thisMonth, { pending: 10.5, confirmed: 50, paid: null });
    assert.equal(pz.dashboard, 'https://console.partnerize.com/payments/payments');
    assert.equal(calls[0].auth, 'Basic ' + Buffer.from('app:usr').toString('base64'));
    assert.ok(calls.some(c => c.url.startsWith('https://api.partnerize.com/reporting/report_publisher/publisher/p1/conversion.json?start_date=2026-11-01+00%3A00%3A00')));
    assert.ok(calls.some(c => c.url.includes('cursor_id=2')));
  }, { partnerize, clock: () => NOW });
  assert.deepEqual(await createPartnerize().earnings(), { connected: false });
});

test('Store reports: Admitad per store + latest orders, Cuelinks transactions by store, owner only', async () => {
  const calls = [];
  const admitadFetch = async (url, opts = {}) => {
    calls.push(url);
    if (url.endsWith('/token/')) return { ok: true, status: 200, json: async () => ({ access_token: 'tok', expires_in: 3600 }) };
    if (url.includes('/statistics/actions/')) return { ok: true, status: 200, json: async () => ({ results: [
      { action_date: '2026-11-13 10:20:00', advcampaign_name: 'Nykaa', status: 'pending', cart: '1200', payment: '84', currency: 'INR', subid: 'deals-admitad-5' }] }) };
    return { ok: true, status: 200, json: async () => ({ results: [
      { advcampaign_name: 'Myntra', clicks: 10, leads_sum: 0, sales_sum: 0, payment_sum_open: 0, payment_sum_approved: 0, payment_sum_declined: 0, currency: 'INR' },
      { advcampaign_name: 'Nykaa', clicks: 40, leads_sum: 0, sales_sum: 2, payment_sum_open: '84', payment_sum_approved: '30.5', payment_sum_declined: 0, currency: 'INR' }] }) };
  };
  const cueFetch = async url => {
    calls.push(url);
    return { ok: true, status: 200, json: async () => ({ data: [
      { transaction_date: '2026-11-12', store_name: 'Ajio', sale_amount: '999', user_commission: '50', status: 'Pending' },
      { transaction_date: '2026-11-13', store_name: 'Ajio', sale_amount: '500', user_commission: '25', status: 'Validated' },
      { transaction_date: '2026-11-10', store_name: 'Croma', sale_amount: '2000', user_commission: '20', status: 'Rejected' }] }) };
  };
  const admitad = createAdmitad({ clientId: 'id', clientSecret: 'sec', websiteId: '42', fetch: admitadFetch, now: () => NOW });
  const deals = createDeals({ apiKey: 'ck', fetch: cueFetch, now: () => NOW });
  await withServer(async (call, base) => {
    assert.equal((await fetch(`${base}/api/admin/network-reports`)).status, 401);
    const r = (await call('GET', '/api/admin/network-reports?days=7')).body;
    assert.deepEqual(r.admitad.stores.map(s => s.store), ['Nykaa', 'Myntra']);
    assert.deepEqual(r.admitad.stores[0], { store: 'Nykaa', clicks: 40, sales: 2, conversion: 5, pending: 84, approved: 30.5, declined: 0, currency: 'INR' });
    assert.deepEqual(r.admitad.totals, { clicks: 50, sales: 2, conversion: 4, pending: 84, approved: 30.5, declined: 0 });
    assert.equal(r.admitad.orders[0].store, 'Nykaa');
    assert.equal(r.admitad.orders[0].commission, 84);
    assert.ok(calls.some(u => /\/statistics\/campaigns\/\?website=42&date_start=08\.11\.2026&date_end=14\.11\.2026/.test(u)));
    assert.ok(calls.some(u => /\/statistics\/actions\/\?website=42&date_start=08\.11\.2026/.test(u)));
    assert.equal(r.cuelinks.rows[0].date, '2026-11-13');
    assert.deepEqual(r.cuelinks.totals, { sales: 3, amount: 3499, commission: 95, pending: 50, confirmed: 25, rejected: 20 });
    assert.deepEqual(r.cuelinks.stores[0], { store: 'Ajio', sales: 2, amount: 1499, commission: 75 });
    assert.ok(calls.some(u => /\/transactions\?start_date=2026-11-08&end_date=2026-11-14&page=1&per_page=100/.test(u)));
  }, { admitad, deals });
  // Without keys each network says so; an API error is shown, not thrown.
  await withServer(async call => {
    const r = (await call('GET', '/api/admin/network-reports')).body;
    assert.deepEqual({ admitad: r.admitad, cuelinks: r.cuelinks }, { admitad: { connected: false }, cuelinks: { connected: false } });
    assert.equal(r.comparezo.total, 0);
    assert.deepEqual(r.comparezo.countries, { connected: false });
  });
  const broken = createDeals({ apiKey: 'ck', now: () => NOW, fetch: async () => ({ ok: false, status: 404, json: async () => ({ error: 'Not found' }) }) });
  await withServer(async call => {
    const r = (await call('GET', '/api/admin/network-reports')).body;
    assert.match(r.cuelinks.error, /Cuelinks 404/);
  }, { deals: broken });
});

test('Store reports: Admitad 400 shows the field error, no order_by is sent, and a missing Cuelinks order amount is null', async () => {
  const urls = [];
  const admitad = createAdmitad({ clientId: 'id', clientSecret: 'sec', websiteId: '42', now: () => NOW, fetch: async url => {
    urls.push(url);
    if (url.endsWith('/token/')) return { ok: true, status: 200, json: async () => ({ access_token: 'tok', expires_in: 3600 }) };
    if (url.includes('/statistics/actions/')) return { ok: false, status: 400, json: async () => ({ date_start: ['Enter a valid date.'] }) };
    return { ok: true, status: 200, json: async () => ({ results: [{ advcampaign_name: 'Nykaa', clicks: 4, currency: 'INR' }] }) };
  } });
  const r = await admitad.report({ days: 7 });
  assert.equal(r.stores[0].store, 'Nykaa');
  assert.deepEqual(r.orders, []);
  assert.equal(r.ordersError, 'Admitad report 400: date_start: Enter a valid date.');
  assert.ok(urls.every(u => !u.includes('order_by')));
  const deals = createDeals({ apiKey: 'ck', now: () => NOW, fetch: async () => ({ ok: true, status: 200, json: async () => ({ data: [
    { transaction_date: '2026-11-12', store_name: 'Namecheap - US', user_commission: '0.24', status: 'pending' }] }) }) });
  const c = await deals.transactions({ days: 7 });
  assert.equal(c.rows[0].amount, null);
  assert.equal(c.totals.amount, null);
  assert.equal(c.totals.pending, 0.24);
});
