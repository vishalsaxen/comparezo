const { test } = require('node:test');
const assert = require('node:assert');
const { createMailer } = require('../server/mailer');

test('Brevo only gets a headers field when there are headers', async () => {
  const bodies = [];
  const fetch = async (_url, opts) => { bodies.push(JSON.parse(opts.body)); return { ok: true }; };
  const m = createMailer({ apiKey: 'xkeysib-test', from: 'alerts@example.com', fetch });
  await m.send({ to: 'a@example.com', subject: 'Hi', html: '<p>Hi</p>', text: 'Hi' });
  await m.send({ to: 'a@example.com', subject: 'Hi', html: '<p>Hi</p>', text: 'Hi', headers: { 'List-Unsubscribe': '<https://x/stop>' } });
  assert.equal('headers' in bodies[0], false);
  assert.deepEqual(bodies[1].headers, { 'List-Unsubscribe': '<https://x/stop>' });
});

test('a sending-only Brevo key counts as working; a wrong key does not', async () => {
  const reply = (status, body) => async () => ({ ok: status < 300, status, text: async () => body });
  const limited = createMailer({ apiKey: 'xkeysib-x', from: 'a@b.co', fetch: reply(403, '{"message":"api key is not authorized for resource \\"account\\"","code":"permission_denied"}') });
  assert.deepEqual(await limited.check(), { ok: true, limited: true });
  const wrong = createMailer({ apiKey: 'xkeysib-x', from: 'a@b.co', fetch: reply(401, '{"message":"Key not found","code":"unauthorized"}') });
  assert.equal((await wrong.check()).ok, false);
});
