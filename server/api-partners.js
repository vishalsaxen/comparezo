// Comparezo API for partners (Admin → API Generator, public /developers.html).
//
// 1. Request: a developer sends email, name, website/app and what they'll build (POST /api/developers/request).
// 2. Email check: they click the link Brevo sends (GET /api/developers/verify/:token). The owner is emailed.
// 3. Approval: the owner approves or rejects in Admin → API Generator. Approving makes an API key
//    ("cz_" + 40 hex), emails it to the partner once and stores only its SHA-256 hash.
// 4. Calls: GET /v1/deals, /v1/stores, /v1/categories with header X-API-Key (or ?api_key=).
//    Per-key daily limit (default 1,000) and 60 calls a minute. Keys can be revoked any time.
// 5. Every deal link the API returns is a Comparezo link (/v1/go/:deal?p=<partner>): the click is counted
//    for that partner and then goes through Comparezo's own /api/go tracking, so commission stays Comparezo's.
//    Which networks' deals are shared is the owner's choice (network rules differ).
const crypto = require('crypto');

const STATUS = ['email', 'pending', 'approved', 'rejected', 'revoked'];   // email = waiting for the email check
const NETWORK_OF = id => (/^admitad-/.test(id) ? 'admitad' : /^vcommission-/.test(id) ? 'vcommission' : /^my-/.test(id) ? 'own' : 'cuelinks');
const NETWORKS = { own: 'Your own deals', admitad: 'Admitad', cuelinks: 'Cuelinks', vcommission: 'vCommission' };

function createApiPartners(db, { mailer = null, ownerEmail = '', site = 'https://comparezo.giazonest.com', api = 'https://comparezo.onrender.com', clock = () => Date.now(), onChange = null } = {}) {
  db.exec(`CREATE TABLE IF NOT EXISTS api_partners (
    id TEXT PRIMARY KEY, email TEXT NOT NULL, name TEXT NOT NULL, site TEXT, purpose TEXT,
    status TEXT NOT NULL, token TEXT, key_hash TEXT, key_prefix TEXT, daily_limit INTEGER NOT NULL DEFAULT 1000,
    calls_day TEXT, calls_today INTEGER NOT NULL DEFAULT 0, total_calls INTEGER NOT NULL DEFAULT 0, clicks INTEGER NOT NULL DEFAULT 0,
    last_used TEXT, created_at TEXT NOT NULL, verified_at TEXT, decided_at TEXT, note TEXT
  )`);
  const now = () => new Date(clock()).toISOString();
  const day = () => new Date(clock() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  const hash = k => crypto.createHash('sha256').update(k).digest('hex');
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const setting = (k, v) => {
    if (v === undefined) return (db.prepare('SELECT value FROM feed_state WHERE key = ?').get(`api:${k}`) || {}).value;
    db.prepare(`INSERT INTO feed_state (key, value, updated_at) VALUES (?, ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).run(`api:${k}`, v);
  };
  // Networks whose deals the API shares (owner's choice in Admin). Default: all.
  const shared = () => { try { const v = JSON.parse(setting('networks') || 'null'); return Array.isArray(v) ? v : Object.keys(NETWORKS); } catch { return Object.keys(NETWORKS); } };
  const changed = () => onChange && onChange();
  const mail = async (to, subject, html, text) => {
    if (!mailer || !mailer.configured || !to) return false;
    try { return !!(await mailer.send({ to, subject, html, text })).ok; } catch { return false; }
  };
  const wrap = (title, body) => `<div style="font-family:Arial,sans-serif;max-width:560px"><h2 style="color:#0f5a4f">${title}</h2>${body}<p style="color:#5b6b66;font-size:13px">Comparezo · ${site}</p></div>`;

  // ---------- 1. request ----------
  async function request(body = {}) {
    const email = String(body.email || '').trim().toLowerCase(), name = String(body.name || '').trim().slice(0, 80);
    const siteUrl = String(body.site || '').trim().slice(0, 200), purpose = String(body.purpose || '').trim().slice(0, 600);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { status: 400, error: 'Please type a valid email address.' };
    if (!name) return { status: 400, error: 'Please add your name or company.' };
    if (purpose.length < 15) return { status: 400, error: 'Please say in a sentence or two what you will build with the API.' };
    const open = db.prepare("SELECT id, status FROM api_partners WHERE email = ? AND status IN ('email','pending','approved') ORDER BY created_at DESC").get(email);
    if (open) return { status: 409, error: open.status === 'approved' ? 'This email already has an API key. Lost it? Contact us.' : 'We already have a request from this email. Check your inbox for the confirmation link.' };
    const id = crypto.randomBytes(6).toString('hex'), token = crypto.randomBytes(18).toString('hex');
    db.prepare(`INSERT INTO api_partners (id, email, name, site, purpose, status, token, created_at) VALUES (?, ?, ?, ?, ?, 'email', ?, ?)`)
      .run(id, email, name, siteUrl, purpose, token, now());
    const link = `${api}/api/developers/verify/${token}`;
    const mailed = await mail(email, 'Confirm your Comparezo API request',
      wrap('Confirm your email', `<p>Hi ${esc(name)}, thanks for asking for a Comparezo API key.</p><p><a href="${link}" style="background:#0f5a4f;color:#fff;padding:12px 18px;border-radius:10px;text-decoration:none;font-weight:700">Confirm my email</a></p><p>After that, we review your request and email your key once it's approved.</p>`),
      `Confirm your Comparezo API request: ${link}`);
    changed();
    return { ok: true, mailed };
  }

  // ---------- 2. email check ----------
  async function verify(token) {
    const r = token && db.prepare('SELECT * FROM api_partners WHERE token = ?').get(String(token));
    if (!r) return { ok: false };
    if (r.status === 'email') {
      db.prepare("UPDATE api_partners SET status = 'pending', verified_at = ?, token = NULL WHERE id = ?").run(now(), r.id);
      await mail(ownerEmail, `New Comparezo API request: ${r.name}`,
        wrap('New API request', `<p><b>${esc(r.name)}</b> (${esc(r.email)})${r.site ? ` · ${esc(r.site)}` : ''}</p><p>${esc(r.purpose)}</p><p>Approve or reject it in <a href="${site}/api-admin.html">Admin → API Generator</a>.</p>`),
        `New API request from ${r.name} (${r.email}): ${r.purpose}\nReview: ${site}/api-admin.html`);
      changed();
    }
    return { ok: true };
  }

  // ---------- 3. owner decisions ----------
  function list() {
    const rows = db.prepare('SELECT id, email, name, site, purpose, status, key_prefix, daily_limit, calls_day, calls_today, total_calls, clicks, last_used, created_at, verified_at, decided_at FROM api_partners ORDER BY created_at DESC').all();
    return { partners: rows.map(r => ({ ...r, calls_today: r.calls_day === day() ? r.calls_today : 0 })), networks: NETWORKS, shared: shared(), docs: `${site}/developers.html`, emailReady: !!(mailer && mailer.configured) };
  }
  async function approve(id, { limit } = {}) {
    const r = db.prepare('SELECT * FROM api_partners WHERE id = ?').get(id);
    if (!r) return { status: 404, error: 'No such request.' };
    if (r.status === 'email') return { status: 400, error: "They haven't confirmed their email yet." };
    const key = 'cz_' + crypto.randomBytes(20).toString('hex');
    db.prepare("UPDATE api_partners SET status = 'approved', key_hash = ?, key_prefix = ?, daily_limit = ?, decided_at = ? WHERE id = ?")
      .run(hash(key), key.slice(0, 9), Math.max(10, Math.min(100000, Number(limit) || r.daily_limit || 1000)), now(), id);
    const mailed = await mail(r.email, 'Your Comparezo API key',
      wrap('Your API key is ready', `<p>Hi ${esc(r.name)}, your request is approved. Your key:</p><p style="font:16px monospace;background:#f3f6f5;padding:12px;border-radius:8px">${key}</p>
        <p>Keep it private: send it in the <code>X-API-Key</code> header. Docs and rules: <a href="${site}/developers.html">${site}/developers.html</a></p>
        <p>Please keep deal links exactly as the API gives them and show “Powered by Comparezo” with a link to ${site}.</p>`),
      `Your Comparezo API key: ${key}\nDocs: ${site}/developers.html`);
    changed();
    return { ok: true, key, mailed };          // the key is shown to the owner once, then only its hash is kept
  }
  function decide(id, status) {
    if (!['rejected', 'revoked'].includes(status)) return { status: 400, error: 'Unknown action.' };
    const r = db.prepare('SELECT id FROM api_partners WHERE id = ?').get(id);
    if (!r) return { status: 404, error: 'No such request.' };
    db.prepare('UPDATE api_partners SET status = ?, decided_at = ?' + (status === 'revoked' ? ', key_hash = NULL' : '') + ' WHERE id = ?').run(status, now(), id);
    changed();
    return { ok: true };
  }
  function setLimit(id, limit) {
    const n = Math.max(10, Math.min(100000, Math.round(Number(limit) || 0)));
    db.prepare('UPDATE api_partners SET daily_limit = ? WHERE id = ?').run(n, id); changed();
    return { ok: true, limit: n };
  }
  function setNetworks(list) {
    const v = (Array.isArray(list) ? list : []).filter(n => NETWORKS[n]);
    setting('networks', JSON.stringify(v)); changed();
    return { ok: true, shared: v };
  }

  // ---------- 4. calls ----------
  const minute = new Map();                    // key prefix → { at, n } for the 60-a-minute limit
  function authorize(req) {
    const key = String(req.get('x-api-key') || req.query.api_key || '').trim();
    if (!key) return { status: 401, error: 'Missing API key: send it in the X-API-Key header.' };
    const r = db.prepare("SELECT * FROM api_partners WHERE key_hash = ?").get(hash(key));
    if (!r || r.status !== 'approved') return { status: 401, error: 'This API key is not valid (or was revoked).' };
    const m = minute.get(r.id) || { at: clock(), n: 0 };
    if (clock() - m.at > 60000) { m.at = clock(); m.n = 0; }
    if (++m.n > 60) { minute.set(r.id, m); return { status: 429, error: 'Too many calls: at most 60 a minute.' }; }
    minute.set(r.id, m);
    const today = day(), used = r.calls_day === today ? r.calls_today : 0;
    if (used >= r.daily_limit) return { status: 429, error: `Daily limit of ${r.daily_limit} calls reached. It resets at midnight India time.` };
    db.prepare('UPDATE api_partners SET calls_day = ?, calls_today = ?, total_calls = total_calls + 1, last_used = ? WHERE id = ?').run(today, used + 1, now(), r.id);
    return { partner: r, remaining: r.daily_limit - used - 1 };
  }
  const goLink = (dealId, partnerId) => `${api}/v1/go/${encodeURIComponent(dealId)}?p=${partnerId}`;
  function publicDeal(d, partnerId) {
    return { id: d.id, title: d.title, description: d.description || null, store: d.store || null, category: d.category || null,
      code: d.code || null, endsAt: d.endsAt || null, image: d.image || null, url: goLink(d.id, partnerId) };
  }
  // Deals the API may share, after the owner's network choice.
  const sharable = deals => { const ok = new Set(shared()); return deals.filter(d => d.category !== 'Whole store' && ok.has(NETWORK_OF(String(d.id)))); };
  function countClick(partnerId) {
    if (partnerId) db.prepare("UPDATE api_partners SET clicks = clicks + 1 WHERE id = ? AND status = 'approved'").run(String(partnerId));
  }

  return { request, verify, list, approve, decide, setLimit, setNetworks, authorize, publicDeal, sharable, countClick, NETWORKS };
}

module.exports = { createApiPartners, NETWORK_OF };
