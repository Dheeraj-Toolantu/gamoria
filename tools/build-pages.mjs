// Writes a real HTML page for each public URL, so search engines and link previews get its own
// title, description and text. No dependencies. Run after editing index.html, games.js or seo-content.mjs:
//   npm run build:pages     (firebase deploy also runs it)
import fs from 'node:fs';
import { GAMES } from '../public/js/games.js';
import { SITE, YOUTUBE, APP_PAGES, STATIC_PAGES } from './seo-content.mjs';

const pub = new URL('../public/', import.meta.url), root = new URL('../', import.meta.url);
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const swap = (html, tag, body) => {
  const re = new RegExp(`<!--${tag}-->[\\s\\S]*?<!--/${tag}-->`);
  if (!re.test(html)) throw new Error(`index.html: missing <!--${tag}--> markers`);
  return html.replace(re, () => `<!--${tag}-->\n${body}\n<!--/${tag}-->`);
};
const write = (f, t) => { const u = new URL(f, pub); fs.mkdirSync(new URL('.', u), { recursive: true }); fs.writeFileSync(u, t); };
const org = { '@type': 'Organization', '@id': `${SITE}/#org`, name: 'Gamoria', url: `${SITE}/`, logo: `${SITE}/img/icons/icon-512.png`, sameAs: [YOUTUBE] };
const crumbs = (list) => ({ '@type': 'BreadcrumbList', itemListElement: list.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + path })) });

function head(path, p, graph) {
  const url = SITE + path;
  return `<title>${esc(p.title)}</title>
<meta name="description" content="${esc(p.description)}">
<link rel="canonical" href="${url}">
<meta name="robots" content="index,follow,max-image-preview:large">
<meta property="og:type" content="${p.article ? 'article' : 'website'}">
<meta property="og:site_name" content="Gamoria">
<meta property="og:title" content="${esc(p.title)}">
<meta property="og:description" content="${esc(p.description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE + p.image}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': [org, ...graph] }).replace(/</g, '\\u003c')}</script>`;
}
const faqHtml = (f) => f?.length ? `\n<h2>Questions</h2>\n${f.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n')}` : '';
const info = (path, p) => `<section class="page-info" id="pageInfo" data-path="${path}"><${p.h || 'h2'} class="info-title">${esc(p.heading)}</${p.h || 'h2'}>\n${p.body}${faqHtml(p.faq)}</section>`;

// ---- pages that open the app
const indexUrl = new URL('index.html', pub);
let base = fs.readFileSync(indexUrl, 'utf8');
const pages = { ...APP_PAGES };
for (const g of GAMES) { // a new game gets a page from its catalogue entry until it has its own text
  const path = `/play/${g.id}`;
  pages[path] = { file: `pages/play-${g.id}.html`, image: '/img/og/home.jpg', genre: [g.genre], modes: ['SinglePlayer', ...(g.multiplayer ? ['MultiPlayer'] : [])],
    title: `${g.name}: Free ${g.genre} Game Online | Gamoria`, description: `${g.tagline} Play ${g.name} free in your browser on Gamoria.`, heading: `${g.name}: ${g.subtitle}`, body: `<p>${esc(g.description)}</p>`, ...pages[path], game: g };
}
for (const [path, p] of Object.entries(pages)) {
  const g = p.game;
  const graph = path === '/' ? [{ '@type': 'WebSite', '@id': `${SITE}/#site`, name: 'Gamoria', url: `${SITE}/`, publisher: { '@id': `${SITE}/#org` } },
    { '@type': 'ItemList', name: 'Free online games', itemListElement: GAMES.map((x, i) => ({ '@type': 'ListItem', position: i + 1, name: x.name, url: `${SITE}/play/${x.id}` })) }]
    : g ? [{ '@type': ['VideoGame', 'WebApplication'], name: g.name, alternateName: `${g.name} – ${g.subtitle}`, url: SITE + path, image: SITE + p.image, description: p.description, genre: p.genre, playMode: p.modes, applicationCategory: 'GameApplication', gamePlatform: ['Web browser', 'Mobile browser'], operatingSystem: 'Any', publisher: { '@id': `${SITE}/#org` }, offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' } }, crumbs([['Home', '/'], ['Games', '/games'], [g.name, path]])]
      : [crumbs([['Home', '/'], [p.title.split(':')[0].split(' |')[0], path]])];
  let html = swap(swap(base, 'seo', head(path, p, graph)), 'page', info(path, p));
  // Shown until the app starts (and to anything that does not run scripts).
  html = swap(html, 'start', g ? `<div class="page-h"><h1>${esc(g.name)}</h1><p>${esc(g.tagline)}</p></div>` : '');
  if (path === '/') { base = html; fs.writeFileSync(indexUrl, html); } else write(p.file, html);
}
// Profiles, chat and unknown games: same app, kept out of search results.
write('pages/app.html', swap(swap(base, 'seo', '<title>Gamoria</title>\n<meta name="robots" content="noindex,follow">'), 'page', ''));

// ---- plain pages
const footer = base.match(/<footer[\s\S]*?<\/footer>/)[0];
const icons = base.match(/<link rel="icon"[\s\S]*?rel="manifest"[^>]*>/)[0], fonts = base.match(/<link rel="preconnect"[\s\S]*?rel="stylesheet">/)[0];
const brand = base.match(/<a class="brand"[\s\S]*?<\/a>/)[0];
const inline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>').replace(/`(.+?)`/g, '$1').replace(/\[(.+?)\]\((.+?)\)/g, '<a href="$2">$1</a>');
function markdown(file) { // the small subset the promo posts use
  const blocks = fs.readFileSync(new URL(file, root), 'utf8').trim().split(/\n\s*\n/).filter((b) => !b.startsWith('# ') && !/^\*Watch it/.test(b) && !/^\*\*Play/.test(b));
  return blocks.map((b) => b.startsWith('## ') ? `<h2>${inline(b.slice(3))}</h2>` : /^\d+\. /.test(b) ? `<ol>${b.split('\n').map((l) => `<li>${inline(l.replace(/^\d+\. /, ''))}</li>`).join('')}</ol>` : `<p>${inline(b.replace(/\n/g, ' '))}</p>`).join('\n')
    + '\n<p><a class="btn primary" href="/play/kiteverse">Play KiteVerse free</a></p>\n<p>More: <a href="/blog/how-to-play-ar-kite-game">how to play in AR</a> · <a href="/ar-games">AR games</a></p>';
}
function plain(path, p, graph, robots) {
  const trail = path.startsWith('/blog/') ? '<a href="/">Home</a> › <a href="/blog">Blog</a>' : '<a href="/">Home</a>';
  let h = path === '/404' ? `<title>${esc(p.title)}</title>\n<meta name="robots" content="${robots}">` : head(path, p, graph);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#07060f">
${h}
${icons}
${fonts}
<link rel="stylesheet" href="/css/app.css">
</head>
<body class="plain">
<div class="bgfx" aria-hidden="true"><i></i><i></i><i></i></div>
<header class="head">${brand}<div class="grow"></div><a class="btn primary sm" href="/games">Play games</a></header>
<main class="page-info article"><p class="crumbs">${trail}</p>
<h1 class="info-title">${esc(p.h1)}</h1>${p.article ? `\n<p class="fine">By Gamoria · <time datetime="${p.article}">${new Date(p.article + 'T00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}</time></p>` : ''}
${p.md ? markdown(p.md) : p.body}
</main>
${footer}
</body>
</html>
`;
}
for (const [path, p] of Object.entries(STATIC_PAGES)) {
  const c = crumbs([['Home', '/'], ...(path.startsWith('/blog/') ? [['Blog', '/blog']] : []), [p.h1, path]]);
  write(p.file, plain(path, p, p.article ? [{ '@type': 'BlogPosting', headline: p.h1, description: p.description, image: SITE + p.image, datePublished: p.article, author: { '@id': `${SITE}/#org` }, publisher: { '@id': `${SITE}/#org` }, mainEntityOfPage: SITE + path }, c] : [c]));
}
write('404.html', plain('/404', { title: 'Page not found | Gamoria', h1: 'Level not found', body: '<p>This page does not exist, but the games do.</p><p><a class="btn primary" href="/games">See all games</a></p>' }, [], 'noindex'));

// ---- sitemap, robots, addresses
const all = { ...pages, ...STATIC_PAGES };
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${Object.entries(all).map(([u, p]) => `  <url><loc>${SITE + u}</loc>${p.article ? `<lastmod>${p.article}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`);
write('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
const fbUrl = new URL('firebase.json', root), fb = JSON.parse(fs.readFileSync(fbUrl, 'utf8'));
const own = Object.entries(all).filter(([u]) => u !== '/').map(([source, p]) => ({ source, destination: '/' + p.file }));
fb.hosting.rewrites = [...own, ...['/play/**', '/u/**', '/chat', '/chat/**'].map((source) => ({ source, destination: '/pages/app.html' }))];
// The bare game files are what the play pages embed: point search engines at the play page.
fb.hosting.headers = [...fb.hosting.headers.filter((h) => !h.headers.some((x) => x.key === 'Link')), ...GAMES.map((g) => ({ source: g.url, headers: [{ key: 'Link', value: `<${SITE}/play/${g.id}>; rel="canonical"` }] }))];
fs.writeFileSync(fbUrl, JSON.stringify(fb, null, 2) + '\n');
console.log(`${Object.keys(all).length} pages`);
