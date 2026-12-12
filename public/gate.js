// Runs first on every page.
// 1. Works out where the API lives. On Render the page and the API share one address. On Firebase
//    Hosting (comparezo.web.app) the page is static, so API calls go to the Render server.
// 2. On the home page, shows the shop-shutter gate until the server answers and the first products
//    are on screen, then slides its two doors apart. The free Render server sleeps when idle and can take up to a
//    minute to wake, so the gate keeps people company instead of a blank screen.
(() => {
  const RENDER = 'https://comparezo.onrender.com';
  const h = location.hostname;
  const sameOrigin = h === 'localhost' || h === '127.0.0.1' || h.endsWith('.onrender.com') || location.protocol === 'file:';
  const API = window.CZ_API = sameOrigin ? '' : RENDER;

  // Send /api/... requests to the API server.
  if (API) {
    const realFetch = window.fetch.bind(window);
    window.fetch = (url, opts) => realFetch(typeof url === 'string' && url.startsWith('/api/') ? API + url : url, opts);
  }

  // Google Analytics: every "Get deal" link (they all go through /api/go/...) sends a deal_click event with
  // the store, deal and category. Analytics adds the shopper's country and city itself. The click is also
  // counted on our own server, which is what the Earnings tab's store totals use.
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href*="/api/go/"]');
    if (!a || typeof window.gtag !== 'function') return;
    const m = (a.getAttribute('href') || '').match(/\/api\/go\/(?:(deal|admitad|cuelinks|price)\/)?([^?#]+)/);
    window.gtag('event', 'deal_click', {
      store: a.dataset.getDeal || '',
      deal_id: m ? `${m[1] === 'deal' ? 'my' : m[1] || 'offer'}-${decodeURIComponent(m[2]).replace(/\//g, '-')}` : '',
      deal_category: a.dataset.dealCat || '',
      transport_type: 'beacon',
    });
  }, true);

  // "Share on WhatsApp" links (deal cards, store deals, price search): a wa.me link with a ready-made message
  // and a link back to Comparezo (tagged utm_source=whatsapp, so Analytics shows the visits they bring).
  window.czShare = (text, url) => 'https://wa.me/?text=' + encodeURIComponent(`${text}\n${url}`);
  window.czWaIcon = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.8-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.3.8 3.2.7.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2l-.5-.2Z"/></svg>';
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[data-share]');
    if (a && typeof window.gtag === 'function') window.gtag('event', 'share', { method: 'whatsapp', content_type: a.dataset.share, item_id: a.dataset.shareId || '', transport_type: 'beacon' });
  }, true);

  const gate = document.getElementById('gate');
  const status = document.getElementById('gateStatus');
  const say = msg => { if (status) status.textContent = msg; };
  const started = Date.now();

  // Keep asking until the server sends real JSON back (a waking server can answer with an HTML page).
  async function waitForServer() {
    for (let attempt = 0; ; attempt++) {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 20000);
      try {
        const r = await fetch('/api/categories', { cache: 'no-store', signal: ctl.signal });
        // The home page reuses this answer instead of asking for the categories a second time.
        if (r.ok && (r.headers.get('content-type') || '').includes('json')) return await r.json();
      } catch { /* still waking */ } finally { clearTimeout(t); }
      const s = Math.round((Date.now() - started) / 1000);
      say(s < 8 ? 'Unlocking the shutter…' : s < 75 ? `Waking up the shop. This can take up to a minute on the free server (${s}s).` : 'Still opening. Thanks for waiting.');
      await new Promise(r => setTimeout(r, Math.min(800 + attempt * 500, 4000)));
    }
  }
  window.czReady = waitForServer().then(categories => {
    // Cuelinks script (turns store links into commission links) comes from the API server.
    const s = document.createElement('script');
    s.src = API + '/affiliate.js'; s.defer = true;
    document.body.appendChild(s);
    return categories;
  });

  // The home page calls this once its product list is on screen. Calling it again does nothing.
  window.czOpenGate = (error) => {
    if (!gate || gate.classList.contains('open')) return;
    if (error) { say(error); gate.classList.add('stuck'); return; }
    // Keep the shutter down a moment on fast loads so it doesn't flash.
    const wait = Math.max(0, 250 - (Date.now() - started));
    setTimeout(() => {
      gate.classList.add('open');
      gate.setAttribute('aria-hidden', 'true');
      document.documentElement.classList.remove('gated');
      setTimeout(() => gate.remove(), 700);   // the doors take 0.5s to slide away (styles.css)
    }, wait);
  };
})();
