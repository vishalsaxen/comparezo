const { test } = require('node:test');
const assert = require('node:assert');
const { buildPages } = require('../scripts/seo-pages');

test('About, Contact and Privacy policy pages are built, in the sitemap and linked from every page', () => {
  const deals = Array.from({ length: 12 }, (_, i) => ({ id: `d${i}`, title: `Deal ${i}`, store: 'Myntra', url: `https://example.com/${i}` }));
  const r = buildPages({ deals });
  for (const p of ['privacy', 'about', 'contact']) {
    assert.ok(r.files[`${p}/index.html`], `${p} page`);
    assert.ok(r.urls.some(u => u.loc.endsWith(`/${p}/`)), `${p} in sitemap`);
  }
  const privacy = r.files['privacy/index.html'];
  // What Google AdSense asks a privacy policy to say.
  assert.match(privacy, /Third-party vendors, including Google, use cookies/);
  assert.match(privacy, /myadcenter\.google\.com|adssettings\.google\.com/);
  assert.match(privacy, /pagead2\.googlesyndication\.com\/pagead\/js\/adsbygoogle\.js/);
  for (const html of Object.values(r.files)) assert.match(html, /href="\/privacy\/"/);
});
