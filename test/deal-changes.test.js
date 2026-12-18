const { test } = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../server/db');
const { createApp } = require('../server/app');
const { createDeals } = require('../server/deals');
const { createDealChanges } = require('../server/deal-changes');
const { TABLES } = require('../server/firestore-sync');

const DAY = 86400 * 1000;
const at = s => Date.parse(s + 'T06:30:00Z');   // noon in India
const net = (...ids) => ({ connected: true, deals: ids.map(([id, extra = {}]) => ({ id, title: `Deal ${id}`, store: 'Myntra', ...extra })) });

test('Deal changes: added, paused, back, expired and deleted, per day and network', () => {
  const db = openDb(':memory:');
  let t = at('2026-12-01'), saves = 0;
  const c = createDealChanges(db, { now: () => t, onChange: () => saves++ });

  // Day 1: first look. Deals already there are recorded quietly, not reported as added.
  c.observe({ mine: net(), cuelinks: net(['cuelinks-1'], ['cuelinks-2', { endsAt: '2026-12-02' }]), admitad: net(['admitad-9']) });
  assert.equal(c.report({ day: '2026-12-01' }).rows.length, 0);
  assert.deepEqual(c.report().trackingSince, { 'Your deal': '2026-12-01', Admitad: '2026-12-01', Cuelinks: '2026-12-01' });

  // Within 30 minutes nothing is checked again.
  t += 10 * 60 * 1000;
  assert.equal(c.observe({ cuelinks: net() }).checked, false);

  // Day 2: Cuelinks adds 3 and drops 1 (paused) and 2 (its end date); I add my own deal; Admitad fails.
  t = at('2026-12-02');
  c.observe({ mine: net(['my-1']), cuelinks: net(['cuelinks-3', { code: 'SAVE10' }]), admitad: { connected: true, deals: [], error: 'Admitad 500' } });
  let r = c.report({ day: '2026-12-02' });
  assert.deepEqual(r.rows.map(x => [x.change, x.network, x.deal]), [
    ['added', 'Cuelinks', 'cuelinks-3'], ['added', 'Your deal', 'my-1'], ['paused', 'Cuelinks', 'cuelinks-1'], ['expired', 'Cuelinks', 'cuelinks-2']]);
  assert.equal(r.rows[0].code, 'SAVE10');
  assert.deepEqual(r.byNetwork, { Cuelinks: { added: 1, removed: 2 }, 'Your deal': { added: 1, removed: 0 } });
  assert.equal(r.liveNow.Admitad, 1);   // the failed list did not remove Admitad's deal

  // Day 3: Cuelinks un-pauses 1; an empty Admitad list (outage) is skipped; I delete my deal.
  t = at('2026-12-03');
  const out = c.observe({ mine: net(), cuelinks: net(['cuelinks-1'], ['cuelinks-3']), admitad: net() });
  assert.ok(out.skipped.Admitad);
  r = c.report({ day: '2026-12-03' });
  assert.deepEqual(r.rows.map(x => [x.change, x.deal]), [['back', 'cuelinks-1'], ['deleted', 'my-1']]);

  // A range, newest day first, and the list of recent days.
  r = c.report({ from: '2026-12-01', to: '2026-12-03' });
  assert.equal(r.rows.length, 6);
  assert.equal(r.rows[0].day, '2026-12-03');
  assert.deepEqual(r.recentDays, [{ day: '2026-12-03', added: 1, removed: 1 }, { day: '2026-12-02', added: 2, removed: 2 }]);
  assert.ok(saves >= 2);
  assert.ok(TABLES.some(([n]) => n === 'deal_log') && TABLES.some(([n]) => n === 'deal_changes'));   // kept in Firestore
});

test('Deal changes report is owner only and checks the live deals', async () => {
  let offers = [{ id: 7, title: 'Ajio sale', url: 'https://www.ajio.com/sale', store: 'Ajio' }];
  const deals = createDeals({ apiKey: 'c', fetch: async () => ({ ok: true, status: 200, json: async () => ({ offers }) }) });
  const db = openDb(':memory:');
  const server = createApp(db, { uploadsDir: '/tmp/cz-dc', adminKey: 'k', deals }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const admin = q => fetch(`${base}/api/admin/deal-changes${q}`, { headers: { 'X-Admin-Key': 'k' } }).then(r => r.json());
  try {
    assert.equal((await fetch(`${base}/api/admin/deal-changes`)).status, 401);
    let r = await admin('?check=1');
    assert.equal(r.liveNow.Cuelinks, 1);
    assert.equal(r.rows.length, 0);
    offers = [{ id: 8, title: 'Nykaa 20% off', url: 'https://www.nykaa.com/', store: 'Nykaa' }];
    await deals.list({ refresh: true });
    r = await admin('?check=1');
    assert.deepEqual(r.rows.map(x => [x.change, x.network, x.title, x.store]), [['added', 'Cuelinks', 'Nykaa 20% off', 'Nykaa'], ['paused', 'Cuelinks', 'Ajio sale', 'Ajio']]);
  } finally { server.close(); }
});

test('Deal changes: a network connected later shows its deals as added that day', () => {
  const db = openDb(':memory:');
  let t = at('2026-12-01');
  const c = createDealChanges(db, { now: () => t });
  c.observe({ mine: net(), cuelinks: net(['cuelinks-1']) });
  t = at('2026-12-18');
  c.observe({ mine: net(), cuelinks: net(['cuelinks-1']), vcommission: net(['vcommission-1'], ['vcommission-2']) });
  const r = c.report({ day: '2026-12-18' });
  assert.deepEqual(r.rows.map(x => [x.change, x.network, x.deal]), [['added', 'vCommission', 'vcommission-1'], ['added', 'vCommission', 'vcommission-2']]);
  assert.equal(r.trackingSince.vCommission, '2026-12-18');
});

test('Deal changes: a later network recorded quietly before is reported as added on its first day, once', () => {
  const db = openDb(':memory:');
  let t = at('2026-12-01');
  const c = createDealChanges(db, { now: () => t });
  c.observe({ mine: net(), cuelinks: net(['cuelinks-1']) });
  // As the old code did on 18 Dec: vCommission marked as started and its deals logged with no change rows.
  db.prepare("INSERT INTO feed_state (key, value) VALUES ('deal-changes:vcommission', '2026-12-18')").run();
  db.prepare("INSERT INTO deal_log (deal, network, title, store, first_day, live, changed_day) VALUES ('vcommission-1', 'vCommission', 'Old title', 'Myntra', '2026-12-18', 1, '2026-12-18')").run();
  t = at('2026-12-19');
  c.observe({ mine: net(), cuelinks: net(['cuelinks-1']), vcommission: net(['vcommission-1'], ['vcommission-2']) });
  assert.deepEqual(c.report({ from: '2026-12-18', to: '2026-12-18' }).rows.map(x => [x.change, x.deal, x.title]), [['added', 'vcommission-1', 'Deal vcommission-1']]);
  assert.deepEqual(c.report({ from: '2026-12-19', to: '2026-12-19' }).rows.map(x => [x.change, x.deal]), [['added', 'vcommission-2']]);
  t += 3600 * 1000;
  c.observe({ mine: net(), cuelinks: net(['cuelinks-1']), vcommission: net(['vcommission-1'], ['vcommission-2']) });
  assert.equal(c.report({ from: '2026-12-18', to: '2026-12-19' }).rows.length, 2);   // not added twice
});
