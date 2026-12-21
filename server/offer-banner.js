// Offer banners: a picture (Christmas offer, New Year sale…) in the space beside the Super Saver Deals
// heading. The owner uploads them in Admin → Assistant; shoppers see one at a time.
//
// The picture is kept in the offer_banners table as a data: URL (the admin page shrinks it to at most
// 1200 × 600 first), so it is synced to Firestore with everything else and survives Render restarts.
// Firestore keeps up to 1 MB per row, so pictures over MAX_IMAGE characters are refused.
//
// Which banner shows: the most recently published one whose dates (India time) include today. A banner
// with no dates shows until it is unpublished. So a New Year banner can be uploaded in advance with its
// dates, and it takes over from the Christmas one on its first day by itself.
const crypto = require('node:crypto');
const { todayIndia } = require('./analytics');

const MAX_IMAGE = 750_000;                    // characters of the data: URL (about 550 KB of picture)
const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

class BannerError extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }

function checkImage(image) {
  const m = /^data:(image\/[a-z]+);base64,([A-Za-z0-9+/]+=*)$/.exec(String(image || ''));
  if (!m) throw new BannerError('Choose a picture (JPG, PNG, WebP or GIF).');
  if (!TYPES.includes(m[1])) throw new BannerError('The picture must be JPG, PNG, WebP or GIF.');
  if (image.length > MAX_IMAGE) throw new BannerError('The picture is too big. Use one under 500 KB.');
  return image;
}
function checkLink(link) {
  const s = String(link ?? '').trim();
  if (!s) return null;
  let u;
  try { u = new URL(s.startsWith('/') ? `https://comparezo.giazonest.com${s}` : s); } catch { throw new BannerError('The link is not a web address.'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new BannerError('The link must start with https://');
  return s.startsWith('/') ? s : u.href;
}
function checkDates(starts, ends) {
  const s = starts ? String(starts) : null, e = ends ? String(ends) : null;
  if (s && !DATE.test(s)) throw new BannerError('The start date is not a date.');
  if (e && !DATE.test(e)) throw new BannerError('The end date is not a date.');
  if (s && e && e < s) throw new BannerError('The end date is before the start date.');
  return { starts: s, ends: e };
}
const version = image => crypto.createHash('sha1').update(image).digest('hex').slice(0, 10);

function createOfferBanners(db, { clock = () => Date.now() } = {}) {
  const now = () => new Date(clock()).toISOString();
  const row = id => db.prepare('SELECT * FROM offer_banners WHERE id = ?').get(id);
  // What the pages get: never the picture itself, only where to fetch it.
  const shape = (b, today) => b && {
    id: b.id, alt: b.alt || '', link: b.link || null, starts: b.starts || null, ends: b.ends || null,
    published: !!b.published, createdAt: b.created_at, publishedAt: b.published_at || null,
    image: `/api/banner/${b.id}/image?v=${version(b.image)}`,
    state: !b.published ? 'draft' : b.starts && b.starts > today ? 'scheduled' : b.ends && b.ends < today ? 'ended' : 'live',
  };

  function current() {
    const today = todayIndia(clock());
    const b = db.prepare(`SELECT * FROM offer_banners WHERE published = 1
      AND (starts IS NULL OR starts <= ?) AND (ends IS NULL OR ends >= ?)
      ORDER BY published_at DESC, id DESC LIMIT 1`).get(today, today);
    return b ? shape(b, today) : null;
  }
  function list() {
    const today = todayIndia(clock());
    const showing = current();
    return db.prepare('SELECT * FROM offer_banners ORDER BY id DESC').all()
      .map(b => ({ ...shape(b, today), showing: !!showing && showing.id === b.id }));
  }
  function add(body = {}) {
    const image = checkImage(body.image);
    const { starts, ends } = checkDates(body.starts, body.ends);
    const link = checkLink(body.link);
    const alt = String(body.alt || '').trim().slice(0, 160);
    const published = body.publish ? 1 : 0, at = now();
    const r = db.prepare(`INSERT INTO offer_banners (image, alt, link, starts, ends, published, created_at, published_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(image, alt, link, starts, ends, published, at, published ? at : null);
    return shape(row(Number(r.lastInsertRowid)), todayIndia(clock()));
  }
  // Send only what changes: published, alt, link, starts, ends.
  function update(id, body = {}) {
    const b = row(id);
    if (!b) throw new BannerError('Banner not found.', 404);
    const next = { ...b };
    if ('alt' in body) next.alt = String(body.alt || '').trim().slice(0, 160);
    if ('link' in body) next.link = checkLink(body.link);
    if ('starts' in body || 'ends' in body) Object.assign(next, checkDates('starts' in body ? body.starts : b.starts, 'ends' in body ? body.ends : b.ends));
    if ('published' in body) {
      next.published = body.published ? 1 : 0;
      if (next.published) next.published_at = now();   // publishing again puts it in front
    }
    db.prepare('UPDATE offer_banners SET alt = ?, link = ?, starts = ?, ends = ?, published = ?, published_at = ? WHERE id = ?')
      .run(next.alt, next.link, next.starts, next.ends, next.published, next.published_at, id);
    return shape(row(id), todayIndia(clock()));
  }
  function remove(id) {
    if (!db.prepare('DELETE FROM offer_banners WHERE id = ?').run(id).changes) throw new BannerError('Banner not found.', 404);
  }
  // The picture as bytes, for <img src>.
  function image(id) {
    const b = row(id);
    if (!b) return null;
    const m = /^data:(image\/[a-z]+);base64,(.*)$/.exec(b.image);
    return m && { type: m[1], body: Buffer.from(m[2], 'base64'), version: version(b.image) };
  }
  return { current, list, add, update, remove, image };
}

module.exports = { createOfferBanners, BannerError, MAX_IMAGE };
