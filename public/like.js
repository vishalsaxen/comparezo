// Like Comparezo: the thumb beside the logo. One like per visitor (a random id kept in this browser);
// tapping again takes the like back. The count comes from the server (/api/likes), so everyone sees the same number.
(() => {
const btn = document.getElementById('likeBtn');
if (!btn) return;
const API = window.CZ_API || '';
const n = document.getElementById('likeN');
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
let id = store.get('cz-like-id');
if (!id) {
  id = (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)).replace(/[^a-z0-9-]/gi, '');
  store.set('cz-like-id', id);
}
let liked = store.get('cz-liked') === '1', count = null, busy = false;
const fmt = c => c >= 1e6 ? (c / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : c >= 1e4 ? Math.round(c / 1e3) + 'K' : c >= 1e3 ? (c / 1e3).toFixed(1).replace(/\.0$/, '') + 'K' : String(c);
function show() {
  btn.classList.toggle('on', liked);
  btn.setAttribute('aria-pressed', String(liked));
  btn.setAttribute('aria-label', `${liked ? 'You like Comparezo' : 'Like Comparezo'}${count != null ? `, ${count} like${count === 1 ? '' : 's'}` : ''}`);
  n.textContent = count == null ? ' ' : fmt(count);
}
show();
fetch(`${API}/api/likes?id=${encodeURIComponent(id)}`).then(r => r.ok ? r.json() : null).then(d => {
  if (!d) return;
  count = d.count; liked = !!d.liked; store.set('cz-liked', liked ? '1' : '0'); show();
}).catch(() => {});

btn.addEventListener('click', async () => {
  if (busy) return;
  busy = true;
  const want = !liked;
  liked = want; if (count != null) count += want ? 1 : -1; show();      // answer at once, fix if the server disagrees
  if (want) { btn.classList.remove('pop'); void btn.offsetWidth; btn.classList.add('pop'); }
  try {
    const r = await fetch(`${API}/api/likes`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, like: want }) });
    const d = await r.json().catch(() => ({}));
    if (r.ok) { count = d.count; liked = !!d.liked; }
    else { liked = !want; if (count != null) count += want ? -1 : 1; }
  } catch { liked = !want; if (count != null) count += want ? -1 : 1; }
  store.set('cz-liked', liked ? '1' : '0'); show(); busy = false;
  if (liked && want && window.gtag) window.gtag('event', 'like_comparezo');
});
})();

// Deals grabbed: every deal click on Super Saver Deals, Comparezo and Seller Catalog, counted on the server
// (/api/go/... links). Goes up at once on this visitor's own click, so it feels alive.
(() => {
const box = document.getElementById('grabBox'), n = document.getElementById('grabN');
if (!box || !n) return;
const API = window.CZ_API || '';
const fmt = c => c >= 1e6 ? (c / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : c >= 1e4 ? Math.round(c / 1e3) + 'K' : c >= 1e3 ? (c / 1e3).toFixed(1).replace(/\.0$/, '') + 'K' : String(c);
let total = null;
const show = () => { if (total == null) return; n.textContent = fmt(total); box.hidden = false; box.setAttribute('aria-label', `${total} deals grabbed by shoppers`); };
const load = () => fetch(`${API}/api/clicks/total`).then(r => r.ok ? r.json() : null).then(d => { if (d && Number.isFinite(d.total) && d.total >= (total || 0)) { total = d.total; show(); } }).catch(() => {});
load(); setInterval(load, 120000);
document.addEventListener('click', e => {
  const a = e.target.closest('a[data-get-deal]');
  if (!a || total == null) return;
  total += 1; show();
  box.classList.remove('pop'); void box.offsetWidth; box.classList.add('pop');
});
})();
