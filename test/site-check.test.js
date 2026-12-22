const { test } = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../server/db');
const { createSiteCheck, weekOf, dueThisWeek } = require('../server/site-check');

const IST = s => Date.parse(s + '+05:30');
const GOOD = {
  '/': '<html><head><title>Comparezo: Compare Coupons and Deals</title><meta name="description" content="Compare coupons and deals from Myntra, Ajio, Flipkart and more stores in one place."><script src="https://www.googletagmanager.com/gtag/js?id=G-JG5Y8YMFB9"></script><script src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-9696072089654134"></script></head></html>',
  '/ads.txt': 'google.com, pub-9696072089654134, DIRECT, f08c47fec0942fa0',
  '/robots.txt': 'User-agent: *\nAllow: /\nSitemap: https://comparezo.giazonest.com/sitemap.xml',
  '/sitemap.xml': '<urlset>' + '<url><loc>x</loc></url>'.repeat(30) + '</urlset>',
  '/about/': 'ok', '/contact/': 'ok', '/privacy/': 'ok',
};
function fakeFetch(pages) {
  return async url => {
    const path = new URL(url).pathname;
    if (path.startsWith('/zz-site-check-')) return { status: 404, text: async () => '<title>Page not found | Comparezo</title>' };
    return pages[path] != null ? { status: 200, text: async () => pages[path] } : { status: 404, text: async () => 'Site Not Found' };
  };
}

test('weeks start on Monday India time, and the check is due from 08:30', () => {
  assert.equal(weekOf(IST('2026-12-28T09:00:00')), '2026-12-28');     // Monday
  assert.equal(weekOf(IST('2027-01-03T22:00:00')), '2026-12-28');     // Sunday of the same week
  assert.equal(dueThisWeek(IST('2026-12-28T08:00:00')), false);
  assert.equal(dueThisWeek(IST('2026-12-28T08:31:00')), true);
  assert.equal(dueThisWeek(IST('2026-12-30T07:00:00')), true);        // Wednesday catch-up
});

test('a healthy site scores 100 and the report is kept', async () => {
  const db = openDb(':memory:');
  const deals = Array.from({ length: 40 }, (_, i) => ({ id: `d${i}`, title: `Deal ${i}`, store: 'Myntra', image: 'https://x/y.png' }));
  const c = createSiteCheck(db, { fetch: fakeFetch(GOOD), clock: () => IST('2026-12-28T09:00:00'),
    getDeals: async () => ({ deals }), getNetworks: async () => ({ Admitad: { connected: true, deals, checkedAt: '2026-12-28T03:00:00Z' } }) });
  const r = await c.run();
  assert.deepEqual(r.checks.filter(x => x.status !== 'pass').map(x => x.id), ['email']);   // no mailer in the test
  assert.ok(r.score >= 95);
  const l = c.latest();
  assert.equal(l.latest.week, '2026-12-28');
  assert.equal(l.history.length, 1);
});

test('problems are reported with what to do', async () => {
  const db = openDb(':memory:');
  const pages = { ...GOOD, '/ads.txt': 'nothing here', '/robots.txt': 'User-agent: *' };
  delete pages['/privacy/'];
  const deals = [{ id: 'a', title: 'Old offer', store: 'Ajio', endsAt: '2026-12-01' },
    { id: 'b', title: 'Broken code', store: 'Ajio', failed: 5, worked: 1 }];
  const sent = [];
  const mailer = { configured: true, send: async m => { sent.push(m); return { ok: true }; } };
  const c = createSiteCheck(db, { fetch: fakeFetch(pages), mailer, clock: () => IST('2026-12-28T09:00:00'), getDeals: async () => ({ deals }),
    getNetworks: async () => ({ Cuelinks: { connected: true, deals: [], error: 'HTTP 401' } }) });
  c.setEmail('owner@example.com');
  const r = await c.run();
  const st = Object.fromEntries(r.checks.map(x => [x.id, x.status]));
  assert.equal(st['ads-txt'], 'fail'); assert.equal(st.robots, 'warn'); assert.equal(st['info-pages'], 'fail');
  assert.equal(st.expired, 'fail'); assert.equal(st.votes, 'warn'); assert.equal(st['net-Cuelinks'], 'fail');
  assert.ok(r.score < 80);
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /site check: \d+\/100, \d+ to fix/);
  assert.equal(r.emailed, 'owner@example.com');
  assert.throws(() => c.setEmail('not-an-email'), /doesn't look right/);
});

test('tick runs once a week', async () => {
  const db = openDb(':memory:'); let now = IST('2026-12-28T08:00:00'), runs = 0;
  const c = createSiteCheck(db, { fetch: async u => { runs += new URL(u).pathname === '/' ? 1 : 0; return fakeFetch(GOOD)(u); }, clock: () => now });
  await c.tick(); assert.equal(runs, 0);              // before 08:30 Monday
  now = IST('2026-12-28T09:00:00'); await c.tick(); assert.equal(runs, 1);
  now = IST('2026-12-29T09:00:00'); await c.tick(); assert.equal(runs, 1);   // already done this week
  now = IST('2027-01-04T08:45:00'); await c.tick(); assert.equal(runs, 2);   // next Monday
});

test('the summary goes to the default address until another is saved', async () => {
  const db = openDb(':memory:'); const sent = [];
  const mailer = { configured: true, send: async m => { sent.push(m); return { ok: true }; } };
  const c = createSiteCheck(db, { fetch: fakeFetch(GOOD), mailer, defaultEmail: 'gizee@giazonest.com', clock: () => IST('2026-12-28T09:00:00') });
  assert.equal(c.latest().email, 'gizee@giazonest.com');
  assert.equal((await c.run()).emailed, 'gizee@giazonest.com');
  c.setEmail('');                                   // empty box: no email
  assert.equal(c.latest().email, '');
  assert.equal((await c.run()).emailed, null);
});

test('the 404 check recognises Comparezo\'s page even though it mentions Firebase', async () => {
  const db = openDb(':memory:');
  const ours = '<!doctype html><head><!-- Firebase Hosting shows this page for any address that doesn\'t exist --><title>Page not found | Comparezo</title>';
  const theirs = '<!DOCTYPE html><html><head><title>Page Not Found</title></head><body>Firebase Hosting</body>';
  for (const [body, want] of [[ours, 'pass'], [theirs, 'warn']]) {
    const f = async u => new URL(u).pathname.startsWith('/zz-') ? { status: 404, text: async () => body } : fakeFetch(GOOD)(u);
    const r = await createSiteCheck(db, { fetch: f, clock: () => IST('2026-12-28T09:00:00') }).run({ email: false });
    assert.equal(r.checks.find(c => c.id === 'not-found').status, want);
  }
});

test('a rejected Brevo key fails the email check and the panel gets the reason', async () => {
  const db = openDb(':memory:');
  const err = 'Brevo 401: {"message":"Key not found","code":"unauthorized"}';
  const mailer = { configured: true, check: async () => ({ ok: false, error: err }), send: async () => ({ ok: false, error: err }) };
  const c = createSiteCheck(db, { fetch: fakeFetch(GOOD), mailer, defaultEmail: 'gizee@giazonest.com', clock: () => IST('2026-12-28T09:00:00') });
  const r = await c.run();
  const e = r.checks.find(x => x.id === 'email');
  assert.equal(e.status, 'fail');
  assert.match(e.fix, /xkeysib-/);
  assert.equal(r.emailed, null);
  const l = c.latest();
  assert.equal(l.emailError.to, 'gizee@giazonest.com');
  assert.match(l.emailError.error, /Key not found/);
  // Once sending works again the message goes away.
  mailer.send = async () => ({ ok: true }); mailer.check = async () => ({ ok: true });
  await c.run();
  assert.equal(c.latest().emailError, null);
});
