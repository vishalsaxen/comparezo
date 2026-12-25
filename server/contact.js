// The Contact us form (landing page and Comparezo). Every message is saved (contact_messages, kept in
// Firestore) and emailed to the owner (CONTACT_EMAIL, default gizee@giazonest.com) with Reply-To set to
// the customer, so pressing Reply in the mailbox answers them directly.
// Spam guards: a hidden "website" field that people never fill in, and a per-address limit in app.js.
const TOPICS = ['General question', 'List my store / products', 'Partnership', 'Report a deal'];
const EMAIL = /^[^\s@<>"]{1,64}@[^\s@<>"]+\.[a-z]{2,}$/i;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);

function createContact(db, { mailer, to = '', clock = () => Date.now(), onChange = null } = {}) {
  const insert = db.prepare('INSERT INTO contact_messages (at, name, email, topic, message, page) VALUES (?, ?, ?, ?, ?, ?)');
  const mark = db.prepare('UPDATE contact_messages SET emailed = ?, email_error = ? WHERE id = ?');

  async function submit(body = {}) {
    if (clean(body.website, 200)) return { ok: true };   // a bot filled the hidden field: pretend it worked
    const name = clean(body.name, 80), email = clean(body.email, 120).toLowerCase(), message = clean(body.message, 3000);
    const topic = TOPICS.includes(body.topic) ? body.topic : TOPICS[0];
    const page = clean(body.page, 200) || null;
    if (!name) return { status: 400, error: 'Please enter your name.' };
    if (!EMAIL.test(email)) return { status: 400, error: 'Please enter a valid email address.' };
    if (message.length < 5) return { status: 400, error: 'Please write a short message.' };
    const at = new Date(clock()).toISOString();
    const id = insert.run(at, name, email, topic, message, page).lastInsertRowid;
    let sent = { ok: false, error: 'No contact email is set.' };
    if (to && mailer) {
      const text = `New message from the Comparezo Contact us form\n\nName: ${name}\nEmail: ${email}\nTopic: ${topic}\n${page ? `Page: ${page}\n` : ''}\n${message}\n\nReply to this email to answer ${name}.`;
      const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111816">
<h2 style="color:#0f5a4f;margin:0 0 12px">New message: ${esc(topic)}</h2>
<p style="margin:0 0 4px"><b>Name:</b> ${esc(name)}</p><p style="margin:0 0 4px"><b>Email:</b> <a href="mailto:${esc(email)}">${esc(email)}</a></p>
${page ? `<p style="margin:0 0 4px"><b>Page:</b> ${esc(page)}</p>` : ''}
<div style="margin:16px 0;padding:14px 16px;background:#f6f8f7;border-left:4px solid #f2a516;white-space:pre-wrap">${esc(message)}</div>
<p style="color:#5a6b67;font-size:13px">Press Reply to answer ${esc(name)} directly.</p></div>`;
      try { sent = await mailer.send({ to, subject: `Comparezo contact: ${topic} (${name})`, html, text, replyTo: { email, name } }); }
      catch (e) { sent = { ok: false, error: e.message }; }
    }
    mark.run(sent.ok ? 1 : 0, sent.ok ? null : String(sent.error || '').slice(0, 300), id);
    if (!sent.ok) console.error(`Contact message ${id} saved but not emailed: ${sent.error}`);
    if (onChange) onChange();
    // The message is saved either way, so the customer is told it was received.
    return { ok: true, id: Number(id) };
  }

  const list = (limit = 100) => db.prepare('SELECT * FROM contact_messages ORDER BY id DESC LIMIT ?').all(limit);
  return { submit, list, TOPICS };
}

module.exports = { createContact, TOPICS };
