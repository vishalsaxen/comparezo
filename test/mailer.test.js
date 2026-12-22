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
