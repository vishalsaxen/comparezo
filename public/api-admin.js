// Admin → API Generator (server/api-partners.js): requests for partner API keys, approve / reject / revoke,
// daily limits, usage and clicks per partner, and which networks' deals the API shares.
(() => {
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const keyStore = {
  get() { try { return localStorage.getItem('cz-admin-key') || ''; } catch { return ''; } },
  set(v) { try { localStorage.setItem('cz-admin-key', v); } catch { /* private mode */ } },
  clear() { try { localStorage.removeItem('cz-admin-key'); } catch { /* private mode */ } },
};
let key = keyStore.get(), data = null, filter = 'pending';
let toastTimer;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 3600); }
const when = s => s ? new Date(s).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '–';
const STATUS = { email: ['Email not confirmed', 'muted'], pending: ['Waiting for you', 'warn'], approved: ['Active', 'good'], rejected: ['Rejected', 'bad'], revoked: ['Revoked', 'bad'] };

function locked(msg) { $('board').hidden = true; $('controls').hidden = true; $('keyForm').hidden = false; $('keyStatus').textContent = msg || ''; $('adminKey').focus(); }
async function call(method, url, body) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Admin-Key': key }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 || r.status === 403) { keyStore.clear(); key = ''; locked(d.error || 'Wrong admin key.'); throw new Error('locked'); }
  if (!r.ok) throw new Error(d.error || 'Something went wrong.');
  return d;
}
async function load() {
  if (!key) return locked();
  try { data = await call('GET', '/api/admin/api-partners'); } catch (e) { if (e.message !== 'locked') toast(e.message); return; }
  $('keyForm').hidden = true; $('controls').hidden = false; $('board').hidden = false;
  render();
}

function render() {
  const ps = data.partners;
  const n = s => ps.filter(p => p.status === s).length;
  const clicks = ps.reduce((a, p) => a + p.clicks, 0), calls = ps.reduce((a, p) => a + p.calls_today, 0);
  $('kpis').innerHTML = [['Waiting for you', n('pending')], ['Active partners', n('approved')], ['API calls today', calls.toLocaleString('en-IN')], ['Deal clicks from partners', clicks.toLocaleString('en-IN')]]
    .map(([l, v]) => `<div class="kpi"><div class="eyebrow">${l}</div><div class="v num">${v}</div></div>`).join('');
  document.querySelectorAll('.api-filter .chip').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.f === filter)));
  const shown = ps.filter(p => filter === 'all' || p.status === filter || (filter === 'closed' && (p.status === 'rejected' || p.status === 'revoked')));
  $('empty').hidden = shown.length > 0;
  $('rows').innerHTML = shown.map(p => {
    const [label, cls] = STATUS[p.status] || [p.status, ''];
    const actions = p.status === 'pending' ? `<label class="api-lim">Calls a day <input type="number" min="10" max="100000" step="10" value="${p.daily_limit}" data-lim="${p.id}"></label>
        <button class="btn btn-brand small" data-act="approve" data-id="${p.id}">Approve &amp; send key</button> <button class="btn btn-ghost small" data-act="reject" data-id="${p.id}">Reject</button>`
      : p.status === 'approved' ? `<label class="api-lim">Calls a day <input type="number" min="10" max="100000" step="10" value="${p.daily_limit}" data-lim="${p.id}"></label>
        <button class="btn btn-ghost small" data-act="limit" data-id="${p.id}">Save limit</button> <button class="btn btn-ghost small danger" data-act="revoke" data-id="${p.id}">Revoke key</button>` : '';
    return `<article class="api-row">
      <div class="api-row-h"><b>${esc(p.name)}</b> <span class="pill ${cls}">${label}</span></div>
      <div class="sub">${esc(p.email)}${p.site ? ` · <a href="${esc(/^https?:/.test(p.site) ? p.site : 'https://' + p.site)}" target="_blank" rel="noopener nofollow">${esc(p.site)}</a>` : ''} · asked ${when(p.created_at)}</div>
      <p class="api-purpose">${esc(p.purpose)}</p>
      ${p.status === 'approved' || p.status === 'revoked' ? `<div class="sub">Key <code>${esc(p.key_prefix || '')}…</code> · ${p.calls_today}/${p.daily_limit} calls today · ${p.total_calls.toLocaleString('en-IN')} in all · <b>${p.clicks.toLocaleString('en-IN')} deal clicks</b> · last used ${when(p.last_used)}</div>` : ''}
      ${actions ? `<div class="api-actions">${actions}</div>` : ''}
    </article>`;
  }).join('');
  $('nets').innerHTML = Object.entries(data.networks).map(([k, name]) => `<label class="api-net"><input type="checkbox" value="${k}"${data.shared.includes(k) ? ' checked' : ''}> ${esc(name)}</label>`).join('')
    + '<button class="btn btn-ghost small" id="saveNets">Save</button>';
  $('saveNets').onclick = async () => {
    try { await call('POST', '/api/admin/api-partners/networks', { networks: [...document.querySelectorAll('.api-net input:checked')].map(i => i.value) }); toast('Saved. The API now shares only those networks.'); load(); }
    catch (e) { if (e.message !== 'locked') toast(e.message); }
  };
}

$('rows').addEventListener('click', async e => {
  const b = e.target.closest('button[data-act]'); if (!b) return;
  const id = b.dataset.id, act = b.dataset.act, lim = document.querySelector(`input[data-lim="${id}"]`);
  if (act === 'reject' && !confirm('Reject this request? They will not get a key.')) return;
  if (act === 'revoke' && !confirm('Revoke this key? Their calls stop working right away.')) return;
  b.disabled = true;
  try {
    if (act === 'approve') {
      const r = await call('POST', `/api/admin/api-partners/${id}/approve`, { limit: lim && lim.value });
      $('newKey').hidden = false;
      $('newKey').innerHTML = `<b>Key created${r.mailed ? ' and emailed to the partner' : ''}.</b> It is shown only this once${r.mailed ? '' : ': email isn\'t working, so send it to them yourself'}:<br><code class="api-key">${esc(r.key)}</code> <button class="btn btn-ghost small" id="copyKey">Copy</button>`;
      $('copyKey').onclick = () => navigator.clipboard.writeText(r.key).then(() => toast('Copied.'));
    } else if (act === 'limit') { await call('POST', `/api/admin/api-partners/${id}/limit`, { limit: lim && lim.value }); toast('Limit saved.'); }
    else await call('POST', `/api/admin/api-partners/${id}/${act}`, {});
    await load();
  } catch (err) { if (err.message !== 'locked') toast(err.message); b.disabled = false; }
});
document.querySelector('.api-filter').addEventListener('click', e => { const b = e.target.closest('.chip'); if (b) { filter = b.dataset.f; render(); } });
$('keyForm').addEventListener('submit', e => { e.preventDefault(); key = $('adminKey').value.trim(); keyStore.set(key); load(); });
$('refresh').addEventListener('click', load);
$('logout').addEventListener('click', () => { keyStore.clear(); key = ''; locked('Logged out.'); });
load();
})();
