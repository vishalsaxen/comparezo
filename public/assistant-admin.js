// Admin → Assistant: switch the shopping assistant on for shoppers, set its limits, and try it.
// Uses the same admin key as Add products, Earnings and Linezo.
(() => {
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const keyStore = {
  get() { try { return localStorage.getItem('cz-admin-key') || ''; } catch { return ''; } },
  set(v) { try { localStorage.setItem('cz-admin-key', v); } catch { /* private mode */ } },
  clear() { try { localStorage.removeItem('cz-admin-key'); } catch { /* private mode */ } },
};
let key = keyStore.get(), chatMounted = false;

let toastTimer;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 3200); }
// Every call gives up after 90 s (a sleeping server takes up to a minute to wake), so the page never waits forever.
async function call(method, url, body) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 90000);
  let r;
  try {
    r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Admin-Key': key }, body: body ? JSON.stringify(body) : undefined, signal: ctl.signal });
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'The server took too long to answer. Please try again.' : 'Could not reach the server. Check your connection and try again.');
  } finally { clearTimeout(t); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error((data.errors || []).join(' ') || data.error || 'Request failed'), { status: r.status });
  return data;
}
function locked(msg) { $('board').hidden = true; $('controls').hidden = true; $('keyForm').hidden = false; $('keyStatus').textContent = msg || ''; }

function render(d) {
  const s = d.settings;
  $('enabled').checked = s.enabled; $('liveSearch').checked = s.liveSearch;
  $('dailyLimit').value = s.dailyLimit; $('liveLimit').value = s.liveLimit;
  $('greeting').value = s.greeting; $('instructions').value = s.instructions;
  $('setupNote').hidden = d.connected;
  const on = d.connected && s.enabled;
  $('liveBadge').textContent = on ? 'On for shoppers' : 'Off for shoppers';
  $('liveBadge').classList.toggle('off', !on);
  $('modelLine').textContent = d.connected ? `Model: ${d.model}. Today: ${d.today.messages} of ${s.dailyLimit} shopper messages, ${d.today.live_searches} of ${s.liveLimit} live searches.` : 'Not connected yet: add ANTHROPIC_API_KEY on Render.';
  const n = x => Number(x || 0).toLocaleString('en-IN');
  $('usage').innerHTML = d.usage.length ? d.usage.map(u => `<tr><td>${esc(u.day)}</td><td>${n(u.messages)}</td><td>${n(u.live_searches)}</td><td>${n(u.input_tokens)}</td><td>${n(u.output_tokens)}</td></tr>`).join('') : '<tr><td colspan="5" class="sub">No messages yet.</td></tr>';
  if (!chatMounted && d.connected) {
    chatMounted = true;
    window.czMountChat($('tryChat'), { greeting: s.greeting, adminKey: () => key,
      onShowProduct: id => window.open(`/#compare`, '_blank', 'noopener'), onAnswer: () => load(true) });
  } else if (!d.connected) $('tryChat').innerHTML = '<div class="ac-log"><div class="ac-msg bot">Add ANTHROPIC_API_KEY on Render to try the assistant.</div></div>';
}

async function load(quiet) {
  if (!key) return locked();
  if (!quiet) loadVc();   // both panels load at the same time
  try {
    const d = await call('GET', '/api/admin/assistant');
    $('keyForm').hidden = true; $('board').hidden = false; $('controls').hidden = false;
    render(d);
    if (!quiet && window.czBannerAdmin) window.czBannerAdmin.load(key);
    if (!quiet && window.czSiteCheck) window.czSiteCheck.load(key);
  } catch (e) {
    if (e.status === 401 || e.status === 403) { keyStore.clear(); key = ''; return locked(e.message); }
    if (!quiet) toast(e.message);
  }
}


// ---------- Charts on the home page (Google Analytics + deal clicks) ----------
let vc = null, vcPreviewed = null, vcTimer = null;
// A seconds counter while the charts build, so a slow answer doesn't look stuck.
function busy(msg) {
  clearInterval(vcTimer);
  if (!msg) return;
  const t0 = Date.now(), tick = () => { $('vcStatus').textContent = `${msg} ${Math.round((Date.now() - t0) / 1000)} s`; };
  tick(); vcTimer = setInterval(tick, 1000);
}
const iso = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
(() => { const t = new Date(); const start = new Date(t); start.setDate(t.getDate() - 6);
  $('vcStart').value = iso(start); $('vcEnd').value = iso(t); $('vcEnd').max = iso(t); $('vcStart').max = iso(t); })();
const when = s => s ? new Date(s).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';
function vcSettings() {
  return {
    charts: [...document.querySelectorAll('#vcChecks input:checked')].map(x => x.value),
    mode: document.querySelector('input[name="vcMode"]:checked').value,
    start: $('vcStart').value, end: $('vcEnd').value, refreshHours: Number($('vcRefresh').value),
  };
}
function vcModeUI() {
  const fixed = document.querySelector('input[name="vcMode"]:checked').value === 'fixed';
  $('vcStart').disabled = $('vcEnd').disabled = !fixed; $('vcRefresh').disabled = fixed;
}
function showErrors(errs) { $('vcErrs').innerHTML = (errs || []).map(e => `<div>${esc(e.title)}: ${esc(e.error)}</div>`).join(''); }
function renderVc(first) {
  const s = vc.settings, p = vc.published;
  if (first) {
    $('vcChecks').innerHTML = vc.charts.map(c => `<label><input type="checkbox" value="${esc(c.id)}"${s.charts.includes(c.id) ? ' checked' : ''}> ${esc(c.title)} <small>(${esc(c.source)})</small></label>`).join('');
    document.querySelector(`input[name="vcMode"][value="${s.mode}"]`).checked = true;
    $('vcRefresh').value = String(s.refreshHours);
    if (s.mode === 'fixed' && s.start) { $('vcStart').value = s.start; $('vcEnd').value = s.end; }
    vcModeUI();
  }
  $('vcSetup').hidden = vc.connected;
  $('vcAccount').textContent = [vc.connected ? `Reading Google Analytics as ${vc.serviceAccount}.` : '',
    p ? `Last updated ${when(p.publishedAt)}${vc.nextRefreshAt ? `, next refresh after ${when(vc.nextRefreshAt)}` : ' (fixed dates, not refreshed)'}.` : ''].filter(Boolean).join(' ');
  $('vcToggle').hidden = !p;
  $('vcToggle').textContent = vc.hidden ? 'Unhide' : 'Hide';
  const on = p && !vc.hidden;
  const what = p ? `${p.charts.length} chart${p.charts.length === 1 ? '' : 's'}, ${p.start} to ${p.end}` : '';
  $('vcBadge').textContent = !p ? 'Not published' : on ? `On home page: ${what}` : `Hidden: ${what}`;
  $('vcBadge').classList.toggle('off', !on);
  if (!vcPreviewed && p) { $('vcPreview').hidden = false; $('vcPreview').classList.add('vc-stack'); window.czChartStack($('vcPreview'), p); }
}
// "Your visitors": country and city, owner only.
async function loadVi(fresh) {
  $('viRefresh').disabled = true; $('viStatus').textContent = fresh ? 'Asking Google Analytics…' : '';
  try {
    const r = await call('GET', '/api/admin/visitors/insights' + (fresh ? '?fresh=1' : ''));
    $('viErrs').innerHTML = (r.errors || []).map(e => `<div>${esc(e.title)}: ${esc(e.error)}</div>`).join('');
    for (const [id, el] of [['country', 'viCountry'], ['city', 'viCity']]) {
      const c = (r.charts || []).find(x => x.id === id);
      if (c) window.czHomeCharts($(el), { start: r.start, end: r.end, charts: [c] });
      else $(el).innerHTML = '<p class="sub">Not available.</p>';
    }
    $('viStatus').textContent = r.builtAt ? `Updated ${when(r.builtAt)}` : '';
  } catch (err) { $('viStatus').textContent = ''; $('viErrs').textContent = err.message; }
  $('viRefresh').disabled = false;
}
$('viRefresh').addEventListener('click', () => loadVi(true));

async function loadVc() { loadVi(false); try { vc = await call('GET', '/api/admin/visitors'); renderVc(true); } catch (e) { /* the main load shows key errors */ } }
document.querySelectorAll('input[name="vcMode"]').forEach(r => r.addEventListener('change', vcModeUI));
$('vcForm').addEventListener('submit', async e => {
  e.preventDefault();
  $('vcLoad').disabled = true; busy('Building the charts…'); showErrors([]);
  try {
    vcPreviewed = await call('POST', '/api/admin/visitors/preview', vcSettings());
    showErrors(vcPreviewed.errors);
    $('vcPreview').hidden = !vcPreviewed.charts.length;
    if (vcPreviewed.charts.length) { $('vcPreview').classList.add('vc-stack'); window.czChartStack($('vcPreview'), vcPreviewed); }
    $('vcPublish').disabled = !vcPreviewed.charts.length;
    busy();
    $('vcStatus').textContent = vcPreviewed.charts.length ? 'Preview below, as it will look on the home page. Publish to show it there.' : '';
  } catch (err) { busy(); $('vcStatus').textContent = ''; toast(err.message); }
  finally { $('vcLoad').disabled = false; }
});
$('vcPublish').addEventListener('click', async () => {
  $('vcPublish').disabled = true; busy('Publishing…');
  try {
    vc = await call('POST', '/api/admin/visitors/publish', vcSettings());
    showErrors(vc.errors);
    vcPreviewed = null; renderVc(false);
    busy();
    $('vcStatus').textContent = vc.hidden ? 'Published, but hidden. Press Unhide to show it.' : 'Published. Shoppers see it within 5 minutes.';
    toast(vc.hidden ? 'Published (still hidden).' : 'Published to the home page.');
  } catch (err) { busy(); $('vcStatus').textContent = ''; toast(err.message); $('vcPublish').disabled = false; }
});
$('vcToggle').addEventListener('click', async () => {
  try {
    vc = await call('PATCH', '/api/admin/visitors', { hidden: !vc.hidden });
    renderVc(false);
    toast(vc.hidden ? 'Hidden from the home page.' : 'Showing on the home page.');
  } catch (err) { toast(err.message); }
});

$('keyForm').addEventListener('submit', e => { e.preventDefault(); key = $('adminKey').value.trim(); keyStore.set(key); load(); });
$('logout').addEventListener('click', () => { keyStore.clear(); key = ''; locked('Logged out.'); });
$('settingsForm').addEventListener('submit', async e => {
  e.preventDefault();
  $('save').disabled = true; $('saveStatus').textContent = 'Saving…';
  try {
    await call('PATCH', '/api/admin/assistant', {
      enabled: $('enabled').checked, liveSearch: $('liveSearch').checked,
      dailyLimit: Number($('dailyLimit').value), liveLimit: Number($('liveLimit').value),
      greeting: $('greeting').value, instructions: $('instructions').value,
    });
    $('saveStatus').textContent = 'Saved.';
    toast($('enabled').checked ? 'Saved. Shoppers now see “Ask Comparezo”.' : 'Saved.');
    load(true);
  } catch (err) { $('saveStatus').textContent = ''; toast(err.message); }
  finally { $('save').disabled = false; }
});
load();
})();
