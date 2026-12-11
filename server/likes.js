// "Like Comparezo": the thumb beside the logo. Each browser sends a random id it keeps; one like per id,
// and liking again takes it back. Only a hash of the id is stored. An IP can change likes at most
// PER_IP times in 10 minutes and add at most NEW_PER_IP_DAY new likers a day, so the count can't be pumped up.
const crypto = require('node:crypto');
const PER_IP = 12, WINDOW = 10 * 60_000, NEW_PER_IP_DAY = 5;
const hash = s => crypto.createHash('sha256').update('cz-like:' + s).digest('hex').slice(0, 32);
const validId = id => typeof id === 'string' && /^[a-z0-9-]{8,64}$/i.test(id);

function createLikes(db, { clock = () => Date.now(), onChange = null } = {}) {
  const count = () => db.prepare('SELECT COUNT(*) AS n FROM site_likes').get().n;
  const has = h => !!db.prepare('SELECT 1 FROM site_likes WHERE visitor = ?').get(h);
  const acts = new Map(), fresh = new Map();   // per IP, in memory
  function limited(ip) {
    const now = clock(), list = (acts.get(ip) || []).filter(t => now - t < WINDOW);
    if (list.length >= PER_IP) { acts.set(ip, list); return true; }
    list.push(now); acts.set(ip, list);
    if (acts.size > 5000) acts.clear();
    return false;
  }
  function get(id) { return { count: count(), liked: validId(id) ? has(hash(id)) : false }; }
  function set(id, like, ip = '') {
    if (!validId(id) || typeof like !== 'boolean') return { status: 400, error: 'Bad request.' };
    if (limited(ip)) return { status: 429, error: 'Too many taps. Please wait a few minutes.' };
    const h = hash(id), was = has(h);
    if (like && !was) {
      const day = new Date(clock()).toISOString().slice(0, 10), k = `${ip}|${day}`;
      if ((fresh.get(k) || 0) >= NEW_PER_IP_DAY) return { status: 429, error: 'Too many new likes from this network today.' };
      fresh.set(k, (fresh.get(k) || 0) + 1); if (fresh.size > 5000) fresh.clear();
      db.prepare('INSERT INTO site_likes (visitor, at) VALUES (?, ?)').run(h, new Date(clock()).toISOString());
      if (onChange) onChange();
    } else if (!like && was) {
      db.prepare('DELETE FROM site_likes WHERE visitor = ?').run(h);
      if (onChange) onChange();
    }
    return { count: count(), liked: like };
  }
  return { get, set, count };
}
module.exports = { createLikes };
