// Sends email through Brevo (brevo.com, free up to 300 emails a day) with its HTTP API: no extra package.
// Set BREVO_API_KEY and ALERT_FROM_EMAIL (a sender address verified in Brevo, e.g. alerts@giazonest.com).
// Without them `configured` is false and nothing is sent; price alerts are still saved.
function createMailer({ apiKey = '', from = '', fromName = 'Comparezo', fetch: fetchFn = globalThis.fetch } = {}) {
  const configured = !!(apiKey && from);
  async function send({ to, subject, html, text, headers = {}, replyTo = null }) {
    if (!configured) return { ok: false, error: 'Email is not set up (BREVO_API_KEY and ALERT_FROM_EMAIL).' };
    const r = await fetchFn('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
      // Brevo rejects an empty headers object ("headers is blank"), so it is only sent when there are some.
      body: JSON.stringify({ sender: { email: from, name: fromName }, to: [{ email: to }], subject, htmlContent: html, textContent: text,
        ...(replyTo && replyTo.email ? { replyTo } : {}),
        ...(headers && Object.keys(headers).length ? { headers } : {}) }),
      signal: AbortSignal.timeout(15000),
    });
    if (r.ok) return { ok: true };
    const body = await r.text().catch(() => '');
    return { ok: false, error: `Brevo ${r.status}: ${body.slice(0, 200)}` };
  }
  // Asks Brevo whether the API key works, without sending anything (GET /v3/account).
  async function check() {
    if (!configured) return { ok: false, error: 'Email is not set up (BREVO_API_KEY and ALERT_FROM_EMAIL).' };
    try {
      const r = await fetchFn('https://api.brevo.com/v3/account', { headers: { 'api-key': apiKey, accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
      if (r.ok) return { ok: true };
      const body = await r.text().catch(() => '');
      // 403 "not authorized for resource account": the key is real but limited to sending email (a
      // restricted key). That's all Comparezo needs, so it counts as working. 401 means a wrong key.
      if (r.status === 403 && /permission_denied|not authori[sz]ed for resource/i.test(body)) return { ok: true, limited: true };
      return { ok: false, error: `Brevo ${r.status}: ${body.slice(0, 200)}` };
    } catch (e) { return { ok: false, error: `Could not reach Brevo: ${e.message}` }; }
  }
  return { configured, from, send, check };
}

module.exports = { createMailer };
