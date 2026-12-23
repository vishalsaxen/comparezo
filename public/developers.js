// Public developer page: the API key request form (POST /api/developers/request, server/api-partners.js).
(() => {
const $ = id => document.getElementById(id);
const q = new URLSearchParams(location.search);
if (q.has('confirmed')) $('msgConfirmed').hidden = false;
if (q.has('bad-link')) $('msgBad').hidden = false;
$('devForm').addEventListener('submit', async e => {
  e.preventDefault();
  const btn = e.target.querySelector('button'); btn.disabled = true; $('devStatus').textContent = 'Sending…';
  try {
    const r = await fetch('/api/developers/request', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: $('dEmail').value, name: $('dName').value, site: $('dSite').value, purpose: $('dPurpose').value }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'Something went wrong. Please try again.');
    e.target.reset();
    $('devStatus').innerHTML = d.mailed ? '<b>Almost done:</b> check your email and click the link to confirm it.' : 'Request saved. We couldn\'t send the confirmation email just now; we\'ll be in touch.';
    if (window.gtag) gtag('event', 'api_key_request');
  } catch (err) { $('devStatus').textContent = err.message; btn.disabled = false; return; }
  btn.disabled = false;
});
})();
