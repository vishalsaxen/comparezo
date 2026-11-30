const test = require('node:test');
const assert = require('node:assert');
const { DatabaseSync } = require('node:sqlite');
const { createDealImages, readHtml, pageFor, publicHost } = require('../server/deal-images');

const html = (head, type = 'text/html; charset=utf-8') => ({ ok: true, status: 200, headers: new Map([['content-type', type]]), text: async () => `<html><head>${head}</head><body></body></html>` });
const redirect = to => ({ ok: false, status: 301, headers: new Map([['location', to]]) });
const notFound = { ok: false, status: 404, headers: new Map() };

test('readHtml finds the share picture and the best icon', () => {
  const r = readHtml(`<meta property="og:image" content="/img/sale.jpg?a=1&amp;b=2"><link rel="icon" href="/favicon.ico"><link rel="icon" sizes="32x32" href="/i32.png"><link rel="apple-touch-icon" href="https://cdn.x.com/apple.png">`, 'https://shop.example.com/sale');
  assert.equal(r.photo, 'https://shop.example.com/img/sale.jpg?a=1&b=2');
  assert.equal(r.icon, 'https://cdn.x.com/apple.png');
  assert.equal(readHtml(`<meta name="twitter:image" content="http://x.com/t.png">`, 'https://x.com/').photo, 'https://x.com/t.png');
});

test('pageFor opens store links, unwraps tracking links and refuses private hosts', () => {
  assert.equal(pageFor('https://www.chubak.in/black-friday#top'), 'https://www.chubak.in/black-friday');
  assert.equal(pageFor('https://linksredirect.com/?cid=1&url=' + encodeURIComponent('https://www.myntra.com/sale')), 'https://www.myntra.com/sale');
  assert.equal(pageFor('https://ekaro.in/enkr2025abc'), null);
  for (const u of ['https://127.0.0.1/', 'https://localhost/x', 'https://169.254.169.254/latest', 'http://intranet/', 'https://metadata.google.internal/']) assert.equal(pageFor(u), null, u);
  assert.equal(publicHost('comparezo.onrender.com'), false);
});

test('deals without a picture get the store page picture, then the home page logo; Google Images only when the site cannot be read', async () => {
  const db = new DatabaseSync(':memory:');
  const calls = [];
  const pages = {
    'https://www.chubak.in/black-friday': html('<meta property="og:image" content="https://cdn.chubak.in/bf.jpg">'),
    'https://www.chubak.in/': html('<link rel="apple-touch-icon" href="/logo.png">'),
    'https://www.nopic.in/offer': html('<title>No picture</title>'),
    'https://www.nopic.in/': redirect('https://www.nopic.in/home'),
    'https://www.nopic.in/home': html('<link rel="icon" type="image/svg+xml" href="/logo.svg">'),
    'https://blocked.in/': notFound,
    'https://evil.in/': redirect('https://10.0.0.1/admin'),
  };
  const fetch = async (url) => {
    calls.push(url);
    if (url.startsWith('https://serpapi.com/')) {
      const q = new URL(url).searchParams;
      assert.equal(q.get('engine'), 'google_images'); assert.equal(q.get('tbs'), 'il:cl'); assert.equal(q.get('api_key'), 'serp');
      return { ok: true, json: async () => ({ images_results: [{ original: 'https://upload.wikimedia.org/blocked.png' }] }) };
    }
    return pages[url] || notFound;
  };
  let changed = 0;
  const imgs = createDealImages(db, { fetch, serpApiKey: 'serp', searchesPerDay: 1, onChange: () => changed++, autoRun: false });
  const deals = [
    { id: '1', title: 'Chubak Black Friday', store: 'Chubak', page: 'https://www.chubak.in/black-friday' },
    { id: '2', title: 'Has its own', store: 'X', image: 'https://x.com/own.jpg', page: 'https://www.chubak.in/' },
    { id: '3', title: 'No og image', store: 'Nopic', page: 'https://www.nopic.in/offer' },
    { id: '4', title: 'Blocked site', store: 'Blocked', page: 'https://blocked.in/' },
    { id: '5', title: 'Second blocked', store: 'Evil', page: 'https://evil.in/' },
    { id: '6', title: 'Short link deal', store: 'Chubak', page: 'https://ekaro.in/abc' },
  ];
  // First visit: nothing known yet, nothing is waited for.
  const first = imgs.fill(deals);
  assert.equal(first.filter(d => d.image).length, 1);
  assert.ok(first.every(d => !('page' in d)));
  await imgs.drain();
  assert.ok(changed >= 1);
  const by = Object.fromEntries(imgs.fill(deals).map(d => [d.id, [d.image, d.imageKind]]));
  assert.deepEqual(by['1'], ['https://cdn.chubak.in/bf.jpg', 'photo']);
  assert.deepEqual(by['2'], ['https://x.com/own.jpg', 'photo']);
  assert.deepEqual(by['3'], ['https://www.nopic.in/logo.svg', 'logo']);
  assert.deepEqual(by['4'], ['https://upload.wikimedia.org/blocked.png', 'web']);       // the one Google search of the day
  assert.deepEqual(by['5'], ['https://www.google.com/s2/favicons?domain=evil.in&sz=128', 'logo']);   // search used up; never followed to 10.0.0.1
  assert.equal(by['6'][0], 'https://www.chubak.in/logo.png');   // the Chubak logo, borrowed from the other Chubak deal
  assert.ok(!calls.some(u => u.includes('10.0.0.1') || u.includes('ekaro')));
  // Cached: a second round reads nothing.
  const n = calls.length;
  imgs.fill(deals); await imgs.drain();
  assert.equal(calls.length, n);
  // And remembered across restarts (the table is synced to Firestore).
  assert.equal(createDealImages(db, { fetch: () => { throw new Error('no'); }, autoRun: false }).fill([deals[0]])[0].image, 'https://cdn.chubak.in/bf.jpg');
});
