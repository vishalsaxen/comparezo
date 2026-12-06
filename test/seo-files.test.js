// sitemap.xml and robots.txt are served from public/ by Firebase Hosting and by Express.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '..', 'public');
const SITE = 'https://comparezo.giazonest.com';

test('sitemap.xml lists the home page on the custom domain', () => {
  const xml = fs.readFileSync(path.join(dir, 'sitemap.xml'), 'utf8');
  assert.ok(xml.startsWith('<?xml'), 'XML declaration must come first');
  assert.ok(xml.includes('xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"'));
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.ok(locs.includes(`${SITE}/`));
  for (const loc of locs) assert.ok(loc.startsWith(`${SITE}/`) && !loc.includes('#'), `${loc}: must be an absolute URL without #`);
});

test('robots.txt points to the sitemap and keeps /api/ data calls crawlable', () => {
  const txt = fs.readFileSync(path.join(dir, 'robots.txt'), 'utf8');
  assert.ok(txt.includes(`Sitemap: ${SITE}/sitemap.xml`));
  assert.ok(!/^Disallow:\s*\/api\/?\s*$/m.test(txt), 'blocking /api/ would stop Google rendering the products');
  assert.ok(!/^Disallow:\s*\/\s*$/m.test(txt), 'must not block the whole site');
});
