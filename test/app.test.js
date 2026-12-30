const { test } = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { openDb } = require('../server/db');
const { seed } = require('../server/seed');
const { createApp } = require('../server/app');
const { compareOffers } = require('../server/pricing');

test('cheapest store uses price + delivery - coupon, ties go to faster delivery', () => {
  const r = compareOffers([
    { id: 1, store: 'A', price: 1000, delivery_fee: 0, coupon: 0, delivery_days: 2 },
    { id: 2, store: 'B', price: 950, delivery_fee: 80, coupon: 0, delivery_days: 3 },   // 1030
    { id: 3, store: 'C', price: 1050, delivery_fee: 0, coupon: 50, delivery_days: 1 },  // 1000, faster
  ]);
  assert.equal(r.cheapest.store, 'C');
  assert.equal(r.savings, 30);
  assert.equal(compareOffers(r.offers, { includeExtras: false }).cheapest.store, 'B');
});

const { addProduct } = require('../server/catalog');
const offer = (store, price, extra = {}) => ({ store, price, url: `https://www.${store.toLowerCase().replace(/\W/g, '')}.com/p/${price}`, ...extra });
const SAMPLE = [
  { name: 'Wireless earbuds', category: 'Electrical & Electronics', subCategory: 'Electronics', offers: [offer('Amazon.in', 1499), offer('Flipkart', 1449, { deliveryFee: 40 }), offer('Meesho', 1399)] },
  { name: 'Running shoes', category: 'Fashion & Clothing', subCategory: 'Footwear', offers: [offer('Myntra', 999), offer('Amazon.in', 949)] },
  { name: 'Cotton kurta', category: 'Fashion & Clothing', subCategory: "Women's Wear", offers: [offer('Myntra', 749), offer('Flipkart', 689)] },
  { name: 'Bedsheet', category: 'Home & Kitchen', subCategory: 'Home Décor', offers: [offer('Amazon.in', 549)] },
];

async function withServer(fn, { adminKey = '', deals, earnkaro, admitad, affalliances, inrdeals, cuelinksCid = '' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cz-'));
  const db = openDb(':memory:');
  seed(db);
  // A few products, added the way the admin page adds them.
  for (const p of SAMPLE) assert.ok(addProduct(db, p, 'manual').id);
  const server = createApp(db, { uploadsDir: path.join(dir, 'uploads'), adminKey, cuelinksCid, ...(deals ? { deals } : {}), ...(earnkaro ? { earnkaro } : {}), ...(admitad ? { admitad } : {}), ...(affalliances ? { affalliances } : {}), ...(inrdeals ? { inrdeals } : {}) }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await fn(base); } finally { server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}
const post = (url, body, headers = {}) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
const send = (method, url, body, headers = {}) => fetch(url, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body) });

test('search, compare, click Buy, and see it in Linezo', () => withServer(async base => {
  const A = { headers: { 'X-Admin-Key': 'k' } };
  assert.equal((await fetch(`${base}/api/trends?days=7`)).status, 401);   // shoppers can't see Linezo
  const found = await (await fetch(`${base}/api/products?q=earbuds`)).json();
  assert.equal(found.length, 1);
  const detail = await (await fetch(`${base}/api/products/${found[0].id}`)).json();
  assert.equal(detail.cheapest.store, 'Meesho');
  assert.equal(detail.cheapest.effective, found[0].lowest);
  assert.ok(detail.offers.every(o => o.effective >= detail.cheapest.effective));
  assert.equal(detail.localListings, undefined);

  const before = await (await fetch(`${base}/api/trends?days=7`, A)).json();
  assert.equal(before.daily.length, 7);
  assert.equal(before.totals.units, 0);   // no sample history any more
  assert.equal((await post(`${base}/api/purchases`, { offerId: detail.cheapest.id, quantity: 2 })).status, 201);
  assert.equal((await post(`${base}/api/purchases`, { listingId: 1 })).status, 400);
  const after = await (await fetch(`${base}/api/trends?days=7`, A)).json();
  assert.equal(after.totals.units, 2);
  assert.equal(after.totals.revenue, detail.cheapest.effective * 2);
  assert.deepEqual(after.byStore.map(s => s.store), ['Meesho']);
  assert.equal(after.topProducts[0].name, 'Wireless earbuds');

  const homeOnly = await (await fetch(`${base}/api/trends?days=30&category=${encodeURIComponent('Home & Kitchen')}`, A)).json();
  assert.equal(homeOnly.totals.units, 0);
  assert.equal((await fetch(`${base}/api/listings`)).status, 404);
}, { adminKey: 'k' }));

test('Linezo counts Get deal clicks by day, store, category and deal', () => withServer(async base => {
  const A = { headers: { 'X-Admin-Key': 'k' } };
  const made = await (await post(`${base}/api/admin/my-deals`, { title: 'Up to 60% off shoes', store: 'Myntra', category: 'Fashion & Clothing', subCategory: 'Footwear', url: 'https://www.myntra.com/shoes' }, A.headers)).json();
  const ua = { headers: { 'User-Agent': 'Mozilla/5.0 (test shopper)' }, redirect: 'manual' };
  assert.equal((await fetch(`${base}/api/go/deal/${made.id}`, ua)).status, 302);
  const t = await (await fetch(`${base}/api/trends?days=7`, A)).json();
  assert.equal(t.totals.units, 1);
  assert.equal(t.totals.dealsClicked, 1);
  assert.equal(t.daily.reduce((a, d) => a + d.units, 0), 1);
  assert.deepEqual(t.byStore.map(s => s.store), ['Myntra']);
  assert.deepEqual(t.byCategory.map(c => c.category), ['Fashion & Clothing']);
  assert.equal(t.topProducts[0].name, 'Up to 60% off shoes');
  const other = await (await fetch(`${base}/api/trends?days=7&category=${encodeURIComponent('Home & Kitchen')}`, A)).json();
  assert.equal(other.totals.units, 0);
}, { adminKey: 'k' }));

test('own deals keep the order saved on the admin page, on Super Saver Deals too', () => withServer(async base => {
  const H = { 'X-Admin-Key': 'k' };
  const ids = [];
  for (const t of ['One', 'Two', 'Three']) ids.push((await (await post(`${base}/api/admin/my-deals`, { title: t, store: 'Myntra', category: 'Whole store', url: 'https://www.myntra.com/' + t }, H)).json()).id);
  const titles = async () => (await (await fetch(`${base}/api/deals`)).json()).deals.filter(d => d.own).map(d => d.title);
  assert.deepEqual(await titles(), ['Three', 'Two', 'One']);   // newest first until arranged
  const r = await post(`${base}/api/admin/my-deals/order`, { ids: [ids[0], ids[2], ids[1]] }, H);
  assert.equal(r.status, 200);
  assert.deepEqual(await titles(), ['One', 'Three', 'Two']);
  assert.equal((await post(`${base}/api/admin/my-deals/order`, { ids: [ids[0], 999] }, H)).status, 400);
  assert.equal((await post(`${base}/api/admin/my-deals/order`, { ids: [ids[0], ids[0]] }, H)).status, 400);
  assert.equal((await post(`${base}/api/admin/my-deals/order`, { ids })).status, 401);
  const four = (await (await post(`${base}/api/admin/my-deals`, { title: 'Four', store: 'Ajio', category: 'Whole store', url: 'https://www.ajio.com/' }, H)).json()).id;
  assert.ok(four);
  assert.deepEqual(await titles(), ['Four', 'One', 'Three', 'Two']);   // a new deal comes first
}, { adminKey: 'k' }));

test('Fashion & Clothing has the giazonest sub-categories, and products must pick one', () => withServer(async base => {
  const tree = await (await fetch(`${base}/api/categories`)).json();
  const fashion = tree.find(c => c.name === 'Fashion & Clothing');
  assert.deepEqual(fashion.subcategories.map(s => s.name), ["Men's Wear", "Women's Wear", "Kids' Wear", 'Footwear', 'Bags & Accessories', 'Leather', 'Other']);

  const footwear = await (await fetch(`${base}/api/products?category=${encodeURIComponent('Fashion & Clothing')}&sub=Footwear`)).json();
  assert.deepEqual(footwear.map(p => p.name), ['Running shoes']);

  const H = { 'X-Admin-Key': 'k' };
  const p = { name: 'Silk saree', category: 'Fashion & Clothing', offers: [offer('Myntra', 1200)] };
  assert.equal((await post(`${base}/api/admin/products`, p, H)).status, 400);
  assert.equal((await post(`${base}/api/admin/products`, { ...p, subCategory: 'Gadgets' }, H)).status, 400);
  const ok = await post(`${base}/api/admin/products`, { ...p, subCategory: "Women's Wear" }, H);
  assert.equal(ok.status, 201);
  assert.equal((await ok.json()).sub_category, "Women's Wear");
  assert.equal((await post(`${base}/api/admin/products`, { ...p, category: 'Home & Kitchen', subCategory: "Women's Wear" }, H)).status, 400);
}, { adminKey: 'k' }));

test('categories can be edited while the app runs, only with the admin key', () => withServer(async base => {
  const H = { 'X-Admin-Key': 'secret-key' };
  assert.equal((await post(`${base}/api/categories`, { name: 'Jewellery' })).status, 401);
  assert.equal((await post(`${base}/api/categories`, { name: 'Jewellery' }, { 'X-Admin-Key': 'nope' })).status, 401);

  let tree = await (await post(`${base}/api/categories`, { name: 'Musical Instruments' }, H)).json();
  const jewel = tree.find(c => c.name === 'Musical Instruments');
  assert.ok(jewel);
  assert.equal((await post(`${base}/api/categories`, { name: 'musical instruments' }, H)).status, 409);
  tree = await (await post(`${base}/api/categories`, { name: 'Watches', parentId: jewel.id }, H)).json();
  const watches = tree.find(c => c.id === jewel.id).subcategories[0];
  assert.equal(watches.name, 'Watches');
  assert.equal((await post(`${base}/api/categories`, { name: 'Smart Watches', parentId: watches.id }, H)).status, 200);  // a type under a sub-category

  // New sub-categories sort before "Other", and can be used straight away.
  const fashion = tree.find(c => c.name === 'Fashion & Clothing');
  tree = await (await post(`${base}/api/categories`, { name: 'Ethnic Wear', parentId: fashion.id }, H)).json();
  const subs = tree.find(c => c.id === fashion.id).subcategories.map(s => s.name);
  assert.equal(subs.at(-1), 'Other');
  assert.equal(subs.at(-2), 'Ethnic Wear');
  const made = await post(`${base}/api/admin/products`, { name: 'Lehenga', category: 'Fashion & Clothing', subCategory: 'Ethnic Wear', offers: [offer('Myntra', 2500)] }, H);
  assert.equal(made.status, 201);

  // Move up
  const ethnic = tree.find(c => c.id === fashion.id).subcategories.find(s => s.name === 'Ethnic Wear');
  tree = await (await send('PATCH', `${base}/api/categories/${ethnic.id}`, { move: 'up' }, H)).json();
  assert.equal(tree.find(c => c.id === fashion.id).subcategories.at(-3).name, 'Ethnic Wear');

  // Rename carries over to products and listings
  const womens = tree.find(c => c.id === fashion.id).subcategories.find(s => s.name === "Women's Wear");
  await send('PATCH', `${base}/api/categories/${womens.id}`, { name: 'Womenswear' }, H);
  const ws = await (await fetch(`${base}/api/products?category=${encodeURIComponent('Fashion & Clothing')}&sub=Womenswear`)).json();
  assert.ok(ws.length >= 1);
  tree = await (await send('PATCH', `${base}/api/categories/${fashion.id}`, { name: 'Fashion' }, H)).json();
  const renamed = await (await fetch(`${base}/api/products?category=Fashion`)).json();
  assert.equal(renamed.length, 3);

  // Delete is refused while in use, allowed when empty
  assert.equal((await send('DELETE', `${base}/api/categories/${ethnic.id}`, null, H)).status, 409);
  assert.equal((await send('DELETE', `${base}/api/categories/${watches.id}`, null, H)).status, 200);
  tree = await (await send('DELETE', `${base}/api/categories/${jewel.id}`, null, H)).json();
  assert.ok(!tree.some(c => c.name === 'Musical Instruments'));
}, { adminKey: 'secret-key' }));

test('category editing is off when no admin key is set', () => withServer(async base => {
  assert.equal((await post(`${base}/api/categories`, { name: 'Toys' }, { 'X-Admin-Key': '' })).status, 403);
}));

test('older databases get sub-category columns and "Fashion" becomes "Fashion & Clothing"', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cz-'));
  const file = path.join(dir, 'old.db');
  const { DatabaseSync } = require('node:sqlite');
  const old = new DatabaseSync(file);
  old.exec(`CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL, spec TEXT NOT NULL DEFAULT '');
    CREATE TABLE listings (id INTEGER PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL, condition TEXT NOT NULL, price INTEGER NOT NULL, city TEXT NOT NULL, seller_name TEXT NOT NULL, phone TEXT, description TEXT, photo TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
    INSERT INTO products (name, category) VALUES ('Kurta', 'Fashion');`);
  old.close();
  const db = openDb(file);
  seed(db);
  assert.equal(db.prepare('SELECT category FROM products').get().category, 'Fashion & Clothing');
  assert.ok(db.prepare('PRAGMA table_info(listings)').all().some(c => c.name === 'sub_category'));
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Buy links go to the store: feed URL first, else the store search', () => {
  const { buyUrl } = require('../server/stores');
  assert.equal(buyUrl({ store: 'Amazon.in', url: 'https://www.amazon.in/dp/X1' }, 'Earbuds'), 'https://www.amazon.in/dp/X1');
  assert.equal(buyUrl({ store: 'Flipkart' }, 'Smart Band'), 'https://www.flipkart.com/search?q=Smart%20Band');
  assert.equal(buyUrl({ store: 'Myntra' }, "Men's Running Shoes"), 'https://www.myntra.com/men-s-running-shoes');
  assert.equal(buyUrl({ store: 'Unknown shop' }, 'x'), null);
  assert.equal(buyUrl({ store: 'Meesho', url: 'javascript:alert(1)' }, 'Kurta'), 'https://www.meesho.com/search?q=Kurta');
});

test('GiaZoNest categories, sub-categories and types are imported once, and deletions stick', () => {
  const { categoryTree, deleteCategory, seedCategories } = require('../server/categories');
  const db = openDb(':memory:');
  seed(db, { purchaseDays: 7 });
  const tree = categoryTree(db);
  // 6 Comparezo starters + 21 GiaZoNest categories, sharing "Fashion & Clothing"; 5 starters then merge into GiaZoNest ones; plus Finance.
  assert.equal(tree.length, 22);
  const school = tree.find(c => c.name === 'School & Education');
  const music = school.subcategories.find(s => s.name === 'Music');
  assert.ok(music.types.some(t => t.name === 'Sitar'));
  assert.equal(school.subcategories.at(-1).name, 'Other');
  assert.equal(tree.reduce((n, c) => n + c.subcategories.reduce((m, s) => m + s.types.length, 0), 0), 117);
  assert.equal(tree.find(c => c.name === 'Fashion & Clothing').subcategories.length, 7);

  deleteCategory(db, tree.find(c => c.name === 'Doctors').id);
  assert.equal(seedCategories(db), false);
  assert.ok(!categoryTree(db).some(c => c.name === 'Doctors'));
});

test('a database seeded before category sets existed gets only the new set', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO categories (name, parent_id, position) VALUES ('Fashion & Clothing', NULL, 0)").run();
  require('../server/categories').seedCategories(db);
  const names = require('../server/categories').categoryTree(db).map(c => c.name);
  assert.ok(names.includes('Real Estate'));
  assert.ok(!names.includes('Electronics'));
});

test('three levels: products pick a type when the sub-category has types, and admins can edit types', () => withServer(async base => {
  const H = { 'X-Admin-Key': 'k' };
  const tree = await (await fetch(`${base}/api/categories`)).json();
  const school = tree.find(c => c.name === 'School & Education');
  const music = school.subcategories.find(s => s.name === 'Music');
  const l = { name: 'Sitar', category: 'School & Education', subCategory: 'Music', offers: [offer('Amazon.in', 8000)] };
  const add = body => post(`${base}/api/admin/products`, body, H);
  assert.equal((await add(l)).status, 400);
  assert.equal((await add({ ...l, type: 'Banjo' })).status, 400);
  const made = await add({ ...l, type: 'Sitar' });
  assert.equal(made.status, 201);
  assert.equal((await made.json()).type, 'Sitar');
  // A sub-category without types takes no type.
  assert.equal((await add({ ...l, subCategory: 'Other', type: 'Sitar' })).status, 400);

  let t = await (await post(`${base}/api/categories`, { name: 'Santoor', parentId: music.id }, H)).json();
  const santoor = t.find(c => c.id === school.id).subcategories.find(s => s.id === music.id).types.find(x => x.name === 'Santoor');
  assert.ok(santoor);
  assert.equal((await post(`${base}/api/categories`, { name: 'Too deep', parentId: santoor.id }, H)).status, 400);

  const sitar = music.types.find(x => x.name === 'Sitar');
  await send('PATCH', `${base}/api/categories/${sitar.id}`, { name: 'Sitar (Classical)' }, H);
  const mine = await (await fetch(`${base}/api/admin/products`, { headers: H })).json();
  assert.equal(mine.find(x => x.name === 'Sitar').type, 'Sitar (Classical)');
  assert.equal((await send('DELETE', `${base}/api/categories/${music.id}`, null, H)).status, 409);
  assert.equal((await send('DELETE', `${base}/api/categories/${santoor.id}`, null, H)).status, 200);
}, { adminKey: 'k' }));

test('affiliate.js loads Cuelinks only when CUELINKS_PAGE_SCRIPT is on and a numeric CUELINKS_CID is set', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cz-'));
  const run = async (cid, cuelinksPageScript = true) => {
    const server = createApp(openDb(':memory:'), { uploadsDir: path.join(dir, 'u'), cuelinksCid: cid, cuelinksPageScript }).listen(0);
    try { return await (await fetch(`http://127.0.0.1:${server.address().port}/affiliate.js`)).text(); } finally { server.close(); }
  };
  try {
    assert.match(await run('123456'), /var cId = '123456'[\s\S]*cdn0\.cuelinks\.com\/js\/cuelinksv2\.js/);
    assert.doesNotMatch(await run(''), /cuelinks/);
    // Off by default: links are built on the server, and the script counted our own links as unmonetized.
    assert.doesNotMatch(await run('123456', false), /cuelinks/);
    assert.doesNotMatch(await run("1';alert(1)//"), /alert/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('admin can add, list and delete products; catalog.json loads on start', async () => {
  const { loadCatalog } = require('../server/catalog');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cz-'));
  const db = openDb(':memory:');
  seed(db);
  const server = createApp(db, { uploadsDir: path.join(dir, 'u'), adminKey: 'k' }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const H = { 'X-Admin-Key': 'k' };
  const product = { name: 'Spiral notebook A4', category: 'Stationery & Office', subCategory: 'Stationery', spec: '200 pages',
    offers: [{ store: 'Flipkart', price: 120, mrp: 150, url: 'https://www.flipkart.com/x/p/itm1' }, { store: 'Amazon.in', price: 115, url: 'https://www.amazon.in/dp/B01' }] };
  try {
    assert.equal((await post(`${base}/api/admin/products`, product)).status, 401);
    const bad = await post(`${base}/api/admin/products`, { name: 'x', category: 'Stationery & Office', offers: [{ store: 'Flipkart', price: 0, url: 'http://x' }] }, H);
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).errors.length, 3);   // sub-category, price, link

    const made = await post(`${base}/api/admin/products`, product, H);
    assert.equal(made.status, 201);
    const p = await made.json();
    assert.equal(p.offers.length, 2);
    const found = await (await fetch(`${base}/api/products?q=Spiral`)).json();
    assert.equal(found[0].lowest, 115);
    const detail = await (await fetch(`${base}/api/products/${p.id}`)).json();
    assert.equal(detail.offers.find(o => o.store === 'Flipkart').buyUrl, 'https://www.flipkart.com/x/p/itm1');
    assert.equal((await (await fetch(`${base}/api/admin/products`, { headers: H })).json()).length, 1);

    await post(`${base}/api/purchases`, { offerId: detail.cheapest.id });
    assert.equal((await send('DELETE', `${base}/api/admin/products/${p.id}`, null, H)).status, 200);
    assert.equal((await (await fetch(`${base}/api/products?q=Spiral`)).json()).length, 0);
    // Products from catalog.json can be deleted too.
    const cat = addProduct(db, { ...product, name: 'From catalog' }, 'catalog');
    assert.equal((await send('DELETE', `${base}/api/admin/products/${cat.id}`, null, H)).status, 200);
    assert.equal((await send('DELETE', `${base}/api/admin/products/${cat.id}`, null, H)).status, 404);
    assert.equal((await (await fetch(`${base}/api/products?q=catalog`)).json()).length, 0);

    const file = path.join(dir, 'catalog.json');
    fs.writeFileSync(file, JSON.stringify([product, { name: 'Broken', category: 'Nope', offers: [] }]));
    const first = loadCatalog(db, file);
    assert.equal(first.added, 1);
    assert.equal(first.problems.length, 1);
    assert.equal(loadCatalog(db, file).added, 0);   // not added twice
    fs.writeFileSync(file, '[]');
    assert.equal(loadCatalog(db, file).removed, 1);   // taken out of the file, so taken off the site
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM products WHERE source = 'catalog'").get().c, 0);
  } finally { server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the real catalog.json is valid', () => {
  const { loadCatalog } = require('../server/catalog');
  const db = openDb(':memory:');
  seed(db);
  const r = loadCatalog(db);
  assert.deepEqual(r.problems, []);
});

test('the Firebase-hosted front end can call the API (CORS), other sites cannot', () => withServer(async base => {
  const pre = await fetch(`${base}/api/admin/products`, { method: 'OPTIONS', headers: { Origin: 'https://comparezo.web.app', 'Access-Control-Request-Method': 'DELETE', 'Access-Control-Request-Headers': 'x-admin-key' } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), 'https://comparezo.web.app');
  assert.match(pre.headers.get('access-control-allow-headers'), /X-Admin-Key/);
  const other = await fetch(`${base}/api/categories`, { headers: { Origin: 'https://evil.example' } });
  assert.equal(other.headers.get('access-control-allow-origin'), null);
  // Buy clicks arrive as text/plain JSON.
  const [p] = await (await fetch(`${base}/api/products?q=earbuds`)).json();
  const d = await (await fetch(`${base}/api/products/${p.id}`)).json();
  const r = await fetch(`${base}/api/purchases`, { method: 'POST', headers: { 'Content-Type': 'text/plain', Origin: 'https://comparezo.web.app' }, body: JSON.stringify({ offerId: d.cheapest.id }) });
  assert.equal(r.status, 201);
  assert.equal(r.headers.get('access-control-allow-origin'), 'https://comparezo.web.app');
}));

const { createDeals } = require('../server/deals');
test('Cuelinks deals: sent with the token, mapped, expired ones dropped, cached, and hidden without a key', async () => {
  const calls = [];
  const fakeFetch = async (url, opts) => {
    calls.push({ url, auth: opts.headers.Authorization });
    if (url.endsWith('/ping')) return { ok: true, status: 200, json: async () => ({ publisher: { id: 1 } }) };
    if (/[?&]page=2\b/.test(url)) return { ok: true, status: 200, json: async () => ({ offers: [
      { id: 11, title: 'Page two deal', url: 'https://www.ajio.com/sale' },
      { id: 7, title: 'Flat 20% off shoes', url: 'https://www.myntra.com/x' },   // repeated, ignored
    ] }) };
    if (/[?&]page=[3-9]/.test(url)) return { ok: true, status: 200, json: async () => ({ offers: [] }) };
    return { ok: true, status: 200, json: async () => ({ offers: [
      { id: 7, title: 'Flat 20% off shoes', coupon_code: 'RUN20', campaign: { name: 'Myntra' }, affiliate_url: 'https://linksredirect.com/?cid=1&source=api&url=https%3A%2F%2Fwww.myntra.com%2Fshoes%3Fx%3D1%26y%3D2', end_date: '2099-01-01' },
      { id: 8, title: 'Old sale', url: 'https://linksredirect.com/?a=2', end_date: '2001-01-01' },
      { id: 9, title: 'No link' },
      { id: 10, title: 'Raw link', url: 'https://linksredirect.com/?cid=1&source=api&url=https://www.airindia.com/?ai_pc=W&utm_medium=affiliate' },
    ] }) };
  };
  const deals = createDeals({ apiKey: 'secret', fetch: fakeFetch });
  const r = await deals.list();
  assert.equal(calls[0].auth, 'Token secret');
  assert.match(calls[0].url, /^https:\/\/developers\.cuelinks\.com\/pub_api\/v3\/offers/);
  assert.deepEqual(r.deals.map(d => [d.title, d.store, d.code, d.url]), [['Flat 20% off shoes', 'Myntra', 'RUN20', 'https://www.myntra.com/shoes?x=1&y=2'], ['Raw link', '', null, 'https://www.airindia.com/?ai_pc=W&utm_medium=affiliate'], ['Page two deal', '', null, 'https://www.ajio.com/sale']]);
  assert.equal(calls.length, 3);   // pages 1 and 2 had deals, page 3 was empty
  await deals.list();
  assert.equal(calls.length, 3);   // cached
  assert.deepEqual(await createDeals({ apiKey: '' }).list(), { connected: false, deals: [] });

  await withServer(async base => {
    const pub = await (await fetch(`${base}/api/deals`)).json();
    assert.equal(pub.deals.length, 3);
    assert.ok(!JSON.stringify(pub).includes('secret'));
    assert.equal((await fetch(`${base}/api/admin/deals/check`)).status, 401);
    const chk = await (await fetch(`${base}/api/admin/deals/check`, { headers: { 'X-Admin-Key': 'k' } })).json();
    assert.ok(chk.offerFields.includes('coupon_code'));
  }, { adminKey: 'k', deals });

  // With the Cuelinks channel id set, deals go through our server to a linksredirect.com tracking link.
  await withServer(async base => {
    const pub = await (await fetch(`${base}/api/deals`)).json();
    const d = pub.deals.find(x => x.title === 'Flat 20% off shoes');
    assert.match(d.url, /^\/api\/go\/cuelinks\//);
    const r = await fetch(base + d.url, { redirect: 'manual' });
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('location'), 'https://linksredirect.com/?cid=335585&source=linkkit&url=' + encodeURIComponent('https://www.myntra.com/shoes?x=1&y=2') + '&subid=deals-cuelinks-7');
    assert.equal((await fetch(`${base}/api/go/cuelinks/nope`, { redirect: 'manual' })).status, 404);
    // A Buy button for a store EarnKaro can't convert also gets the Cuelinks link.
    const buy = await fetch(`${base}/api/go/1`, { redirect: 'manual' });
    assert.equal(buy.status, 302);
    assert.match(buy.headers.get('location'), /^https:\/\/linksredirect\.com\/\?cid=335585&source=linkkit&url=https%3A%2F%2F/);
  }, { deals, cuelinksCid: '335585' });
});

const { createEarnKaro } = require('../server/earnkaro');
test('EarnKaro: Buy goes through /api/go and redirects to the commission link, falling back to the store link', async () => {
  const sent = [];
  const fakeFetch = async (url, opts) => {
    sent.push({ url, auth: opts.headers.Authorization, body: JSON.parse(opts.body) });
    const deal = JSON.parse(opts.body).deal;
    if (deal.includes('meesho')) return { ok: false, status: 400, json: async () => ({ success: 0, message: 'Store not supported' }) };
    return { ok: true, status: 200, json: async () => ({ success: 1, data: 'Deal: https:\\/\\/ekaro.in\\/enkr2026abc' }) };
  };
  const earnkaro = createEarnKaro({ apiKey: 'ek-secret', fetch: fakeFetch });
  await withServer(async base => {
    const found = await (await fetch(`${base}/api/products?q=earbuds`)).json();
    const detail = await (await fetch(`${base}/api/products/${found[0].id}`)).json();
    const amazon = detail.offers.find(o => o.store === 'Amazon.in');
    const meesho = detail.offers.find(o => o.store === 'Meesho');
    assert.equal(amazon.buyUrl, `/api/go/${amazon.id}`);
    assert.ok(!JSON.stringify(detail).includes('ek-secret'));

    const r = await fetch(`${base}/api/go/${amazon.id}`, { redirect: 'manual' });
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('location'), 'https://ekaro.in/enkr2026abc');
    assert.equal(sent[0].auth, 'Bearer ek-secret');
    assert.equal(sent[0].body.convert_option, 'convert_only');
    assert.match(sent[0].body.deal, /^https:\/\/www\.amazonin\.com\//);
    await fetch(`${base}/api/go/${amazon.id}`, { redirect: 'manual' });
    assert.equal(sent.length, 1);   // remembered, not converted again

    const m = await fetch(`${base}/api/go/${meesho.id}`, { redirect: 'manual' });
    assert.match(m.headers.get('location'), /meesho/);   // not supported: plain store link
    assert.equal((await fetch(`${base}/api/go/999999`, { redirect: 'manual' })).status, 404);
  }, { earnkaro });

  // Without a key, Buy links stay the plain store links.
  await withServer(async base => {
    const found = await (await fetch(`${base}/api/products?q=earbuds`)).json();
    const detail = await (await fetch(`${base}/api/products/${found[0].id}`)).json();
    assert.ok(detail.offers.every(o => o.buyUrl.startsWith('https://')));
  });
});

test('owner can add and delete deals by hand; they show first, hide when expired, and go through EarnKaro', async () => {
  const fakeFetch = async () => ({ ok: true, status: 200, json: async () => ({ data: 'https://ekaro.in/deal123' }) });
  const earnkaro = createEarnKaro({ apiKey: 'ek', fetch: fakeFetch });
  await withServer(async base => {
    const h = { 'Content-Type': 'application/json', 'X-Admin-Key': 'k' };
    const post = body => fetch(`${base}/api/admin/my-deals`, { method: 'POST', headers: h, body: JSON.stringify(body) });
    assert.equal((await fetch(`${base}/api/admin/my-deals`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
    const bad = await post({ title: '', url: 'http://x' });
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).errors.length, 3);   // title, link and category
    const added = await (await post({ title: '40% off shoes', store: 'Myntra', code: 'RUN40', url: 'https://www.myntra.com/shoes', endsAt: '2999-01-01', category: 'fashion & clothing', subCategory: 'footwear' })).json();
    await post({ title: 'Old deal', url: 'https://www.ajio.com/sale', endsAt: '2000-01-01', category: 'Whole store' });

    const pub = await (await fetch(`${base}/api/deals`)).json();
    assert.equal(pub.connected, true);
    assert.deepEqual(pub.deals.map(d => [d.title, d.store, d.code, d.url, d.category, d.subCategory]), [['40% off shoes', 'Myntra', 'RUN40', `/api/go/deal/${added.id}`, 'Fashion & Clothing', 'Footwear']]);
    const r = await fetch(`${base}${pub.deals[0].url}`, { redirect: 'manual' });
    assert.equal(r.headers.get('location'), 'https://ekaro.in/deal123');

    assert.equal((await (await fetch(`${base}/api/admin/my-deals`, { headers: h })).json()).length, 2);
    assert.equal((await fetch(`${base}/api/admin/my-deals/${added.id}`, { method: 'DELETE', headers: h })).status, 200);
    assert.equal((await (await fetch(`${base}/api/deals`)).json()).deals.length, 0);
    assert.equal((await fetch(`${base}/api/go/deal/${added.id}`, { redirect: 'manual' })).status, 404);
  }, { adminKey: 'k', earnkaro });
});

const { createAdmitad } = require('../server/admitad');
test('Admitad deals: signs in once, reads coupons for the website, maps and caches them', async () => {
  const calls = [];
  const fakeFetch = async (url, opts = {}) => {
    calls.push({ url, auth: opts.headers && opts.headers.Authorization, body: opts.body });
    if (url.endsWith('/token/')) return { ok: true, status: 200, json: async () => ({ access_token: 'tok', expires_in: 604800 }) };
    return { ok: true, status: 200, json: async () => ({ results: [
      { id: 1, name: 'Flat 30% off', status: 'active', promocode: 'MYN30', goto_link: 'http://ad.admitad.com/goto/abc/', image: '//cdn.admitad.com/x.png', campaign: { name: 'Myntra' }, date_end: '2999-01-01T23:59:59', description: '<p>On fashion</p>' },
      { id: 2, name: 'No code sale', status: 'active', promocode: 'NOT REQUIRED', goto_link: 'https://ad.admitad.com/goto/def/', campaign: { name: 'Ajio' }, date_end: null },
      { id: 3, name: 'Old', status: 'active', goto_link: 'https://ad.admitad.com/goto/old/', date_end: '2000-01-01T00:00:00' },
    ], _meta: { count: 3, limit: 500, offset: 0 } }) };
  };
  const admitad = createAdmitad({ clientId: 'id', clientSecret: 'sec', websiteId: '42', fetch: fakeFetch });
  const r = await admitad.list();
  assert.deepEqual(r.deals.map(d => [d.title, d.store, d.code, d.url, d.image, d.description]), [
    ['Flat 30% off', 'Myntra', 'MYN30', 'https://ad.admitad.com/goto/abc/', 'https://cdn.admitad.com/x.png', 'On fashion'],
    ['No code sale', 'Ajio', null, 'https://ad.admitad.com/goto/def/', null, ''],
  ]);
  assert.equal(calls[0].auth, 'Basic ' + Buffer.from('id:sec').toString('base64'));
  assert.match(calls[0].body, /scope=coupons_for_website/);
  assert.equal(calls[1].auth, 'Bearer tok');
  assert.match(calls[1].url, /\/coupons\/website\/42\/\?limit=500&offset=0$/);
  await admitad.list();
  assert.equal(calls.length, 2);   // cached
  assert.deepEqual(await createAdmitad().list(), { connected: false, deals: [] });

  await withServer(async base => {
    const pub = await (await fetch(`${base}/api/deals`)).json();
    assert.equal(pub.connected, true);
    assert.deepEqual(pub.deals.map(d => d.id), ['admitad-1', 'admitad-2']);
    assert.ok(!JSON.stringify(pub).includes('sec'));
    assert.equal((await fetch(`${base}/api/admin/admitad/check`)).status, 401);
  }, { adminKey: 'k', admitad });
});

const { createAffAlliances, parseLinks } = require('../server/affalliances');
test('Aff Alliances: tracking links from AFFALLIANCES_LINKS are used on Buy after EarnKaro, matched by store domain', async () => {
  assert.deepEqual(parseLinks('bad; www.Amazonin.com=https://t.example/c?o=1&url={url}\nfoo=http://insecure').map(e => e.domain), ['amazonin.com']);
  const aa = createAffAlliances({ links: 'amazonin.com=https://t.example/c?o=1&url={url};meesho.com=https://t.example/c?o=2' });
  assert.equal(aa.convert('https://shop.lenovo.com/x'), null);
  assert.equal(aa.convert('https://www.meesho.com/p/1'), 'https://t.example/c?o=2');
  assert.equal(aa.convert('https://www.amazonin.com/dp/1?a=b'), 'https://t.example/c?o=1&url=' + encodeURIComponent('https://www.amazonin.com/dp/1?a=b'));

  await withServer(async base => {
    const found = await (await fetch(`${base}/api/products?q=earbuds`)).json();
    const detail = await (await fetch(`${base}/api/products/${found[0].id}`)).json();
    const amazon = detail.offers.find(o => o.store === 'Amazon.in');
    assert.equal(amazon.buyUrl, `/api/go/${amazon.id}`);
    const r = await fetch(`${base}/api/go/${amazon.id}`, { redirect: 'manual' });
    assert.match(r.headers.get('location'), /^https:\/\/t\.example\/c\?o=1&url=https%3A%2F%2Fwww\.amazonin\.com/);
    const other = detail.offers.find(o => !/amazonin|meesho/.test(o.buyUrl === `/api/go/${o.id}` ? '' : o.buyUrl) && o.store !== 'Amazon.in' && o.store !== 'Meesho');
    if (other) assert.doesNotMatch((await fetch(`${base}/api/go/${other.id}`, { redirect: 'manual' })).headers.get('location'), /t\.example/);
    const e = await (await fetch(`${base}/api/admin/earnings`, { headers: { 'X-Admin-Key': 'k' } })).json();
    const row = e.networks.find(n => n.id === 'affalliances');
    assert.equal(row.connected, true);
    assert.equal(row.auto, false);
  }, { adminKey: 'k', affalliances: aa });
});

const inr = require('../server/inrdeals');
test('INRDeals: an example linkinr.com link per store is reused for any page on that store', async () => {
  const sample = 'https://linkinr.com/?campaign_id=u0wYtw&inventory_id=mZnr6J&url=https%3A%2F%2Fwww.biba.in%2F';
  assert.deepEqual(inr.parseLinks(`${sample}\nbad; https://evil.example/?campaign_id=a1&inventory_id=b2&url=https%3A%2F%2Fx.com;amazonin.com=https://linkinr.com/?campaign_id=Ab12&inventory_id=mZnr6J&url=https%3A%2F%2Fwww.amazon.in%2F`).map(e => e.domain).sort(), ['amazonin.com', 'biba.in']);
  const d = inr.createInrDeals({ links: `${sample};amazonin.com=https://linkinr.com/?campaign_id=Ab12&inventory_id=mZnr6J&url=https%3A%2F%2Fwww.amazon.in%2F` });
  assert.equal(d.convert('https://shop.lenovo.com/x'), null);
  assert.equal(d.convert('https://www.biba.in/kurta?a=1&b=2'), 'https://linkinr.com/?campaign_id=u0wYtw&inventory_id=mZnr6J&url=' + encodeURIComponent('https://www.biba.in/kurta?a=1&b=2'));

  await withServer(async base => {
    const found = await (await fetch(`${base}/api/products?q=earbuds`)).json();
    const detail = await (await fetch(`${base}/api/products/${found[0].id}`)).json();
    const amazon = detail.offers.find(o => o.store === 'Amazon.in');
    assert.equal(amazon.buyUrl, `/api/go/${amazon.id}`);
    const r = await fetch(`${base}/api/go/${amazon.id}`, { redirect: 'manual' });
    assert.match(r.headers.get('location'), /^https:\/\/linkinr\.com\/\?campaign_id=Ab12&inventory_id=mZnr6J&url=https%3A%2F%2Fwww\.amazonin\.com/);
    const e = await (await fetch(`${base}/api/admin/earnings`, { headers: { 'X-Admin-Key': 'k' } })).json();
    const row = e.networks.find(n => n.id === 'inrdeals');
    assert.equal(row.connected, true);
    assert.equal(row.auto, false);
  }, { adminKey: 'k', inrdeals: d });
});

test('admin can edit one field or the whole product, keeping store ids for Buy links', () => withServer(async base => {
  const H = { 'X-Admin-Key': 'k', 'Content-Type': 'application/json' };
  const list = await (await fetch(`${base}/api/admin/products`, { headers: H })).json();
  const p = list.find(x => x.name === 'Wireless earbuds');
  const patch = body => fetch(`${base}/api/admin/products/${p.id}`, { method: 'PATCH', headers: H, body: JSON.stringify(body) });

  // One field: everything else stays as saved.
  let r = await patch({ name: 'boAt earbuds' });
  assert.equal(r.status, 200);
  let saved = await r.json();
  assert.equal(saved.name, 'boAt earbuds');
  assert.equal(saved.category, 'Electrical & Electronics');
  assert.equal(saved.offers.length, 3);

  // Whole store list: change one price, drop one store, add a new one.
  const [a, b] = saved.offers.sort((x, y) => x.id - y.id);
  r = await patch({ offers: [{ ...a, deliveryFee: a.delivery_fee, price: 1299 }, { id: b.id, store: b.store, price: b.price, url: b.url }, offer('Croma', 1350)] });
  saved = await r.json();
  assert.equal(saved.offers.length, 3);
  assert.equal(saved.offers.find(o => o.id === a.id).price, 1299);
  assert.ok(saved.offers.find(o => o.id === b.id));
  assert.ok(saved.offers.find(o => o.store === 'Croma'));
  assert.ok(!saved.offers.find(o => o.store === 'Meesho'));
  // The edited store's Buy link still works.
  assert.equal((await fetch(`${base}/api/go/${a.id}`, { redirect: 'manual' })).status, 302);

  // Bad edits are refused and change nothing.
  r = await patch({ name: '', image: 'http://x' });
  assert.equal(r.status, 400);
  assert.deepEqual((await r.json()).errors, ['Add a product name.', 'The photo link must start with https://']);
  assert.equal((await fetch(`${base}/api/admin/products/99999`, { method: 'PATCH', headers: H, body: '{}' })).status, 404);
  assert.equal((await fetch(`${base}/api/admin/products/${p.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{"name":"x"}' })).status, 401);
}, { adminKey: 'k' }));

test('admin can edit a hand-added deal', () => withServer(async base => {
  const H = { 'X-Admin-Key': 'k', 'Content-Type': 'application/json' };
  const d = await (await fetch(`${base}/api/admin/my-deals`, { method: 'POST', headers: H, body: JSON.stringify({ title: '40% off shoes', url: 'https://www.myntra.com/shoes', store: 'Myntra', code: 'RUN40', category: 'Fashion & Clothing' }) })).json();
  let r = await fetch(`${base}/api/admin/my-deals/${d.id}`, { method: 'PATCH', headers: H, body: JSON.stringify({ endsAt: '31/12/2030' }) });
  let saved = await r.json();
  assert.equal(saved.ends_at, '2030-12-31');
  assert.equal(saved.code, 'RUN40');
  assert.equal(saved.title, '40% off shoes');
  r = await fetch(`${base}/api/admin/my-deals/${d.id}`, { method: 'PATCH', headers: H, body: JSON.stringify({ title: '50% off shoes', code: '' }) });
  saved = await r.json();
  assert.equal(saved.title, '50% off shoes');
  assert.equal(saved.code, null);
  r = await fetch(`${base}/api/admin/my-deals/${d.id}`, { method: 'PATCH', headers: H, body: JSON.stringify({ url: 'ftp://x' }) });
  assert.equal(r.status, 400);
}, { adminKey: 'k' }));

test('Stores Cuelinks does not pay for skip Cuelinks; own links and affiliate redirects are left alone', async () => {
  const { createLinkRouting } = require('../server/link-routing');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cz-'));
  const db = openDb(':memory:');
  seed(db);
  const urls = {
    amazon: 'https://www.amazon.in/dp/B0TEST',
    cashify: 'https://www.cashify.in/sell-phone',
    alonge: 'https://alonge.in/products/x',
    ajio: 'https://www.ajio.com/p/123',
    bitly: 'https://bit.ly/3abcde',
    own: 'https://comparezo.onrender.com/products.html',
    extra: 'https://www.example-shop.in/p/1',
  };
  const id = addProduct(db, { name: 'Test item', category: 'Electrical & Electronics', subCategory: 'Electronics', offers: Object.entries(urls).map(([k, url], i) => ({ store: `Store ${k}`, price: 100 + i, url })) }, 'manual').id;
  assert.ok(id);
  const offerOf = url => db.prepare('SELECT id FROM offers WHERE url = ?').get(url).id;
  const sent = [];
  // EarnKaro converts only Amazon here; Admitad has joined Alonge only.
  const earnkaro = { connected: true, convert: async u => { sent.push(u); return u === urls.amazon ? 'https://ekaro.in/enkr2026/amz' : u; } };
  const admitad = { connected: true, list: async () => ({ connected: true, deals: [] }), deeplink: async u => (u === urls.alonge ? { link: 'https://ad.admitad.com/g/abc/?ulp=x' } : { error: 'not joined' }) };
  const linkRouting = createLinkRouting({ cuelinksSkip: 'example-shop.in' });
  const server = createApp(db, { uploadsDir: path.join(dir, 'u'), cuelinksCid: '335585', earnkaro, admitad, linkRouting }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const go = async url => (await fetch(`${base}/api/go/${offerOf(url)}`, { redirect: 'manual' })).headers.get('location');
  try {
    assert.equal(await go(urls.amazon), 'https://ekaro.in/enkr2026/amz');                 // EarnKaro
    assert.equal(await go(urls.cashify), urls.cashify);                                    // nobody pays: plain link, not Cuelinks
    assert.match(await go(urls.alonge), /^https:\/\/ad\.admitad\.com\/g\/abc\//);         // Admitad deeplink
    assert.equal(await go(urls.extra), urls.extra);                                        // CUELINKS_SKIP adds stores
    assert.match(await go(urls.ajio), /^https:\/\/linksredirect\.com\/\?cid=335585&/);   // Cuelinks still used where it pays
    assert.equal(await go(urls.bitly), urls.bitly);                                        // already an affiliate redirect
    assert.equal(await go(urls.own), urls.own);                                            // our own site
    assert.ok(!sent.includes(urls.bitly) && !sent.includes(urls.own), 'redirects and own links are not sent to EarnKaro');
  } finally { server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('pages served by this server (comparezo.onrender.com) say noindex, so they do not compete with the real site', () => withServer(async base => {
  for (const p of ['/', '/index.html', '/products.html']) {
    const r = await fetch(base + p);
    assert.strictEqual(r.status, 200, p);
    assert.strictEqual(r.headers.get('x-robots-tag'), 'noindex, follow', p);
  }
  const robots = await fetch(base + '/robots.txt');
  assert.strictEqual(robots.headers.get('x-robots-tag'), null, 'robots.txt stays readable');
  const api = await fetch(base + '/api/categories');
  assert.strictEqual(api.headers.get('x-robots-tag'), null, 'API calls Google loads to render pages are untouched');
}));
