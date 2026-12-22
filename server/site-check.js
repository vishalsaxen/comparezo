// Weekly site check: every Monday morning (India time) the server looks over Comparezo the way a
// site audit would, scores it out of 100, keeps the report (Admin → Assistant shows it) and emails
// a summary to the owner. Nothing is changed on the site; the report says what to fix.
//
// When: the first time the server is running at or after Monday 08:30 IST in a week that has no
// report yet (so a server asleep on Monday catches up when it wakes). "Run now" checks any time.
//
// What (each check is pass / warn / fail, with what to do about it):
//   Pages     home page loads fast and carries its title, description, Analytics and AdSense tags;
//             ads.txt, robots.txt (with the sitemap), sitemap.xml, About / Contact / Privacy;
//             an unknown address shows Comparezo's own "Page not found".
//   Deals     how many are live and how that compares with last week; none past their end date;
//             no repeated deals; deals shoppers voted "didn't work"; share of deals with a picture.
//   Networks  each connected network (Admitad, Cuelinks, vCommission) answered in the last day.
//   Shoppers  "Get deal" taps this week against last week; price-alert email is set up.
// Score = passes + half the warnings, out of all checks.

const SITE = 'https://comparezo.giazonest.com';
const PUB = 'pub-9696072089654134';
const GA = 'G-JG5Y8YMFB9';

const indiaDate = ms => new Date(ms + 5.5 * 3600 * 1000);
const ymd = d => d.toISOString().slice(0, 10);
// The Monday (India time) of the week containing `ms`, as YYYY-MM-DD.
function weekOf(ms) {
  const d = indiaDate(ms); const back = (d.getUTCDay() + 6) % 7;
  return ymd(new Date(d.getTime() - back * 86400000));
}
// True from Monday 08:30 India time onward (any later day of the week counts too).
function dueThisWeek(ms) {
  const d = indiaDate(ms); const dow = d.getUTCDay(), mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  return dow !== 1 || mins >= 8 * 60 + 30;
}

function createSiteCheck(db, { fetch: fetchFn = globalThis.fetch, mailer = null, getDeals = async () => ({ deals: [] }),
  getNetworks = async () => ({}), clock = () => Date.now(), site = SITE, autoRun = false, onChange = null, defaultEmail = '' } = {}) {
  db.exec(`CREATE TABLE IF NOT EXISTS site_checks (
    week TEXT PRIMARY KEY,        -- the Monday (India time) of the week, YYYY-MM-DD
    ran_at TEXT NOT NULL,
    score INTEGER NOT NULL,
    report TEXT NOT NULL,         -- JSON: { checks: [...], stats: {...} }
    emailed TEXT
  )`);
  const getSetting = k => (db.prepare('SELECT value FROM feed_state WHERE key = ?').get(`site-check:${k}`) || {}).value || '';
  // Where the Monday summary goes: the address saved in Admin → Assistant, else the owner's default
  // (SITE_CHECK_EMAIL). Saving an empty box there turns the email off.
  const reportEmail = () => { const row = db.prepare('SELECT value FROM feed_state WHERE key = ?').get('site-check:email'); return row ? row.value || '' : defaultEmail; };
  const setSetting = (k, v) => db.prepare(`INSERT INTO feed_state (key, value, updated_at) VALUES (?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).run(`site-check:${k}`, v);

  async function get(path, { timeout = 15000 } = {}) {
    const t0 = clock();
    try {
      const r = await fetchFn(site + path, { redirect: 'follow', signal: AbortSignal.timeout(timeout), headers: { 'user-agent': 'Comparezo-site-check/1' } });
      const body = await r.text();
      return { status: r.status, body, ms: clock() - t0 };
    } catch (e) { return { status: 0, body: '', ms: clock() - t0, error: e.message }; }
  }

  async function run({ email = true } = {}) {
    const checks = [];
    const add = (area, id, title, status, detail, fix = '') => checks.push({ area, id, title, status, detail, fix });

    // ---------- Pages ----------
    const home = await get('/');
    if (home.status !== 200) add('Pages', 'home', 'Home page loads', 'fail', home.status ? `It answered ${home.status}.` : `It didn't answer (${home.error || 'no response'}).`, 'Check Firebase Hosting and the latest deploy in GitHub Actions.');
    else {
      add('Pages', 'home', 'Home page loads', home.ms < 1500 ? 'pass' : home.ms < 3500 ? 'warn' : 'fail', `Loaded in ${(home.ms / 1000).toFixed(1)} s.`, home.ms < 1500 ? '' : 'The page is slow to arrive; check for big new images or scripts.');
      const has = re => re.test(home.body);
      const missing = [!has(/<title>[^<]{10,}<\/title>/i) && 'page title', !has(/<meta[^>]+name="description"[^>]+content="[^"]{50,}/i) && 'description',
        !has(new RegExp(GA)) && 'Google Analytics tag', !has(new RegExp(`ca-${PUB}`)) && 'AdSense tag'].filter(Boolean);
      add('Pages', 'home-tags', 'Home page title, description and tags', missing.length ? 'fail' : 'pass', missing.length ? `Missing: ${missing.join(', ')}.` : 'All present.', missing.length ? 'Put them back in public/index.html.' : '');
    }
    const adsTxt = await get('/ads.txt');
    add('Pages', 'ads-txt', 'ads.txt for AdSense', adsTxt.status === 200 && adsTxt.body.includes(PUB) ? 'pass' : 'fail',
      adsTxt.status === 200 ? (adsTxt.body.includes(PUB) ? 'Lists your publisher ID.' : 'It does not list your publisher ID.') : `It answered ${adsTxt.status || 'nothing'}.`, 'public/ads.txt must hold your AdSense line.');
    const robots = await get('/robots.txt');
    add('Pages', 'robots', 'robots.txt points to the sitemap', robots.status === 200 && /^sitemap:/im.test(robots.body) ? 'pass' : 'warn',
      robots.status === 200 ? (/^sitemap:/im.test(robots.body) ? 'Yes.' : 'No Sitemap line.') : `It answered ${robots.status || 'nothing'}.`, 'Add "Sitemap: https://comparezo.giazonest.com/sitemap.xml" to public/robots.txt.');
    const sitemap = await get('/sitemap.xml');
    const urls = (sitemap.body.match(/<loc>/g) || []).length;
    add('Pages', 'sitemap', 'Sitemap for Google', sitemap.status === 200 && urls >= 10 ? 'pass' : 'warn',
      sitemap.status === 200 ? `${urls} pages listed.` : `It answered ${sitemap.status || 'nothing'}.`, 'The daily page build (GitHub Actions) writes it; check that it ran.');
    const info = [];
    for (const p of ['/about/', '/contact/', '/privacy/']) { const r = await get(p); if (r.status !== 200) info.push(`${p} (${r.status || 'no answer'})`); }
    add('Pages', 'info-pages', 'About, Contact and Privacy pages', info.length ? 'fail' : 'pass', info.length ? `Not loading: ${info.join(', ')}.` : 'All three load.', info.length ? 'AdSense needs these; check the page build.' : '');
    const nf = await get(`/zz-site-check-${clock().toString(36)}`);
    // Ours has "Comparezo" in its <title>; Firebase's own page is titled just "Page Not Found".
    // (Don't look for the word "Firebase": public/404.html mentions it in a comment.)
    const ownNotFound = nf.status === 404 && /<title>[^<]*Comparezo[^<]*<\/title>/i.test(nf.body);
    add('Pages', 'not-found', 'Unknown addresses show Comparezo\'s "Page not found"', ownNotFound ? 'pass' : 'warn',
      ownNotFound ? 'Yes.' : nf.status === 404 ? "Firebase's own error page shows instead." : `It answered ${nf.status || 'nothing'}.`, 'public/404.html is the page Firebase shows.');

    // ---------- Deals ----------
    let deals = [];
    try { deals = (await getDeals()).deals || []; } catch (e) { add('Deals', 'deals', 'Deals load', 'fail', `Couldn't read the deals: ${e.message}`); }
    const today = ymd(indiaDate(clock()));
    const last = db.prepare('SELECT week, report FROM site_checks WHERE week < ? ORDER BY week DESC LIMIT 1').get(weekOf(clock()));
    const lastCount = last ? (JSON.parse(last.report).stats || {}).deals : null;
    const n = deals.length;
    const drop = lastCount ? (lastCount - n) / lastCount : 0;
    add('Deals', 'count', 'Deals live on Super Saver Deals', n === 0 ? 'fail' : drop > 0.3 ? 'warn' : 'pass',
      `${n.toLocaleString('en-IN')} now${lastCount != null ? `, ${Number(lastCount).toLocaleString('en-IN')} last week` : ''}.`, n === 0 ? 'No deals at all: check the networks below.' : drop > 0.3 ? 'Far fewer than last week: a network may have stopped sending deals.' : '');
    const expired = deals.filter(d => d.endsAt && String(d.endsAt).slice(0, 10) < today);
    add('Deals', 'expired', 'No deals past their end date', expired.length ? 'fail' : 'pass', expired.length ? `${expired.length} still showing, e.g. "${expired[0].title}".` : 'None.', expired.length ? 'Delete or update them in Add deals.' : '');
    const seen = new Map(); let dupes = 0;
    for (const d of deals) { const k = `${(d.store || '').toLowerCase()}|${(d.title || '').toLowerCase().trim()}`; if (seen.has(k)) dupes++; else seen.set(k, 1); }
    add('Deals', 'dupes', 'No repeated deals', dupes > 20 ? 'warn' : 'pass', dupes ? `${dupes} deals repeat another with the same store and title.` : 'None.', dupes > 20 ? 'Usually two networks list the same offer; it is harmless but clutters the list.' : '');
    const broken = deals.filter(d => (d.failed || 0) >= 3 && (d.failed || 0) > (d.worked || 0));
    add('Deals', 'votes', 'Deals shoppers say work', broken.length ? 'warn' : 'pass', broken.length ? `${broken.length} voted "didn't work", e.g. "${broken[0].title}" (${broken[0].store || 'no store'}).` : 'No deal has more "didn\'t work" votes than "worked".', broken.length ? 'Check those offers and remove the ones that ended.' : '');
    const withPic = n ? deals.filter(d => d.image).length / n : 1;
    add('Deals', 'pictures', 'Deals with a picture', withPic >= 0.6 ? 'pass' : 'warn', `${Math.round(withPic * 100)}% have one.`, withPic >= 0.6 ? '' : 'Deal pictures fill in by themselves over a few hours; your own deals need one added.');

    // ---------- Networks ----------
    let nets = {};
    try { nets = await getNetworks(); } catch { nets = {}; }
    for (const [name, r] of Object.entries(nets)) {
      if (!r || !r.connected) continue;
      const fresh = r.checkedAt && clock() - Date.parse(r.checkedAt) < 26 * 3600 * 1000;
      add('Networks', `net-${name}`, `${name} sends deals`, r.error ? 'fail' : fresh ? 'pass' : 'warn',
        r.error ? `Last answer was an error: ${String(r.error).slice(0, 140)}` : `${(r.deals || []).length.toLocaleString('en-IN')} deals${r.checkedAt ? `, checked ${r.checkedAt.slice(0, 16).replace('T', ' ')} UTC` : ''}.`,
        r.error ? 'Check the API key for it on Render.' : fresh ? '' : "It hasn't answered in over a day.");
    }

    // ---------- Shoppers ----------
    const sumClicks = (from, to) => (db.prepare('SELECT COALESCE(SUM(clicks), 0) AS n FROM deal_clicks WHERE day >= ? AND day < ?').get(from, to) || {}).n || 0;
    const d0 = ms => ymd(indiaDate(ms));
    const thisWeek = sumClicks(d0(clock() - 7 * 86400000), d0(clock() + 86400000)), prevWeek = sumClicks(d0(clock() - 14 * 86400000), d0(clock() - 7 * 86400000));
    add('Shoppers', 'grabs', '"Get deal" taps', prevWeek > 10 && thisWeek < prevWeek * 0.6 ? 'warn' : 'pass',
      `${thisWeek.toLocaleString('en-IN')} in the last 7 days, ${prevWeek.toLocaleString('en-IN')} the 7 days before.`, prevWeek > 10 && thisWeek < prevWeek * 0.6 ? 'Taps dropped a lot: check the deals page and your traffic sources.' : '');
    // Ask Brevo whether the key works (a wrong or deleted key means no alert emails and no Monday summary).
    const mail = !mailer || !mailer.configured ? { ok: false, error: 'Email is not set up.' }
      : mailer.check ? await mailer.check() : { ok: true };
    add('Shoppers', 'email', 'Emails can be sent (price-drop alerts, this summary)', mail.ok ? 'pass' : mailer && mailer.configured ? 'fail' : 'warn',
      mail.ok ? (mail.limited ? 'Brevo accepts the key (a sending-only key, which is all Comparezo needs).' : 'Brevo accepts the key.') : mail.error,
      mail.ok ? '' : /401|unauthori|key not found/i.test(mail.error || '') ? 'Brevo doesn\'t recognise BREVO_API_KEY: make a new API key (starts xkeysib-) in Brevo → SMTP & API → API Keys and put it in Render.' : 'Set BREVO_API_KEY and ALERT_FROM_EMAIL on Render.');

    const pass = checks.filter(c => c.status === 'pass').length, warn = checks.filter(c => c.status === 'warn').length;
    const score = checks.length ? Math.round(100 * (pass + warn / 2) / checks.length) : 0;
    const week = weekOf(clock()), ranAt = new Date(clock()).toISOString();
    const report = { checks, stats: { deals: n, grabsWeek: thisWeek, homeMs: home.ms } };
    db.prepare(`INSERT INTO site_checks (week, ran_at, score, report) VALUES (?, ?, ?, ?)
      ON CONFLICT(week) DO UPDATE SET ran_at = excluded.ran_at, score = excluded.score, report = excluded.report`).run(week, ranAt, score, JSON.stringify(report));
    let emailed = null;
    if (email) emailed = await sendEmail({ week, ranAt, score, report });
    onChange && onChange();
    return { week, ranAt, score, ...report, emailed };
  }

  async function sendEmail({ week, score, report }) {
    const to = reportEmail();
    if (!to) return null;
    if (!mailer || !mailer.configured) {
      setSetting('email-error', JSON.stringify({ at: new Date(clock()).toISOString(), to, error: 'Email is not set up (BREVO_API_KEY and ALERT_FROM_EMAIL on Render).' }));
      return null;
    }
    const todo = report.checks.filter(c => c.status !== 'pass');
    const icon = s => (s === 'fail' ? '🔴' : s === 'warn' ? '🟠' : '✅');
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const rows = todo.map(c => `<tr><td style="padding:6px 8px;vertical-align:top">${icon(c.status)}</td><td style="padding:6px 8px"><b>${esc(c.title)}</b><br>${esc(c.detail)}${c.fix ? `<br><span style="color:#5b6b66">${esc(c.fix)}</span>` : ''}</td></tr>`).join('');
    const html = `<div style="font-family:Arial,sans-serif;max-width:600px"><h2 style="color:#0f5a4f">Comparezo weekly site check: ${score}/100</h2>
      <p>Week of ${week}. ${todo.length ? `${todo.length} thing${todo.length === 1 ? '' : 's'} to look at:` : 'Everything passed. 🎉'}</p>
      <table style="border-collapse:collapse">${rows}</table>
      <p>${report.checks.length - todo.length} of ${report.checks.length} checks passed. Full report: <a href="${site}/assistant.html">Admin → Assistant</a>.</p></div>`;
    const text = `Comparezo weekly site check: ${score}/100 (week of ${week})\n\n` + todo.map(c => `${c.status.toUpperCase()}: ${c.title}. ${c.detail} ${c.fix}`).join('\n');
    let error;
    try {
      const r = await mailer.send({ to, subject: `Comparezo site check: ${score}/100${todo.length ? `, ${todo.length} to fix` : ', all good'}`, html, text });
      if (r.ok) { db.prepare('UPDATE site_checks SET emailed = ? WHERE week = ?').run(to, week); setSetting('email-error', ''); return to; }
      error = r.error;
    } catch (e) { error = e.message; }
    console.error('Site check email failed:', error);
    // Remembered so Admin → Assistant can say "Email failed: …" (cleared by the next email that goes out).
    setSetting('email-error', JSON.stringify({ at: new Date(clock()).toISOString(), to, error: String(error).slice(0, 300) }));
    return null;
  }

  function latest() {
    const rows = db.prepare('SELECT week, ran_at, score, report, emailed FROM site_checks ORDER BY week DESC LIMIT 12').all();
    const top = rows[0];
    return {
      latest: top ? { week: top.week, ranAt: top.ran_at, score: top.score, emailed: top.emailed, ...JSON.parse(top.report) } : null,
      history: rows.map(r => ({ week: r.week, score: r.score })).reverse(),
      emailError: (() => { try { return JSON.parse(getSetting('email-error') || 'null'); } catch { return null; } })(),
      email: reportEmail(), emailReady: !!(mailer && mailer.configured),
      nextRun: nextRunText(),
    };
  }
  function nextRunText() {
    const has = db.prepare('SELECT 1 FROM site_checks WHERE week = ?').get(weekOf(clock()));
    if (!has && dueThisWeek(clock())) return 'Due now (runs within the hour)';
    const d = indiaDate(clock()), dow = d.getUTCDay();
    const days = !has && dow === 1 ? 0 : ((8 - dow) % 7) || 7;     // this morning, or next Monday
    return `Monday ${ymd(new Date(d.getTime() + days * 86400000))}, 8:30 AM IST`;
  }
  function setEmail(v) {
    const email = String(v || '').trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw Object.assign(new Error('That email address doesn\'t look right.'), { status: 400 });
    setSetting('email', email);
    return email;
  }

  let timer = null, running = false;
  async function tick() {
    if (running || !dueThisWeek(clock())) return;
    if (db.prepare('SELECT 1 FROM site_checks WHERE week = ?').get(weekOf(clock()))) return;
    running = true;
    try { const r = await run(); console.log(`Weekly site check: ${r.score}/100${r.emailed ? `, emailed ${r.emailed}` : ''}.`); }
    catch (e) { console.error('Weekly site check failed:', e.message); }
    finally { running = false; }
  }
  if (autoRun) {
    setTimeout(tick, 5 * 60_000).unref();
    timer = setInterval(tick, 3_600_000); timer.unref();
  }

  return { run, latest, setEmail, tick, weekOf, dueThisWeek };
}

module.exports = { createSiteCheck, weekOf, dueThisWeek };
