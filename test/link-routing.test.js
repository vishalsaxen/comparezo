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

test('amazon.in links that already carry an Associates tag are kept; untagged ones are not', () => {
  const { createLinkRouting } = require('../server/link-routing');
  const r = createLinkRouting();
  assert.equal(r.isRedirect('https://www.amazon.in/?linkCode=sl2&tag=comparezodeal-21&linkId=f50199e0'), true);
  assert.equal(r.isRedirect('https://www.amazon.in/dp/B0ABC12345?tag=comparezodeal-21'), true);
  assert.equal(r.isRedirect('https://www.amazon.in/dp/B0ABC12345'), false);
  assert.equal(r.isRedirect('https://www.amazon.in/s?k=tag'), false);
});

test('Meesho Affiliate portal links are kept as they are; plain Meesho links are not', () => {
  const { createLinkRouting } = require('../server/link-routing');
  const r = createLinkRouting();
  assert.equal(r.isRedirect('https://www.meesho.com/s/p/a3czuc?cid=myc1lh8x46b65996816b&is_retargeting=true&pid=meesho_affiliate_portal&af_deeplink=true&utm_source=website'), true);
  assert.equal(r.isRedirect('https://www.meesho.com/mcc_invite/626643749:facebook:19916340?p_id=1154906420&ext_id=j3lnhw&utm_source=facebook'), true);
  assert.equal(r.isRedirect('https://www.meesho.com/s/p/a3czuc'), false);
  assert.equal(r.isRedirect('https://www.meesho.com/mcc_invite/'), false);
});
