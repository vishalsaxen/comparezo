// Admin → Assistant → Offer banner: upload a picture, preview it, and publish it beside the Super Saver Deals
// heading (server/offer-banner.js). The picture is redrawn here at 1200 × 600 (2:1, the shape of the space on
// the page) and squeezed under the server's size limit, so any photo from a phone works.
// Animated GIF and WebP pictures are the exception: redrawing would keep only the first frame, so they are
// uploaded exactly as they are (when they fit under the size limit) and keep moving on the page.
(() => {
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const W = 1200, H = 600, MAX = 740_000;   // MAX matches MAX_IMAGE in server/offer-banner.js (with a little room)
let key = '', source = null, picture = null, animated = false;

let toastTimer;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 3200); }
async function call(method, url, body) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 90000);
  let r;
  try {
    r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Admin-Key': key }, body: body ? JSON.stringify(body) : undefined, signal: ctl.signal });
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'The server took too long to answer. Please try again.' : 'Could not reach the server. Check your connection and try again.');
  } finally { clearTimeout(t); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Request failed');
  return data;
}
const api = path => (window.CZ_API || '') + path;

// Draws the picture at 2:1. "Fill" crops the edges; otherwise the whole picture sits on a blurred copy of itself.
function draw(img, fill) {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const cover = Math.max(W / img.naturalWidth, H / img.naturalHeight);
  const put = s => { const w = img.naturalWidth * s, h = img.naturalHeight * s; x.drawImage(img, (W - w) / 2, (H - h) / 2, w, h); };
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, W, H);
  if (fill) put(cover);
  else {
    x.filter = 'blur(28px) brightness(0.85)'; put(cover * 1.1); x.filter = 'none';
    put(Math.min(W / img.naturalWidth, H / img.naturalHeight));
  }
  // WebP is smallest; browsers that can't make it give back PNG, so fall back to JPEG. Lower the quality until it fits.
  for (const type of ['image/webp', 'image/jpeg']) {
    for (const q of [0.9, 0.82, 0.72, 0.6, 0.5]) {
      const url = c.toDataURL(type, q);
      if (!url.startsWith(`data:${type}`)) break;
      if (url.length <= MAX) return url;
    }
  }
  return null;
}
// True for a GIF or WebP with more than one frame.
function isAnimated(bytes, type) {
  if (type === 'image/gif') {
    let frames = 0;                                     // each frame has a Graphic Control Extension: 21 F9 04
    for (let i = 0; i < bytes.length - 2 && frames < 2; i++) if (bytes[i] === 0x21 && bytes[i + 1] === 0xF9 && bytes[i + 2] === 0x04) frames++;
    return frames > 1;
  }
  if (type === 'image/webp') {                         // animated WebP has an ANIM chunk near the start
    const head = String.fromCharCode(...bytes.subarray(0, 64));
    return head.includes('ANIM') || /VP8X/.test(head) && (bytes[20] & 0x02) === 0x02;
  }
  return false;
}
const asDataUrl = file => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = bad; r.readAsDataURL(file); });
const kb = n => `${Math.round(n / 1024)} KB`;
function showPicture(note) {
  $('obPreview').hidden = !picture;
  if (picture) $('obPreviewImg').src = picture;
  $('obPublish').disabled = $('obDraft').disabled = !picture;
  $('obStatus').textContent = note || '';
}
function redraw() {
  if (!source || animated) return;
  picture = draw(source, $('obFill').checked);
  $('obPreview').hidden = !picture;
  if (picture) $('obPreviewImg').src = picture;
  $('obPublish').disabled = $('obDraft').disabled = !picture;
  $('obStatus').textContent = picture ? '' : 'This picture is too detailed to fit. Try a smaller one.';
}
async function choose(file) {
  if (!file) return;
  if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) return toast('Choose a JPG, PNG, WebP or GIF picture.');
  animated = false;
  $('obFill').disabled = false;
  let note = '';
  if (file.type === 'image/gif' || file.type === 'image/webp') {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (isAnimated(bytes, file.type)) {
      const url = await asDataUrl(file);
      if (url.length <= MAX) {
        // Keep the file exactly as it is, so it keeps moving. It is shown whole in the space (no crop).
        animated = true; picture = url; source = null;
        $('obFill').checked = false; $('obFill').disabled = true;
        $('obDropText').textContent = `${file.name} (animated, ${kb(file.size)}). Browse to change.`;
        if (!$('obAlt').value) $('obAlt').value = file.name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').trim();
        return showPicture('Animated picture: it is uploaded as it is and keeps moving on the page.');
      }
      note = `This animated picture is ${kb(file.size)}; animated pictures must be under 540 KB to keep moving, so it will show as a still picture. Use a smaller GIF to keep the animation.`;
    }
  }
  const img = new Image();
  img.onload = () => {
    source = img;
    // Every picture is shrunk to fit whole; nothing is cut off unless the owner ticks Crop.
    $('obFill').checked = false;
    $('obDropText').textContent = `${file.name} (${img.naturalWidth} × ${img.naturalHeight}). Browse to change.`;
    if (!$('obAlt').value) $('obAlt').value = file.name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').trim();
    redraw();
    if (note && picture) $('obStatus').textContent = note;
    URL.revokeObjectURL(img.src);
  };
  img.onerror = () => toast('Could not open that picture.');
  img.src = URL.createObjectURL(file);
}

const fmt = d => d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
function dates(b) {
  if (b.starts && b.ends) return `${fmt(b.starts)} to ${fmt(b.ends)}`;
  if (b.starts) return `From ${fmt(b.starts)}`;
  if (b.ends) return `Until ${fmt(b.ends)}`;
  return 'No dates: shows until you unpublish it';
}
function label(b) {
  if (b.showing) return ['Showing now', ''];
  if (b.state === 'draft') return ['Not published', 'off'];
  if (b.state === 'scheduled') return [`Starts ${fmt(b.starts)}`, 'off'];
  if (b.state === 'ended') return ['Ended', 'off'];
  return ['Published, behind a newer one', 'off'];
}
function render(list) {
  const on = list.find(b => b.showing);
  $('obBadge').textContent = on ? 'Banner showing' : 'No banner showing';
  $('obBadge').classList.toggle('off', !on);
  $('obList').innerHTML = list.length ? list.map(b => {
    const [txt, cls] = label(b);
    return `<div class="ob-item${b.showing ? ' showing' : ''}" data-id="${b.id}">
      <img src="${esc(api(b.image))}" alt="${esc(b.alt)}" loading="lazy">
      <div class="ob-body">
        <span class="as-status ${cls}">${esc(txt)}</span>
        <strong>${esc(b.alt || 'Untitled banner')}</strong>
        <span class="sub">${esc(dates(b))}</span>
        ${b.link ? `<span class="sub">Opens ${esc(b.link)}</span>` : ''}
        <div class="ob-acts">
          ${b.published ? '<button class="btn btn-ghost small" type="button" data-act="unpublish">Unpublish</button>' : ''}
          ${!b.published || !b.showing ? '<button class="btn btn-brand small" type="button" data-act="publish">Publish</button>' : ''}
          <button class="btn btn-ghost small" type="button" data-act="delete">Delete</button>
        </div>
      </div>
    </div>`;
  }).join('') : '<p class="sub">No banners yet. Upload one above.</p>';
}
async function refresh() {
  try { render((await call('GET', '/api/admin/banners')).banners); }
  catch (e) { $('obList').innerHTML = `<p class="sub">${esc(e.message)}</p>`; }
}
async function save(publish) {
  if (!picture) return;
  $('obPublish').disabled = $('obDraft').disabled = true;
  $('obStatus').textContent = publish ? 'Publishing…' : 'Saving…';
  try {
    const b = await call('POST', '/api/admin/banners', {
      image: picture, alt: $('obAlt').value, link: $('obLink').value,
      starts: $('obStart').value || null, ends: $('obEnd').value || null, publish,
    });
    $('obForm').reset(); $('obFill').checked = false; $('obFill').disabled = false; source = picture = null; animated = false;
    $('obPreview').hidden = true; $('obDropText').textContent = 'Browse or drop a picture here';
    $('obStatus').textContent = '';
    toast(!publish ? 'Saved. Publish it from Your banners when you are ready.'
      : b.state === 'scheduled' ? `Published. It shows from ${fmt(b.starts)}.` : 'Published. It shows on Super Saver Deals within a minute.');
    refresh();
  } catch (e) {
    $('obStatus').textContent = ''; toast(e.message);
    $('obPublish').disabled = $('obDraft').disabled = false;
  }
}

$('obFile').addEventListener('change', e => choose(e.target.files[0]));
$('obDrop').addEventListener('dragover', e => { e.preventDefault(); $('obDrop').classList.add('over'); });
$('obDrop').addEventListener('dragleave', () => $('obDrop').classList.remove('over'));
$('obDrop').addEventListener('drop', e => { e.preventDefault(); $('obDrop').classList.remove('over'); choose(e.dataTransfer.files[0]); });
$('obFill').addEventListener('change', redraw);
$('obForm').addEventListener('submit', e => { e.preventDefault(); save(true); });
$('obDraft').addEventListener('click', () => save(false));
$('obList').addEventListener('click', async e => {
  const btn = e.target.closest('button[data-act]');
  if (!btn) return;
  const id = btn.closest('.ob-item').dataset.id, act = btn.dataset.act;
  if (act === 'delete' && !confirm('Delete this banner? This cannot be undone.')) return;
  btn.disabled = true;
  try {
    if (act === 'delete') await call('DELETE', `/api/admin/banners/${id}`);
    else await call('PATCH', `/api/admin/banners/${id}`, { published: act === 'publish' });
    toast(act === 'delete' ? 'Deleted.' : act === 'publish' ? 'Published.' : 'Unpublished. It no longer shows.');
    refresh();
  } catch (err) { toast(err.message); btn.disabled = false; }
});

window.czBannerAdmin = { load(k) { key = k; refresh(); } };
})();
