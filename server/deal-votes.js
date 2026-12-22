// "Did this deal work?" on Super Saver Deals: shoppers tap Worked or Didn't work after trying a code.
// One vote per browser per deal (a random id kept in the browser, like the Like thumb; only a hash is stored).
// Voting again changes the vote, and tapping the same button again takes it back.
// An IP can cast at most PER_IP votes in 10 minutes and vote on at most NEW_PER_IP_DAY new deals a day,
// so one person can't swing a deal's score.
// Deals with MIN_VOTES or more votes and under LOW_SHARE worked are moved down the list (public/app.js).
const crypto = require('node:crypto');
const PER_IP = 20, WINDOW = 10 * 60_000, NEW_PER_IP_DAY = 40;
const hash = s => crypto.createHash('sha256').update('cz-vote:' + s).digest('hex').slice(0, 32);
const validId = id => typeof id === 'string' && /^[a-z0-9-]{8,64}$/i.test(id);
const validDeal = d => typeof d === 'string' && /^(my|admitad|vcommission|cuelinks)-[\w.:-]{1,80}$/.test(d);

function createDealVotes(db, { clock = () => Date.now(), onChange = null } = {}) {
  const countsFor = db.prepare('SELECT SUM(worked = 1) AS worked, SUM(worked = 0) AS failed FROM deal_votes WHERE deal = ?');
  const mineFor = db.prepare('SELECT worked FROM deal_votes WHERE deal = ? AND visitor = ?');
  const upsert = db.prepare(`INSERT INTO deal_votes (deal, visitor, worked, at) VALUES (?, ?, ?, ?)
    ON CONFLICT (deal, visitor) DO UPDATE SET worked = excluded.worked, at = excluded.at`);
  const remove = db.prepare('DELETE FROM deal_votes WHERE deal = ? AND visitor = ?');
  const acts = new Map(), fresh = new Map();   // per IP, in memory
  function limited(ip) {
    const now = clock(), list = (acts.get(ip) || []).filter(t => now - t < WINDOW);
    if (list.length >= PER_IP) { acts.set(ip, list); return true; }
    list.push(now); acts.set(ip, list);
    if (acts.size > 5000) acts.clear();
    return false;
  }
  const counts = deal => { const r = countsFor.get(deal) || {}; return { worked: Number(r.worked) || 0, failed: Number(r.failed) || 0 }; };
  // Every deal's counts, for /api/deals: Map deal -> { worked, failed }.
  function all() {
    return new Map(db.prepare('SELECT deal, SUM(worked = 1) AS worked, SUM(worked = 0) AS failed FROM deal_votes GROUP BY deal').all()
      .map(r => [r.deal, { worked: Number(r.worked) || 0, failed: Number(r.failed) || 0 }]));
  }
  // The deals this browser voted on: { deal: 'worked' | 'failed' }.
  function mine(id) {
    if (!validId(id)) return {};
    return Object.fromEntries(db.prepare('SELECT deal, worked FROM deal_votes WHERE visitor = ?').all(hash(id)).map(r => [r.deal, r.worked ? 'worked' : 'failed']));
  }
  // vote: 'worked', 'failed', or null to take the vote back.
  function vote({ id, deal, vote: v }, ip = '') {
    if (!validId(id) || !validDeal(deal) || !(v === 'worked' || v === 'failed' || v === null)) return { status: 400, error: 'Bad request.' };
    if (limited(ip)) return { status: 429, error: 'Too many taps. Please wait a few minutes.' };
    const h = hash(id), was = mineFor.get(deal, h);
    if (v === null) { if (was) { remove.run(deal, h); if (onChange) onChange(); } }
    else {
      if (!was) {
        const day = new Date(clock()).toISOString().slice(0, 10), k = `${ip}|${day}`;
        if ((fresh.get(k) || 0) >= NEW_PER_IP_DAY) return { status: 429, error: 'Too many votes from this network today.' };
        fresh.set(k, (fresh.get(k) || 0) + 1); if (fresh.size > 5000) fresh.clear();
      }
      if (!was || (was.worked === 1) !== (v === 'worked')) { upsert.run(deal, h, v === 'worked' ? 1 : 0, new Date(clock()).toISOString()); if (onChange) onChange(); }
    }
    return { deal, vote: v, ...counts(deal) };
  }
  return { vote, all, mine, counts };
}
module.exports = { createDealVotes, validDeal };
