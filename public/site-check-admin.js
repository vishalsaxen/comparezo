// Admin → Assistant: the weekly site check (server/site-check.js). Shows the latest report, the score
// week by week, runs the check on demand, and sets where the Monday email goes.
// Loaded after assistant-admin.js, which calls czSiteCheck.load(key) once the admin key is accepted.
(() => {
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let key = '', data = null;
async function call(method, url, body) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Admin-Key': key }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(120000) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Request failed');
  return d;
}
const ICON = { pass: '✅', warn: '🟠', fail: '🔴' };
const fmt = iso => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function render(d) {
  data = d;
  const l = d.latest;
  $('scScore').querySelector('b').textContent = l ? l.score : '–';
  $('scScore').className = 'sc-score ' + (!l ? '' : l.score >= 85 ? 'good' : l.score >= 60 ? 'ok' : 'bad');
  $('scWhen').innerHTML = (l ? `Last check: <b>${esc(fmt(l.ranAt))}</b>${l.emailed ? ` · emailed ${esc(l.emailed)}` : ''}. ` : 'No check yet. ') + `Next: ${esc(d.nextRun)}.`;
  $('scHist').innerHTML = d.history.map(h => `<span title="Week of ${esc(h.week)}: ${h.score}/100" style="height:${Math.max(6, h.score * 0.44)}px" class="${h.score >= 85 ? 'good' : h.score >= 60 ? 'ok' : 'bad'}"></span>`).join('');
  // The last summary email failed: say so, with Brevo's reason, until an email goes out again.
  const ee = d.emailError;
  $('scEmailErr').hidden = !ee;
  if (ee) $('scEmailErr').innerHTML = `<b>Email failed</b> (${esc(fmt(ee.at))}, to ${esc(ee.to)}): ${esc(ee.error)}`
    + (/401|unauthori|key not found/i.test(ee.error) ? '<br>Brevo doesn\'t recognise the key: make a new <b>API key</b> (starts <code>xkeysib-</code>) in Brevo → SMTP &amp; API → API Keys, put it in Render as <code>BREVO_API_KEY</code>, then press Run now.' : '');
  if (document.activeElement !== $('scEmail')) $('scEmail').value = d.email || '';
  $('scEmail').title = d.emailReady ? '' : 'Email sending needs BREVO_API_KEY and ALERT_FROM_EMAIL on Render.';
  if (!l) { $('scList').innerHTML = '<p class="sub">Press <b>Run now</b> for the first report.</p>'; $('scCopy').hidden = true; return; }
  const order = { fail: 0, warn: 1, pass: 2 };
  const areas = [...new Set(l.checks.map(c => c.area))];
  $('scList').innerHTML = areas.map(a => {
    const cs = l.checks.filter(c => c.area === a).sort((x, y) => order[x.status] - order[y.status]);
    const bad = cs.filter(c => c.status !== 'pass').length;
    return `<details class="sc-area"${bad ? ' open' : ''}><summary><b>${esc(a)}</b> <span class="sub">${cs.length - bad} of ${cs.length} passed</span></summary>`
      + cs.map(c => `<div class="sc-item ${c.status}"><span>${ICON[c.status]}</span><div><b>${esc(c.title)}</b> <span class="sub">${esc(c.detail)}</span>${c.fix && c.status !== 'pass' ? `<div class="sc-fix">${esc(c.fix)}</div>` : ''}</div></div>`).join('')
      + '</details>';
  }).join('');
  $('scCopy').hidden = !l.checks.some(c => c.status !== 'pass');
}
async function refresh() {
  try { render(await call('GET', '/api/admin/site-check')); } catch (e) { $('scStatus').textContent = e.message; }
}
$('scRun').addEventListener('click', async () => {
  const b = $('scRun'); b.disabled = true; $('scStatus').textContent = 'Checking… (up to a minute)';
  try { render(await call('POST', '/api/admin/site-check/run', {})); $('scStatus').textContent = 'Done.'; }
  catch (e) { $('scStatus').textContent = e.message; }
  finally { b.disabled = false; }
});
$('scEmailForm').addEventListener('submit', async e => {
  e.preventDefault();
  try { render(await call('POST', '/api/admin/site-check/settings', { email: $('scEmail').value })); $('scStatus').textContent = $('scEmail').value ? 'Saved. The Monday report will be emailed there.' : 'Saved. No email will be sent.'; }
  catch (err) { $('scStatus').textContent = err.message; }
});
// Copies the things to fix as plain text, ready to paste into a chat with Claude.
$('scCopy').addEventListener('click', async () => {
  const l = data && data.latest; if (!l) return;
  const todo = l.checks.filter(c => c.status !== 'pass');
  const text = `Comparezo weekly site check, ${fmt(l.ranAt)}: ${l.score}/100. Please fix these with a PR:\n`
    + todo.map(c => `- [${c.status === 'fail' ? 'FIX NOW' : 'warning'}] ${c.area}: ${c.title}. ${c.detail}${c.fix ? ' (' + c.fix + ')' : ''}`).join('\n');
  try { await navigator.clipboard.writeText(text); $('scStatus').textContent = 'Copied. Paste it into your chat with Claude.'; }
  catch { prompt('Copy this:', text); }
});
window.czSiteCheck = { load(k) { key = k; refresh(); } };
})();
