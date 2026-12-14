const { test } = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../server/db');
const { createPriceSearch } = require('../server/price-search');
const { createSearchAi, priceCap, onePerStore } = require('../server/search-ai');
const { webRows } = require('../server/serpapi');

const NOW = Date.parse('2026-12-14T06:00:00Z');
const rows = () => [
  { id: 1, store: 'Amazon.in', title: 'boAt Airdopes 141 Bold Black', price: 1299, mrp: 4490, url: 'https://www.amazon.in/dp/B1', image: null, match: 'exact' },
  { id: 2, store: 'Amazon.in', title: 'boAt Airdopes 141 case cover', price: 199, mrp: null, url: 'https://www.amazon.in/dp/B2', image: null, match: 'close' },
  { id: 3, store: 'Flipkart', title: 'boAt Airdopes 141', price: 1349, mrp: null, url: 'https://www.flipkart.com/p/3', image: null, match: 'exact' },
];
// A stand-in for Anthropic's API: answers each call with the next JSON in the list.
function fakeClaude(answers, calls = []) {
  return async (url, init) => {
    calls.push(JSON.parse(init.body));
    const a = answers.shift();
    return { ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: JSON.stringify(a) }], usage: { input_tokens: 10, output_tokens: 5 } }) };
  };
}

test('price cap from a sentence', () => {
  assert.equal(priceCap('boat earbuds under 1500'), 1500);
  assert.equal(priceCap('phone below ₹20,000'), 20000);
  assert.equal(priceCap('laptop under 50k'), 50000);
  assert.equal(priceCap('Pixel 11 128GB'), null);
});

test('one listing per store without Claude: cheapest exact match', () => {
  assert.deepEqual(onePerStore(rows()).map(r => r.id).sort(), [1, 3]);
});

test('plan: product names go as typed (no Claude call); sentences are rewritten', async () => {
  const calls = [];
  const ai = createSearchAi({ apiKey: 'k', fetch: fakeClaude([{ search: 'boAt Airdopes earbuds', maxPrice: 1500 }], calls) });
  assert.deepEqual(await ai.plan('boAt Airdopes 141'), { search: 'boAt Airdopes 141', maxPrice: null, by: 'as typed' });
  assert.equal(calls.length, 0);
  assert.deepEqual(await ai.plan('cheapest boat earbuds under 1500 for gym'), { search: 'boAt Airdopes earbuds', maxPrice: 1500, by: 'claude' });
  assert.equal(calls[0].model, 'claude-haiku-5-5');
});

test('plan falls back to rules when Claude fails', async () => {
  const ai = createSearchAi({ apiKey: 'k', fetch: async () => { throw new Error('down'); } });
  const p = await ai.pick('x', rows());
  assert.equal(p.by, 'rules');
  assert.deepEqual(await ai.plan('boat earbuds under 1500'), { search: 'boat earbuds', maxPrice: 1500, by: 'rules' });
});

test('pick: only known ids, one per store; a made-up price in the summary is dropped', async () => {
  const ai = createSearchAi({ apiKey: 'k', fetch: fakeClaude([
    { ids: [1, 2, 3, 99], summary: 'Amazon.in is cheapest at ₹1,299, ₹50 less than Flipkart.' },
    { ids: [3], summary: 'Flipkart has it for ₹999.' },
  ]) });
  const a = await ai.pick('boAt Airdopes 141', rows());
  assert.deepEqual(a.ids, [1, 3]);
  assert.match(a.summary, /₹1,299/);
  const b = await ai.pick('boAt Airdopes 141', rows());
  assert.deepEqual(b.ids, [3]);
  assert.equal(b.summary, null, '₹999 is not a listed price');
});

test('web rows: only Indian store pages, price from rich snippet or text', () => {
  const r = webRows([
    { link: 'https://www.croma.com/boat-airdopes-141/p/1', title: 'boAt Airdopes 141 | Croma', rich_snippet: { bottom: { detected_extensions: { price: 1399 } } } },
    { link: 'https://www.youtube.com/watch?v=1', title: 'boAt Airdopes 141 review' },
    { link: 'https://www.reliancedigital.in/boat-airdopes-141/p/2', title: 'boAt Airdopes 141', snippet: 'Buy now at Rs. 1,449 only' },
    { link: 'https://www.tatacliq.com/x', title: 'boAt Airdopes 141 earbuds' },
  ]);
  assert.deepEqual(r.map(x => [x.store, x.price]), [['Croma', 1399], ['Reliance Digital', 1449], ['Tata CLiQ', null]]);
});

test('price search: own deal holds back the live search until asked; web results fill in; Claude picks', async () => {
  const db = openDb(':memory:'), searched = [], webbed = [];
  const ai = createSearchAi({ apiKey: 'k', fetch: fakeClaude([
    { ids: [1, 3, 4], summary: 'Amazon.in has the lowest price, ₹1,299.' },
  ]) });
  const ps = createPriceSearch(db, {
    search: async q => { searched.push(q); return { q, results: rows(), sources: [] }; },
    web: async q => { webbed.push(q); return [{ store: 'Croma', title: 'boAt Airdopes 141 Black', url: 'https://www.croma.com/p/9', price: null }, { store: 'Flipkart', title: 'boAt Airdopes 141', url: 'https://www.flipkart.com/p/x', price: 1 }]; },
    ai, ownDeals: async () => [{ id: 'my-1', title: 'boAt Airdopes 141 at ₹999', store: 'Amazon.in', url: '/api/go/deal/1', own: true }, { id: 'c-2', title: 'Flat 40% off shoes', store: 'Ajio', url: '/api/go/cuelinks/2' }],
    clock: () => NOW,
  });
  const first = await ps.find('boAt Airdopes 141', { ip: 'a' });
  assert.equal(first.dealsOnly, true);
  assert.deepEqual(first.deals.map(d => d.id), ['my-1']);
  assert.equal(searched.length, 0, 'no paid search yet');

  const all = await ps.find('boAt Airdopes 141', { ip: 'a', live: true });
  assert.equal(searched.length, 1); assert.equal(webbed.length, 1, '2 stores < 3, so Google web results were added');
  assert.deepEqual(all.results.map(r => [r.store, r.price, r.match]), [['Amazon.in', 1299, 'exact'], ['Flipkart', 1349, 'exact'], ['Croma', null, 'web']]);
  assert.equal(all.best, 1);
  assert.equal(all.summary, 'Amazon.in has the lowest price, ₹1,299.');
  assert.equal(all.deals.length, 1, 'own deal still shown on top');
  assert.equal(ps.link(all.key, 4).store, 'Croma');
  assert.deepEqual({ ...ps.adminState().today }, { fresh: 1, cached: 0, limited: 0, owner: 0, ai: 1, web: 1 });
  // Saved for 6 hours: no new searches.
  const again = await ps.find('boAt Airdopes 141', { ip: 'b' });
  assert.equal(again.cached, true); assert.equal(searched.length, 1);
});

test('price cap: listings above the budget are left out', async () => {
  const db = openDb(':memory:');
  const ai = createSearchAi({ apiKey: 'k', fetch: fakeClaude([{ search: 'boAt Airdopes 141', maxPrice: 1300 }, { ids: [1], summary: null }]) });
  const ps = createPriceSearch(db, { search: async q => ({ q, results: rows(), sources: [] }), ai, clock: () => NOW });
  const r = await ps.find('best boat airdopes 141 under 1300', { ip: 'a' });
  assert.equal(r.searched, 'boAt Airdopes 141');
  assert.equal(r.maxPrice, 1300); assert.equal(r.overCap, 1);
  assert.deepEqual(r.results.map(x => x.id), [1]);
});

test('a kind of product (no model number) keeps up to 3 listings per store', async () => {
  const db = openDb(':memory:');
  const phones = [
    { id: 1, store: 'Amazon.in', title: 'Redmi 15C 5G 128GB', price: 11999, url: 'https://www.amazon.in/dp/1', match: 'exact' },
    { id: 2, store: 'Amazon.in', title: 'Redmi Note 15 5G 128GB', price: 14999, url: 'https://www.amazon.in/dp/2', match: 'exact' },
    { id: 3, store: 'Amazon.in', title: 'Redmi A5 5G', price: 8999, url: 'https://www.amazon.in/dp/3', match: 'exact' },
    { id: 4, store: 'Amazon.in', title: 'Redmi 14C 5G', price: 9999, url: 'https://www.amazon.in/dp/4', match: 'exact' },
    { id: 5, store: 'Flipkart', title: 'Redmi 15C 5G', price: 12199, url: 'https://www.flipkart.com/p/5', match: 'exact' },
  ];
  const ps = createPriceSearch(db, { search: async q => ({ q, results: phones, sources: [] }), clock: () => NOW });
  const r = await ps.find('Redmi 5G phone', { ip: 'a' });
  assert.deepEqual(r.results.map(x => x.id), [3, 4, 1, 5], '3 cheapest from Amazon.in + Flipkart');
  const calls = [];
  const ai = createSearchAi({ apiKey: 'k', fetch: fakeClaude([{ ids: [1, 2, 3, 4, 5], summary: null }], calls) });
  const p = await ai.pick('Redmi 5G phone', phones, { broad: true });
  assert.deepEqual(p.ids, [1, 2, 3, 5]);
  assert.match(calls[0].system, /kind of product/);
});

test('answers saved by older search rules are searched again', async () => {
  const db = openDb(':memory:'); let n = 0;
  const ps = createPriceSearch(db, { search: async q => { n++; return { q, results: rows(), sources: [] }; }, clock: () => NOW });
  const r = await ps.find('boAt Airdopes 141', { ip: 'a' });
  db.prepare('UPDATE price_searches SET result = ? WHERE key = ?').run(JSON.stringify({ results: [] }), r.key);
  assert.equal((await ps.find('boAt Airdopes 141', { ip: 'a' })).cached, false);
  assert.equal(n, 2);
});

test('a failed store search is not saved and says so', async () => {
  const db = openDb(':memory:'); let n = 0;
  const ps = createPriceSearch(db, { search: async q => { n++; return { q, results: [], sources: [{ name: 'Google Shopping', ok: false, error: 'used up' }] }; }, clock: () => NOW });
  const r = await ps.find('Samsung Galaxy M36 5G 128GB', { ip: 'a' });
  assert.equal(r.unavailable, true);
  await ps.find('Samsung Galaxy M36 5G 128GB', { ip: 'a' });
  assert.equal(n, 2, 'searched again, not served from saved');
});

test('an empty answer is searched again after an hour', async () => {
  const db = openDb(':memory:'); let n = 0, now = NOW;
  const ps = createPriceSearch(db, { search: async q => { n++; return { q, results: [], sources: [{ name: 'Google Shopping', ok: true, count: 0 }] }; }, clock: () => now });
  await ps.find('Samsung Galaxy M36 5G 128GB', { ip: 'a' });
  assert.equal((await ps.find('Samsung Galaxy M36 5G 128GB', { ip: 'a' })).cached, true);
  now += 61 * 60_000;
  assert.equal((await ps.find('Samsung Galaxy M36 5G 128GB', { ip: 'a' })).cached, false);
  assert.equal(n, 2);
});
