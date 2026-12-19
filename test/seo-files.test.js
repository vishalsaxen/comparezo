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

test('home page has the on-page SEO basics', () => {
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  const title = (html.match(/<title>([^<]+)<\/title>/) || [])[1] || '';
  assert.ok(title.length >= 30 && title.length <= 65, `title should be 30-65 characters, got ${title.length}`);
  const desc = (html.match(/<meta name="description" content="([^"]+)"/) || [])[1] || '';
  assert.ok(desc.length >= 70 && desc.length <= 160, `description should be 70-160 characters, got ${desc.length}`);
  assert.ok(html.includes(`<link rel="canonical" href="${SITE}/">`));
  assert.strictEqual((html.match(/<h1[\s>]/g) || []).length, 1, 'exactly one <h1>');
  for (const p of ['og:title', 'og:description', 'og:image', 'og:url']) assert.ok(html.includes(`property="${p}"`), p);
  assert.ok(html.includes('name="twitter:card" content="summary_large_image"'));
  for (const f of ['og-image.png', 'icon-512.png', 'apple-touch-icon.png']) assert.ok(fs.existsSync(path.join(dir, f)), f);
});

test('home page JSON-LD parses and links the Instagram profile', () => {
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  const raw = (html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/) || [])[1];
  assert.ok(raw, 'JSON-LD block');
  const graph = JSON.parse(raw)['@graph'];
  const org = graph.find((x) => x['@type'] === 'Organization');
  assert.ok(org.sameAs.includes('https://www.instagram.com/giazonest/'));
  assert.ok(graph.some((x) => x['@type'] === 'WebSite' && x.url === `${SITE}/`));
  assert.ok(html.includes('href="https://www.instagram.com/giazonest/"'), 'footer link to Instagram');
});

test('IndexNow: key file is served at the site root and the ping sends only this site\'s sitemap URLs', () => {
  const { payload, KEY, HOST } = require('../scripts/indexnow');
  assert.strictEqual(fs.readFileSync(path.join(dir, `${KEY}.txt`), 'utf8').trim(), KEY);
  const body = payload(`<urlset><url><loc>${SITE}/</loc></url><url><loc>${SITE}/stores/myntra/</loc></url><url><loc>https://other.example/</loc></url><url><loc>${SITE}/</loc></url></urlset>`);
  assert.deepStrictEqual(body, { host: HOST, key: KEY, keyLocation: `${SITE}/${KEY}.txt`, urlList: [`${SITE}/`, `${SITE}/stores/myntra/`] });
  const wf = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'firebase-hosting.yml'), 'utf8');
  assert.ok(/Ping IndexNow\n\s+continue-on-error: true\n\s+run: node scripts\/indexnow\.js/.test(wf), 'runs after deploy and can never fail it');
});

test('home page: en-IN, large image previews allowed, WebPage in the JSON-LD graph', () => {
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  assert.ok(html.includes('<html lang="en-IN">'));
  assert.ok(html.includes('<meta name="robots" content="index, follow, max-image-preview:large'));
  const graph = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
  assert.ok(graph.some((x) => x['@type'] === 'WebPage' && x.isPartOf['@id'] === `${SITE}/#website`));
});
