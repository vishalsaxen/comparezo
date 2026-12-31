const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { loadGuides, markdown } = require('../scripts/guides');
const { buildPages, sitemap } = require('../scripts/seo-pages');

test('guides: Markdown becomes safe HTML', () => {
  const html = markdown('## Head\nA **bold** [link](/stores/) and <script>.\n\n- one\n- two\n\n1. first\n2. second');
  assert.match(html, /<h2>Head<\/h2>/);
  assert.match(html, /<strong>bold<\/strong> <a href="\/stores\/">link<\/a> and &lt;script&gt;\./);
  assert.match(html, /<ul><li>one<\/li><li>two<\/li><\/ul>/);
  assert.match(html, /<ol><li>first<\/li><li>second<\/li><\/ol>/);
});

test('guides: the real guides load, each with a title, description and date', () => {
  const gs = loadGuides();
  assert.ok(gs.length >= 3);
  for (const g of gs) { assert.ok(g.title && g.description && /^\d{4}-\d{2}-\d{2}$/.test(g.date), g.slug); assert.ok(g.words > 300, `${g.slug} is short`); }
});

test('guides: a page each, a hub, home-page links and sitemap entries', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'g-'));
  fs.writeFileSync(path.join(dir, 'test-guide.md'), '---\ntitle: Test guide\ndescription: A test.\ndate: 2026-12-29\n---\n## Part\nSome text.');
  const guides = loadGuides(dir);
  const deals = Array.from({ length: 12 }, (_, i) => ({ id: i, title: `Deal ${i}`, store: 'Myntra', url: 'https://x.in/' + i, category: 'Fashion & Clothing' }));
  const r = buildPages({ deals, guides, now: new Date('2026-12-29T06:00:00Z') });
  const pageHtml = r.files['guides/test-guide/index.html'];
  assert.ok(pageHtml, 'guide page');
  assert.match(pageHtml, /<h1>Test guide<\/h1>/);
  assert.match(pageHtml, /"@type":"Article"/);
  assert.match(pageHtml, /<a href="\/guides\/">Guides<\/a>/);
  assert.ok(r.files['guides/index.html'].includes('/guides/test-guide/'));
  assert.ok(r.home.includes('/guides/test-guide/'));
  assert.ok(sitemap(r.urls, '2026-12-29').includes('/guides/test-guide/'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('page titles name next month from the 28th: on 31 December 2026 they say January 2027', () => {
  const deals = Array.from({ length: 12 }, (_, i) => ({ id: i, title: `Deal ${i}`, store: 'Bilty', url: 'https://x.in/' + i, category: 'Fashion & Clothing' }));
  const late = buildPages({ deals, guides: [], now: new Date('2026-12-31T04:00:00Z') });
  const mid = buildPages({ deals, guides: [], now: new Date('2026-12-15T04:00:00Z') });
  const title = r => r.files['stores/bilty/index.html'].match(/<title>([^<]*)/)[1];
  assert.match(title(late), /January 2027/);
  assert.match(title(mid), /December 2026/);
  assert.match(late.files['stores/bilty/index.html'], /31 December 2026/);   // the real "updated" day is kept
});
