// Daily deal changes for the owner's Linezo tab: which Super Saver Deals were added on a day, and
// which were paused or removed by the affiliate network.
//
// The networks don't tell us when they pause a deal, so we compare. Every time the deals are read
// (they are cached for an hour, and checked at most every CHECK_MS), the live list of each network
// is compared with deal_log, the last state we saw:
//   added    a deal we have never seen before
//   back     a deal that had gone and is live again (the network un-paused it)
//   paused   a deal that is no longer in the network's list before its end date
//            (Admitad, Cuelinks and vCommission only list active offers, so paused and removed look the same)
//   expired  a deal that went on or after its end date
//   deleted  one of your own deals that you deleted on Add products
// The day is India time. Render's free plan sleeps when nobody visits, so a change made while it
// sleeps is noticed (and dated) the next time the site is opened.
//
// Safety: a network whose list failed (error) or came back empty when it had deals before is skipped,
// so an outage never shows up as hundreds of removed deals. On the very first check (when tracking
// began) the deals already there are recorded quietly, not reported as added. A network connected
// later (vCommission, 18 Dec 2026) is different: its deals really are new on Super Saver Deals that
// day, so they are reported as added on the day it was first seen.
const { indiaDay } = require('./deal-clicks');

const CHECK_MS = 30 * 60 * 1000;
const NETWORKS = { mine: 'Your deal', admitad: 'Admitad', cuelinks: 'Cuelinks', vcommission: 'vCommission' };
const CHANGES = ['added', 'back', 'paused', 'expired', 'deleted'];

function createDealChanges(db, { now = () => Date.now(), onChange = null } = {}) {
  const getAll = db.prepare('SELECT * FROM deal_log WHERE network = ?');
  const insertLog = db.prepare(`INSERT INTO deal_log (deal, network, title, store, code, ends_at, first_day, live, changed_day) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`);
  const setLive = db.prepare('UPDATE deal_log SET live = ?, changed_day = ?, title = ?, store = ?, code = ?, ends_at = ? WHERE deal = ?');
  const addChange = db.prepare(`INSERT OR IGNORE INTO deal_changes (day, deal, change, network, title, store, code, ends_at, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const startedOn = db.prepare('SELECT value FROM feed_state WHERE key = ?');
  const markStarted = db.prepare("INSERT OR IGNORE INTO feed_state (key, value) VALUES (?, ?)");
  const earliestStart = db.prepare("SELECT MIN(value) AS d FROM feed_state WHERE key LIKE 'deal-changes:%'");
  // vCommission's first deals were recorded quietly before the rule above existed: add them as
  // 'added' on the day it was first seen. Only vCommission, so older history is left as it was.
  // INSERT OR IGNORE keeps it one-off.
  const backfill = db.prepare(`INSERT OR IGNORE INTO deal_changes (day, deal, change, network, title, store, code, ends_at, at)
    SELECT first_day, deal, 'added', network, title, store, code, ends_at, first_day || 'T12:00:00.000Z' FROM deal_log
    WHERE network = ? AND first_day = ? AND NOT EXISTS (SELECT 1 FROM deal_changes c WHERE c.deal = deal_log.deal AND c.change = 'added')`);
  let lastCheck = 0, backfilled = false;

  const clip = (v, n) => (v == null ? '' : String(v).slice(0, n));
  const norm = d => ({ title: clip(d.title, 160), store: clip(d.store, 60), code: d.code ? clip(d.code, 40) : null, ends: d.endsAt ? String(d.endsAt).slice(0, 10) : null });

  // lists: { mine|admitad|cuelinks: { connected, deals: [{ id, title, store, code, endsAt }], error } }
  // Ids must already carry their prefix (my-1, admitad-2, cuelinks-3).
  function observe(lists, { force = false } = {}) {
    const t = now();
    if (!force && t - lastCheck < CHECK_MS) return { checked: false };
    lastCheck = t;
    const day = indiaDay(t), at = new Date(t).toISOString();
    const out = { checked: true, day, skipped: {}, changes: 0 };
    db.exec('BEGIN');
    try {
      const began = earliestStart.get().d;
      if (!backfilled) {
        backfilled = true;
        const s = (startedOn.get('deal-changes:vcommission') || {}).value;
        if (s && began && s > began) out.changes += Number(backfill.run(NETWORKS.vcommission, s).changes);
      }
      for (const [key, network] of Object.entries(NETWORKS)) {
        const l = lists[key];
        if (!l || !l.connected) continue;
        const known = new Map(getAll.all(network).map(r => [r.deal, r]));
        const wasLive = [...known.values()].filter(r => r.live).length;
        if (l.error) { out.skipped[network] = l.error; continue; }
        if (!l.deals.length && wasLive && key !== 'mine') { out.skipped[network] = 'the network sent no deals'; continue; }
        // The first check of a network records its deals quietly (they were there before tracking began),
        // unless tracking already ran for other networks: then this network is new and its deals are added.
        const first = !startedOn.get(`deal-changes:${key}`);
        if (first) markStarted.run(`deal-changes:${key}`, day);
        const quiet = first && (!began || began >= day);
        const live = new Map(l.deals.map(d => [String(d.id), d]));
        const log = (deal, change, d) => { addChange.run(day, deal, change, network, d.title, d.store, d.code, d.ends, at); out.changes++; };
        for (const [deal, raw] of live) {
          const d = norm(raw), k = known.get(deal);
          if (!k) { insertLog.run(deal, network, d.title, d.store, d.code, d.ends, day, day); if (!quiet) log(deal, 'added', d); }
          else if (!k.live) { setLive.run(1, day, d.title, d.store, d.code, d.ends, deal); log(deal, 'back', d); }
        }
        for (const [deal, k] of known) {
          if (!k.live || live.has(deal)) continue;
          const d = { title: k.title, store: k.store, code: k.code, ends: k.ends_at };
          setLive.run(0, day, k.title, k.store, k.code, k.ends_at, deal);
          log(deal, key === 'mine' ? (k.ends_at && k.ends_at < day ? 'expired' : 'deleted') : (k.ends_at && k.ends_at <= day ? 'expired' : 'paused'), d);
        }
      }
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    if (onChange && out.changes) onChange();
    return out;
  }

  // The owner's report for one day or a range of days (from..to, both YYYY-MM-DD, India time).
  function report({ from, to } = {}) {
    const ok = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
    const today = indiaDay(now());
    to = ok(to) ? to : (ok(from) ? from : today);
    from = ok(from) ? from : to;
    if (from > to) [from, to] = [to, from];
    const rows = db.prepare(`SELECT day, deal, change, network, title, store, code, ends_at, at FROM deal_changes WHERE day BETWEEN ? AND ?
      ORDER BY day DESC, CASE change WHEN 'added' THEN 0 WHEN 'back' THEN 1 WHEN 'paused' THEN 2 WHEN 'expired' THEN 3 ELSE 4 END, network, store, title`).all(from, to);
    const counts = Object.fromEntries(CHANGES.map(c => [c, 0]));
    const byNetwork = {};
    for (const r of rows) {
      counts[r.change]++;
      const n = byNetwork[r.network] || (byNetwork[r.network] = { added: 0, removed: 0 });
      if (r.change === 'added' || r.change === 'back') n.added++; else n.removed++;
    }
    const live = Object.fromEntries(db.prepare('SELECT network, SUM(live) AS n FROM deal_log GROUP BY network').all().map(r => [r.network, r.n]));
    const since = Object.fromEntries(Object.entries(NETWORKS).map(([k, n]) => [n, (startedOn.get(`deal-changes:${k}`) || {}).value || null]).filter(([, d]) => d));
    const recentDays = db.prepare(`SELECT day, SUM(change IN ('added','back')) AS added, SUM(change NOT IN ('added','back')) AS removed
      FROM deal_changes GROUP BY day ORDER BY day DESC LIMIT 30`).all();
    return { from, to, today, rows: rows.map(r => ({ day: r.day, deal: r.deal, change: r.change, network: r.network, title: r.title, store: r.store, code: r.code, endsAt: r.ends_at, at: r.at })),
      counts, byNetwork, liveNow: live, trackingSince: since, recentDays };
  }

  return { observe, report };
}

module.exports = { createDealChanges, CHANGES, CHECK_MS };
