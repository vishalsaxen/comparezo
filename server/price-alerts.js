// Price-drop email alerts: under "Compare prices for any product" a shopper leaves an email, and Comparezo
// writes when that product gets cheaper. The Buy button in the email is a /api/go/price/ link, so the
// sale can earn a commission.
//   - Double opt-in: nothing is sent except the confirm email until the shopper clicks Confirm.
//   - Every email has a Stop link (and a one-click List-Unsubscribe header). Links open a page with a
//     button, so a mail scanner that opens links can't confirm or stop an alert by itself.
//   - Checked about once a day per product. A product whose saved search is under CHECK_HOURS old costs
//     nothing; otherwise it spends one store search, at most `checksPerDay` a day.
//   - A drop means at least ₹10 and 2% below the price in the shopper's last email (or sign-up),
//     and at most one email per alert every GAP_DAYS days. Alerts end after LIFE_DAYS.
const crypto = require('node:crypto');
const { keyOf } = require('./price-search');

const CHECK_HOURS = 20, GAP_DAYS = 3, LIFE_DAYS = 90, PENDING_DAYS = 7;
const PER_EMAIL = 10, PER_IP_DAY = 5, SIGNUPS_PER_DAY = 200;
const indiaDay = t => new Date(t + 5.5 * 3_600_000).toISOString().slice(0, 10);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = n => '₹' + Number(n).toLocaleString('en-IN');
const validEmail = e => typeof e === 'string' && e.length <= 120 && /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(e);
const mask = e => { const [u, d] = String(e).split('@'); return `${u.slice(0, 2)}***@${d || ''}`; };

// The price a shopper would compare against: the cheapest exact match (else the cheapest listing).
function bestOf(result) {
  const rows = (result && result.results) || [];
  return rows.find(x => x.id === result.best) || null;
}

function createPriceAlerts(db, { priceSearch, mailer, site = 'https://comparezo.giazonest.com', api = 'https://comparezo.onrender.com',
  clock = () => Date.now(), onChange = null, autoRun = false, checksPerDay = 15 } = {}) {
  const now = () => new Date(clock()).toISOString();
  const usage = () => db.prepare('SELECT signups, checks, emails FROM price_alert_usage WHERE day = ?').get(indiaDay(clock())) || { signups: 0, checks: 0, emails: 0 };
  const bump = col => db.prepare(`INSERT INTO price_alert_usage (day, ${col}) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET ${col} = ${col} + 1`).run(indiaDay(clock()));
  const changed = () => { if (onChange) onChange(); };
  const searchLink = q => `${site}/?q=${encodeURIComponent(q)}&utm_source=price_alert&utm_medium=email#compare`;

  function layout(title, body, stopId) {
    return `<!doctype html><html><body style="margin:0;background:#eef4f2;font-family:Arial,Helvetica,sans-serif;color:#111816">
<div style="max-width:560px;margin:0 auto;padding:24px 16px">
<div style="font-size:24px;font-weight:800;margin-bottom:16px">Compare<span style="color:#f2a516">zo</span></div>
<div style="background:#fff;border-radius:16px;padding:24px">
<h1 style="font-size:22px;margin:0 0 12px">${esc(title)}</h1>
${body}
</div>
<p style="font-size:12px;color:#5b6b66;line-height:1.5">Prices come from Google Shopping India and store feeds and can change fast; the store's page has the final price.
Comparezo may earn a commission when you buy.${stopId ? ` <a href="${api}/api/alerts/stop/${stopId}" style="color:#5b6b66">Stop this alert</a>.` : ''}</p>
</div></body></html>`;
  }
  const button = (href, label) => `<a href="${esc(href)}" style="display:inline-block;background:#0f5a4f;color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:10px">${esc(label)}</a>`;
  const stopHeaders = id => ({ 'List-Unsubscribe': `<${api}/api/alerts/stop/${id}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });

  async function mail(to, subject, html, text, headers) {
    if (!mailer || !mailer.configured) return false;
    try {
      const r = await mailer.send({ to, subject, html, text, headers });
      if (r.ok) { bump('emails'); return true; }
      console.error('Price alert email:', r.error);
    } catch (e) { console.error('Price alert email:', e.message); }
    return false;
  }

  const ipDay = new Map();
  async function subscribe({ email, q, ip = '' } = {}) {
    email = String(email || '').trim().toLowerCase();
    q = String(q || '').replace(/\s+/g, ' ').trim().slice(0, 100);
    if (!validEmail(email)) return { status: 400, error: 'Please type a valid email address.' };
    const key = keyOf(q), saved = key && priceSearch.saved(key);
    const best = saved && bestOf(saved.result);
    if (!best) return { status: 400, error: 'Search the product first, then set the alert.' };
    const dup = db.prepare("SELECT id, status FROM price_alerts WHERE email = ? AND key = ? AND status IN ('pending', 'on')").get(email, key);
    if (dup) return { ok: true, already: true, status: dup.status };
    const k = `${ip}|${indiaDay(clock())}`;
    if ((ipDay.get(k) || 0) >= PER_IP_DAY) return { status: 429, error: 'Too many alerts from this network today. Please try tomorrow.' };
    if (db.prepare("SELECT COUNT(*) AS n FROM price_alerts WHERE email = ? AND status IN ('pending', 'on')").get(email).n >= PER_EMAIL)
      return { status: 400, error: `You already have ${PER_EMAIL} price alerts. Stop one from its email to add another.` };
    if (usage().signups >= SIGNUPS_PER_DAY) return { status: 429, error: 'Lots of people are setting alerts today. Please try again tomorrow.' };
    ipDay.set(k, (ipDay.get(k) || 0) + 1); if (ipDay.size > 5000) ipDay.clear();
    const id = crypto.randomBytes(16).toString('hex');
    db.prepare('INSERT INTO price_alerts (id, email, q, key, base_price, last_price, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, email, saved.q, key, best.price, best.price, 'pending', now());
    bump('signups'); changed();
    const mailed = await mail(email, `Confirm your price alert: ${saved.q}`,
      layout('One click to turn on your price alert', `<p style="line-height:1.6">You asked Comparezo to email you when <b>${esc(saved.q)}</b> gets cheaper than
<b>${inr(best.price)}</b> (today's lowest, at ${esc(best.store)}).</p><p>${button(`${api}/api/alerts/confirm/${id}`, 'Yes, turn on my alert')}</p>
<p style="font-size:13px;color:#5b6b66">Didn't ask for this? Ignore this email and nothing more will be sent.</p>`),
      `Confirm your Comparezo price alert for ${saved.q} (now ${inr(best.price)} at ${best.store}): ${api}/api/alerts/confirm/${id}\nDidn't ask for this? Ignore this email.`);
    return { ok: true, status: 'pending', mailed, price: best.price };
  }

  function confirm(id) {
    const a = db.prepare('SELECT * FROM price_alerts WHERE id = ?').get(String(id));
    if (!a) return null;
    if (a.status === 'pending') { db.prepare("UPDATE price_alerts SET status = 'on', confirmed_at = ? WHERE id = ?").run(now(), a.id); changed(); }
    return { ...a, status: a.status === 'pending' ? 'on' : a.status };
  }
  function stop(id) {
    const a = db.prepare('SELECT * FROM price_alerts WHERE id = ?').get(String(id));
    if (!a) return null;
    if (a.status !== 'off') { db.prepare("UPDATE price_alerts SET status = 'off' WHERE id = ?").run(a.id); changed(); }
    return { ...a, status: 'off' };
  }
  const find = id => db.prepare('SELECT id, q, status, base_price FROM price_alerts WHERE id = ?').get(String(id)) || null;

  let checking = false;
  async function check() {
    if (checking || !mailer || !mailer.configured) return { skipped: true };
    checking = true;
    const out = { products: 0, searches: 0, emails: 0 };
    try {
      const t = clock();
      db.prepare("DELETE FROM price_alerts WHERE status = 'pending' AND created_at < ?").run(new Date(t - PENDING_DAYS * 86_400_000).toISOString());
      db.prepare("UPDATE price_alerts SET status = 'off' WHERE status = 'on' AND confirmed_at < ?").run(new Date(t - LIFE_DAYS * 86_400_000).toISOString());
      const due = new Date(t - CHECK_HOURS * 3_600_000).toISOString();
      const keys = db.prepare(`SELECT key, MIN(q) AS q, MIN(COALESCE(checked_at, '')) AS oldest FROM price_alerts
        WHERE status = 'on' AND (checked_at IS NULL OR checked_at < ?) GROUP BY key ORDER BY oldest`).all(due);
      for (const { key, q } of keys) {
        let s = priceSearch.saved(key);
        if (!s || t - Date.parse(s.at) > CHECK_HOURS * 3_600_000) {
          if (usage().checks >= checksPerDay) break;
          const r = await priceSearch.find(q, { owner: true }).catch(() => null);
          if (r && !r.cached) { bump('checks'); out.searches++; }
          s = priceSearch.saved(key);
        }
        out.products++;
        const best = s && bestOf(s.result);
        for (const a of db.prepare("SELECT * FROM price_alerts WHERE key = ? AND status = 'on'").all(key)) {
          db.prepare('UPDATE price_alerts SET checked_at = ?, last_price = ? WHERE id = ?').run(now(), best ? best.price : a.last_price, a.id);
          if (!best) continue;
          const drop = a.base_price - best.price;
          const quiet = !a.notified_at || t - Date.parse(a.notified_at) > GAP_DAYS * 86_400_000;
          if (drop < Math.max(10, Math.round(a.base_price * 0.02)) || !quiet) continue;
          const buy = `${api}/api/go/price/${key}/${best.id}`;
          const sent = await mail(a.email, `Price drop: ${s.q} now ${inr(best.price)} at ${best.store}`,
            layout(`${s.q} is now ${inr(best.price)}`, `<p style="line-height:1.6">Good news: the lowest price we found dropped by <b>${inr(drop)}</b>,
from ${inr(a.base_price)} to <b style="color:#0f5a4f">${inr(best.price)} at ${esc(best.store)}</b>.</p>
<p style="font-size:14px;color:#5b6b66">${esc(best.title)}${best.match === 'exact' ? '' : ' (a close match, not the exact model)'}</p>
<p>${button(buy, `Buy at ${best.store} for ${inr(best.price)}`)}</p>
<p><a href="${esc(searchLink(s.q))}" style="color:#0f5a4f;font-weight:700">See every store's price on Comparezo</a></p>`, a.id),
            `${s.q} is now ${inr(best.price)} at ${best.store} (was ${inr(a.base_price)}).\nBuy: ${buy}\nAll stores: ${searchLink(s.q)}\nStop this alert: ${api}/api/alerts/stop/${a.id}`,
            stopHeaders(a.id));
          if (sent) {
            db.prepare('UPDATE price_alerts SET base_price = ?, notified_at = ?, emails = emails + 1 WHERE id = ?').run(best.price, now(), a.id);
            out.emails++;
          }
        }
      }
      changed();
    } finally { checking = false; }
    return out;
  }

  function adminState() {
    const by = Object.fromEntries(db.prepare('SELECT status, COUNT(*) AS n FROM price_alerts GROUP BY status').all().map(r => [r.status, r.n]));
    return {
      mail: !!(mailer && mailer.configured), from: mailer && mailer.from || '', checksPerDay, today: usage(),
      counts: { pending: by.pending || 0, on: by.on || 0, off: by.off || 0 },
      sent: db.prepare('SELECT COALESCE(SUM(emails), 0) AS n FROM price_alerts').get().n,
      recent: db.prepare('SELECT email, q, status, base_price, last_price, created_at, notified_at FROM price_alerts ORDER BY created_at DESC LIMIT 12').all()
        .map(r => ({ ...r, email: mask(r.email) })),
      top: db.prepare("SELECT MIN(q) AS q, COUNT(*) AS n FROM price_alerts WHERE status = 'on' GROUP BY key ORDER BY n DESC LIMIT 8").all(),
    };
  }

  let timer = null;
  if (autoRun) {
    const run = () => check().catch(e => console.error('Price alerts:', e.message));
    setTimeout(run, 120_000).unref();
    timer = setInterval(run, 3_600_000); timer.unref();
  }

  return { subscribe, confirm, stop, find, check, adminState };
}

module.exports = { createPriceAlerts, validEmail, mask };
