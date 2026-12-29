// Nightly clean-up of hand-added deals (my_deals), at 12:00 am India time.
// Deletes, permanently:
//   1. deals whose "Ends on" date has passed;
//   2. deals with no end date that were last added or saved too long ago: Amazon after 7 days (prices and
//      "limited time" offers change fast), other stores after 30. Edit → Save restarts the count.
// "Whole store" links (store-wide affiliate links) are never deleted. Network deals (Cuelinks, Admitad,
// vCommission) are not stored here: they drop off by themselves when paused, removed or expired.
// Render may be asleep at midnight, so the run happens at the first check after midnight (every 10 min).
const { indiaDay } = require('./deal-freshness');

const NO_END_DAYS = { amazon: 7, other: 30 };
const KEY = 'deal-cleanup:runs';

// The last day a deal with no end date stays up (YYYY-MM-DD), or null when it doesn't expire this way.
function autoEnd(d) {
  if (d.ends_at || d.category === 'Whole store') return null;
  const days = /amazon/i.test(`${d.store} ${d.url}`) ? NO_END_DAYS.amazon : NO_END_DAYS.other;
  const from = new Date(String(d.checked_at || d.created_at || '').replace(' ', 'T') + 'Z');
  return Number.isNaN(from.getTime()) ? null : indiaDay(from.getTime() + days * 86400000);
}

// Why this deal goes at the next midnight run on `today` (India date), or null.
function reason(d, today) {
  if (d.ends_at && d.ends_at < today) return `ended ${d.ends_at}`;
  const a = autoEnd(d);
  if (a && a < today) return `no end date, added or saved ${String(d.checked_at || d.created_at).slice(0, 10)}`;
  return null;
}

function createDealCleanup(db, { clock = () => Date.now(), autoRun = false, onChange = null } = {}) {
  const getRuns = () => { try { return JSON.parse(db.prepare('SELECT value FROM feed_state WHERE key = ?').get(KEY)?.value || '[]'); } catch { return []; } };
  const saveRuns = runs => db.prepare("INSERT INTO feed_state (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .run(KEY, JSON.stringify(runs.slice(0, 14)));

  // Deals that would go if the clean-up ran on India date `day` (tonight's run uses tomorrow's date).
  const due = day => db.prepare('SELECT * FROM my_deals').all().map(d => ({ d, why: reason(d, day) })).filter(x => x.why);

  function run({ manual = false } = {}) {
    const day = indiaDay(clock());
    const gone = due(day);
    const del = db.prepare('DELETE FROM my_deals WHERE id = ?');
    db.exec('BEGIN');
    try { for (const { d } of gone) del.run(d.id); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
    const entry = { day, at: new Date(clock()).toISOString(), manual, deleted: gone.map(({ d, why }) => ({ title: d.title, store: d.store, why })) };
    saveRuns([entry, ...getRuns().filter(r => manual || r.day !== day)]);
    if (gone.length && onChange) onChange();
    return entry;
  }

  // What tonight's 12:00 am run will delete, and the last runs.
  function status() {
    const tomorrow = indiaDay(clock() + 86400000);
    return { runsAt: '12:00 am India time', upcoming: due(tomorrow).map(({ d, why }) => ({ id: d.id, title: d.title, store: d.store, why })), runs: getRuns() };
  }

  let running = false;
  function tick() {
    if (running) return null;
    const day = indiaDay(clock());
    if (getRuns().some(r => r.day === day && !r.manual)) return null;   // already ran today
    running = true;
    try { const r = run(); if (r.deleted.length) console.log(`Nightly deal clean-up: deleted ${r.deleted.length} deal(s).`); return r; }
    catch (e) { console.error('Nightly deal clean-up failed:', e.message); return null; }
    finally { running = false; }
  }
  if (autoRun) { setTimeout(tick, 60_000).unref(); setInterval(tick, 10 * 60_000).unref(); }
  return { run, tick, status, due };
}

module.exports = { createDealCleanup, autoEnd, reason, NO_END_DAYS };
