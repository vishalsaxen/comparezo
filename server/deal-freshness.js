// Keeps stale and out-of-market network deals off Super Saver Deals (a site audit, Dec 2026, found
// "Black Friday" offers still listed in December and deals meant for other countries).
//
// 1. Seasonal sales: network feeds often carry a sale's name with no end date, so the offer stays
//    listed long after the sale. A deal whose title or description names a sale is shown only in that
//    sale's season (India time, with a little slack), and never when it names an earlier year.
// 2. Market: Comparezo is for shoppers in India. A deal whose network says which countries it is for
//    is kept only if India is one of them; with no country information, a store site on another
//    country's domain (amazon.co.uk, …) is dropped. Deals with neither are kept.
// The owner's own deals are never filtered here (they set their own end dates).

// [pattern, first month-day shown, last month-day shown]; a window may wrap past New Year.
const SEASONS = [
  [/black\s*friday/i, '11-01', '12-03'],
  [/cyber\s*monday/i, '11-15', '12-05'],
  [/singles'?\s*day|11\.11/i, '11-01', '11-15'],
  [/boxing\s*day/i, '12-20', '01-05'],
  [/christmas|x-?mas/i, '12-01', '12-31'],
  [/new\s*year/i, '12-15', '01-15'],
  [/republic\s*day/i, '01-10', '01-31'],
  [/valentine/i, '02-01', '02-15'],
  [/holi\b/i, '02-15', '03-31'],
  [/independence\s*day|freedom\s*sale/i, '07-25', '08-20'],
  [/raksha\s*bandhan|\brakhi\b/i, '07-20', '08-31'],
  [/big\s*billion\s*days?/i, '09-10', '10-31'],
  [/great\s*indian\s*festival/i, '09-10', '11-15'],
  [/diwali|deepavali|dhanteras/i, '10-01', '11-20'],
  [/navratri|dussehra|durga\s*puja/i, '09-15', '10-31'],
  [/mother'?s\s*day/i, '04-25', '05-15'],
  [/father'?s\s*day/i, '06-01', '06-25'],
  [/eid\b/i, null, null],      // moves every year: no fixed window, only the year check applies
];

const inWindow = (md, from, to) => from <= to ? md >= from && md <= to : md >= from || md <= to;

function indiaDay(now) { return new Date(now + 5.5 * 3600 * 1000).toISOString().slice(0, 10); }

// True when the deal names a sale that isn't on now.
function staleSeason(d, today) {
  const text = `${d.title || ''} ${d.description || ''}`;
  const year = Number(today.slice(0, 4)), md = today.slice(5);
  // "Black Friday 2025", "Diwali Sale 2024": an earlier year in the title means an old offer.
  const years = (String(d.title || '').match(/\b20\d\d\b/g) || []).map(Number);
  if (years.length && Math.max(...years) < year && !(md <= '01-15' && Math.max(...years) === year - 1)) return true;
  for (const [re, from, to] of SEASONS) if (re.test(text) && from && !inWindow(md, from, to)) return true;
  return false;
}

// Country-code top-level domains of other markets (and generic ones that are clearly elsewhere).
const FOREIGN = /\.(co\.uk|uk|com\.au|au|ca|de|fr|es|it|nl|be|ch|at|se|no|dk|fi|pl|pt|ie|ru|ua|by|kz|tr|br|mx|ar|cl|co|pe|jp|kr|cn|hk|tw|sg|my|id|ph|th|vn|ae|sa|qa|kw|bh|om|eg|za|ng|ke|nz|us)$/i;
function hostOf(u) { try { return new URL(u).hostname.toLowerCase(); } catch { return ''; } }

// True when the deal is for shoppers outside India.
function outOfMarket(d) {
  const regions = Array.isArray(d.regions) ? d.regions.map(r => String(r).trim().toUpperCase()).filter(Boolean) : [];
  if (regions.length) return !regions.some(r => r === 'IN' || r === 'IND' || r === 'INDIA' || r === 'ALL' || r === 'WW' || r === '*');
  const host = hostOf(d.site || d.page || '');
  return !!host && FOREIGN.test(host) && !/\.(in|co\.in)$/.test(host);
}

// The feed deals worth showing today. `now` is a timestamp (ms).
function freshDeals(list, now = Date.now()) {
  const today = indiaDay(now);
  return list.filter(d => d.own || !(staleSeason(d, today) || outOfMarket(d)));
}

module.exports = { freshDeals, staleSeason, outOfMarket, indiaDay, SEASONS };
