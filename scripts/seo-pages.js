#!/usr/bin/env node
// Builds the pages Google can index: one plain HTML page per store, deal category and store-vs-store
// comparison, plus the hub pages that link to them and sitemap.xml.
//
// Why: the app lives behind "#" addresses (#deals/store/myntra), and search engines treat everything
// after "#" as the same page, so only "/" could be found on Google. These pages have real addresses
// (/stores/myntra/, /deals/fashion-and-clothing/, /compare/myntra-vs-ajio/) and their content is in the
// HTML itself, so Google doesn't have to run JavaScript or wait for the Render server to wake up.
//
// When: the "Deploy to Firebase Hosting" workflow runs this before every deploy and once a day, so the
// pages show that day's deals. The pages are build output and are not committed (see .gitignore).
//
// Run it yourself:
//   node scripts/seo-pages.js                     fetch deals from the live API and write into public/
//   node scripts/seo-pages.js --from deals.json   use a saved /api/deals answer instead
//   CZ_API=http://localhost:3000 node scripts/seo-pages.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const SITE = 'https://comparezo.giazonest.com';
const API = 'https://comparezo.onrender.com';
const ADSENSE = 'ca-pub-9696072089654134';   // Google AdSense publisher; ads are placed by AdSense Auto ads
const GA_ID = 'G-JG5Y8YMFB9';
const { PAGES: INFO_PAGES } = require('./info-pages');
const CONTENT = require('./seo-content');
const { loadGuides } = require('./guides');
const WHOLE = 'Whole store';
// A page needs this many live deals. Pages with one or two deals look "thin" to Google, which can
// hurt how it sees the whole site. They come back on their own once the store or category has more.
const MIN_DEALS = 3;
const PAIRS_FILE = path.join(__dirname, 'compare-pairs.json');

/* ---------- small helpers (slug and discount rules match public/app.js and public/cat-icons.js) ---------- */
const slug = s => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// A store's page address drops an Indian domain ending, so "Amazon.in" gets /stores/amazon/ (what people search for).
const storeSlug = name => slug(String(name || '').replace(/\.in$/i, ''));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = n => '₹' + Math.round(n).toLocaleString('en-IN');
// A page title: with " | Comparezo" when it fits in 65 characters, else without, else shortened.
const mkTitle = t => (t.length + 12 <= 65 ? `${t} | Comparezo` : clip(t, 65));
// The first title that fits in 65 characters (they go from most to least keywords), else the last one shortened.
const fitTitle = (...ts) => mkTitle(ts.find(t => t && t.length <= 65) || ts[ts.length - 1]);
const clip = (s, n) => (s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…');
function dealPct(d) {
  let best = 0;
  for (const m of `${d.discount || ''} ${d.title || ''}`.matchAll(/(\d{1,2}(?:\.\d+)?)\s*%/g)) best = Math.max(best, Number(m[1]));
  return best;
}
function dealRs(d) {
  const m = `${d.discount || ''} ${d.title || ''}`.match(/(?:₹|rs\.?|inr)\s*([\d,]{2,7})\s*(?:off|cashback|discount)/i);
  return m ? Number(m[1].replace(/,/g, '')) : 0;
}
const offLabel = d => (dealPct(d) ? `${dealPct(d)}% off` : dealRs(d) ? `${inr(dealRs(d))} off` : '');
const dealScore = d => dealPct(d) * 1000 + Math.min(dealRs(d), 999) + (d.code ? 0.5 : 0);
const byScore = (a, b) => dealScore(b) - dealScore(a);
const tally = list => { const m = new Map(); for (const x of list) if (x) m.set(x, (m.get(x) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])); };
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const listWords = a => (a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);

// India date, as YYYY-MM-DD, as "6 December 2026", and the month for titles ("December 2026").
function indiaDate(now = new Date()) {
  const iso = new Date(now.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const d = new Date(iso + 'T00:00:00Z');
  const month = d.toLocaleString('en-IN', { month: 'long', timeZone: 'UTC' });
  // Titles name the month shoppers are shopping in: from the 28th they already show next month
  // (on 31 December: "January 2027"), like other coupon sites. The "updated" date stays the real day.
  const t = d.getUTCDate() >= 28 ? new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)) : d;
  const titleMonth = `${t.toLocaleString('en-IN', { month: 'long', timeZone: 'UTC' })} ${t.getUTCFullYear()}`;
  return { iso, long: `${d.getUTCDate()} ${month} ${d.getUTCFullYear()}`, month: titleMonth };
}
const fmtDay = iso => { const d = new Date(iso + 'T00:00:00Z'); return isNaN(d) ? '' : `${d.getUTCDate()} ${d.toLocaleString('en-IN', { month: 'short', timeZone: 'UTC' })}`; };

// The product name for headings, from what the shopper typed: words capitalised, sizes in capitals,
// and a few brand spellings kept (iPhone, iPad, boAt, OnePlus).
const BRANDS = { iphone: 'iPhone', ipad: 'iPad', imac: 'iMac', airpods: 'AirPods', macbook: 'MacBook', boat: 'boAt', oneplus: 'OnePlus', iqoo: 'iQOO', realme: 'realme', jbl: 'JBL', lg: 'LG', hp: 'HP', tcl: 'TCL', mi: 'Mi', poco: 'POCO', pro: 'Pro', max: 'Max', ultra: 'Ultra', plus: 'Plus', fe: 'FE', '5g': '5G', '4g': '4G' };
const productName = q => String(q || '').trim().replace(/[\s.,;:!?|-]+$/, '').split(/\s+/).map(w => {
  const lw = w.toLowerCase();
  if (BRANDS[lw]) return BRANDS[lw];
  if (/^\d+(gb|tb|mb|mah|w|mm|inch|l|kg|g|ml)$/i.test(w)) return w.replace(/[a-z]+$/i, u => (/^(gb|tb|mb)$/i.test(u) ? u.toUpperCase() : u.toLowerCase() === 'mah' ? 'mAh' : u.toLowerCase()));
  return w === lw ? lw.charAt(0).toUpperCase() + lw.slice(1) : w;
}).join(' ');

/* ---------- page shell ---------- */
const TILE_COLORS = ['#0f766e', '#b45309', '#7c3aed', '#be123c', '#1d4ed8', '#15803d', '#a16207', '#0e7490'];
const tileColor = name => { let h = 0; for (const ch of String(name || '')) h = (h * 31 + ch.codePointAt(0)) >>> 0; return TILE_COLORS[h % TILE_COLORS.length]; };
function dealCard(d) {
  const name = String(d.store || d.title || 'Deal').trim();
  const size = name.length <= 8 ? 'l' : name.length <= 18 ? 'm' : 's';
  // The store-name tile sits under the photo, so it shows if the photo fails to load.
  const img = `<div class="img deal-img${d.image && d.imageKind === 'logo' ? ' logo' : ''}"><span class="deal-tile ${size}" style="background:${tileColor(name)}"><span>${esc(name)}</span></span>`
    + (/^https:\/\//.test(d.image || '') ? `<img src="${esc(d.image)}" alt="${esc(clip(d.title || name, 90))}" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : '') + '</div>';
  const path = d.category && d.category !== WHOLE ? `<div class="card-path">${esc([d.category, d.subCategory].filter(Boolean).join(' › '))}</div>` : d.category === WHOLE ? '<div class="card-path">Whole store sale</div>' : '';
  const off = offLabel(d);
  const ends = d.endsAt ? ` · ends ${esc(fmtDay(String(d.endsAt).slice(0, 10)))}` : '';
  const code = d.code ? `<span class="chip" title="Coupon code">${esc(d.code)}</span>` : '<span class="sub">No code needed</span>';
  const href = (String(d.url || '').startsWith('/api/') ? API : '') + (d.url || '');
  const desc = d.description && d.description !== d.title ? `<p class="sub sp-desc">${esc(clip(String(d.description), 160))}</p>` : '';
  return `<article class="lcard">${img}<div class="body">${path}<h3 class="t">${esc(d.title)}</h3>${desc}`
    + `<div class="sub">${d.store ? esc(d.store) : ''}${off ? ` · <b>${esc(off)}</b>` : ''}${ends}</div>`
    + `<div class="row">${code}${href ? `<a class="btn" href="${esc(href)}" target="_blank" rel="sponsored nofollow noopener">Get deal</a>` : ''}</div></div></article>`;
}
const crumbs = items => `<nav class="crumb" aria-label="Breadcrumb">${items.map(([name, href], i) => (i < items.length - 1 ? `<a href="${href}">${esc(name)}</a> ›` : `<b>${esc(name)}</b>`)).join(' ')}</nav>`;
function breadcrumbLd(items, url) {
  return { '@type': 'BreadcrumbList', ...(url ? { '@id': `${url}#breadcrumb` } : {}),
    itemListElement: items.map(([name, href], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + href })) };
}
// FAQPage from the questions shown on the page (the same words, so it matches what shoppers see).
const faqLd = faq => ({ '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) });
// The deals on a page as a list, biggest discount first, so search engines see what the page is a list of.
const dealListLd = (name, list) => ({ '@type': 'ItemList', name, numberOfItems: list.length, itemListOrder: 'https://schema.org/ItemListOrderDescending',
  itemListElement: list.slice(0, 30).map((d, i) => ({ '@type': 'ListItem', position: i + 1, name: clip(d.title, 110) })) });
// Every page's structured data is one @graph: the page itself (with its date, so Google sees the page is fresh),
// its breadcrumb trail, and what the page is about (FAQ, deal list, product prices). The site and organisation
// are described on the home page under the same @id values.
function pageLd({ url, title, description, crumb, type = 'WebPage', modified, extra = [] }) {
  const graph = [
    { '@type': type, '@id': `${url}#webpage`, url, name: title, description, inLanguage: 'en-IN',
      isPartOf: { '@id': `${SITE}/#website` }, publisher: { '@id': `${SITE}/#organization` },
      breadcrumb: { '@id': `${url}#breadcrumb` }, ...(modified ? { dateModified: modified } : {}),
      primaryImageOfPage: { '@type': 'ImageObject', url: `${SITE}/og-image.png`, width: 1200, height: 630 } },
    breadcrumbLd(crumb, url),
    ...extra.filter(Boolean),
  ];
  return { '@context': 'https://schema.org', '@graph': graph };
}
function page({ urlPath, title, description, crumb, body, appLink, ld: extraLd, type, modified }) {
  const url = SITE + urlPath;
  const ld = JSON.stringify(pageLd({ url, title, description, crumb, type, modified, extra: [].concat(extraLd || []) })).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="en-IN">
<head>
<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE}" crossorigin="anonymous"></script>
<script async src="https://www.googletagmanager.com/gtag/js?id=${GA_ID}"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${GA_ID}');</script>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">
<link rel="canonical" href="${url}">
<meta name="theme-color" content="#0f5a4f">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Comparezo">
<meta property="og:locale" content="en_IN">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="${SITE}/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Comparezo: compare store deals before you buy">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${SITE}/og-image.png">
<script type="application/ld+json">${ld}</script>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,800&family=Hanken+Grotesk:wght@400;500;600;700&display=swap" media="print" onload="this.media='all'">
<link rel="stylesheet" href="/styles.css?v=2026-12-29b">
<link rel="icon" type="image/svg+xml" href="/logo.svg">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
</head>
<body class="sp">
<header class="top">
  <div class="wrap top-row">
    <a class="logo" href="/" aria-label="Comparezo home">
      <img class="logo-pic" src="/zoe.jpg" alt="" width="44" height="44">
      <span class="wm" aria-hidden="true"><span class="wm-c">Compare</span><span class="wm-st"><span class="wm-z">zo</span><span class="wm-e">E</span></span></span>
    </a>
    <nav class="tabs" aria-label="Sections">
      <a href="/stores/">Stores</a>
      <a href="/deals/">Categories</a>
      <a href="/compare/">Compare stores</a>
      <a href="/price/">Prices</a>
      <a href="/guides/">Guides</a>
      <a href="${appLink || '/#deals'}">Open Comparezo</a>
    </nav>
  </div>
</header>
<main class="wrap sp-main">
${crumbs(crumb)}
${body}
</main>
<footer><div class="wrap foot">Comparezo. Comparezo may earn a commission when you buy through store links, at no extra cost to you. Deals are checked every day; a store can end an offer early. · <a href="/stores/">All stores</a> · <a href="/deals/">All categories</a> · <a href="/compare/">Store comparisons</a> · <a href="/guides/">Shopping guides</a> · <a href="/about/">About</a> · <a href="/contact/">Contact</a> · <a href="/privacy/">Privacy policy</a> · <a href="https://www.instagram.com/giazonest/" target="_blank" rel="noopener me">Instagram</a> · <a href="https://www.facebook.com/giazonest" target="_blank" rel="noopener me">Facebook</a> · <a href="https://www.youtube.com/@GiaZoNest" target="_blank" rel="noopener me">YouTube</a></div></footer>
</body>
</html>
`;
}
/* ---------- the text that makes each store and category page its own (scripts/seo-content.js) ---------- */
// Google skips pages that are only a list of deals, so each page also gets an "About" part, a sale
// calendar, tips and FAQs. Hand-written where seo-content.js has an entry, made from the live deals where not.
const aboutSec = (heading, paras, facts = []) => `<section class="sp-sec"><h2>${esc(heading)}</h2><div class="sp-about"><div>${paras.map(p => `<p>${esc(p)}</p>`).join('')}</div>`
  + (facts.length ? `<dl class="sp-facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : '') + '</div></section>';
const salesSec = (heading, rows) => (rows && rows.length ? `<section class="sp-sec"><h2>${esc(heading)}</h2><div class="sp-cal">${rows.map(([when, name, what]) => `<div><span class="m">${esc(when)}</span><span class="n">${esc(name)}</span><span class="d">${esc(what)}</span></div>`).join('')}</div>`
  + '<p class="sub">Dates move a little each year. Sale deals show on this page as soon as they go live.</p></section>' : '');
const tipsSec = (heading, tips) => (tips && tips.length ? `<section class="sp-sec"><h2>${esc(heading)}</h2><ul class="sp-tips">${tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul></section>` : '');
const stepsSec = (heading, steps) => `<section class="sp-sec"><h2>${esc(heading)}</h2><ol class="sp-steps">${steps.map(([b, t]) => `<li><b>${esc(b)}</b>${esc(t)}</li>`).join('')}</ol></section>`;
const faqSec = (heading, faq) => `<section class="sp-sec sp-faq"><h2>${esc(heading)}</h2>${faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('')}</section>`;
const linkList = items =>`<ul class="sp-links">${items.map(([name, href, note]) => `<li><a href="${href}">${esc(name)}</a>${note ? ` <span class="sub">${esc(note)}</span>` : ''}</li>`).join('')}</ul>`;
// The "All …" link under each home-page group: a button, so it stands apart from the item links.
const allLink = (label, href) => `<p class="sp-all"><a class="sp-all-btn" href="${href}">${esc(label)} <span aria-hidden="true">→</span></a></p>`;
const grid = list => `<div class="lgrid">${list.map(dealCard).join('')}</div>`;

/* ---------- WhatsApp share links for a store ---------- */
// /s/jockey/ is the link the owner sends to customers. WhatsApp (and Facebook, Telegram…) read the page's
// og: tags for the preview, so each store gets its own title, text and picture; a shopper who taps it is sent
// straight to that store's deals in the app (/#deals/store/jockey). A "#" link can't do this on its own:
// everything after # is ignored by link previews, so it always showed the home page.
// The pages are noindex and left out of sitemap.xml: they are for sharing, /stores/<store>/ is for Google.
// Every store with at least one live deal gets one (no 3-deal minimum), and /s/index.html answers for any
// other /s/... link (firebase.json rewrite), so a link shared before a store's last deal ended still opens the app.
const shareTarget = key => `/?utm_source=whatsapp&utm_medium=share&utm_campaign=store${key ? `#deals/store/${key}` : '#deals'}`;
// /s/index.html: works out the store from the address (/s/jockey/ → #deals/store/jockey).
const SHARE_FALLBACK = String.raw`var m = location.pathname.match(/^\/s\/([a-z0-9-]+)\/?$/); location.replace('/?utm_source=whatsapp&utm_medium=share&utm_campaign=store' + (m ? '#deals/store/' + m[1] : '#deals'));`;
function sharePage({ key, title, description, image, alt }) {
  const url = `${SITE}/s/${key ? key + '/' : ''}`;
  const to = shareTarget(key);
  return `<!doctype html>
<html lang="en-IN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="robots" content="noindex, follow">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Comparezo">
<meta property="og:locale" content="en_IN">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="${esc(image)}">
${image === `${SITE}/og-image.png` ? '<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n' : ''}<meta property="og:image:alt" content="${esc(alt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${esc(image)}">
<meta name="theme-color" content="#0f5a4f">
<link rel="icon" type="image/svg+xml" href="/logo.svg">
<script>${key ? `location.replace(${JSON.stringify(to)});` : SHARE_FALLBACK}</script>
<style>body{font:16px/1.5 system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;background:#f6f4ee;color:#14201d;text-align:center}a{color:#0f5a4f;font-weight:700}</style>
</head>
<body><p>Opening Comparezo…<br><a href="${esc(to)}">Tap here if it doesn't open</a></p></body>
</html>
`;
}
function sharePages(live, names = {}, day = indiaDate()) {
  const by = new Map();
  for (const d of live) {
    const key = slug(d.store);   // the app's #deals/store/<key> (CzCat.slug of the store's feed name)
    if (!key) continue;
    if (!by.has(key)) by.set(key, { name: names[d.store] || d.store, deals: [] });
    by.get(key).deals.push(d);
  }
  const files = {};
  for (const [key, s] of by) {
    const list = s.deals.sort(byScore);
    const pct = Math.max(0, ...list.map(dealPct));
    const codes = list.filter(d => d.code).length;
    const n = list.length;
    // The picture: a deal photo if there is one, else the store's logo, else the Comparezo card.
    const pic = list.find(d => /^https:\/\//.test(d.image || '') && d.imageKind !== 'logo') || list.find(d => /^https:\/\//.test(d.image || ''));
    const title = `${s.name}: ${plural(n, 'deal')}${pct ? `, up to ${pct}% off` : ''} | Comparezo`;
    const description = clip(`All of today's ${s.name} offers in one place${codes ? `, ${plural(codes, 'coupon code')} included` : ''}. Best right now: ${list[0].title}. `
      + `Checked ${day.long}.`, 200);
    files[`s/${key}/index.html`] = sharePage({ key, title, description, image: pic ? pic.image : `${SITE}/og-image.png`, alt: pic ? `${s.name} deal: ${clip(pic.title, 90)}` : `${s.name} deals on Comparezo` });
  }
  files['s/index.html'] = sharePage({ key: '', title: 'Store deals on Comparezo', description: "Today's coupons and offers from Indian stores, checked every day.",
    image: `${SITE}/og-image.png`, alt: 'Comparezo: compare store deals before you buy' });
  return files;
}

/* ---------- the pages ---------- */
// deals: the /api/deals list. categories: the /api/categories tree (only used for sub-category order).
// pairs: [["Myntra", "Ajio"], …] from compare-pairs.json. Returns { files: { "stores/myntra/index.html": html }, urls }.
// names: { "Gonoise": "Noise" } from compare-pairs.json: the name shoppers search for, used in titles and headings.
// The page address and the app link stay on the feed's name, so links that already exist keep working.
function buildPages({ deals, categories = [], pairs = [], names = {}, prices = [], guides = loadGuides(), now = new Date() }) {
  const day = indiaDate(now);
  // Feeds send stray spaces ("DBCLIQ20  ", " Get GPS…"), so names, titles and codes are trimmed first.
  const live = (deals || []).filter(d => d && d.url)
    .map(d => ({ ...d, title: String(d.title || '').trim(), store: String(d.store || '').trim(), code: String(d.code || '').trim() || null }))
    .filter(d => d.title && !(d.endsAt && String(d.endsAt).slice(0, 10) < day.iso));
  const files = {};
  const urls = [];
  // lastmod: the day the page's content is from (today, or the day a price was checked); null for pages that don't change daily.
  const add = (urlPath, html, priority, lastmod = day.iso) => { files[urlPath.slice(1) + 'index.html'] = html; urls.push({ loc: SITE + urlPath, priority, lastmod }); };

  /* about, contact, privacy policy (scripts/info-pages.js) */
  for (const p of INFO_PAGES) add(p.urlPath, page({ urlPath: p.urlPath, title: p.title, description: p.description, crumb: [['Comparezo', '/'], [p.name, p.urlPath]], body: p.body,
    type: { '/about/': 'AboutPage', '/contact/': 'ContactPage' }[p.urlPath] || 'WebPage' }), 0.3, null);

  /* guides: original articles from content/guides/*.md (scripts/guides.js) */
  const longDate = iso => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  for (const g of guides) {
    const urlPath = `/guides/${g.slug}/`;
    const others = guides.filter(o => o !== g).slice(0, 5);
    const article = { '@type': 'Article', headline: g.title, description: g.description, datePublished: g.date, dateModified: g.updated,
      author: { '@type': g.author === 'Comparezo team' ? 'Organization' : 'Person', name: g.author }, publisher: { '@type': 'Organization', name: 'Comparezo', url: SITE + '/', sameAs: ['https://www.instagram.com/giazonest/', 'https://www.facebook.com/giazonest', 'https://www.youtube.com/@GiaZoNest'] },
      mainEntityOfPage: SITE + urlPath, image: SITE + '/og-image.png' };
    add(urlPath, page({ urlPath, title: mkTitle(g.title), description: g.description, crumb: [['Comparezo', '/'], ['Guides', '/guides/'], [g.title, urlPath]], ld: article, modified: g.updated,
      body: `<article class="sp-guide"><h1>${esc(g.title)}</h1>
<p class="sub guide-meta">By ${esc(g.author)} · ${g.updated !== g.date ? `Updated ${longDate(g.updated)}` : longDate(g.date)} · ${g.minutes} min read</p>
<div class="guide-body">
${g.html}
</div></article>
${others.length ? `<section class="sp-sec"><h2>More shopping guides</h2>${linkList(others.map(o => [o.title, `/guides/${o.slug}/`, `${o.minutes} min read`]))}</section>` : ''}` }), 0.7, g.updated);
  }
  if (guides.length) add('/guides/', page({ urlPath: '/guides/', type: 'CollectionPage', title: mkTitle('Shopping Guides: Save More When You Shop Online in India'),
    description: 'Practical guides from Comparezo: how to spot a real deal, stack coupons and bank offers, and get the best price when you shop online in India.',
    crumb: [['Comparezo', '/'], ['Guides', '/guides/']], modified: guides[0].updated,
    body: `<h1>Shopping guides</h1>
<p class="lede">Practical, no-nonsense advice for buying online in India: how to tell a real deal from a fake discount, how coupons and bank offers work together, and how we check the deals on Comparezo.</p>
<section class="sp-sec">${guides.map(g => `<div class="guide-card"><h2><a href="/guides/${g.slug}/">${esc(g.title)}</a></h2><p>${esc(g.description)}</p><p class="sub">${longDate(g.date)} · ${g.minutes} min read</p></div>`).join('\n')}</section>` }), 0.8, guides[0].updated);

  /* stores */
  const storeDeals = new Map();
  for (const d of live) if (d.store) { const k = storeSlug(d.store); if (!storeDeals.has(k)) storeDeals.set(k, { name: names[d.store] || d.store, feed: d.store, deals: [] }); storeDeals.get(k).deals.push(d); }
  const stores = [...storeDeals].map(([key, s]) => ({ key, ...s, deals: s.deals.sort(byScore) })).filter(s => s.key && s.deals.length >= MIN_DEALS);
  const storeByKey = new Map(stores.map(s => [s.key, s]));
  // compare-pairs.json may use either name ("Gonoise" or "Noise").
  const storeByName = n => storeByKey.get(storeSlug(n)) || stores.find(s => storeSlug(s.name) === storeSlug(n));
  const popular = [...stores].sort((x, y) => y.deals.length - x.deals.length || x.name.localeCompare(y.name));
  const storeCats = s => tally(s.deals.map(d => (d.category && d.category !== WHOLE ? d.category : null))).map(([c]) => c);

  /* comparisons (both stores need their own page) */
  const comps = [];
  const seen = new Set();
  for (const [a, b] of pairs) {
    const A = storeByName(a), B = storeByName(b);
    if (!A || !B || A === B) continue;
    const key = `${A.key}-vs-${B.key}`;
    if (seen.has(key) || seen.has(`${B.key}-vs-${A.key}`)) continue;
    seen.add(key);
    comps.push({ key, A, B });
  }
  const compsOf = s => comps.filter(c => c.A === s || c.B === s);

  /* categories and sub-categories */
  const catOrder = new Map((categories || []).map((c, i) => [c.name, { i, subs: (c.subcategories || []).map(x => x.name) }]));
  const catMap = new Map();
  for (const d of live) {
    if (!d.category || d.category === WHOLE) continue;
    if (!catMap.has(d.category)) catMap.set(d.category, { name: d.category, key: slug(d.category), deals: [], subs: new Map() });
    const c = catMap.get(d.category);
    c.deals.push(d);
    if (d.subCategory && d.subCategory !== 'Other') { if (!c.subs.has(d.subCategory)) c.subs.set(d.subCategory, []); c.subs.get(d.subCategory).push(d); }
  }
  const cats = [...catMap.values()].filter(c => c.key && c.deals.length >= MIN_DEALS)
    .sort((x, y) => ((catOrder.get(x.name) || { i: 999 }).i - (catOrder.get(y.name) || { i: 999 }).i) || x.name.localeCompare(y.name));
  for (const c of cats) {
    c.deals.sort(byScore);
    const order = (catOrder.get(c.name) || { subs: [] }).subs;
    c.subList = [...c.subs].filter(([, l]) => l.length >= MIN_DEALS).map(([name, l]) => ({ name, key: slug(name), deals: l.sort(byScore) }))
      .sort((x, y) => (order.indexOf(x.name) + 1 || 999) - (order.indexOf(y.name) + 1 || 999) || x.name.localeCompare(y.name));
  }
  const catByName = new Map(cats.map(c => [c.name, c]));

  const facts = list => {
    const best = list[0];
    const codes = list.filter(d => d.code);
    const pct = Math.max(0, ...list.map(dealPct));
    return { best, codes, pct, bestLabel: best ? offLabel(best) : '' };
  };

  /* store pages */
  for (const s of stores) {
    const f = facts(s.deals);
    const sc = storeCats(s);
    const urlPath = `/stores/${s.key}/`;
    // Shoppers search "<store> coupon code" and "<store> coupon code today" most, then "<store> offers".
    const kw = f.codes.length ? 'Coupon Code' : 'Offers';
    const title = fitTitle(f.pct && `${s.name} ${kw} Today: Up to ${f.pct}% Off, ${day.month}`, `${s.name} ${kw} Today, ${day.month}`,
      `${s.name} ${kw}s, ${day.month}`, `${s.name} ${kw}s`);
    const description = clip(`${plural(s.deals.length, 'live deal')} and ${plural(f.codes.length, 'coupon code')} for ${s.name}, checked ${day.long}.`
      + (f.pct ? ` Save up to ${f.pct}% today.` : '') + ` Compare ${s.name} with other Indian stores on Comparezo.`, 160);
    const intro = `Comparezo found <b>${plural(s.deals.length, 'live deal')}</b> for ${esc(s.name)} on ${esc(day.long)}`
      + (f.codes.length ? `, ${f.codes.length === s.deals.length ? 'all' : f.codes.length} with a coupon code` : ', none of which need a coupon code')
      + (f.pct ? `. The biggest discount right now is <b>up to ${f.pct}% off</b>` : '')
      + (sc.length ? `, across ${esc(listWords(sc.slice(0, 3)))}` : '') + '.';
    // Stores sharing this store's main category, topped up with the biggest stores when there are few.
    const related = stores.filter(o => o !== s && sc.length && storeCats(o).includes(sc[0])).sort((x, y) => y.deals.length - x.deals.length).slice(0, 8);
    for (const o of popular) { if (related.length >= 8) break; if (o !== s && !related.includes(o)) related.push(o); }
    const text = CONTENT.STORES[s.key] || {};
    const firstOrder = s.deals.filter(d => /first (order|purchase)|new (user|customer)/i.test(`${d.title} ${d.description || ''}`));
    const faq = [
      [`Does ${s.name} have a coupon code today?`, f.codes.length
        ? `Yes. ${plural(f.codes.length, 'deal')} on this page ${f.codes.length === 1 ? 'has a code' : 'have codes'}, for example ${f.codes[0].code} for “${clip(f.codes[0].title, 80)}”. Copy the code and enter it at ${s.name}'s checkout.`
        : `Not today. The ${s.name} deals on this page apply without a code: the price drops when you open the deal.`],
      [`What is the best ${s.name} deal right now?`, `“${clip(f.best.title, 110)}”${f.bestLabel ? ` (${f.bestLabel})` : ''}. Deals are sorted by the size of the discount, biggest first.`],
      // "<store> coupon code for first order / new user" is the next most searched question.
      ...(firstOrder.length ? [[`Is there a ${s.name} coupon code for the first order or new users?`,
        `Yes, ${plural(firstOrder.length, 'deal')} on this page ${firstOrder.length === 1 ? 'is' : 'are'} for new customers, for example “${clip(firstOrder[0].title, 90)}”${firstOrder[0].code ? ` with code ${firstOrder[0].code}` : ''}.`]] : []),
      [`How often are these ${s.name} offers updated?`, `Every day. This page was last updated on ${day.long}. Stores can end an offer early, so check the final price on ${s.name} before you pay.`],
      ...(text.faq || []),
      ...(f.codes.length ? [[`Why is my ${s.name} coupon code not working?`, `The usual reasons are a cart below the code's minimum order value, items the code leaves out, or a code that is only for new users. Check the deal's details on this page, then try another code from the list.`]] : []),
    ];
    // Without hand-written text, the "About" part is made from today's deals: what they're on, how many need a code, when they end.
    const subs = tally(s.deals.map(d => d.subCategory && d.subCategory !== 'Other' ? d.subCategory : null)).map(([x]) => x);
    const endSoon = s.deals.filter(d => d.endsAt && String(d.endsAt).slice(0, 10) <= new Date(now.getTime() + 7 * 864e5).toISOString().slice(0, 10)).length;
    const about = text.about || [`Comparezo checks ${s.name}'s offers every day and lists only the ones that are still live. `
      + (subs.length || sc.length ? `Today's ${s.name} deals are mostly on ${listWords((subs.length ? subs : sc).slice(0, 3)).toLowerCase()}. ` : '')
      + (f.codes.length ? `${f.codes.length === s.deals.length ? 'Every deal' : plural(f.codes.length, 'deal')} ${f.codes.length === 1 ? 'needs' : 'need'} a coupon code at checkout, and the rest apply when you open the deal.` : `None of them need a coupon code: the discount shows when you open the deal.`)
      + (endSoon ? ` ${plural(endSoon, 'offer')} ${endSoon === 1 ? 'ends' : 'end'} within a week.` : '')];
    const aboutFacts = text.facts || [['Live deals', String(s.deals.length)], ['With a code', String(f.codes.length)], ...(f.pct ? [['Biggest discount', `${f.pct}% off`]] : []), ...(sc.length ? [['Main category', sc[0]]] : [])];
    const ex = f.codes[0];
    const steps = ex
      ? [['Copy the code', `Pick a deal with a code on this page, like ${ex.code}, and copy it.`], ['Fill your cart', `Open the deal and add items on ${s.name}. Check the deal's minimum order value.`],
        ['Apply at checkout', `Paste the code in the coupon or promo code box at ${s.name}'s checkout.`], ['Check the price', 'The discount shows in the price details before you pay.']]
      : [['Open the deal', `Tap "Get deal" to go to the offer on ${s.name}.`], ['Shop as usual', 'The discount is already in the price, with no code to type.'], ['Check the price', 'Look at the final price, with delivery, before you pay.']];
    const tips = text.tips || [`Check the minimum order value and the end date of a ${s.name} deal before you fill your cart.`,
      'Look for a bank card or wallet offer at checkout: it can often be added on top of a coupon.',
      ...(related.length ? [`Compare the same item at ${related[0].name} before you pay.`] : [])];
    const body = `<section class="hero sp-hero"><div class="eyebrow">Store coupons · updated ${esc(day.long)}</div>
<h1>${esc(s.name)} ${f.codes.length ? 'coupon codes and offers' : 'offers and deals'} today</h1>
<p class="lede">${intro}</p>
<p class="store-share"><a class="btn btn-ghost" href="/#deals/store/${slug(s.feed)}">See ${esc(s.name)} in Comparezo</a>
<a class="wa-btn" href="https://wa.me/?text=${encodeURIComponent(`${s.name} deals on Comparezo: ${plural(s.deals.length, 'offer')}${f.pct ? `, up to ${f.pct}% off` : ''}. See them all here:\n${SITE}/s/${slug(s.feed)}/`)}" target="_blank" rel="noopener">Share on WhatsApp</a></p></section>
${grid(s.deals)}
${aboutSec(text.about ? `About ${s.name}` : `About ${s.name} deals`, about, aboutFacts)}
${stepsSec(ex ? `How to use a ${s.name} coupon code` : `How to get these ${s.name} offers`, steps)}
${salesSec(`When ${s.name} has its biggest sales`, text.sales)}
${tipsSec(`Tips to save more on ${s.name}`, tips)}
${compsOf(s).length ? `<section class="sp-sec"><h2>Compare ${esc(s.name)} with other stores</h2>${linkList(compsOf(s).map(c => [`${c.A.name} vs ${c.B.name}`, `/compare/${c.key}/`]))}</section>` : ''}
${related.length ? `<section class="sp-sec"><h2>${sc.length ? `Stores like ${esc(s.name)}` : 'Popular stores'}</h2>${linkList(related.map(o => [o.name, `/stores/${o.key}/`, plural(o.deals.length, 'deal')]))}</section>` : ''}
${sc.filter(c => catByName.has(c)).length ? `<section class="sp-sec"><h2>Browse by category</h2>${linkList(sc.filter(c => catByName.has(c)).map(c => [`${c} deals`, `/deals/${catByName.get(c).key}/`]))}</section>` : ''}
${faqSec(`${s.name} offers: common questions`, faq)}`;
    add(urlPath, page({ urlPath, title, description, body, appLink: `/#deals/store/${slug(s.feed)}`,
      type: 'CollectionPage', modified: day.iso, ld: [dealListLd(`${s.name} deals and coupon codes`, s.deals), faqLd(faq)],
      crumb: [['Comparezo', '/'], ['Stores', '/stores/'], [s.name, urlPath]] }), 0.8);
  }

  /* category and sub-category pages */
  // Category searches are "<category> offers" and "<category> offers today".
  const catTitle = (name, pct) => fitTitle(pct && `${name} Offers Today: Up to ${pct}% Off, ${day.month}`, `${name} Offers Today, ${day.month}`, `${name} Offers and Deals`);
  // text: the category's entry in seo-content.js (main categories only, so sub-category pages don't repeat it).
  const catBody = ({ name, parent, list, subs, urlPath, appLink, text = {} }) => {
    const f = facts(list);
    const st = tally(list.map(d => d.store)).map(([n]) => storeByKey.get(storeSlug(n))).filter(Boolean);
    const topStores = tally(list.map(d => d.store)).slice(0, 4).map(([n]) => n);
    const lname = name.toLowerCase();
    const intro = `Comparezo found <b>${plural(list.length, 'live deal')}</b> on ${esc(lname)} on ${esc(day.long)}`
      + (topStores.length ? ` from ${esc(listWords(topStores))}${tally(list.map(d => d.store)).length > 4 ? ' and more' : ''}` : '')
      + (f.pct ? `, with discounts of <b>up to ${f.pct}% off</b>` : '') + (f.codes.length ? ` and ${plural(f.codes.length, 'coupon code')}` : '') + '.';
    // Each store's deals in this category today: count, top discount, best deal.
    const here = st.slice(0, 8).map(o => { const l = list.filter(d => storeSlug(d.store) === o.key); return { o, l, fx: facts(l) }; });
    const blurb = o => (text.stores || {})[o.feed] || (text.stores || {})[o.name];
    const storeCards = here.length >= 2 ? `<section class="sp-sec"><h2>Which store is best for ${esc(lname)} deals?</h2><div class="sp-stores">${here.map(({ o, l, fx }) => `<article><h3><a href="/stores/${o.key}/">${esc(o.name)}</a></h3>`
      + `<p>${esc(blurb(o) || `Best deal today: ${clip(fx.best.title, 90)}.`)}</p><span class="sub">${plural(l.length, 'deal')} today${fx.pct ? `, up to ${fx.pct}% off` : ''}${fx.codes.length ? `, ${plural(fx.codes.length, 'code')}` : ''}</span></article>`).join('')}</div></section>` : '';
    const lead = here[0];
    const about = text.about || [`Comparezo checks ${plural(st.length, 'store')} for ${lname} deals every day and lists only the offers that are still live. `
      + (lead ? `Today ${lead.o.name} has the most, with ${plural(lead.l.length, 'deal')}` + (here[1] ? `, followed by ${here[1].o.name} with ${here[1].l.length}` : '') + '. ' : '')
      + (f.pct ? `The biggest discount is ${f.pct}% off, on “${clip(f.best.title, 90)}”` + (f.best.store ? ` at ${f.best.store}` : '') + '. ' : '')
      + (f.codes.length ? `${plural(f.codes.length, 'deal')} ${f.codes.length === 1 ? 'needs a coupon code' : 'need a coupon code'}; the rest apply when you open the deal.` : 'None of them need a coupon code.')];
    const aboutFacts = text.facts || [['Live deals', String(list.length)], ['Stores', String(st.length)], ['With a code', String(f.codes.length)], ...(f.pct ? [['Biggest discount', `${f.pct}% off`]] : [])];
    const faq = [
      ...(lead ? [[`Which store has the most ${lname} deals today?`, `${lead.o.name}, with ${plural(lead.l.length, 'live deal')} on ${lname} on ${day.long}` + (here[1] ? `, then ${here[1].o.name} with ${here[1].l.length}` : '') + '.']] : []),
      [`Are there coupon codes for ${lname} today?`, f.codes.length
        ? `Yes, ${plural(f.codes.length, 'deal')} on this page ${f.codes.length === 1 ? 'has a code' : 'have codes'}, for example ${f.codes[0].code} at ${f.codes[0].store || 'the store'}. The other deals apply without a code.`
        : `Not today. The ${lname} deals on this page apply without a code: the price drops when you open the deal.`],
      ...(text.faq || []),
      [`How often are these ${lname} offers updated?`, `Every day. This page was last updated on ${day.long}, and offers that have ended are removed.`],
    ];
    const body = `<section class="hero sp-hero"><div class="eyebrow">${parent ? esc(parent) + ' · ' : ''}updated ${esc(day.long)}</div>
<h1>${esc(name)} offers and deals today</h1>
<p class="lede">${intro}</p>
<p><a class="btn btn-ghost" href="${appLink}">See ${esc(name)} in Comparezo</a></p></section>
${subs && subs.length ? `<div class="chips sp-chips">${subs.map(x => `<a class="chip" href="${urlPath}${x.key}/">${esc(x.name)} <span class="n">${x.deals.length}</span></a>`).join('')}</div>` : ''}
${grid(list)}
${aboutSec(text.about ? `Shopping for ${lname} online in India` : `About these ${lname} deals`, about, aboutFacts)}
${storeCards}
${salesSec(`When the big ${lname} sales happen`, text.sales)}
${tipsSec(`How to get the best ${lname} deal`, text.tips)}
${st.length ? `<section class="sp-sec"><h2>Stores with ${esc(lname)} deals</h2>${linkList(st.slice(0, 16).map(o => [o.name, `/stores/${o.key}/`, plural(o.deals.length, 'deal')]))}</section>` : ''}
${faqSec(`${name} offers: common questions`, faq)}`;
    return { body, faq };
  };
  for (const c of cats) {
    const urlPath = `/deals/${c.key}/`;
    const f = facts(c.deals);
    const title = catTitle(c.name, f.pct);
    const description = clip(`${plural(c.deals.length, 'live deal')} on ${c.name.toLowerCase()} from Indian stores, checked ${day.long}.${f.pct ? ` Save up to ${f.pct}%.` : ''} Compare stores side by side on Comparezo.`, 160);
    const cb = catBody({ name: c.name, list: c.deals, subs: c.subList, urlPath, appLink: `/#deals/${c.key}`, text: CONTENT.CATEGORIES[c.name] });
    add(urlPath, page({ urlPath, title, description, appLink: `/#deals/${c.key}`,
      type: 'CollectionPage', modified: day.iso, ld: [dealListLd(`${c.name} deals`, c.deals), faqLd(cb.faq)], body: cb.body,
      crumb: [['Comparezo', '/'], ['Categories', '/deals/'], [c.name, urlPath]] }), 0.7);
    for (const x of c.subList) {
      const subPath = `${urlPath}${x.key}/`;
      const fx = facts(x.deals);
      const xb = catBody({ name: x.name, parent: c.name, list: x.deals, urlPath: subPath, appLink: `/#deals/${c.key}/${x.key}` });
      add(subPath, page({ urlPath: subPath, appLink: `/#deals/${c.key}/${x.key}`,
        type: 'CollectionPage', modified: day.iso, ld: [dealListLd(`${x.name} deals`, x.deals), faqLd(xb.faq)], body: xb.body,
        title: catTitle(x.name, fx.pct),
        description: clip(`${plural(x.deals.length, 'live deal')} on ${x.name.toLowerCase()} (${c.name}), checked ${day.long}.${fx.pct ? ` Save up to ${fx.pct}%.` : ''} Compare Indian stores on Comparezo.`, 160),
        crumb: [['Comparezo', '/'], ['Categories', '/deals/'], [c.name, urlPath], [x.name, subPath]] }), 0.6);
    }
  }

  /* comparison pages */
  for (const { key, A, B } of comps) {
    const urlPath = `/compare/${key}/`;
    const fa = facts(A.deals), fb = facts(B.deals);
    const row = (label, a, b) => `<tr><th scope="row">${esc(label)}</th><td>${a}</td><td>${b}</td></tr>`;
    const better = (x, y) => (x > y ? 'A' : y > x ? 'B' : '');
    const lines = [];
    const w1 = better(fa.pct, fb.pct);
    if (w1) lines.push(`${w1 === 'A' ? A.name : B.name} has the bigger discount (up to ${Math.max(fa.pct, fb.pct)}% off)`);
    const w2 = better(fa.codes.length, fb.codes.length);
    if (w2) lines.push(`${w2 === 'A' ? A.name : B.name} has more coupon codes (${Math.max(fa.codes.length, fb.codes.length)})`);
    const w3 = better(A.deals.length, B.deals.length);
    if (w3) lines.push(`${w3 === 'A' ? A.name : B.name} has more live deals (${Math.max(A.deals.length, B.deals.length)})`);
    const verdict = lines.length ? `Today, ${listWords(lines)}.` : `Today ${A.name} and ${B.name} are level: the same number of deals, codes and the same top discount.`;
    const shared = storeCats(A).filter(c => storeCats(B).includes(c));
    // Shoppers add "which is better" to almost every "<a> vs <b>" search.
    const title = fitTitle(`${A.name} vs ${B.name}: Which Is Better for Deals? ${day.month}`, `${A.name} vs ${B.name}: Which Is Better? ${day.month}`,
      `${A.name} vs ${B.name}: Which Is Better?`);
    const description = clip(`${A.name} vs ${B.name} on ${day.long}: ${A.deals.length} vs ${B.deals.length} live deals, top discounts of ${fa.pct || 0}% and ${fb.pct || 0}%, and every coupon code side by side.`, 160);
    const col = (s, f) => `<section class="sp-col"><h2>${esc(s.name)} deals</h2>${grid(s.deals.slice(0, 12))}${s.deals.length > 12 ? `<p><a href="/stores/${s.key}/">All ${plural(s.deals.length, `${s.name} deal`)}</a></p>` : `<p><a href="/stores/${s.key}/">More about ${esc(s.name)} offers</a></p>`}</section>`;
    const body = `<section class="hero sp-hero"><div class="eyebrow">Store comparison · updated ${esc(day.long)}</div>
<h1>${esc(A.name)} vs ${esc(B.name)}: which is better for deals today?</h1>
<p class="lede"><b>${esc(verdict)}</b>${shared.length ? ` Both stores have deals on ${esc(listWords(shared.slice(0, 3)).toLowerCase())}.` : ''}</p></section>
<div class="panel pad sp-table"><table class="top-table"><thead><tr><th></th><th scope="col"><a href="/stores/${A.key}/">${esc(A.name)}</a></th><th scope="col"><a href="/stores/${B.key}/">${esc(B.name)}</a></th></tr></thead><tbody>
${row('Live deals', A.deals.length, B.deals.length)}
${row('Coupon codes', fa.codes.length, fb.codes.length)}
${row('Biggest discount', fa.pct ? `up to ${fa.pct}% off` : '–', fb.pct ? `up to ${fb.pct}% off` : '–')}
${row('Best deal', esc(clip(fa.best.title, 70)), esc(clip(fb.best.title, 70)))}
${row('Categories', esc(listWords(storeCats(A).slice(0, 3))) || '–', esc(listWords(storeCats(B).slice(0, 3))) || '–')}
</tbody></table></div>
<div class="sp-cols">${col(A, fa)}${col(B, fb)}</div>
<section class="sp-sec"><h2>More comparisons</h2>${linkList(comps.filter(c => c.key !== key).slice(0, 10).map(c => [`${c.A.name} vs ${c.B.name}`, `/compare/${c.key}/`]))}</section>`;
    add(urlPath, page({ urlPath, title, description, body, appLink: '/#compare', modified: day.iso,
      crumb: [['Comparezo', '/'], ['Compare stores', '/compare/'], [`${A.name} vs ${B.name}`, urlPath]] }), 0.7);
  }

  /* hubs */
  const letters = new Map();
  for (const s of [...stores].sort((x, y) => x.name.localeCompare(y.name, 'en', { sensitivity: 'base' }))) {
    const L = /^[a-z]/i.test(s.name) ? s.name[0].toUpperCase() : '#';
    if (!letters.has(L)) letters.set(L, []);
    letters.get(L).push(s);
  }
  add('/stores/', page({ urlPath: '/stores/', type: 'CollectionPage', modified: day.iso, title: mkTitle(`All Stores: Coupons and Deals, ${day.month}`),
    description: clip(`Coupons and deals from ${stores.length} Indian online stores, including ${listWords([...stores].sort((x, y) => y.deals.length - x.deals.length).slice(0, 4).map(s => s.name))}. Updated ${day.long}.`, 160),
    crumb: [['Comparezo', '/'], ['Stores', '/stores/']],
    body: `<section class="hero sp-hero"><div class="eyebrow">updated ${esc(day.long)}</div><h1>Coupons and deals by store</h1>
<p class="lede">Pick a store to see all of its live deals and coupon codes, sorted by the biggest discount. ${plural(stores.length, 'store')} have deals today.</p></section>
${[...letters].map(([L, list]) => `<section class="sp-sec"><h2>${esc(L)}</h2>${linkList(list.map(s => [s.name, `/stores/${s.key}/`, plural(s.deals.length, 'deal')]))}</section>`).join('')}` }), 0.9);
  add('/deals/', page({ urlPath: '/deals/', type: 'CollectionPage', modified: day.iso, title: mkTitle(`Deals by Category, ${day.month}`),
    description: clip(`Today's deals and coupons from Indian stores, by category: ${listWords(cats.slice(0, 5).map(c => c.name.toLowerCase()))} and more. Updated ${day.long}.`, 160),
    crumb: [['Comparezo', '/'], ['Categories', '/deals/']],
    body: `<section class="hero sp-hero"><div class="eyebrow">updated ${esc(day.long)}</div><h1>Deals by category</h1>
<p class="lede">Every category's live deals from Indian online stores, biggest discount first.</p></section>
${cats.map(c => `<section class="sp-sec"><h2><a href="/deals/${c.key}/">${esc(c.name)}</a> <span class="sub">${plural(c.deals.length, 'deal')}</span></h2>${c.subList.length ? linkList(c.subList.map(x => [x.name, `/deals/${c.key}/${x.key}/`, plural(x.deals.length, 'deal')])) : ''}</section>`).join('')}` }), 0.9);
  if (comps.length) add('/compare/', page({ urlPath: '/compare/', type: 'CollectionPage', modified: day.iso, title: mkTitle(`Compare Stores: Which Has Better Deals?`),
    description: clip(`Side-by-side deal comparisons of Indian stores, like ${listWords(comps.slice(0, 3).map(c => `${c.A.name} vs ${c.B.name}`))}. Updated ${day.long}.`, 160),
    crumb: [['Comparezo', '/'], ['Compare stores', '/compare/']],
    body: `<section class="hero sp-hero"><div class="eyebrow">updated ${esc(day.long)}</div><h1>Compare stores' deals</h1>
<p class="lede">Which store gives you more today? Each comparison puts two stores' live deals, coupon codes and top discounts side by side.</p></section>
<section class="sp-sec">${linkList(comps.map(c => [`${c.A.name} vs ${c.B.name}`, `/compare/${c.key}/`]))}</section>` }), 0.8);

  /* price pages: /price/<product>/ from the products shoppers searched in "Compare prices for any product" */
  // Shoppers search "<product> price" and "<product> price in India" most, then "<product> lowest price".
  const priceList = [];
  const priceSeen = new Set();
  for (const p of prices || []) {
    const key = slug(p.q);
    const rows = (p.results || []).filter(x => x && x.store && Number(x.price) > 0);
    const nStores = new Set(rows.map(x => x.store.toLowerCase())).size;
    if (!key || priceSeen.has(key) || nStores < MIN_DEALS) continue;
    priceSeen.add(key);
    const exact = rows.filter(x => x.match === 'exact');
    const best = rows.find(x => x.id === p.best) || [...(exact.length ? exact : rows)].sort((a, b) => a.price - b.price)[0];
    priceList.push({ key, name: productName(p.q), q: p.q, apiKey: p.key, rows: [...rows].sort((a, b) => (a.match === 'exact' ? 0 : 1) - (b.match === 'exact' ? 0 : 1) || a.price - b.price),
      best, nStores, checked: String(p.checkedAt || '').slice(0, 10) || day.iso, hits: p.hits || 0 });
  }
  for (const P of priceList) {
    const urlPath = `/price/${P.key}/`;
    const lo = Math.min(...P.rows.map(x => x.price)), hi = Math.max(...P.rows.map(x => x.price));
    const exactRows = P.rows.filter(x => x.match === 'exact');
    const spread = exactRows.length > 1 ? Math.max(...exactRows.map(x => x.price)) - Math.min(...exactRows.map(x => x.price)) : 0;
    const checkedLong = fmtDay(P.checked) + ' ' + P.checked.slice(0, 4);
    const title = fitTitle(`${P.name} Price in India Today: Compare ${P.nStores} Stores`, `${P.name} Price in India: ${P.nStores} Stores`, `${P.name} Price in India`, `${P.name} Price`);
    const description = clip(`${P.name} price in India from ${P.nStores} stores, lowest ${inr(P.best.price)} at ${P.best.store}`
      + `${spread ? `, ${inr(spread)} less than the costliest` : ''}. Checked ${checkedLong} on Comparezo.`, 160);
    const go = x => `${API}/api/go/price/${encodeURIComponent(P.apiKey)}/${encodeURIComponent(x.id)}`;
    const rowsHtml = P.rows.map(x => `<tr${x === P.best ? ' class="sp-best-row"' : ''}><td><b>${esc(x.store)}</b>${x.match === 'exact' ? '' : ` <span class="sub">(close match${x.why ? `: ${esc(x.why)}` : ''})</span>`}<div class="sub">${esc(clip(x.title, 90))}</div></td>`
      + `<td class="r num"><b>${inr(x.price)}</b>${x.mrp && x.mrp > x.price ? `<div class="sub"><s>${inr(x.mrp)}</s></div>` : ''}</td>`
      + `<td class="r"><a class="btn btn-ghost small" href="${go(x)}" target="_blank" rel="sponsored nofollow noopener">Buy</a></td></tr>`).join('');
    const others = priceList.filter(o => o !== P).slice(0, 10);
    const faq = [
      [`What is the lowest price of ${P.name} in India?`, `${inr(P.best.price)} at ${P.best.store}, when Comparezo checked on ${checkedLong}${P.best.match === 'exact' ? '' : ' (a close match, not the exact model you searched)'}.`],
      [`Which stores sell ${P.name}?`, `${listWords([...new Set(P.rows.map(x => x.store))].slice(0, 8))}${P.nStores > 8 ? ' and more' : ''}. Prices range from ${inr(lo)} to ${inr(hi)}.`],
      [`How often is this ${P.name} price updated?`, `Prices come from Google Shopping India and store feeds. This page is rebuilt every day; search again on Comparezo for the latest prices, and check the final price, delivery and offers on the store's page before you pay.`],
    ];
    // One Offer per store listing inside the AggregateOffer, so the price range and the sellers are both visible.
    const ld = { '@type': 'Product', '@id': `${SITE}${urlPath}#product`, name: P.name,
      description: `${P.name} prices from ${P.nStores} Indian online stores, compared on Comparezo.`,
      ...(P.best.image && /^https:\/\//.test(P.best.image) ? { image: P.best.image } : {}),
      offers: { '@type': 'AggregateOffer', priceCurrency: 'INR', lowPrice: lo, highPrice: hi, offerCount: P.rows.length,
        offers: P.rows.slice(0, 20).map(x => ({ '@type': 'Offer', price: x.price, priceCurrency: 'INR', availability: 'https://schema.org/InStock',
          itemCondition: 'https://schema.org/NewCondition', seller: { '@type': 'Organization', name: x.store } })) } };
    const body = `<section class="hero sp-hero"><div class="eyebrow">Price comparison · checked ${esc(checkedLong)}</div>
<h1>${esc(P.name)} price in India: compare ${P.nStores} stores</h1>
<p class="lede">The lowest price Comparezo found is <b>${inr(P.best.price)} at ${esc(P.best.store)}</b>${spread ? `, <b>${inr(spread)}</b> less than the costliest store for the same product` : ''}. ${P.rows.length} listings, cheapest exact match first.</p>
<p><a class="btn btn-brand" href="${go(P.best)}" target="_blank" rel="sponsored nofollow noopener">Buy at ${esc(P.best.store)} for ${inr(P.best.price)}</a> <a class="btn btn-ghost" href="/?q=${encodeURIComponent(P.q)}#compare">Today's prices &amp; price-drop alert</a>
 <a class="wa-btn" href="${esc('https://wa.me/?text=' + encodeURIComponent(`${P.name}: ${inr(P.best.price)} at ${P.best.store}, cheapest of ${P.nStores} stores. Compare on Comparezo:\n${SITE}${urlPath}?utm_source=whatsapp&utm_medium=share`))}" target="_blank" rel="noopener">Share on WhatsApp</a></p></section>
<div class="panel pad sp-table"><table class="top-table"><thead><tr><th scope="col">Store</th><th scope="col" class="r">Price</th><th></th></tr></thead><tbody>${rowsHtml}</tbody></table></div>
${others.length ? `<section class="sp-sec"><h2>More price comparisons</h2>${linkList(others.map(o => [`${o.name} price`, `/price/${o.key}/`, `from ${inr(o.best.price)}`]))}</section>` : ''}
<section class="sp-sec sp-faq"><h2>${esc(P.name)} price: common questions</h2>${faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('')}</section>`;
    add(urlPath, page({ urlPath, title, description, body, appLink: '/#compare', ld: [ld, faqLd(faq)], modified: P.checked,
      crumb: [['Comparezo', '/'], ['Prices', '/price/'], [P.name, urlPath]] }), 0.7, P.checked);
  }
  if (priceList.length) add('/price/', page({ urlPath: '/price/', type: 'CollectionPage', modified: day.iso, title: mkTitle('Compare Product Prices in India Across Stores'),
    description: clip(`Prices from Indian online stores, side by side: ${listWords(priceList.slice(0, 3).map(p => p.name))} and more. Find the cheapest store on Comparezo.`, 160),
    crumb: [['Comparezo', '/'], ['Prices', '/price/']],
    body: `<section class="hero sp-hero"><div class="eyebrow">updated ${esc(day.long)}</div><h1>Compare product prices across Indian stores</h1>
<p class="lede">Each page shows one product's price at every store we found, cheapest first. Don't see yours? <a href="/#compare">Search any product on Comparezo</a>.</p></section>
<section class="sp-sec">${linkList(priceList.map(p => [`${p.name} price`, `/price/${p.key}/`, `${plural(p.nStores, 'store')}, from ${inr(p.best.price)}`]))}</section>` }), 0.8);

  /* WhatsApp share links: /s/<store>/ for every store with a live deal (kept apart from the pages Google indexes) */
  const shares = sharePages(live, names, day);

  /* the block on the home page (public/index.html, between the seo-links markers) */
  const home = `<section class="wrap sp-home" aria-label="Browse Comparezo">
  <h2>Browse coupons and deals</h2>
${guides.length ? `  <h3>Shopping guides</h3>\n  ${linkList(guides.slice(0, 5).map(g => [g.title, `/guides/${g.slug}/`]))}${allLink('All guides', '/guides/')}\n` : ''}  <h3>Popular stores</h3>
  ${linkList([...popular.slice(0, 12).map(o => [`${o.name} coupons`, `/stores/${o.key}/`])])}${allLink('All stores', '/stores/')}
${comps.length ? `  <h3>Compare stores</h3>\n  ${linkList([...comps.slice(0, 6).map(c => [`${c.A.name} vs ${c.B.name}`, `/compare/${c.key}/`])])}${allLink('All comparisons', '/compare/')}\n` : ''}${priceList.length ? `  <h3>Compare prices</h3>\n  ${linkList([...priceList.slice(0, 8).map(p => [`${p.name} price`, `/price/${p.key}/`])])}${allLink('All price comparisons', '/price/')}\n` : ''}${cats.length ? `  <h3>Deals by category</h3>\n  ${linkList([...[...cats].sort((x, y) => y.deals.length - x.deals.length).slice(0, 8).map(c => [`${c.name} deals`, `/deals/${c.key}/`])])}${allLink('All categories', '/deals/')}\n` : ''}</section>`;

  return { files, shares, urls, day, home, counts: { guides: guides.length, shares: Object.keys(shares).length - 1, prices: priceList.length, stores: stores.length, categories: cats.length, subcategories: cats.reduce((n, c) => n + c.subList.length, 0), comparisons: comps.length } };
}

function sitemap(urls, today) {
  const all = [{ loc: SITE + '/', priority: 1.0 }, ...urls];
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- Made by scripts/seo-pages.js on every deploy. "/" is the app; the rest are the store, category and
     comparison and price pages. Owner pages (Add deals, categories, earnings, spin players, assistant admin) are left out on purpose. -->
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${all.map(u => { const lm = u.lastmod === undefined ? today : u.lastmod; return `  <url>\n    <loc>${esc(u.loc)}</loc>\n${lm ? `    <lastmod>${lm}</lastmod>\n` : ''}    <changefreq>${lm ? 'daily' : 'monthly'}</changefreq>\n    <priority>${u.priority.toFixed(1)}</priority>\n  </url>`; }).join('\n')}
</urlset>
`;
}

/* ---------- command line ---------- */
async function getJson(url, { tries = 12, wait = 15000 } = {}) {
  // The free Render server can take a minute to wake up, and answers with an HTML page meanwhile.
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(60000), headers: { accept: 'application/json' } });
      if (r.ok && (r.headers.get('content-type') || '').includes('json')) return await r.json();
      throw new Error(`HTTP ${r.status}`);
    } catch (e) {
      if (i >= tries) throw new Error(`${url} did not answer after ${tries} tries: ${e.message}`);
      console.log(`${url}: ${e.message}, trying again in ${wait / 1000}s (${i}/${tries})`);
      await new Promise(res => setTimeout(res, wait));
    }
  }
}

async function main(argv) {
  const out = path.join(__dirname, '..', 'public');
  const from = argv.includes('--from') ? argv[argv.indexOf('--from') + 1] : null;
  const api = process.env.CZ_API || API;
  let deals, categories = [], prices = [];
  if (from) {
    const j = JSON.parse(fs.readFileSync(from, 'utf8'));
    deals = j.deals || j;
  } else {
    const j = await getJson(api + '/api/deals');
    deals = j.deals;
    categories = await getJson(api + '/api/categories').catch(() => []);
    // Price pages are a bonus: if the server can't give them, the rest of the site is still built.
    prices = (await getJson(api + '/api/price-search/pages', { tries: 2, wait: 5000 }).catch(e => { console.log(`Price pages skipped: ${e.message}`); return { pages: [] }; })).pages || [];
  }
  // Refuse to publish an empty site: a failed deal feed would otherwise wipe every page from Google.
  if (!Array.isArray(deals) || deals.length < 10) throw new Error(`Only ${Array.isArray(deals) ? deals.length : 0} deals came back, so the pages were not rebuilt.`);
  const { pairs, names } = JSON.parse(fs.readFileSync(PAIRS_FILE, 'utf8'));
  const r = buildPages({ deals, categories, pairs, names, prices });
  for (const dir of ['stores', 'deals', 'compare', 'price', 'about', 'contact', 'privacy', 's', 'guides']) fs.rmSync(path.join(out, dir), { recursive: true, force: true });
  for (const [rel, html] of Object.entries({ ...r.files, ...r.shares })) {
    fs.mkdirSync(path.dirname(path.join(out, rel)), { recursive: true });
    fs.writeFileSync(path.join(out, rel), html);
  }
  fs.writeFileSync(path.join(out, 'sitemap.xml'), sitemap(r.urls, r.day.iso));
  // Today's popular stores, comparisons and categories go on the home page too (only in the deployed copy).
  const indexFile = path.join(out, 'index.html');
  const index = fs.readFileSync(indexFile, 'utf8');
  const marked = /(<!-- seo-links:start -->)[\s\S]*?(<!-- seo-links:end -->)/;
  if (marked.test(index)) fs.writeFileSync(indexFile, index.replace(marked, (_, a, b) => `${a}\n${r.home}\n${b}`));
  else console.log('public/index.html has no seo-links markers, so the home page links were not updated.');
  console.log(`Wrote ${Object.keys(r.files).length} pages from ${deals.length} deals: ${r.counts.guides} guides, ${r.counts.shares} store share links, ${r.counts.prices} price pages, ${r.counts.stores} stores, ${r.counts.categories} categories, `
    + `${r.counts.subcategories} sub-categories, ${r.counts.comparisons} comparisons, plus the hubs and sitemap.xml.`);
}

if (require.main === module) main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exit(1); });
module.exports = { buildPages, sharePages, sitemap, slug, dealPct, productName, MIN_DEALS };
