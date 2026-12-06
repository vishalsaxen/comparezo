// Every page must carry the Google Analytics tag (GA4 stream for comparezo.giazonest.com).
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ID = 'G-JG5Y8YMFB9';
const dir = path.join(__dirname, '..', 'public');

test('every public HTML page loads gtag.js with the Comparezo measurement ID', () => {
  const pages = fs.readdirSync(dir).filter((f) => f.endsWith('.html'));
  assert.ok(pages.length > 0);
  for (const f of pages) {
    const html = fs.readFileSync(path.join(dir, f), 'utf8');
    const head = html.slice(0, html.indexOf('</head>'));
    assert.ok(head.includes(`googletagmanager.com/gtag/js?id=${ID}`), `${f}: gtag.js missing from <head>`);
    assert.ok(head.includes(`gtag('config', '${ID}')`), `${f}: gtag config missing`);
    assert.strictEqual(html.split('gtag/js?id=').length - 1, 1, `${f}: tag added more than once`);
  }
});
