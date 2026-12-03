// Linezo: what shoppers click. Two sources are added together:
//  - Get deal clicks (deal_clicks, one row per deal per India day; every Get deal button on Super Saver Deals
//    and the Comparezo tab goes through /api/go/... which counts it). A deal's category comes from the live
//    deal list (`live`), so a deal that is no longer listed shows as "Not listed now".
//  - Older "Buy on <store>" clicks on hand-added products (purchases), kept so history before Dec 2026 stays.

function isoDay(d) { return d.toISOString().slice(0, 10); }

function getTrends(db, { days = 30, category = null, now = new Date(), live = [] } = {}) {
  days = Math.min(Math.max(parseInt(days, 10) || 30, 7), 365);
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - (days - 1));
  const prevStart = new Date(start);
  prevStart.setUTCDate(prevStart.getUTCDate() - days);

  const where = 'created_at >= ? AND created_at < ?' + (category ? ' AND category = ?' : '');
  const end = new Date(now); end.setUTCHours(24, 0, 0, 0);
  const args = (from, to) => [from.toISOString().replace('T', ' ').slice(0, 19), to.toISOString().replace('T', ' ').slice(0, 19), ...(category ? [category] : [])];

  const dailyRows = db.prepare(
    `SELECT substr(created_at,1,10) AS day, SUM(quantity) AS units, SUM(amount*quantity) AS revenue
     FROM purchases WHERE ${where} GROUP BY day ORDER BY day`).all(...args(start, end));
  const byDay = new Map(dailyRows.map(r => [r.day, r]));
  const daily = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(start); d.setUTCDate(d.getUTCDate() + i);
    const r = byDay.get(isoDay(d));
    daily.push({ day: isoDay(d), units: r ? Number(r.units) : 0, revenue: r ? Number(r.revenue) : 0 });
  }

  const totals = db.prepare(`SELECT COALESCE(SUM(quantity),0) AS units, COALESCE(SUM(amount*quantity),0) AS revenue FROM purchases WHERE ${where}`);
  const cur = totals.get(...args(start, end));
  const prev = totals.get(...args(prevStart, start));

  const byStore = db.prepare(
    `SELECT store, SUM(quantity) AS units, SUM(amount*quantity) AS revenue FROM purchases WHERE ${where}
     GROUP BY store ORDER BY units DESC`).all(...args(start, end)).map(n);
  const byCategory = db.prepare(
    `SELECT category, SUM(quantity) AS units, SUM(amount*quantity) AS revenue FROM purchases WHERE ${where}
     GROUP BY category ORDER BY units DESC`).all(...args(start, end)).map(n);
  const topProducts = db.prepare(
    `SELECT COALESCE(p.name, l.title) AS name, pu.category, SUM(pu.quantity) AS units, SUM(pu.amount*pu.quantity) AS revenue,
            CASE WHEN pu.listing_id IS NOT NULL THEN 1 ELSE 0 END AS individual
     FROM purchases pu LEFT JOIN products p ON p.id = pu.product_id LEFT JOIN listings l ON l.id = pu.listing_id
     WHERE ${where.replace(/created_at/g, 'pu.created_at').replace('category', 'pu.category')}
     GROUP BY COALESCE(pu.product_id, -pu.listing_id) ORDER BY units DESC LIMIT 8`).all(...args(start, end)).map(n);

  // Get deal clicks, by day / store / category / deal.
  const liveById = new Map(live.map(d => [String(d.id), d]));
  const NOT_LISTED = 'Not listed now';
  const catOf = id => { const d = liveById.get(id); return (d && d.category) || NOT_LISTED; };
  const clickRows = (from, to) => db.prepare('SELECT deal, day, clicks, title, store FROM deal_clicks WHERE day >= ? AND day < ?')
    .all(isoDay(from), isoDay(to)).filter(r => !category || catOf(r.deal) === category);
  const curClicks = clickRows(start, end), prevClicks = clickRows(prevStart, start);
  const sum = rows => rows.reduce((a, r) => a + r.clicks, 0);
  const add = (list, key, val, extra = {}) => { let o = list.find(x => x[key] === val); if (!o) list.push(o = { [key]: val, units: 0, revenue: 0, ...extra }); return o; };
  const dayIdx = new Map(daily.map((d, i) => [d.day, i]));
  const topDeals = new Map();
  for (const r of curClicks) {
    if (dayIdx.has(r.day)) daily[dayIdx.get(r.day)].units += r.clicks;
    const l = liveById.get(r.deal);
    const store = (l && l.store) || r.store || 'Unknown store';
    add(byStore, 'store', store).units += r.clicks;
    add(byCategory, 'category', catOf(r.deal)).units += r.clicks;
    const t = topDeals.get(r.deal) || { name: (l && l.title) || r.title || r.deal, store, category: catOf(r.deal), units: 0, revenue: 0, deal: true };
    t.units += r.clicks; topDeals.set(r.deal, t);
  }
  byStore.sort((a, b) => b.units - a.units); byCategory.sort((a, b) => b.units - a.units);
  const top = [...topDeals.values(), ...topProducts].sort((a, b) => b.units - a.units).slice(0, 10);
  cur.units = Number(cur.units) + sum(curClicks);
  prev.units = Number(prev.units) + sum(prevClicks);
  const dealsClicked = topDeals.size;

  const pct = (a, b) => (b ? Math.round(((a - b) / b) * 1000) / 10 : null);
  return {
    days, category,
    from: isoDay(start), to: isoDay(new Date(end.getTime() - 1)),
    totals: {
      units: Number(cur.units), revenue: Number(cur.revenue),
      unitsChangePct: pct(Number(cur.units), Number(prev.units)),
      revenueChangePct: pct(Number(cur.revenue), Number(prev.revenue)),
      avgOrder: cur.units ? Math.round(Number(cur.revenue) / Number(cur.units)) : 0,
      dealsClicked, dealClicks: sum(curClicks),
    },
    daily, byStore, byCategory, topProducts: top,
  };
}

function n(r) { return { ...r, units: Number(r.units), revenue: Number(r.revenue) }; }

module.exports = { getTrends };
