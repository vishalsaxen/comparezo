const { test } = require('node:test');
const assert = require('node:assert');
const { freshDeals, staleSeason, outOfMarket } = require('../server/deal-freshness');

const at = day => Date.parse(day + 'T06:30:00Z');   // noon in India

test('sale names are shown only in their season', () => {
  assert.equal(staleSeason({ title: 'Black Friday: up to 70% off' }, '2026-12-23'), true);
  assert.equal(staleSeason({ title: 'Black Friday: up to 70% off' }, '2026-11-27'), false);
  assert.equal(staleSeason({ title: 'Christmas Sale on gifts' }, '2026-12-23'), false);
  assert.equal(staleSeason({ title: 'New Year Sale' }, '2027-01-05'), false);     // window wraps past New Year
  assert.equal(staleSeason({ title: 'Diwali dhamaka' }, '2026-12-23'), true);
  assert.equal(staleSeason({ title: 'Flat 20% off on shoes' }, '2026-12-23'), false);
});

test('an earlier year in the title means an old offer', () => {
  assert.equal(staleSeason({ title: 'Mega sale 2025' }, '2026-12-23'), true);
  assert.equal(staleSeason({ title: 'Year end sale 2026' }, '2026-12-23'), false);
  assert.equal(staleSeason({ title: 'Year end sale 2026' }, '2027-01-04'), false);  // early January grace
});

test('deals for other countries are left out', () => {
  assert.equal(outOfMarket({ regions: ['IN'] }), false);
  assert.equal(outOfMarket({ regions: ['RU', 'KZ'] }), true);
  assert.equal(outOfMarket({ regions: ['in', 'US'] }), false);
  assert.equal(outOfMarket({ site: 'https://www.amazon.co.uk/' }), true);
  assert.equal(outOfMarket({ site: 'https://www.myntra.com/' }), false);
  assert.equal(outOfMarket({ site: 'https://shop.example.co.in/' }), false);
  assert.equal(outOfMarket({}), false);
});

test('freshDeals keeps the owner’s own deals and current India deals', () => {
  const list = [
    { id: 'my-1', own: true, title: 'Black Friday leftover' },
    { id: 'admitad-1', title: 'Black Friday: 50% off', regions: ['IN'] },
    { id: 'admitad-2', title: '10% off sitewide', regions: ['DE'] },
    { id: 'cuelinks-3', title: 'Flat ₹200 off', site: 'https://www.ajio.com/' },
  ];
  assert.deepEqual(freshDeals(list, at('2026-12-23')).map(d => d.id), ['my-1', 'cuelinks-3']);
});
