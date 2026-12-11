const { test } = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { openDb } = require('../server/db');
const { createApp } = require('../server/app');
const { createLikes } = require('../server/likes');

const NOW = Date.parse('2026-12-11T12:00:00Z');

test('one like per visitor; liking again takes it back; only a hash is stored', () => {
  const db = openDb(':memory:');
  const l = createLikes(db, { clock: () => NOW });
  assert.deepEqual(l.get('visitor-aaaa1111'), { count: 0, liked: false });
  assert.deepEqual(l.set('visitor-aaaa1111', true, 'ip1'), { count: 1, liked: true });
  assert.deepEqual(l.set('visitor-aaaa1111', true, 'ip1'), { count: 1, liked: true }, 'no double count');
  assert.deepEqual(l.set('visitor-bbbb2222', true, 'ip2'), { count: 2, liked: true });
  assert.deepEqual(l.get('visitor-aaaa1111'), { count: 2, liked: true });
  assert.deepEqual(l.set('visitor-aaaa1111', false, 'ip1'), { count: 1, liked: false });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM site_likes WHERE visitor LIKE ?').get('%visitor%').n, 0);
  assert.equal(l.set('bad id!', true, 'ip1').status, 400);
  assert.equal(l.set('visitor-aaaa1111', 'yes', 'ip1').status, 400);
});

test('one network cannot pump the count', () => {
  const db = openDb(':memory:');
  const l = createLikes(db, { clock: () => NOW });
  for (let i = 0; i < 5; i++) assert.equal(l.set(`visitor-${i}xxxxxxx`, true, 'same-ip').liked, true);
  assert.equal(l.set('visitor-6xxxxxxx', true, 'same-ip').status, 429, 'at most 5 new likers per IP per day');
  assert.equal(l.count(), 5);
  const t = createLikes(openDb(':memory:'), { clock: () => NOW });
  for (let i = 0; i < 12; i++) t.set('visitor-tapper01', i % 2 === 0, 'tap-ip');
  assert.equal(t.set('visitor-tapper01', true, 'tap-ip').status, 429, 'at most 12 taps per 10 minutes');
});

test('API: like and unlike', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cz-like-'));
  const server = createApp(openDb(':memory:'), { uploadsDir: path.join(dir, 'u'), clock: () => NOW }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = body => fetch(base + '/api/likes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    assert.deepEqual(await (await fetch(base + '/api/likes?id=visitor-zzzz9999')).json(), { count: 0, liked: false });
    assert.deepEqual(await (await post({ id: 'visitor-zzzz9999', like: true })).json(), { count: 1, liked: true });
    assert.deepEqual(await (await fetch(base + '/api/likes?id=visitor-zzzz9999')).json(), { count: 1, liked: true });
    assert.deepEqual(await (await post({ id: 'visitor-zzzz9999', like: false })).json(), { count: 0, liked: false });
    assert.equal((await post({ id: 'x', like: true })).status, 400);
  } finally { server.close(); }
});
