const { test } = require('node:test');
const assert = require('node:assert');

test('Amazon Associates short links (link.amazon, amzn.to) are kept exactly as they are', () => {
  const { createLinkRouting } = require('../server/link-routing');
  const r = createLinkRouting();
  for (const u of ['https://link.amazon/B087vmpzF', 'https://amzn.to/3abcXYZ']) {
    assert.equal(r.isRedirect(u), true, u);
    assert.equal(r.cuelinksPays(u), false, u);
  }
});
