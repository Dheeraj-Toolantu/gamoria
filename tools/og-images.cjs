// Draws the 1200x630 link-preview pictures in public/img/og/. Run by hand when a cover changes:
//   node tools/og-images.cjs     (needs Playwright with Chromium)
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const pub = path.join(__dirname, '../public');
const uri = (f, t) => `data:${t};base64,${fs.readFileSync(path.join(pub, f)).toString('base64')}`;
const cover = (id) => uri(`img/${id}-cover.svg`, 'image/svg+xml');
const card = (bg, title, sub, extra = '') => `<style>*{margin:0;box-sizing:border-box}body{width:1200px;height:630px;overflow:hidden;background:#07060f;color:#fff;font-family:Orbitron,'Exo 2',system-ui,sans-serif;position:relative}
.bg{position:absolute;inset:0}.bg img{width:100%;height:100%;object-fit:cover}.sh{position:absolute;inset:0;background:linear-gradient(90deg,rgba(7,6,15,.94) 0%,rgba(7,6,15,.78) 48%,rgba(7,6,15,.1) 85%)}
.t{position:absolute;left:64px;top:0;bottom:0;width:690px;display:flex;flex-direction:column;justify-content:center;gap:22px}h1{font-weight:900;font-size:76px;line-height:1.04}p{font:700 34px/1.3 'Exo 2',system-ui,sans-serif;color:#e4defc}
.u{align-self:flex-start;font:800 30px 'Exo 2',system-ui,sans-serif;background:linear-gradient(135deg,#7a3cff,#ff3d7f);border-radius:40px;padding:12px 28px}.shot{position:absolute;right:70px;top:36px;height:558px;border-radius:26px;border:5px solid #fff;box-shadow:0 20px 60px #000}</style>
<div class="bg">${bg}</div><div class="sh"></div>${extra}<div class="t"><h1>${title}</h1><p>${sub}</p><span class="u">gamoria.in</span></div>`;
const one = (id) => `<img src="${cover(id)}">`;
const grid = `<div style="display:grid;grid-template-columns:1fr 1fr;height:100%">${['kiteverse', 'yoddha', 'glassrunner', 'glassbreaker'].map((g) => `<img src="${cover(g)}" style="height:315px">`).join('')}</div>`;
const pics = {
  home: card(grid, 'Free online games &amp; AR games', 'Play with friends in your browser. No download.'),
  kiteverse: card(one('kiteverse'), 'KiteVerse', 'Free AR kite game. Walk, catch, battle friends.', `<img class="shot" src="${uri('img/seo/kiteverse-ar-catch.jpg', 'image/jpeg')}">`),
  yoddha: card(one('yoddha'), 'YODDHA', 'Free 3D fighting game with a 100-warrior battle royale'),
  glassrunner: card(one('glassrunner'), 'GLASS BREAKER', 'Free 3D endless runner. Smash the glass.'),
  glassbreaker: card(one('glassbreaker'), 'ORBIX', 'Free glass brick breaker with live 90-second duels'),
};
(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1200, height: 630 } });
  for (const [n, h] of Object.entries(pics)) {
    await p.setContent(`<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Exo+2:wght@700;800&family=Orbitron:wght@900&display=swap">${h}`, { waitUntil: 'networkidle' });
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: path.join(pub, `img/og/${n}.jpg`), type: 'jpeg', quality: 84 });
  }
  await b.close();
})();
