// SQLite database using Node's built-in driver (Node 22.13+), so there is nothing native to compile.
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  spec TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS offers (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  store TEXT NOT NULL,
  price INTEGER NOT NULL,        -- rupees
  mrp INTEGER,
  delivery_fee INTEGER NOT NULL DEFAULT 0,
  coupon INTEGER NOT NULL DEFAULT 0,
  delivery_days INTEGER NOT NULL DEFAULT 3,
  rating REAL,
  url TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS listings (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  condition TEXT NOT NULL,
  price INTEGER NOT NULL,
  city TEXT NOT NULL,
  seller_name TEXT NOT NULL,
  phone TEXT,
  description TEXT,
  photo TEXT,                     -- file name in /uploads
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY,
  product_id INTEGER REFERENCES products(id),
  listing_id INTEGER REFERENCES listings(id),
  store TEXT NOT NULL,
  category TEXT NOT NULL,
  amount INTEGER NOT NULL,        -- rupees actually paid
  quantity INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  parent_id INTEGER REFERENCES categories(id) ON DELETE CASCADE,  -- NULL for a top-level category
  position INTEGER NOT NULL DEFAULT 0
);
-- Which starting category sets were added (see server/categories.js). Created here too so a restore from Firestore can fill it.
CREATE TABLE IF NOT EXISTS category_sets (name TEXT PRIMARY KEY, added_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_name ON categories(COALESCE(parent_id, 0), name COLLATE NOCASE);
-- Every store product id a feed has ever shown us, with the time we first saw it.
-- This is how "new arrivals" works: stores don't publish upload dates, so we track first sight.
CREATE TABLE IF NOT EXISTS feed_seen (
  store TEXT NOT NULL,
  external_id TEXT NOT NULL,
  first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  baseline INTEGER NOT NULL DEFAULT 0,   -- 1 = already in the store before we started watching
  PRIMARY KEY (store, external_id)
);
CREATE TABLE IF NOT EXISTS feed_state (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Deals and coupons the owner adds by hand on /products.html (for example from the EarnKaro app).
CREATE TABLE IF NOT EXISTS my_deals (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  store TEXT NOT NULL DEFAULT '',
  code TEXT,
  url TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  image TEXT,
  ends_at TEXT,                   -- YYYY-MM-DD, last day the deal works
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Earnings the owner types in on /earnings.html, per affiliate network and month (see earnings.js).
CREATE TABLE IF NOT EXISTS earnings_manual (
  network TEXT NOT NULL,
  month TEXT NOT NULL,            -- YYYY-MM
  pending REAL NOT NULL DEFAULT 0,
  confirmed REAL NOT NULL DEFAULT 0,
  paid REAL NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (network, month)
);
-- Shoppers who verified their mobile number (Firebase phone OTP) to play Spin to win on Super Saver Deals.
CREATE TABLE IF NOT EXISTS spin_players (
  phone TEXT PRIMARY KEY,         -- +91XXXXXXXXXX, as verified by Firebase
  uid TEXT NOT NULL,              -- Firebase Auth user id
  consent_at TEXT NOT NULL,       -- when they agreed to the consent line
  first_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_day TEXT NOT NULL,         -- YYYY-MM-DD (India time) of the last spin, one spin a day
  spins INTEGER NOT NULL DEFAULT 1,
  last_deal_id TEXT,
  last_deal_title TEXT
);
-- Clicks on Super Saver Deals, one row per deal per day (India time). See deal-clicks.js.
CREATE TABLE IF NOT EXISTS deal_clicks (
  deal TEXT NOT NULL,             -- my-12 (own deal), admitad-345, cuelinks-678
  day TEXT NOT NULL,              -- YYYY-MM-DD, India time
  clicks INTEGER NOT NULL DEFAULT 0,
  title TEXT,                     -- the deal's title and store when it was clicked, so old deals still have a name
  store TEXT,
  last_at TEXT,
  PRIMARY KEY (deal, day)
);
-- Feed deals (Admitad, Cuelinks) come with the network's own category name. The owner maps each
-- name to a Comparezo category once, on /products.html ("Needs a category"), and it is remembered here.
CREATE TABLE IF NOT EXISTS deal_category_map (
  source TEXT NOT NULL,           -- admitad, cuelinks
  name TEXT NOT NULL,             -- the network's category, lower case; "store:<name>" when a deal has none
  category TEXT NOT NULL,         -- a Comparezo category, or "Whole store"
  sub_category TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (source, name)
);
-- Shopping assistant (Admin → Assistant): its settings, and messages and costs per day.
CREATE TABLE IF NOT EXISTS assistant_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- Visitors-by-country chart on the home page (Admin → Assistant): the published report and the Hide switch.
CREATE TABLE IF NOT EXISTS visitor_chart (key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- "Compare prices for any product" (server/price-search.js): saved answers, daily counts, owner settings.
CREATE TABLE IF NOT EXISTS price_searches (key TEXT PRIMARY KEY, q TEXT NOT NULL, result TEXT NOT NULL, links TEXT, at TEXT NOT NULL, hits INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS price_search_usage (day TEXT PRIMARY KEY, fresh INTEGER NOT NULL DEFAULT 0, cached INTEGER NOT NULL DEFAULT 0, limited INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS price_search_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- "Like Comparezo" thumb (server/likes.js): one row per liker, keyed by a hash of the browser's random id.
CREATE TABLE IF NOT EXISTS site_likes (visitor TEXT PRIMARY KEY, at TEXT NOT NULL);
-- "Did this deal work?" votes on Super Saver Deals (server/deal-votes.js): one per browser (hashed id) per deal.
CREATE TABLE IF NOT EXISTS deal_votes (deal TEXT NOT NULL, visitor TEXT NOT NULL, worked INTEGER NOT NULL, at TEXT NOT NULL, PRIMARY KEY (deal, visitor));
-- Price-drop email alerts (server/price-alerts.js). status: pending (waiting for the email to be confirmed), on, off.
CREATE TABLE IF NOT EXISTS price_alerts (
  id TEXT PRIMARY KEY,            -- random; also the secret in the confirm and stop links
  email TEXT NOT NULL,
  q TEXT NOT NULL,                -- the product as the shopper searched it
  key TEXT NOT NULL,              -- price_searches.key
  base_price INTEGER NOT NULL,    -- lowest price when they signed up, then the price in the last email
  last_price INTEGER,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  confirmed_at TEXT,
  checked_at TEXT,
  notified_at TEXT,
  emails INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS price_alert_usage (day TEXT PRIMARY KEY, signups INTEGER NOT NULL DEFAULT 0, checks INTEGER NOT NULL DEFAULT 0, emails INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS assistant_usage (
  day TEXT PRIMARY KEY,           -- YYYY-MM-DD, India time
  messages INTEGER NOT NULL DEFAULT 0,
  live_searches INTEGER NOT NULL DEFAULT 0,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0
);
-- Pictures for deals that come without one (see deal-images.js): key is page:<store link> or site:<host>.
CREATE TABLE IF NOT EXISTS deal_images (key TEXT PRIMARY KEY, image TEXT, kind TEXT, checked_at TEXT NOT NULL);
-- Daily deal changes for Linezo (see deal-changes.js). deal_log holds the last known state of every
-- deal seen on Super Saver Deals; a row is only written when a deal appears, goes or comes back,
-- so the thousands of Cuelinks offers don't cost Firestore writes on every check.
CREATE TABLE IF NOT EXISTS deal_log (
  deal TEXT PRIMARY KEY,          -- my-12, admitad-345, cuelinks-678
  network TEXT NOT NULL,          -- Cuelinks, Admitad, Your deal
  title TEXT NOT NULL DEFAULT '',
  store TEXT NOT NULL DEFAULT '',
  code TEXT,
  ends_at TEXT,
  first_day TEXT NOT NULL,        -- YYYY-MM-DD (India time) it was first seen
  live INTEGER NOT NULL DEFAULT 1,
  changed_day TEXT NOT NULL       -- last day it appeared, went or came back
);
-- One row per deal per change per day: added, back, paused, expired, deleted.
CREATE TABLE IF NOT EXISTS deal_changes (
  day TEXT NOT NULL,              -- YYYY-MM-DD, India time
  deal TEXT NOT NULL,
  change TEXT NOT NULL,
  network TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  store TEXT NOT NULL DEFAULT '',
  code TEXT,
  ends_at TEXT,
  at TEXT NOT NULL,               -- when the change was noticed (ISO time)
  PRIMARY KEY (day, deal, change)
);
-- Partner API requests and keys (see api-partners.js). Only a hash of each key is kept.
CREATE TABLE IF NOT EXISTS api_partners (
  id TEXT PRIMARY KEY, email TEXT NOT NULL, name TEXT NOT NULL, site TEXT, purpose TEXT,
  status TEXT NOT NULL, token TEXT, key_hash TEXT, key_prefix TEXT, daily_limit INTEGER NOT NULL DEFAULT 1000,
  calls_day TEXT, calls_today INTEGER NOT NULL DEFAULT 0, total_calls INTEGER NOT NULL DEFAULT 0, clicks INTEGER NOT NULL DEFAULT 0,
  last_used TEXT, created_at TEXT NOT NULL, verified_at TEXT, decided_at TEXT, note TEXT
);
-- Visit counter for public pages (the welcome page's eye badge): total per page, and who was counted today,
-- so one visitor counts once a day. Only page_visits is kept in Firestore; the daily log is rebuilt.
CREATE TABLE IF NOT EXISTS page_visits (page TEXT PRIMARY KEY, total INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS page_visit_log (page TEXT NOT NULL, day TEXT NOT NULL, visitor TEXT NOT NULL, PRIMARY KEY (page, day, visitor));
-- Messages sent from the Contact us form (see contact.js); each one is also emailed to CONTACT_EMAIL.
CREATE TABLE IF NOT EXISTS contact_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL, topic TEXT NOT NULL, message TEXT NOT NULL,
  page TEXT, emailed INTEGER NOT NULL DEFAULT 0, email_error TEXT
);
-- Weekly site check reports (see site-check.js), one row per week (its Monday, India time).
CREATE TABLE IF NOT EXISTS site_checks (
  week TEXT PRIMARY KEY,
  ran_at TEXT NOT NULL,
  score INTEGER NOT NULL,
  report TEXT NOT NULL,
  emailed TEXT
);
-- Offer banners beside the Super Saver Deals heading (see offer-banner.js). image is a data: URL.
CREATE TABLE IF NOT EXISTS offer_banners (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  image TEXT NOT NULL,
  alt TEXT NOT NULL DEFAULT '',
  link TEXT,
  starts TEXT,                    -- YYYY-MM-DD, India time; NULL = from now
  ends TEXT,                      -- YYYY-MM-DD, India time, last day shown; NULL = until unpublished
  published INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  published_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_offers_product ON offers(product_id);
CREATE INDEX IF NOT EXISTS idx_purchases_time ON purchases(created_at);
`;

function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  // Older databases were created before sub-categories existed.
  for (const table of ['products', 'listings']) {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
    if (!cols.includes('sub_category')) db.exec(`ALTER TABLE ${table} ADD COLUMN sub_category TEXT`);
    if (!cols.includes('type')) db.exec(`ALTER TABLE ${table} ADD COLUMN type TEXT`);  // sub-sub-category
  }
  // Columns for products that come from store feeds.
  const addCols = (table, defs) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
    for (const [name, type] of defs) if (!cols.includes(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  };
  addCols('products', [['image', 'TEXT'], ['source', 'TEXT'], ['first_seen_at', 'TEXT'], ['listed_at', 'TEXT']]);
  addCols('offers', [['external_id', 'TEXT']]);
  addCols('categories', [['icon', 'TEXT']]);                                     // menu icon (top-level only)
  addCols('my_deals', [['category', 'TEXT'], ['sub_category', 'TEXT']]);         // required for new deals
  addCols('my_deals', [['sort_order', 'INTEGER']]);
  addCols('my_deals', [['checked_at', 'TEXT']]);   // last added or re-saved: a deal with no end date retires some days after this
  addCols('deal_clicks', [['category', 'TEXT']]);
  addCols('price_search_usage', [['owner', 'INTEGER NOT NULL DEFAULT 0'], ['ai', 'INTEGER NOT NULL DEFAULT 0'], ['web', 'INTEGER NOT NULL DEFAULT 0']]);   // ai: Claude calls; web: Google web searches     // the owner's own searches (seeding), not counted against shoppers                               // the deal's category when clicked (home charts)                              // order set by dragging cards on /products.html
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_offers_external ON offers(store, external_id) WHERE external_id IS NOT NULL');
  db.exec('CREATE INDEX IF NOT EXISTS idx_products_first_seen ON products(first_seen_at)');
  return db;
}

module.exports = { openDb };
