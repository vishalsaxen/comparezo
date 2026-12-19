#!/usr/bin/env node
// Tells Bing (and the other IndexNow search engines: Yandex, Seznam, Naver; Bing's index also feeds
// DuckDuckGo, Yahoo and ChatGPT search) which pages changed, so they recrawl them the same day instead of
// waiting to find them. Google doesn't use IndexNow; it reads sitemap.xml.
//
// When: the "Deploy to Firebase Hosting" workflow runs it after each deploy. A failed ping never fails the deploy.
// The key file public/<KEY>.txt proves to the search engines that this site sent the list.
//
//   node scripts/indexnow.js            send every URL in public/sitemap.xml
//   node scripts/indexnow.js --dry-run  print what would be sent
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const HOST = 'comparezo.giazonest.com';
const KEY = 'a237bea1b161821cf331737fb2fa904a';
const ENDPOINT = 'https://api.indexnow.org/indexnow';
const MAX = 10000;   // IndexNow takes at most 10,000 URLs per request

function payload(xml) {
  const urlList = [...new Set([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].replace(/&amp;/g, '&')))]
    .filter(u => u.startsWith(`https://${HOST}/`)).slice(0, MAX);
  return { host: HOST, key: KEY, keyLocation: `https://${HOST}/${KEY}.txt`, urlList };
}

async function main(argv) {
  const xml = fs.readFileSync(path.join(__dirname, '..', 'public', 'sitemap.xml'), 'utf8');
  const body = payload(xml);
  if (argv.includes('--dry-run')) return console.log(JSON.stringify(body, null, 2));
  const r = await fetch(ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  // 200 and 202 both mean accepted (202: the key is still being checked).
  console.log(`IndexNow: sent ${body.urlList.length} URLs, answer HTTP ${r.status}${r.ok ? '' : ': ' + (await r.text()).slice(0, 200)}`);
}

if (require.main === module) main(process.argv.slice(2)).catch(e => { console.log(`IndexNow ping skipped: ${e.message}`); });
module.exports = { payload, KEY, HOST };
