const test = require('node:test');
const assert = require('node:assert');
const { createGiaZoNest } = require('../server/giazonest');

// Firestore REST shapes for a fake GiaZoNest.
const S = v => ({ stringValue: v }), I = v => ({ integerValue: String(v) }), B = v => ({ booleanValue: v });
const page = (price, discount) => ({ mapValue: { fields: { desc: S('Silk saree'), price: I(price), discount: I(discount) } } });
const COVER = 'data:image/jpeg;base64,' + Buffer.from('jpeg-bytes').toString('base64');
const doc = (coll, id, fields) => ({ name: `projects/giazonest/databases/(default)/documents/${coll}/${id}`, fields });

function fakeFetch({ brochuresDenied = false } = {}) {
  return async (url, opts = {}) => {
    const ok = body => ({ ok: true, status: 200, json: async () => body });
    if (url.includes(':runQuery')) {
      const q = JSON.parse(opts.body).structuredQuery.from[0].collectionId;
      if (q === 'products') return ok([{ document: doc('products', 'p1', { name: S('Saree'), price: I(5000), discount: I(500), live: B(true), sellerId: S('u1') }) }]);
      if (q === 'brochures') {
        if (brochuresDenied) return { ok: false, status: 403, json: async () => ({ error: { message: 'Missing or insufficient permissions.' } }) };
        return ok([
          { document: doc('brochures', 'u1', { title: S('Diwali silk collection'), shopName: S('Meera Silk House'), sellerId: S('u1'), live: B(true), pageCount: I(2), cover: S(COVER), pages: { arrayValue: { values: [page(5000, 500), page(3000, 1000)] } } }) },
          { document: doc('brochures', 'u1~s2', { title: S('Not live'), sellerId: S('u1'), live: B(false), pages: { arrayValue: { values: [page(100, 0)] } } }) }
        ]);
      }
    }
    if (url.includes('/sellerListings')) return ok({ documents: [doc('sellerListings', 'u1', { name: S('Meera Silk House'), city: S('Pune'), state: S('Maharashtra') })] });
    return { ok: false, status: 404, json: async () => ({}) };
  };
}

test('Seller Catalog lists live GiaZoNest e-Brochures with a cover and a flip-book link', async () => {
  const g = createGiaZoNest({ fetch: fakeFetch() });
  const v = await g.list();
  assert.strictEqual(v.items.length, 1);
  assert.strictEqual(v.brochures.length, 1);
  const b = v.brochures[0];
  assert.strictEqual(b.title, 'Diwali silk collection');
  assert.strictEqual(b.seller, 'Meera Silk House');
  assert.strictEqual(b.city, 'Pune');
  assert.strictEqual(b.pages, 2);
  assert.strictEqual(b.from, 2000);
  assert.strictEqual(b.url, 'https://vishalsaxen.github.io/giazonest/brochure.html?b=u1');
  assert.strictEqual(b.embed, 'https://vishalsaxen.github.io/giazonest/brochure.html?b=u1&embed=1');
  const c = g.cover('u1');
  assert.strictEqual(c.type, 'image/jpeg');
  assert.strictEqual(c.data.toString(), 'jpeg-bytes');
  assert.strictEqual(g.cover('u1~s2'), null);
});

test('Products still show when GiaZoNest refuses the e-Brochure read', async () => {
  const v = await createGiaZoNest({ fetch: fakeFetch({ brochuresDenied: true }) }).list();
  assert.strictEqual(v.items.length, 1);
  assert.deepStrictEqual(v.brochures, []);
  assert.strictEqual(v.error, null);
});
