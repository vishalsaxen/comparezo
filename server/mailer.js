// Sends email through Brevo (brevo.com, free up to 300 emails a day) with its HTTP API: no extra package.
// Set BREVO_API_KEY and ALERT_FROM_EMAIL (a sender address verified in Brevo, e.g. alerts@giazonest.com).
// Without them `configured` is false and nothing is sent; price alerts are still saved.
function createMailer({ apiKey = '', from = '', fromName = 'Comparezo', fetch: fetchFn = globalThis.fetch } = {}) {
  const configured = !!(apiKey && from);
  async function send({ to, subject, html, text, headers = {} }) {
    if (!configured) return { ok: false, error: 'Email is not set up (BREVO_API_KEY and ALERT_FROM_EMAIL).' };
    const r = await fetchFn('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { email: from, name: fromName }, to: [{ email: to }], subject, htmlContent: html, textContent: text, headers }),
      signal: AbortSignal.timeout(15000),
    });
    if (r.ok) return { ok: true };
    const body = await r.text().catch(() => '');
    return { ok: false, error: `Brevo ${r.status}: ${body.slice(0, 200)}` };
  }
  return { configured, from, send };
}

module.exports = { createMailer };
