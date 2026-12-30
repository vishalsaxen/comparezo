const { test } = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../server/db');
const { seed } = require('../server/seed');
const { categoryTree, applyMerges } = require('../server/categories');
const { createDealCategories } = require('../server/deal-categories');

test('starter categories merge into the GiaZoNest ones, with their deals and products', () => {
  const db = openDb(':memory:');
  // A database from before the merge: both sets, with things filed under the old names.
  const { seedCategories } = require('../server/categories');
  seedCategories(db);
  const names = () => categoryTree(db).map(c => c.name);
  assert.ok(names().includes('Beauty') && names().includes('Beauty & Personal Care'));
  db.prepare("INSERT INTO my_deals (title, store, url, category) VALUES ('Lipstick offer', 'Nykaa', 'https://x', 'Beauty')").run();
  db.prepare("INSERT INTO my_deals (title, store, url, category) VALUES ('TV sale', 'Croma', 'https://x', 'Electronics')").run();
  db.prepare("INSERT INTO deal_category_map (source, name, category, sub_category) VALUES ('admitad', 'mobile phones', 'Mobiles', NULL)").run();
  db.prepare("INSERT INTO deal_category_map (source, name, category, sub_category) VALUES ('cuelinks', 'kitchen', 'Kitchen', NULL)").run();

  const made = applyMerges(db);
  assert.equal(made.length, 5);
  for (const old of ['Beauty', 'Electronics', 'Mobiles', 'Kitchen', 'Home']) assert.ok(!names().includes(old), old);
  const deals = db.prepare('SELECT title, category, sub_category AS sub FROM my_deals ORDER BY title').all();
  assert.deepEqual(deals.map(d => [d.title, d.category, d.sub]), [['Lipstick offer', 'Beauty & Personal Care', null], ['TV sale', 'Electrical & Electronics', 'Electronics']]);
  const maps = db.prepare('SELECT name, category, sub_category AS sub FROM deal_category_map ORDER BY name').all();
  assert.deepEqual(maps.map(m => [m.name, m.category, m.sub]), [['kitchen', 'Home & Kitchen', 'Kitchenware'], ['mobile phones', 'Mobile & Computer', 'Mobile Phones']]);
  // runs once only
  assert.deepEqual(applyMerges(db), []);
});

test('a fresh database ends up without the duplicates, and old network names still find a home', () => {
  const db = openDb(':memory:');
  seed(db);
  const names = categoryTree(db).map(c => c.name);
  assert.ok(!names.includes('Beauty') && names.includes('Beauty & Personal Care'));
  const dc = createDealCategories(db);
  const [a, b, c] = dc.apply('cuelinks', [{ id: 1, title: 'x', sourceCategory: 'Beauty' }, { id: 2, title: 'y', sourceCategory: 'Mobiles' }, { id: 3, title: 'z', sourceCategory: 'Electronics' }]);
  assert.deepEqual([a.category, a.subCategory], ['Beauty & Personal Care', null]);
  assert.deepEqual([b.category, b.subCategory], ['Mobile & Computer', 'Mobile Phones']);
  assert.deepEqual([c.category, c.subCategory], ['Electrical & Electronics', 'Electronics']);
});

test('Finance category exists, and a store rule files Chumbak under Home Décor even when Cuelinks says "Finance"', () => {
  const db = openDb(':memory:'); seed(db);
  const fin = categoryTree(db).find(c => c.name === 'Finance');
  assert.ok(fin && fin.subcategories.some(s => s.name === 'Credit Cards'));
  const dc = createDealCategories(db);
  const [chumbak, card] = dc.apply('cuelinks', [
    { id: 1, title: "Chumbak's End of Season Sale | Up to 80% Off", store: 'Chumbak', sourceCategory: 'Finance' },
    { id: 2, title: 'Lifetime free credit card', store: 'Some Bank', sourceCategory: 'Finance' }]);
  assert.deepEqual([chumbak.category, chumbak.subCategory], ['Home & Kitchen', 'Home Décor']);
  assert.deepEqual([card.category, card.subCategory], ['Finance', null]);   // exact name match: Comparezo's Finance
});
