// Visitors by country, from Google Analytics (GA4 Data API), for the chart on the home page.
//
// Admin → Assistant loads a report for up to 7 days, then publishes it. The home page shows only
// the published snapshot, so shoppers never call Google and need no credentials.
//
// Credentials: a Google Cloud service account (GA_SERVICE_ACCOUNT_JSON) added as a Viewer on the
// Analytics property (GA_PROPERTY_ID). We sign a short JWT with its private key, swap it for an
// access token, and call properties/{id}:runReport.
const crypto = require('node:crypto');

const MAX_DAYS = 7;
const TOP_COUNTRIES = 5;
const TOP_ITEMS = 8;
const MIN_CITY = 5;
const DAY = 86_400_000;
const TIMEOUT_MS = 15000;   // longest wait for one answer from Google

const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY);
const todayIndia = now => new Date(now + 5.5 * 3_600_000).toISOString().slice(0, 10);

function parseCredentials(json) {
  if (!json) return null;
  try {
    const c = typeof json === 'string' ? JSON.parse(json) : json;
    if (!c.client_email || !c.private_key) return null;
    return { email: c.client_email, key: c.private_key.replace(/\\n/g, '\n'), tokenUri: c.token_uri || 'https://oauth2.googleapis.com/token' };
  } catch { return null; }
}

// Checks a date range: both dates, start ≤ end, at most 7 days, not in the future.
function checkRange(start, end, now = Date.now(), maxDays = MAX_DAYS) {
  if (!isDate(start) || !isDate(end)) return 'Pick a start and an end date.';
  if (start > end) return 'The start date must be on or before the end date.';
  if (daysBetween(start, end) + 1 > maxDays) return `Pick at most ${maxDays} days.`;
  if (end > todayIndia(now)) return 'The end date can\'t be in the future.';
  return null;
}

// Turns GA rows (date, country → users) into a chart: every day in the range on the x-axis,
// one line per country (the top 5 by total; the rest added up as "Others").
function shapeReport(rows, start, end) {
  const dates = [];
  for (let d = start; d <= end; d = addDays(d, 1)) dates.push(d);
  const idx = new Map(dates.map((d, i) => [d, i]));
  const byCountry = new Map();
  for (const r of rows || []) {
    const raw = r.dimensionValues?.[0]?.value || '';
    const date = raw.length === 8 ? `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6)}` : raw;
    const country = r.dimensionValues?.[1]?.value || '(not set)';
    const n = Number(r.metricValues?.[0]?.value || 0);
    if (!idx.has(date)) continue;
    if (!byCountry.has(country)) byCountry.set(country, dates.map(() => 0));
    byCountry.get(country)[idx.get(date)] += n;
  }
  const sum = a => a.reduce((s, x) => s + x, 0);
  const ranked = [...byCountry.entries()].map(([country, values]) => ({ country, values, total: sum(values) }))
    .sort((a, b) => b.total - a.total || a.country.localeCompare(b.country));
  const series = ranked.slice(0, TOP_COUNTRIES);
  const rest = ranked.slice(TOP_COUNTRIES);
  if (rest.length) {
    const values = dates.map((_, i) => sum(rest.map(r => r.values[i])));
    series.push({ country: `Others (${rest.length})`, values, total: sum(values) });
  }
  return { start, end, dates, series, total: sum(ranked.map(r => r.total)) };
}

function shapeCities(rows, start, end) {
  const by = new Map();
  for (const r of rows || []) {
    const city = r.dimensionValues?.[0]?.value || '';
    if (!city || city === '(not set)') continue;
    by.set(city, (by.get(city) || 0) + Number(r.metricValues?.[0]?.value || 0));
  }
  const all = [...by.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
  const shown = all.filter(c => c.value >= MIN_CITY);
  return { start, end, items: shown.slice(0, TOP_ITEMS), total: all.reduce((s, c) => s + c.value, 0), smallCities: all.length - shown.length };
}

function createAnalytics({ credentials, propertyId, fetch: f = globalThis.fetch, clock = () => Date.now() } = {}) {
  const creds = parseCredentials(credentials);
  const property = String(propertyId || '').replace(/^properties\//, '').trim();
  const configured = !!(creds && /^\d+$/.test(property));
  let token = null;

  async function accessToken() {
    if (token && token.expires > clock() + 60_000) return token.value;
    const now = Math.floor(clock() / 1000);
    const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
    const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: creds.email, scope: 'https://www.googleapis.com/auth/analytics.readonly', aud: creds.tokenUri, iat: now, exp: now + 3600 })}`;
    const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(creds.key).toString('base64url');
    const r = await f(creds.tokenUri, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(TIMEOUT_MS),
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }).toString(),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || !data.access_token) throw new Error(`Google sign-in failed: ${data.error_description || data.error || r.status}. Check GA_SERVICE_ACCOUNT_JSON.`);
    token = { value: data.access_token, expires: clock() + (Number(data.expires_in) || 3600) * 1000 };
    return token.value;
  }

  async function run(start, end, dimensions, { metric = 'activeUsers', eventName = null, maxDays = MAX_DAYS } = {}) {
    if (!configured) return { error: 'Google Analytics is not connected. Add GA_SERVICE_ACCOUNT_JSON and GA_PROPERTY_ID on Render.', status: 503 };
    const bad = checkRange(start, end, clock(), maxDays);
    if (bad) return { error: bad, status: 400 };
    let r;
    try {
      r = await f(`https://analyticsdata.googleapis.com/v1beta/properties/${property}:runReport`, {
      method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dateRanges: [{ startDate: start, endDate: end }],
        dimensions: dimensions.map(name => ({ name })),
        metrics: [{ name: metric }],
        ...(eventName ? { dimensionFilter: { filter: { fieldName: 'eventName', stringFilter: { matchType: 'EXACT', value: eventName } } } } : {}),
        limit: 10000,
      }),
    });
    } catch (e) {
      return { error: e.name === 'TimeoutError' || e.name === 'AbortError' ? 'Google Analytics took too long to answer. Try again in a minute.' : `Google Analytics: ${e.message}`, status: 504 };
    }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = data.error?.message || `HTTP ${r.status}`;
      const hint = r.status === 403 ? ' Add the service account\'s email as a Viewer in Google Analytics → Admin → Property access management, and make sure the Google Analytics Data API is enabled.' : '';
      return { error: `Google Analytics: ${msg}.${hint}`, status: 502 };
    }
    return { rows: data.rows || [] };
  }

  // Visitors per day by country (line chart).
  async function report(start, end) {
    const r = await run(start, end, ['date', 'country']);
    return r.error ? r : { report: shapeReport(r.rows, start, end) };
  }
  // Visitors by city over the range (bar chart). Cities with fewer than MIN_CITY visitors are left
  // out so a handful of visits can't point at anyone.
  async function cities(start, end) {
    const r = await run(start, end, ['city']);
    return r.error ? r : { report: shapeCities(r.rows, start, end) };
  }

  // "Get deal" clicks (the deal_click event sent by gate.js) by the shopper's country.
  async function dealClicksByCountry(start, end) {
    const r = await run(start, end, ['country'], { metric: 'eventCount', eventName: 'deal_click', maxDays: 90 });
    if (r.error) return r;
    const items = r.rows.map(x => ({ label: x.dimensionValues?.[0]?.value || '(not set)', value: Number(x.metricValues?.[0]?.value || 0) }))
      .filter(x => x.value > 0).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
    return { items, total: items.reduce((t, x) => t + x.value, 0) };
  }

  return { configured, email: creds ? creds.email : null, report, cities, dealClicksByCountry };
}

// The published chart and the Hide switch, kept in the visitor_chart table (synced to Firestore).
function createVisitorChart(db) {
  const get = k => { const r = db.prepare('SELECT value FROM visitor_chart WHERE key = ?').get(k); return r ? JSON.parse(r.value) : null; };
  const put = (k, v) => db.prepare('INSERT INTO visitor_chart (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, JSON.stringify(v));
  return {
    published: () => get('published'),
    hidden: () => get('hidden') === true,
    publish(report, at) { put('published', { ...report, publishedAt: at }); },
    setHidden(h) { put('hidden', !!h); },
    settings: () => get('settings'),
    saveSettings(s) { put('settings', s); },
  };
}

module.exports = { createAnalytics, createVisitorChart, shapeReport, shapeCities, checkRange, parseCredentials, addDays, todayIndia, MAX_DAYS, MIN_CITY, TOP_ITEMS };
