// Guides: original articles written for Comparezo, kept as Markdown in content/guides/*.md.
// Each file starts with a small header:
//   ---
//   title: How to tell if a sale price is really a deal
//   description: One or two sentences for Google and link previews.
//   date: 2026-12-29          (first published)
//   updated: 2026-12-29       (optional: last real change)
//   author: Comparezo team
//   ---
// then the article in simple Markdown: ## and ### headings, > quotes, paragraphs, - and 1. lists, **bold**, *italic*
// and [links](/stores/amazon/). scripts/seo-pages.js turns them into /guides/<file name>/ and /guides/.
// To add a guide, add a .md file here (by PR) and deploy: it appears in /guides/, the sitemap and the home page.
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', 'content', 'guides');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function inline(s) {
  return esc(s)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, href) => {
      const ext = /^https?:/i.test(href);
      return `<a href="${href.replace(/&amp;/g, '&').replace(/"/g, '%22')}"${ext ? ' target="_blank" rel="noopener"' : ''}>${t}</a>`;
    })
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
}

function markdown(md) {
  const out = []; let list = null, para = [];
  const flushPara = () => { if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; } };
  const flushList = () => { if (list) { out.push(`<${list.tag}>${list.items.map(i => `<li>${inline(i)}</li>`).join('')}</${list.tag}>`); list = null; } };
  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trim();
    let m;
    if (!line) { flushPara(); flushList(); continue; }
    if ((m = line.match(/^(#{2,3})\s+(.*)$/))) { flushPara(); flushList(); const n = m[1].length; out.push(`<h${n}>${inline(m[2])}</h${n}>`); continue; }
    if ((m = line.match(/^>\s?(.*)$/))) { flushPara(); flushList(); out.push(`<blockquote><p>${inline(m[1])}</p></blockquote>`); continue; }
    if ((m = line.match(/^(?:[-*]|(\d+)\.)\s+(.*)$/))) {
      flushPara(); const tag = m[1] ? 'ol' : 'ul';
      if (!list || list.tag !== tag) { flushList(); list = { tag, items: [] }; }
      list.items.push(m[2]); continue;
    }
    if (list) { list.items[list.items.length - 1] += ' ' + line; continue; }
    para.push(line);
  }
  flushPara(); flushList();
  return out.join('\n');
}

function parse(text, slug) {
  const m = text.match(/^---\s*\n([\s\S]*?)\n---\s*\n([\s\S]*)$/);
  if (!m) throw new Error(`content/guides/${slug}.md needs a --- header --- at the top`);
  const meta = {};
  for (const l of m[1].split('\n')) { const i = l.indexOf(':'); if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim().replace(/^"(.*)"$/, '$1'); }
  for (const k of ['title', 'description', 'date']) if (!meta[k]) throw new Error(`content/guides/${slug}.md is missing "${k}:" in its header`);
  const body = m[2];
  const words = body.replace(/[#*\[\]()_-]/g, ' ').split(/\s+/).filter(Boolean).length;
  return { slug, title: meta.title, description: meta.description, date: meta.date, updated: meta.updated || meta.date,
    author: meta.author || 'Comparezo team', html: markdown(body), words, minutes: Math.max(1, Math.round(words / 200)) };
}

// Newest first.
function loadGuides(dir = DIR) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.md')).sort()
    .map(f => parse(fs.readFileSync(path.join(dir, f), 'utf8'), f.replace(/\.md$/, '')))
    .sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
}

module.exports = { loadGuides, markdown, parse };
