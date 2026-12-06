// The Spin to win phone box: country picker and international (E.164) numbers.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load() {
  const window = { matchMedia: () => ({ matches: false }) };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/spin.js'), 'utf8'), { window, location: { search: '' } });
  return window.czSpin;
}
const spin = load();
const phone = (iso, typed) => ({ ...spin._phoneNumber(iso, typed) });   // plain object from the vm's realm
const pretty = spin._prettyPhone;

test('India stays the default and keeps its 10-digit check', () => {
  assert.deepStrictEqual(phone('IN', '98765 43210'), { iso: 'IN', e164: '+919876543210', national: '9876543210' });
  assert.strictEqual(phone('IN', '09876543210').e164, '+919876543210');
  assert.match(phone('IN', '12345').error, /10-digit Indian/);
  assert.match(phone('IN', '5876543210').error, /10-digit Indian/);
  assert.strictEqual(phone('XX', '9876543210').e164, '+919876543210');   // unknown code falls back to India
});

test('US, UK and Gulf numbers become E.164', () => {
  assert.strictEqual(phone('US', '(201) 555-0123').e164, '+12015550123');
  assert.strictEqual(phone('GB', '07400 123456').e164, '+447400123456');
  assert.strictEqual(phone('AE', '050 123 4567').e164, '+971501234567');
  assert.match(phone('GB', '0207 123 4567').error, /United Kingdom mobile/);
});

test('a pasted international number picks its country', () => {
  assert.strictEqual(phone('IN', '+44 7400 123456').iso, 'GB');
  assert.strictEqual(phone('IN', '+44 7400 123456').e164, '+447400123456');
  assert.strictEqual(phone('IN', '00971501234567').iso, 'AE');
  assert.strictEqual(phone('CA', '+1 506 234 5678').iso, 'CA');           // +1 keeps the picked US/Canada
  assert.strictEqual(phone('GB', '+91 98765 43210').e164, '+919876543210');
  assert.match(phone('IN', '+86 13812345678').error, /countries in the list/);
});

test('numbers are shown with their country code', () => {
  assert.strictEqual(pretty('+919876543210'), '+91 98765 43210');
  assert.strictEqual(pretty('+447400123456'), '+44 7400123456');
  assert.strictEqual(pretty('+971501234567'), '+971 501234567');
});
