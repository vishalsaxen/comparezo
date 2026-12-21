const { test } = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { openDb } = require('../server/db');
const { createApp } = require('../server/app');
const { createOfferBanners } = require('../server/offer-banner');

// A 1 × 1 PNG.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const at = day => Date.parse(`${day}T06:00:00Z`);   // 11:30 India time

test('newest published banner whose dates include today shows; dates hide it by themselves', () => {
  let now = at('2026-12-21');
  const b = createOfferBanners(openDb(':memory:'), { clock: () => now });
  assert.equal(b.current(), null);
  const xmas = b.add({ image: PNG, alt: 'Christmas offer', starts: '2026-12-20', ends: '2026-12-26', publish: true });
  now += 1000;
  const ny = b.add({ image: PNG, alt: 'New Year sale', starts: '2026-12-31', ends: '2027-01-02', publish: true });
  const draft = b.add({ image: PNG, alt: 'Draft' });
  assert.equal(ny.state, 'scheduled');
  assert.equal(draft.state, 'draft');
  assert.equal(b.current().alt, 'Christmas offer');
  assert.ok(b.list().find(x => x.id === xmas.id).showing);
  now = at('2026-12-28');
  assert.equal(b.current(), null);
  now = at('2027-01-01');
  assert.equal(b.current().alt, 'New Year sale');
  now = at('2027-01-03');
  assert.equal(b.current(), null);
  b.update(draft.id, { published: true });
  assert.equal(b.current().alt, 'Draft');
  b.update(draft.id, { published: false });
  assert.equal(b.current(), null);
});

test('bad pictures, links and dates are refused', () => {
  const b = createOfferBanners(openDb(':memory:'));
  assert.throws(() => b.add({ image: 'https://example.com/a.png' }), /Choose a picture/);
  assert.throws(() => b.add({ image: 'data:image/svg+xml;base64,PHN2Zz4=' }), /Choose a picture|must be/);
  assert.throws(() => b.add({ image: 'data:image/png;base64,' + 'A'.repeat(800_000) }), /too big/);
  assert.throws(() => b.add({ image: PNG, link: 'javascript:alert(1)' }), /https/);
  assert.throws(() => b.add({ image: PNG, starts: '2026-12-30', ends: '2026-12-20' }), /before the start/);
  assert.equal(b.add({ image: PNG, link: '/#deals' }).link, '/#deals');
});

test('banner API: admin uploads and publishes, shoppers get the banner and its picture', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cz-'));
  const server = createApp(openDb(':memory:'), { uploadsDir: path.join(dir, 'uploads'), adminKey: 'k' }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const send = (method, url, body, key = 'k') => fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Admin-Key': key }, body: body && JSON.stringify(body) });
  try {
    assert.deepEqual(await (await fetch(base + '/api/banner')).json(), { banner: null });
    assert.equal((await send('POST', '/api/admin/banners', { image: PNG, publish: true }, 'wrong')).status, 401);
    assert.equal((await send('POST', '/api/admin/banners', { image: 'nope' })).status, 400);
    const made = await (await send('POST', '/api/admin/banners', { image: PNG, alt: 'Christmas', link: 'https://www.amazon.in/', publish: true })).json();
    const { banner } = await (await fetch(base + '/api/banner')).json();
    assert.equal(banner.id, made.id);
    assert.equal(banner.link, 'https://www.amazon.in/');
    const img = await fetch(base + banner.image);
    assert.equal(img.headers.get('content-type'), 'image/png');
    assert.match(img.headers.get('cache-control'), /immutable/);
    assert.equal(Buffer.from(await img.arrayBuffer()).length, 70);
    assert.equal((await (await send('GET', '/api/admin/banners')).json()).banners.length, 1);
    await send('PATCH', `/api/admin/banners/${made.id}`, { published: false });
    assert.equal((await (await fetch(base + '/api/banner')).json()).banner, null);
    assert.equal((await send('DELETE', `/api/admin/banners/${made.id}`)).status, 200);
    assert.equal((await send('DELETE', `/api/admin/banners/${made.id}`)).status, 404);
  } finally { server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
