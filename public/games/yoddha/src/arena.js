import * as THREE from 'three';
import { mergeChildren } from './merge.js';

const rand = (a, b) => a + Math.random() * (b - a);
function seeded(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

function canvasTex(size, draw, repeat = 1, srgb = true) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat);
  t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function speckle(g, s, n, cols, rmin, rmax, alpha) {
  const r = seeded(7);
  for (let i = 0; i < n; i++) {
    g.globalAlpha = alpha * (0.4 + r());
    g.fillStyle = cols[Math.floor(r() * cols.length)];
    g.beginPath(); g.arc(r() * s, r() * s, rmin + r() * (rmax - rmin), 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1;
}

function skyMaterial(o) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color(o.top) }, mid: { value: new THREE.Color(o.mid) }, bot: { value: new THREE.Color(o.bot) },
      sunDir: { value: o.sunDir.clone().normalize() }, sunCol: { value: new THREE.Color(o.sunCol) }, sunSize: { value: o.sunSize },
      haze: { value: o.haze || 0 }, stars: { value: o.stars || 0 }, clouds: { value: o.clouds || 0 }, cloudCol: { value: new THREE.Color(o.cloudCol || 0x000000) }, uT: { value: 0 }, flash: { value: 0 },
    },
    vertexShader: 'varying vec3 vD; void main(){ vD=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_Position.z=gl_Position.w*0.9999; }',
    fragmentShader: `
      uniform vec3 top, mid, bot, sunDir, sunCol, cloudCol; uniform float sunSize, stars, clouds, uT, flash, haze; varying vec3 vD;
      float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
      float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        float a=h(vec3(i,0.)), b=h(vec3(i+vec2(1,0),0.)), c=h(vec3(i+vec2(0,1),0.)), d=h(vec3(i+vec2(1,1),0.));
        return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }
      float fbm(vec2 p){ float v=0.,a=.5; for(int i=0;i<5;i++){ v+=a*n2(p); p*=2.03; a*=.5;} return v; }
      void main(){
        float y=vD.y;
        vec3 col = y>0.0 ? mix(mid, top, pow(clamp(y,0.,1.),0.55)) : mix(mid, bot, clamp(-y*4.0,0.,1.));
        float sd=max(dot(vD, sunDir),0.0);
        col += sunCol*pow(sd, 6.0)*0.35 + sunCol*pow(sd, 60.0)*0.6;
        col += sunCol*smoothstep(1.0-sunSize, 1.0-sunSize*0.7, sd)*3.0;
        if(stars>0.0 && y>0.0){ vec3 q=floor(vD*260.0); float s=h(q); col += vec3(1.0)*step(0.9975,s)*stars*(0.5+0.5*sin(uT*3.0+s*100.0))*smoothstep(0.0,0.3,y); }
        if(haze>0.0){ // glowing horizon band, brightest toward the sun
          float hb=exp(-abs(y)*9.0); col += sunCol*hb*haze*(0.25+0.75*pow(sd,4.0))*0.55; }
        if(clouds>0.0 && y>-0.05){ vec2 uv=vD.xz/(y+0.25)*1.4 + vec2(uT*0.01,0.0); float f=fbm(uv); float c=smoothstep(0.45,0.85,f);
          float rim=smoothstep(0.5,0.75,f)-smoothstep(0.75,0.95,f); // sun-lit cloud edges
          vec3 cc=cloudCol + sunCol*pow(sd,3.0)*0.4 + sunCol*rim*haze*(0.35+pow(sd,2.0))*0.8;
          col=mix(col, cc, c*clouds*smoothstep(-0.05,0.25,y)); }
        col += vec3(0.8,0.85,1.0)*flash;
        gl_FragColor=vec4(col,1.0);
      }`,
  });
}

function addSky(group, o) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 24), skyMaterial(o));
  m.renderOrder = -1; m.frustumCulled = false; group.add(m); return m;
}

function sunLight(group, color, intensity, pos, q) {
  const l = new THREE.DirectionalLight(color, intensity);
  l.position.copy(pos); l.target.position.set(0, 0, 0);
  l.castShadow = q.shadows > 0;
  if (l.castShadow) {
    l.shadow.mapSize.set(q.shadows, q.shadows);
    const c = l.shadow.camera; c.left = -11; c.right = 11; c.top = 11; c.bottom = -11; c.near = 1; c.far = 120;
    l.shadow.bias = -0.0004; l.shadow.normalBias = 0.03; l.shadow.radius = 3;
  }
  group.add(l); group.add(l.target); return l;
}

const M = (o) => new THREE.MeshStandardMaterial(o);
function put(group, geo, mat, p, r = [0, 0, 0], s = [1, 1, 1], shadow = true) {
  const m = new THREE.Mesh(geo, mat); m.position.set(...p); m.rotation.set(...r); m.scale.set(...s);
  m.castShadow = shadow; m.receiveShadow = true; group.add(m); return m;
}

function lathe(points, seg = 20, folds = 0, amp = 0) {
  const g = new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), seg);
  if (folds) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), k = 1 + Math.sin(Math.atan2(z, x) * folds) * amp; p.setX(i, x * k); p.setZ(i, z * k); }
    g.computeVertexNormals();
  }
  return g;
}
// ---------------------------------------------------------------- textures for the battlefield
// Height map (0..1 per pixel) to a tangent-space normal map canvas.
function normalFromHeight(h, s, strength = 2) {
  const c = document.createElement('canvas'); c.width = c.height = s;
  const g = c.getContext('2d'), img = g.createImageData(s, s), d = img.data;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const l = h[y * s + ((x - 1 + s) % s)], r = h[y * s + ((x + 1) % s)];
    const u = h[((y - 1 + s) % s) * s + x], b = h[((y + 1) % s) * s + x];
    let nx = (l - r) * strength, ny = (u - b) * strength, nz = 1;
    const k = 1 / Math.hypot(nx, ny, nz); nx *= k; ny *= k; nz *= k;
    const i = (y * s + x) * 4; d[i] = (nx * 0.5 + 0.5) * 255; d[i + 1] = (ny * 0.5 + 0.5) * 255; d[i + 2] = (nz * 0.5 + 0.5) * 255; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0); return c;
}
function toTex(canvas, repeat, srgb) {
  const t = new THREE.CanvasTexture(canvas); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat);
  t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}
// Tileable value noise (for texture detail).
function tileNoise(s, cells, seed) {
  const r = seeded(seed), grid = new Float32Array(cells * cells); for (let i = 0; i < grid.length; i++) grid[i] = r();
  return (x, y) => {
    const fx = (x / s) * cells, fy = (y / s) * cells, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    const a = grid[(iy % cells) * cells + (ix % cells)], b = grid[(iy % cells) * cells + ((ix + 1) % cells)];
    const c = grid[((iy + 1) % cells) * cells + (ix % cells)], d = grid[((iy + 1) % cells) * cells + ((ix + 1) % cells)];
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}
// Dry cracked earth: Voronoi plates with dark cracks, curled plate edges, fine grit.
// Returns albedo, normal and roughness textures (all tileable).
function crackedEarth(s, repeat) {
  const h = new Float32Array(s * s), col = new Uint8ClampedArray(s * s * 4);
  const layers = [{ n: 9, w: 0.03, seed: 3, k: 1 }, { n: 23, w: 0.026, seed: 8, k: 0.5 }];
  const crack = new Float32Array(s * s), plate = new Float32Array(s * s), edge = new Float32Array(s * s);
  for (const L of layers) {
    const r = seeded(L.seed), pts = [];
    for (let j = 0; j < L.n; j++) for (let i = 0; i < L.n; i++) pts.push([(i + 0.15 + r() * 0.7) / L.n, (j + 0.15 + r() * 0.7) / L.n, r()]);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const u = x / s, v = y / s, ci = Math.floor(u * L.n), cj = Math.floor(v * L.n);
      let f1 = 9, f2 = 9, id = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = (ci + di + L.n) % L.n, jj = (cj + dj + L.n) % L.n, p = pts[jj * L.n + ii];
        let dx = p[0] - u, dy = p[1] - v; if (dx > 0.5) dx -= 1; if (dx < -0.5) dx += 1; if (dy > 0.5) dy -= 1; if (dy < -0.5) dy += 1;
        const d = Math.hypot(dx, dy) * L.n;
        if (d < f1) { f2 = f1; f1 = d; id = p[2]; } else if (d < f2) f2 = d;
      }
      const e = f2 - f1, i = y * s + x;
      const c = 1 - Math.min(1, e / (L.w * L.n / 9 * 2.2));
      crack[i] = Math.max(crack[i], Math.pow(Math.max(0, c), 3) * L.k);
      if (L.k === 1) { plate[i] = id; edge[i] = Math.min(1, e * 2.2); }
    }
  }
  const nz = tileNoise(s, 16, 5), nz2 = tileNoise(s, 64, 6), nz3 = tileNoise(s, 6, 17), nzc = tileNoise(s, 40, 19), rr = seeded(13);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const i = y * s + x, n = nz(x, y), n2 = nz2(x, y), grit = rr();
    // Cracks fade in and out along their length; dusty drifts bury them in patches.
    const drift = THREE.MathUtils.smoothstep(nz3(x, y), 0.5, 0.75);
    crack[i] *= (0.25 + 0.75 * THREE.MathUtils.smoothstep(nzc(x, y), 0.25, 0.6)) * (1 - drift * 0.8);
    const curl = Math.pow(1 - edge[i], 4) * 0.25; // plates curl up at their edges
    h[i] = 0.55 + n * 0.12 + n2 * 0.08 + grit * 0.03 + curl - crack[i] * 0.85;
    const base = 0.86 + plate[i] * 0.12 + (n - 0.5) * 0.3 + (n2 - 0.5) * 0.12 + (grit - 0.5) * 0.08;
    let R = 146 * base, G = 98 * base, B = 66 * base;
    const dust = Math.max(0, n2 - 0.55) * 1.4 + drift * 0.9; R += dust * 38; G += dust * 30; B += dust * 22; // pale dust
    const cr = crack[i]; R = R * (1 - cr * 0.78) + 22 * cr; G = G * (1 - cr * 0.8) + 11 * cr; B = B * (1 - cr * 0.8) + 7 * cr;
    col[i * 4] = R; col[i * 4 + 1] = G; col[i * 4 + 2] = B; col[i * 4 + 3] = 255;
  }
  const mk = (fill) => { const c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d'); const im = g.createImageData(s, s); fill(im.data); g.putImageData(im, 0, 0); return c; };
  const albedo = mk((d) => d.set(col));
  const rough = mk((d) => { for (let i = 0; i < s * s; i++) { const v = 200 + crack[i] * 40 - edge[i] * 15; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; } });
  return { map: toTex(albedo, repeat, true), normalMap: toTex(normalFromHeight(h, s, 4), repeat, false), roughnessMap: toTex(rough, repeat, false) };
}
// Sandstone blocks for forts, temples and ruins.
function sandstone(s, repeat, seed = 4, tone = [168, 104, 66]) {
  const h = new Float32Array(s * s), r = seeded(seed), nz = tileNoise(s, 24, seed + 1), nz2 = tileNoise(s, 96, seed + 2);
  const c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d'); const im = g.createImageData(s, s), d = im.data;
  const rows = 8, rh = s / rows, offs = [], cols = [];
  for (let j = 0; j < rows; j++) { offs.push(r() * s); const row = []; let x = 0; while (x < s) { const w = s / 4 + r() * s / 3; row.push([x, Math.min(s, x + w), 0.8 + r() * 0.35]); x += w; } cols.push(row); }
  for (let y = 0; y < s; y++) {
    const j = Math.floor(y / rh), yy = y - j * rh, row = cols[j];
    for (let x = 0; x < s; x++) {
      const xs = (x + offs[j]) % s; let blk = row[0], dx = 99;
      for (const b of row) if (xs >= b[0] && xs < b[1]) { blk = b; dx = Math.min(xs - b[0], b[1] - xs); }
      const dy = Math.min(yy, rh - yy), m = Math.min(dx, dy), i = y * s + x;
      const mortar = m < 3 ? 1 : m < 6 ? (6 - m) / 3 : 0;
      const n = nz(x, y), n2 = nz2(x, y), chip = n2 > 0.78 ? (n2 - 0.78) * 3 : 0;
      h[i] = 0.7 - mortar * 0.5 + n * 0.1 + n2 * 0.06 - chip * 0.3 - (m < 10 ? (10 - m) * 0.012 : 0);
      const k = blk[2] * (0.85 + n * 0.3 + (n2 - 0.5) * 0.15) * (1 - mortar * 0.45) * (1 - chip * 0.4);
      d[i * 4] = tone[0] * k; d[i * 4 + 1] = tone[1] * k; d[i * 4 + 2] = tone[2] * k; d[i * 4 + 3] = 255;
    }
  }
  g.putImageData(im, 0, 0);
  return { map: toTex(c, repeat, true), normalMap: toTex(normalFromHeight(h, s, 4), repeat, false) };
}
// Stone slabs (temple granite, wet ghat stone): staggered slabs with worn, bevelled joints. `wet` adds glossy
// rain puddles that gather along the joints (dark, flat, mirror-smooth) and moss in the cracks.
// Returns albedo, normal and roughness textures (tileable; set the repeat with rep()).
function flagstones(s, { seed = 5, tone = [110, 104, 96], rows = 5, wet = 0, polish = 0 } = {}) {
  const h = new Float32Array(s * s), r = seeded(seed), nz = tileNoise(s, 20, seed + 1), nz2 = tileNoise(s, 80, seed + 2), nzp = tileNoise(s, 7, seed + 3);
  const col = new Uint8ClampedArray(s * s * 4), rg = new Uint8ClampedArray(s * s * 4);
  const rh = s / rows, offs = [], cols = [];
  for (let j = 0; j < rows; j++) { offs.push(r() * s); const row = []; let x = 0; while (x < s - 4) { const w = Math.min(s - x, rh * (0.9 + r() * 1.2)); row.push([x, x + w, 0.8 + r() * 0.32, r()]); x += w; } cols.push(row); }
  for (let y = 0; y < s; y++) {
    const j = Math.min(rows - 1, Math.floor(y / rh)), yy = y - j * rh, row = cols[j];
    for (let x = 0; x < s; x++) {
      const xs = (x + offs[j]) % s; let blk = row[row.length - 1], dx = 99;
      for (const b of row) if (xs >= b[0] && xs < b[1]) { blk = b; dx = Math.min(xs - b[0], b[1] - xs); }
      const dy = Math.min(yy, rh - yy), m = Math.min(dx, dy), i = y * s + x;
      const joint = m < 2 ? 1 : m < 5 ? (5 - m) / 3 : 0, bevel = m < 10 ? (10 - m) / 10 : 0;
      const n = nz(x, y), n2 = nz2(x, y), chip = n2 > 0.8 ? (n2 - 0.8) * 3 : 0;
      let hh = 0.7 - joint * 0.55 - bevel * 0.1 + n * 0.08 + n2 * 0.05 + (blk[3] - 0.5) * 0.05 - chip * 0.2;
      const pud = wet ? THREE.MathUtils.smoothstep(nzp(x, y) + bevel * 0.12, 0.6, 0.68) * Math.min(1, wet * 1.4) : 0;
      hh = hh * (1 - pud) + 0.62 * pud; h[i] = hh;
      let k = blk[2] * (0.85 + n * 0.3 + (n2 - 0.5) * 0.18) * (1 - joint * 0.55) * (1 - chip * 0.3);
      k *= 1 - wet * 0.22 - pud * 0.38;
      let R = tone[0] * k, G = tone[1] * k, B = tone[2] * k;
      if (wet && bevel > 0.3 && n2 > 0.45) { const mo = (bevel - 0.3) * (n2 - 0.45) * 2.2 * wet; R *= 1 - mo * 0.5; G *= 1 + mo * 0.25; B *= 1 - mo * 0.45; } // moss
      col[i * 4] = R; col[i * 4 + 1] = G; col[i * 4 + 2] = B; col[i * 4 + 3] = 255;
      let ro = 205 - polish * 120 * (0.6 + n * 0.6) - wet * 85 + joint * 40 + chip * 30;
      ro = ro * (1 - pud) + 58 * pud; // glossy but not mirror: no glare hot spots
      rg[i * 4] = rg[i * 4 + 1] = rg[i * 4 + 2] = Math.max(8, Math.min(255, ro)); rg[i * 4 + 3] = 255;
    }
  }
  const mk = (src) => { const c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d'); const im = g.createImageData(s, s); im.data.set(src); g.putImageData(im, 0, 0); return c; };
  return { map: toTex(mk(col), 1, true), normalMap: toTex(normalFromHeight(h, s, 3), 1, false), roughnessMap: toTex(mk(rg), 1, false) };
}
function rep(t, x, y = x) { for (const k of ['map', 'normalMap', 'roughnessMap', 'emissiveMap']) if (t[k]) { t[k].repeat.set(x, y); t[k].needsUpdate = true; } return t; }
function cloneTex(t) { const o = {}; for (const k in t) o[k] = t[k].clone(); return o; }
// Carved stone relief from a height drawing (white = raised): friezes, panels. Albedo darkens in the recesses.
function relief(s, draw, tone, seed = 3) {
  const c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, s, s); g.fillStyle = g.strokeStyle = '#fff'; draw(g, s);
  const src = g.getImageData(0, 0, s, s).data, h = new Float32Array(s * s), nz = tileNoise(s, 32, seed), nz2 = tileNoise(s, 128, seed + 1);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) { // soft 3x3 blur so the carving has rounded edges
    let a = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) a += src[(((y + dy + s) % s) * s + ((x + dx + s) % s)) * 4];
    h[y * s + x] = a / (9 * 255);
  }
  const out = document.createElement('canvas'); out.width = out.height = s; const og = out.getContext('2d'); const im = og.createImageData(s, s), d = im.data;
  for (let i = 0; i < s * s; i++) {
    const x = i % s, y = (i / s) | 0, n = nz(x, y), n2 = nz2(x, y), k = (0.55 + 0.45 * h[i]) * (0.85 + n * 0.25 + (n2 - 0.5) * 0.15);
    d[i * 4] = tone[0] * k; d[i * 4 + 1] = tone[1] * k; d[i * 4 + 2] = tone[2] * k; d[i * 4 + 3] = 255;
    h[i] = h[i] * 0.8 + n * 0.06 + n2 * 0.04;
  }
  og.putImageData(im, 0, 0);
  return { map: toTex(out, 1, true), normalMap: toTex(normalFromHeight(h, s, 5), 1, false) };
}
// Frieze band: bead rows, lotus petals and dentils (used on lintels, plinths and wall copings).
function drawFrieze(g, s) {
  g.fillRect(0, 0, s, s * 0.06); g.fillRect(0, s * 0.94, s, s * 0.06);
  for (let x = 0; x < s; x += s / 32) { g.beginPath(); g.arc(x + s / 64, s * 0.12, s / 90, 0, 7); g.fill(); g.beginPath(); g.arc(x + s / 64, s * 0.88, s / 90, 0, 7); g.fill(); }
  for (let x = 0; x < s; x += s / 12) { g.beginPath(); g.ellipse(x + s / 24, s * 0.5, s / 30, s * 0.26, 0, 0, 7); g.fill(); }
  g.globalAlpha = 0.6; for (let x = 0; x < s; x += s / 12) { g.beginPath(); g.ellipse(x, s * 0.5, s / 60, s * 0.16, 0, 0, 7); g.fill(); } g.globalAlpha = 1;
  for (let x = 0; x < s; x += s / 24) g.fillRect(x, s * 0.2, s / 50, s * 0.07), g.fillRect(x, s * 0.73, s / 50, s * 0.07);
}
// Wall panel: framed niches with lotus medallions.
function drawPanel(g, s) {
  g.lineWidth = s / 40; g.strokeRect(s * 0.05, s * 0.05, s * 0.9, s * 0.9);
  g.lineWidth = s / 80; g.strokeRect(s * 0.12, s * 0.12, s * 0.76, s * 0.76);
  g.beginPath(); g.moveTo(s * 0.3, s * 0.82); g.lineTo(s * 0.3, s * 0.45); g.quadraticCurveTo(s * 0.5, s * 0.2, s * 0.7, s * 0.45); g.lineTo(s * 0.7, s * 0.82); g.stroke(); // arched niche
  g.save(); g.translate(s * 0.5, s * 0.56); for (let k = 0; k < 8; k++) { g.rotate(Math.PI / 4); g.beginPath(); g.ellipse(0, s * 0.07, s * 0.025, s * 0.065, 0, 0, 7); g.fill(); } g.beginPath(); g.arc(0, 0, s * 0.035, 0, 7); g.fill(); g.restore();
}
// Marigold garland surface (orange and yellow florets).
function marigoldTex() {
  return canvasTex(256, (g, s) => {
    g.fillStyle = '#b8500c'; g.fillRect(0, 0, s, s); const r = seeded(77);
    for (let i = 0; i < 900; i++) { const x = r() * s, y = r() * s, rad = 3 + r() * 6; g.fillStyle = r() < 0.7 ? `hsl(${28 + r() * 10},95%,${45 + r() * 15}%)` : `hsl(${45 + r() * 8},100%,${50 + r() * 12}%)`; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill(); }
  }, 1);
}
// Weathered haveli facade: plaster with rain streaks, arched windows (some lit), cornices.
function facadeTex(seed, wall) {
  const s = 256, r = seeded(seed), w = new THREE.Color(wall);
  const c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d');
  const e = document.createElement('canvas'); e.width = e.height = s; const eg = e.getContext('2d'); eg.fillStyle = '#000'; eg.fillRect(0, 0, s, s);
  g.fillStyle = `rgb(${w.r * 255 | 0},${w.g * 255 | 0},${w.b * 255 | 0})`; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 60; i++) { const x = r() * s, gr = g.createLinearGradient(0, 0, 0, s); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, `rgba(20,24,20,${0.15 + r() * 0.25})`); g.fillStyle = gr; g.fillRect(x, r() * s * 0.5, 2 + r() * 8, s); } // rain streaks
  speckle(g, s, 500, ['rgba(255,255,255,.08)', 'rgba(0,0,0,.12)'], 2, 12, 0.6);
  const floors = 4, colsN = 3;
  for (let f = 0; f < floors; f++) {
    const y0 = f * s / floors; g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(0, y0 + s / floors - 6, s, 6); g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(0, y0 + s / floors - 9, s, 3); // cornice
    for (let k = 0; k < colsN; k++) {
      const cx = (k + 0.5) * s / colsN, ww = s / colsN * 0.34, hh = s / floors * 0.5, top = y0 + s / floors * 0.2;
      const arch = (ctx) => { ctx.beginPath(); ctx.moveTo(cx - ww / 2, top + hh); ctx.lineTo(cx - ww / 2, top + ww / 2); ctx.arc(cx, top + ww / 2, ww / 2, Math.PI, 0); ctx.lineTo(cx + ww / 2, top + hh); ctx.closePath(); };
      g.fillStyle = 'rgba(255,240,220,.35)'; g.save(); g.translate(0, 0); arch(g); g.lineWidth = 5; g.strokeStyle = 'rgba(255,240,220,.3)'; g.stroke(); g.restore();
      const lit = r() < 0.2; g.fillStyle = lit ? '#5a3418' : '#120e0c'; arch(g); g.fill();
      if (lit) { const gr = eg.createRadialGradient(cx, top + hh * 0.6, 2, cx, top + hh * 0.6, hh); gr.addColorStop(0, '#ffb45a'); gr.addColorStop(1, '#6a3010'); eg.fillStyle = gr; arch(eg); eg.fill(); }
      g.fillStyle = 'rgba(0,0,0,.5)'; g.fillRect(cx - 1, top + 4, 2, hh - 4); // window bar
    }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const te = new THREE.CanvasTexture(e); te.colorSpace = THREE.SRGBColorSpace;
  return { map: t, emissiveMap: te };
}
// Low drifting mist / dust banks (soft sprites).
function addBanks(arena, g, R, n, color, rgb, op, rMin, rMax, yMax, zBias = 0) {
  arena.dustBanks ||= [];
  const t = softTex(rgb);
  for (let i = 0; i < n; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, color, transparent: true, depthWrite: false, opacity: op * (0.6 + R() * 0.8), fog: true }));
    const a = R() * Math.PI * 2, d = rMin + R() * (rMax - rMin), sc = 6 + R() * 10;
    sp.position.set(Math.cos(a) * d, 0.4 + R() * yMax, Math.sin(a) * d + zBias); sp.scale.set(sc * 1.8, sc * 0.5, 1);
    sp.userData.keep = true; sp.userData.v = 0.2 + R() * 0.5; sp.renderOrder = 3; g.add(sp); arena.dustBanks.push(sp);
  }
}
// Faint additive light shafts.
function addShafts(g, n, color, op, place) {
  const t = softTex('255,255,255');
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(5, 70), new THREE.MeshBasicMaterial({ map: t, color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
    place(m, i); m.userData.keep = true; g.add(m);
  }
}

// Breaks up texture tiling over large areas with a world-space tint.
function macroVariation(mat, scale = 0.035, amt = 0.28) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vMacroW;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvMacroW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vMacroW;
      float mh(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float mn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(mh(i),mh(i+vec2(1,0)),f.x),mix(mh(i+vec2(0,1)),mh(i+vec2(1,1)),f.x),f.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      { vec2 q = vMacroW.xz * ${scale.toFixed(4)}; float m = mn(q) * 0.6 + mn(q * 3.1) * 0.3 + mn(q * 9.7) * 0.1;
        diffuseColor.rgb *= mix(1.0 - ${amt.toFixed(3)}, 1.0 + ${amt.toFixed(3)} * 0.6, m); }`);
  };
}
// Footprints, scuffs and scorch marks around the fighting circle (transparent decal).
function scuffDecal(s) {
  const c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d'); const r = seeded(31);
  g.translate(s / 2, s / 2); const k = s / 22;
  const foot = (x, y, a) => { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = 'rgba(40,18,10,.32)'; g.beginPath(); g.ellipse(0, -k * 0.07, k * 0.075, k * 0.13, 0, 0, 7); g.fill(); g.beginPath(); g.ellipse(0, k * 0.12, k * 0.06, k * 0.07, 0, 0, 7); g.fill(); g.restore(); };
  for (let t = 0; t < 26; t++) { // footprint trails
    let x = (r() - 0.5) * 16 * k, y = (r() - 0.5) * 16 * k, a = r() * 6.28;
    for (let i = 0; i < 6; i++) { const side = i % 2 ? 1 : -1; foot(x + Math.cos(a) * side * k * 0.12, y + Math.sin(a) * side * k * 0.12, a + Math.PI / 2); x += Math.cos(a + Math.PI / 2) * k * 0.55; y += Math.sin(a + Math.PI / 2) * k * 0.55; a += (r() - 0.5) * 0.5; }
  }
  for (let i = 0; i < 18; i++) { // drag / slide marks
    const x = (r() - 0.5) * 15 * k, y = (r() - 0.5) * 15 * k, a = r() * 6.28, l = (0.8 + r() * 1.6) * k;
    g.strokeStyle = 'rgba(50,22,12,.22)'; g.lineWidth = k * (0.08 + r() * 0.12); g.lineCap = 'round';
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + (r() - 0.5) * k, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  for (let i = 0; i < 7; i++) { // scorch and dust patches
    const x = (r() - 0.5) * 14 * k, y = (r() - 0.5) * 14 * k, rad = (0.6 + r() * 1.4) * k;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, `rgba(${r() < 0.5 ? '25,12,8' : '200,150,110'},.35)`); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
// Temple floor offerings: marigold and rose petals, kumkum and turmeric powder, oil and wax stains, rice grains.
function offeringDecal(s) {
  const c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d'); const r = seeded(57);
  g.translate(s / 2, s / 2); const k = s / 24;
  for (let i = 0; i < 14; i++) { // oil stains near the lamps and diyas
    const a = r() * 6.28, d = (7 + r() * 4) * k, x = Math.cos(a) * d, y = Math.sin(a) * d, rad = (0.4 + r() * 0.9) * k;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, 'rgba(20,14,8,.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill();
  }
  for (let i = 0; i < 9; i++) { // kumkum (red) and haldi (yellow) powder smudges
    const x = (r() - 0.5) * 18 * k, y = (r() - 0.5) * 18 * k, rad = (0.25 + r() * 0.5) * k, col = r() < 0.6 ? '200,30,40' : '230,170,30';
    const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, `rgba(${col},.55)`); gr.addColorStop(1, `rgba(${col},0)`); g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill();
  }
  const petal = (x, y, a, col, sz) => { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = col; g.beginPath(); g.ellipse(0, 0, sz, sz * 0.55, 0, 0, 7); g.fill(); g.restore(); };
  for (let i = 0; i < 1400; i++) { // petals, denser toward the pillars and lamps, thinner in the fighting circle
    const a = r() * 6.28, d = Math.pow(r(), 0.45) * 11.5 * k; if (d < 6 * k && r() < 0.7) continue;
    const t = r(), col = t < 0.55 ? `hsl(${26 + r() * 10},95%,${45 + r() * 12}%)` : t < 0.8 ? `hsl(${45 + r() * 6},100%,${50 + r() * 10}%)` : `hsl(${350 + r() * 8},70%,${35 + r() * 10}%)`;
    petal(Math.cos(a) * d, Math.sin(a) * d, r() * 6.28, col, k * (0.05 + r() * 0.05));
  }
  g.fillStyle = 'rgba(240,235,220,.7)'; for (let i = 0; i < 500; i++) { const a = r() * 6.28, d = (8 + r() * 3.5) * k; g.fillRect(Math.cos(a) * d, Math.sin(a) * d, k * 0.03, k * 0.015); } // rice
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function softTex(rgb) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, `rgba(${rgb},.55)`); gr.addColorStop(0.5, `rgba(${rgb},.2)`); gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// Irregular boulder: displaced icosphere.
const rockGeos = [];
function rockGeo(i) {
  if (rockGeos[i]) return rockGeos[i];
  const g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position, r = seeded(50 + i * 7);
  const seeds = [...Array(5)].map(() => new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize());
  const v = new THREE.Vector3();
  for (let k = 0; k < p.count; k++) {
    v.fromBufferAttribute(p, k); let d = 1;
    for (const s of seeds) d -= Math.max(0, v.dot(s) - 0.55) * 0.6; // flat facets
    d *= 0.9 + (Math.sin(v.x * 7.1 + i) * Math.sin(v.y * 6.3) * Math.sin(v.z * 5.7)) * 0.12;
    v.multiplyScalar(d); p.setXYZ(k, v.x, v.y, v.z);
  }
  g.computeVertexNormals(); return (rockGeos[i] = g);
}
// Mountain ridge: a curved strip whose top edge follows layered noise.
function ridge(radius, a0, a1, height, seed, segs = 90) {
  const r = seeded(seed), oct = [...Array(4)].map((_, i) => [r() * 10, 2 ** i * (2 + r())]);
  const pos = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, a = a0 + (a1 - a0) * t;
    let y = 0; oct.forEach(([ph, f], k) => { y += Math.sin(t * f * 6.28 + ph) * (0.5 ** k); });
    y = height * (0.55 + 0.45 * y) * (0.6 + 0.4 * Math.sin(t * Math.PI));
    const x = Math.cos(a) * radius, z = Math.sin(a) * radius;
    pos.push(x, -6, z, x, Math.max(2, y), z);
    if (i) { const b = i * 2; idx.push(b - 2, b, b - 1, b - 1, b, b + 1); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function banner(group, color, x, z, h = 4.5, list) {
  const pole = put(group, new THREE.CylinderGeometry(0.05, 0.06, h, 6), M({ color: 0x3a2412, roughness: 0.8 }), [x, h / 2, z], [rand(-0.08, 0.08), 0, rand(-0.08, 0.08)]);
  const geo = new THREE.PlaneGeometry(1.4, 0.9, 10, 5); geo.translate(0.7, 0, 0);
  // Tattered bottom edge
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) < -0.4) p.setY(i, p.getY(i) + Math.random() * 0.25);
  const cloth = new THREE.Mesh(geo, M({ color, roughness: 0.85, side: THREE.DoubleSide, emissive: color, emissiveIntensity: 0.08 }));
  cloth.castShadow = true; cloth.position.set(x, h - 0.6, z); cloth.rotation.y = rand(0, 6.28);
  cloth.userData.rest = Float32Array.from(p.array); cloth.userData.ph = rand(0, 6);
  group.add(cloth); list.push(cloth);
  put(group, new THREE.ConeGeometry(0.08, 0.25, 6), M({ color: 0xd4a23a, metalness: 1, roughness: 0.3 }), [x, h + 0.1, z]);
  return pole;
}
function waveCloth(c, t, amp = 0.18) {
  const p = c.geometry.attributes.position, r = c.userData.rest;
  for (let i = 0; i < p.count; i++) {
    const x = r[i * 3], y = r[i * 3 + 1];
    p.setZ(i, Math.sin(t * 3.5 + x * 3 + c.userData.ph) * amp * x + Math.sin(t * 5 + y * 4) * 0.03 * x);
  }
  p.needsUpdate = true; c.geometry.computeVertexNormals();
}

function chariotWheel(group, x, z, tilt, mat, gold) {
  const w = new THREE.Group(); group.add(w);
  w.position.set(x, 0.55, z); w.rotation.set(tilt, rand(0, 6), 0);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.06, 8, 28), mat); rim.castShadow = true; w.add(rim);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.2, 10), gold); hub.rotation.x = Math.PI / 2; w.add(hub);
  for (let i = 0; i < 8; i++) {
    const s = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.15, 5), mat);
    s.rotation.z = (i / 8) * Math.PI; s.castShadow = true; w.add(s);
  }
  return w;
}

export class Arena {
  constructor(scene, id, quality, audio) {
    this.scene = scene; this.id = id; this.q = quality; this.audio = audio;
    this.group = new THREE.Group(); scene.add(this.group);
    this.cloths = []; this.fires = []; this.flickers = []; this.t = 0; this.radius = 8.5;
    this.build();
  }
  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { for (const k of ['map', 'normalMap', 'roughnessMap', 'emissiveMap']) m[k]?.dispose(); m.dispose(); }); } });
    if (this.rain) { this.scene.remove(this.rain); }
    this.scene.fog = null;
  }
  build() {
    const g = this.group, q = this.q;
    if (this.id === 'rann') this.buildRann(g, q);
    else if (this.id === 'temple') this.buildTemple(g, q);
    else this.buildGhats(g, q);
    // Mark animated parts, then merge the static scenery by material.
    for (const c of this.cloths) c.userData.keep = true;
    (this.diyas || []).forEach((d) => (d.userData.keep = true));
    for (const m of [this.sky, this.water, this.mandala]) if (m) m.userData.keep = true;
    mergeChildren(g, true);
  }

  // Agni Rann: an ancient battlefield at sunset. Cracked earth, debris of the battle, burning
  // camps and torches, a sandstone fort, a temple tower and palace ruins, mountain ranges.
  buildRann(g, q) {
    const D = q.detail ?? 1; // 0 low, 1 medium, 2 high
    const T = D >= 2 ? 1024 : 512;
    this.scene.fog = new THREE.FogExp2(0xa48a80, 0.0105); // dusty, slightly cool haze: distance fades and desaturates
    this.sky = addSky(g, { top: 0x22386e, mid: 0xff8a44, bot: 0x8a5040, sunDir: new THREE.Vector3(-0.55, 0.055, -0.83), sunCol: 0xffa452, sunSize: 0.0028, clouds: 0.9, cloudCol: 0x5c2a3a, haze: 0.9 });
    this.hemi = new THREE.HemisphereLight(0x98aedc, 0x6a4a36, 1.05); g.add(this.hemi);
    this.sun = sunLight(g, 0xffbc80, 3.0, new THREE.Vector3(-20, 15, -30), q); // low sunset key: rims + long shadows
    // Front key from the camera side (fire-lit camp glow) so faces, gold and cloth read clearly.
    const fill = new THREE.DirectionalLight(0xffd6b0, 1.25); fill.position.set(10, 9, 22); g.add(fill);
    const sky = new THREE.DirectionalLight(0x8ea8e0, 0.5); sky.position.set(-12, 10, 16); g.add(sky); // cool counter-light
    this.grade = { contrast: 1.06, sat: 0.98, shadow: 0x2a4064, high: 0xffd8b0, tint: 0.16, vignette: 0.22, exposure: 1.18, lift: 0.035 };
    this.rim = { color: 0x9cc0ff, strength: 0.22 }; // cool sky rim: the complement of the sunset key

    // --- ground: cracked earth with normal + roughness maps, macro variation, scuff decal
    const earth = crackedEarth(T, 40);
    const gm = M({ ...earth, color: 0xe8e0dc, roughness: 1, normalScale: new THREE.Vector2(1.1, 1.1) });
    macroVariation(gm);
    const gg = new THREE.PlaneGeometry(260, 260, 96, 96); gg.rotateX(-Math.PI / 2);
    { // gentle dunes beyond the arena, flat where people fight
      const p = gg.attributes.position;
      for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), d = Math.hypot(x, z); const k = THREE.MathUtils.smoothstep(d, 22, 60); p.setY(i, k * (Math.sin(x * 0.07) * Math.cos(z * 0.06) * 2.2 + Math.sin(x * 0.19 + z * 0.13) * 0.8)); }
      gg.computeVertexNormals();
    }
    const ground = new THREE.Mesh(gg, gm); ground.receiveShadow = true; g.add(ground);
    const scuff = new THREE.Mesh(new THREE.PlaneGeometry(22, 22), new THREE.MeshStandardMaterial({ map: scuffDecal(1024), transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 }));
    scuff.rotation.x = -Math.PI / 2; scuff.position.y = 0.012; scuff.receiveShadow = true; g.add(scuff);
    const ring = new THREE.Mesh(new THREE.RingGeometry(8.62, 8.82, 128), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff6a20).multiplyScalar(1.5), transparent: true, opacity: 0.38, blending: THREE.AdditiveBlending, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; g.add(ring);

    // --- materials
    const R = seeded(11);
    const ss = sandstone(T / 2, 1, 4), ssDark = sandstone(T / 2, 1, 9, [120, 72, 48]);
    const stoneM = (rep, dark) => { const t = dark ? ssDark : ss; const m = M({ map: t.map.clone(), normalMap: t.normalMap.clone(), roughness: 0.92, color: 0xffffff }); m.map.repeat.set(rep, rep); m.normalMap.repeat.set(rep, rep); m.map.needsUpdate = m.normalMap.needsUpdate = true; return m; };
    const fortM = stoneM(3), ruinM = stoneM(1), darkStone = stoneM(2, true);
    ruinM.map.repeat.set(2, 0.3); ruinM.normalMap.repeat.set(2, 0.3);
    const wood = M({ color: 0x4a2c16, roughness: 0.85 }), charred = M({ color: 0x1c120c, roughness: 1 });
    const gold = M({ color: 0xd8a63a, metalness: 1, roughness: 0.32 }), bronze = M({ color: 0x9a6a34, metalness: 1, roughness: 0.45 });
    const steel = M({ color: 0xb4bac4, metalness: 1, roughness: 0.28 }), rust = M({ color: 0x6a5a50, metalness: 0.8, roughness: 0.6 });
    const rockM = M({ color: 0x6e4430, roughness: 0.95, normalMap: earth.normalMap, normalScale: new THREE.Vector2(0.6, 0.6) });
    const clothCols = [0xe8dcc0, 0xc8641e, 0x8a1c22, 0xd8b060];

    // --- scattered stones (clusters) and broken weapons inside the battlefield
    const nRocks = [60, 140, 220][D];
    for (let i = 0; i < nRocks; i++) {
      const a = R() * Math.PI * 2, d = 9.4 + Math.pow(R(), 0.8) * 30, s = (R() < 0.85 ? 0.06 + R() * 0.25 : 0.4 + R() * 0.9);
      put(g, rockGeo(i % 6), rockM, [Math.cos(a) * d, s * 0.25, Math.sin(a) * d], [R() * 3, R() * 3, R() * 3], [s, s * (0.5 + R() * 0.4), s * (0.8 + R() * 0.4)], s > 0.3);
    }
    const blade = new THREE.BoxGeometry(0.06, 0.9, 0.012), guard = new THREE.BoxGeometry(0.24, 0.035, 0.04), hilt = new THREE.CylinderGeometry(0.018, 0.018, 0.2, 6);
    const shaft = new THREE.CylinderGeometry(0.011, 0.011, 0.75, 5), vane = new THREE.PlaneGeometry(0.035, 0.14), head = new THREE.ConeGeometry(0.02, 0.07, 4);
    const spearShaft = new THREE.CylinderGeometry(0.022, 0.022, 2.2, 6), spearTip = new THREE.ConeGeometry(0.045, 0.28, 4);
    const shieldG = new THREE.CylinderGeometry(0.42, 0.42, 0.05, 20), bossG = new THREE.SphereGeometry(0.1, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), rimG = new THREE.TorusGeometry(0.42, 0.025, 6, 24);
    const fletch = M({ color: 0xe8e0d0, roughness: 0.9, side: THREE.DoubleSide });
    const nArrows = [25, 60, 90][D];
    for (let i = 0; i < nArrows; i++) { // arrows stuck in the ground
      const a = R() * Math.PI * 2, d = 9.2 + R() * 18;
      const grp = new THREE.Group(); grp.position.set(Math.cos(a) * d, 0, Math.sin(a) * d); grp.rotation.set((R() - 0.5) * 0.9, R() * 6, (R() - 0.5) * 0.9); g.add(grp);
      put(grp, shaft, wood, [0, 0.28, 0]); put(grp, head, steel, [0, -0.06, 0], [Math.PI, 0, 0]);
      for (let k = 0; k < 2; k++) put(grp, vane, fletch, [0, 0.58, 0], [0, k * Math.PI / 2, 0], [1, 1, 1], false);
    }
    for (let i = 0; i < [8, 16, 24][D]; i++) { // swords: planted or lying
      const a = R() * Math.PI * 2, d = 9.6 + R() * 14, planted = R() < 0.6;
      const grp = new THREE.Group(); grp.position.set(Math.cos(a) * d, planted ? 0.3 : 0.02, Math.sin(a) * d);
      grp.rotation.set(planted ? (R() - 0.5) * 0.5 : Math.PI / 2, R() * 6, planted ? (R() - 0.5) * 0.5 : 0); g.add(grp);
      put(grp, blade, R() < 0.4 ? rust : steel, [0, 0, 0]); put(grp, guard, bronze, [0, 0.46, 0]); put(grp, hilt, wood, [0, 0.57, 0]);
    }
    for (let i = 0; i < [6, 12, 18][D]; i++) { // fallen shields
      const a = R() * Math.PI * 2, d = 9.8 + R() * 16;
      const grp = new THREE.Group(); grp.position.set(Math.cos(a) * d, 0.05, Math.sin(a) * d); grp.rotation.set((R() - 0.5) * 0.5 + (R() < 0.3 ? 1.2 : 0), R() * 6, (R() - 0.5) * 0.4); g.add(grp);
      put(grp, shieldG, R() < 0.5 ? wood : bronze, [0, 0, 0]); put(grp, bossG, gold, [0, 0.025, 0]); put(grp, rimG, bronze, [0, 0.02, 0], [Math.PI / 2, 0, 0]);
    }
    for (let i = 0; i < [18, 34, 50][D]; i++) { // spears, some snapped
      const a = R() * Math.PI * 2, d = 10 + R() * 22, broken = R() < 0.35;
      const grp = new THREE.Group(); grp.position.set(Math.cos(a) * d, 0, Math.sin(a) * d); grp.rotation.set((R() - 0.5) * 0.7, 0, (R() - 0.5) * 0.7); g.add(grp);
      put(grp, spearShaft, wood, [0, broken ? 0.5 : 1.0, 0], [0, 0, 0], [1, broken ? 0.45 : 1, 1]); if (!broken) put(grp, spearTip, steel, [0, 2.2, 0]);
    }
    // Broken chariots
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.4, d = 12 + R() * 6, x = Math.cos(a) * d, z = Math.sin(a) * d;
      chariotWheel(g, x, z, 1.25 + R() * 0.3, wood, gold).position.y = 0.12;
      chariotWheel(g, x + 1.5, z + 0.6, 0.15, R() < 0.5 ? charred : wood, gold);
      put(g, new THREE.BoxGeometry(1.6, 0.8, 1.1), wood, [x + 0.9, 0.45, z + 0.2], [0.3, R() * 3, 0.35]);
      put(g, new THREE.BoxGeometry(1.7, 0.08, 0.06), gold, [x + 0.9, 0.86, z + 0.2], [0.3, R() * 3, 0.35]);
      put(g, new THREE.BoxGeometry(0.15, 0.15, 3), wood, [x + 0.4, 0.25, z - 1], [0.05, R() * 3, 0]);
    }
    const cols = [0xd8541a, 0x9a1622, 0xe8a42a];
    for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2 + 0.2, d = 13 + R() * 4; banner(g, cols[i % 3], Math.cos(a) * d, Math.sin(a) * d, 4 + R() * 2, this.cloths); }

    // --- carved stone pillars around the arena (some broken, with fallen drums)
    const drum = lathe([[0.42, 0], [0.38, 0.04], [0.36, 0.5], [0.36, 1.1], [0.38, 1.16], [0.42, 1.2]], 18, 16, 0.04);
    const plinth = new THREE.BoxGeometry(1.15, 0.55, 1.15), cap = new THREE.BoxGeometry(1.0, 0.3, 1.0), bracket = new THREE.BoxGeometry(1.35, 0.18, 0.4);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2, d = 11.2 + (i % 2) * 1.4, x = Math.cos(a) * d, z = Math.sin(a) * d;
      const n = 1 + Math.floor(R() * 4), whole = n >= 4;
      put(g, plinth, darkStone, [x, 0.27, z], [0, a, 0]);
      for (let k = 0; k < n; k++) put(g, drum, ruinM, [x, 0.55 + k * 1.2, z], [0, R() * 3, 0]);
      if (whole) { put(g, cap, darkStone, [x, 0.55 + n * 1.2 + 0.15, z], [0, a, 0]); put(g, bracket, darkStone, [x, 0.55 + n * 1.2 + 0.39, z], [0, a, 0]); }
      else for (let k = 0; k < 4 - n; k++) { const b = R() * 6; put(g, drum, ruinM, [x + Math.cos(b) * (1.2 + k), 0.36, z + Math.sin(b) * (1.2 + k)], [Math.PI / 2, b, 0.1 * R()]); }
    }

    // --- torches on bronze stands along the ring, and burning camps
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8, d = 9.8, x = Math.cos(a) * d, z = Math.sin(a) * d;
      put(g, new THREE.CylinderGeometry(0.05, 0.08, 2.4, 8), wood, [x, 1.2, z]);
      put(g, new THREE.CylinderGeometry(0.2, 0.09, 0.22, 12), bronze, [x, 2.45, z]);
      put(g, new THREE.TorusGeometry(0.2, 0.02, 6, 16), gold, [x, 2.56, z], [Math.PI / 2, 0, 0]);
      this.fires.push({ p: new THREE.Vector3(x, 2.55, z), s: 0.55 });
    }
    const tentCone = new THREE.ConeGeometry(2.0, 2.0, 12, 1, true), tentWall = new THREE.CylinderGeometry(2.0, 2.05, 1.6, 12, 1, true);
    this.smokers = [];
    const burnt = M({ color: 0x4a3426, roughness: 0.95, side: THREE.DoubleSide, emissive: 0x5a1a04, emissiveIntensity: 0.35 }); // scorched, ember-lit canvas
    const camps = [[-0.9, 24], [0.55, 27], [2.3, 22], [3.5, 26], [4.6, 23], [5.6, 28], [-2.0, 30]];
    camps.forEach(([a, d], i) => {
      const x = Math.cos(a) * d, z = Math.sin(a) * d, burning = i % 2 === 0;
      const cm = burning ? burnt : M({ color: clothCols[i % 4], roughness: 0.9, side: THREE.DoubleSide });
      put(g, tentWall, cm, [x, 0.8, z], [0, 0, 0], [1, 1, 1], false); put(g, tentCone, cm, [x, 2.6, z], [0, 0, 0], [1, 1, 1], false);
      put(g, new THREE.CylinderGeometry(0.05, 0.05, 4.2, 6), wood, [x, 2.1, z], [0, 0, 0], [1, 1, 1], false);
      if (burning) { this.fires.push({ p: new THREE.Vector3(x, 1.2, z), s: 2.2 }, { p: new THREE.Vector3(x + 1, 0.3, z + 0.6), s: 1.5 }); this.smokers.push(new THREE.Vector3(x, 3, z)); }
      else put(g, new THREE.ConeGeometry(0.1, 0.4, 6), gold, [x, 4.3, z]);
    });
    // Two warm lights for the nearest fires (lights are costly on phones)
    for (const i of [0, 4]) { const L = new THREE.PointLight(0xff7a30, 7, 15, 1.6); L.position.copy(this.fires[i].p).setY(2.8); g.add(L); this.flickers.push(L); }

    // --- sandstone fort on the horizon: walls, bastions with crenellations, chhatris, gate
    const fort = new THREE.Group(); fort.position.set(4, 0, -62); fort.rotation.y = 0.08; g.add(fort);
    const merlon = new THREE.BoxGeometry(0.8, 0.9, 0.9), tower = lathe([[3.2, 0], [3.0, 2], [2.8, 9], [3.1, 9.4], [3.1, 10.0]], 16);
    const dome = new THREE.SphereGeometry(1.5, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    for (let i = 0; i < 6; i++) {
      const x = -40 + i * 16;
      put(fort, tower, fortM, [x, 0, 0], [0, 0, 0], [1, 1, 1], false);
      for (let k = 0; k < 10; k++) { const b = (k / 10) * Math.PI * 2; put(fort, merlon, fortM, [x + Math.cos(b) * 2.9, 10.45, Math.sin(b) * 2.9], [0, -b, 0], [1, 1, 1], false); }
      // chhatri: four pillars and a dome with a gold finial
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put(fort, new THREE.CylinderGeometry(0.12, 0.12, 1.8, 6), fortM, [x + dx, 10.9, dz], [0, 0, 0], [1, 1, 1], false);
      put(fort, new THREE.BoxGeometry(2.6, 0.25, 2.6), fortM, [x, 11.9, 0], [0, 0, 0], [1, 1, 1], false);
      put(fort, dome, fortM, [x, 12, 0], [0, 0, 0], [1, 1, 1], false);
      put(fort, new THREE.ConeGeometry(0.15, 0.8, 8), gold, [x, 13.8, 0], [0, 0, 0], [1, 1, 1], false);
      if (i < 5) {
        put(fort, new THREE.BoxGeometry(13, 7.5, 2.2), fortM, [x + 8, 3.75, 0], [0, 0, 0], [1, 1, 1], false);
        for (let k = 0; k < 8; k++) put(fort, merlon, fortM, [x + 2.5 + k * 1.6, 7.95, 0.6], [0, 0, 0], [1, 1, 1], false);
      }
    }
    put(fort, new THREE.BoxGeometry(5, 5.2, 2.6), darkStone, [0, 2.6, 0.3], [0, 0, 0], [1, 1, 1], false); // gate
    put(fort, new THREE.TorusGeometry(1.6, 0.35, 8, 16, Math.PI), gold, [0, 3.2, 1.7], [0, 0, 0], [1, 1, 1], false);
    put(fort, new THREE.BoxGeometry(70, 3, 12), darkStone, [0, -0.5, -4], [0, 0, 0], [1, 1, 1], false); // plinth/hill

    // --- temple shikhara on a rise (left) with a mandapa
    const temple = new THREE.Group(); temple.position.set(-44, 0, -30); temple.rotation.y = 0.6; g.add(temple);
    put(temple, new THREE.BoxGeometry(14, 2.2, 14), darkStone, [0, 1.1, 0], [0, 0, 0], [1, 1, 1], false);
    const shik = lathe([[4.2, 0], [4.1, 3], [3.7, 8], [2.9, 12], [1.9, 15], [1.1, 16.6], [0.0, 17]], 20, 12, 0.07);
    put(temple, shik, fortM, [0, 2.2, -1.5], [0, 0, 0], [1, 1, 1], false);
    for (let k = 0; k < 4; k++) { const b = k * Math.PI / 2 + Math.PI / 4; put(temple, lathe([[1.8, 0], [1.6, 3], [1.1, 6], [0.5, 7.4], [0, 7.6]], 14, 8, 0.07), fortM, [Math.cos(b) * 3.4, 2.2, -1.5 + Math.sin(b) * 3.4], [0, 0, 0], [1, 1, 1], false); }
    put(temple, lathe([[0.9, 0], [1.5, 0.25], [1.5, 0.5], [0.9, 0.75]], 20, 16, 0.12), fortM, [0, 18.9, -1.5], [0, 0, 0], [1, 1, 1], false); // amalaka
    put(temple, new THREE.SphereGeometry(0.42, 12, 10), gold, [0, 20.0, -1.5], [0, 0, 0], [1, 1, 1], false); // kalash
    put(temple, new THREE.ConeGeometry(0.18, 0.9, 8), gold, [0, 20.7, -1.5], [0, 0, 0], [1, 1, 1], false);
    for (let k = 0; k < 6; k++) put(temple, new THREE.CylinderGeometry(0.3, 0.3, 3.6, 8), fortM, [-3 + (k % 3) * 3, 4.0, 4.5 + Math.floor(k / 3) * 2.5], [0, 0, 0], [1, 1, 1], false);
    put(temple, new THREE.BoxGeometry(8, 0.6, 6), fortM, [0, 6.1, 5.7], [0, 0, 0], [1, 1, 1], false);
    put(temple, new THREE.ConeGeometry(4.6, 2.6, 4), fortM, [0, 7.7, 5.7], [0, Math.PI / 4, 0], [1, 1, 0.75], false);

    // --- ruined palace colonnades (right and behind the camera side)
    const ruin = (cx, cz, rot) => {
      const grp = new THREE.Group(); grp.position.set(cx, 0, cz); grp.rotation.y = rot; g.add(grp); grp.userData.noShadow = true;
      put(grp, new THREE.BoxGeometry(18, 0.8, 7), darkStone, [0, 0.4, 0]);
      for (let k = 0; k < 7; k++) for (const zz of [-2.4, 2.4]) {
        const h = R() < 0.35 ? 1 + R() * 2.5 : 5.2;
        put(grp, new THREE.CylinderGeometry(0.42, 0.46, h, 12), ruinM, [-7.5 + k * 2.5, 0.8 + h / 2, zz]);
        if (h > 5) put(grp, cap, darkStone, [-7.5 + k * 2.5, 6.15, zz]);
      }
      put(grp, new THREE.BoxGeometry(8, 0.7, 1.1), darkStone, [-5, 6.6, 2.4]); put(grp, new THREE.BoxGeometry(5.2, 0.7, 1.1), darkStone, [3.8, 6.6, -2.4], [0, 0, 0.06]);
      put(grp, new THREE.TorusGeometry(1.25, 0.32, 8, 16, Math.PI), ruinM, [1.25, 6.3, 2.4]);
      for (let k = 0; k < 5; k++) put(grp, rockGeo(k), ruinM, [(R() - 0.5) * 16, 0.4, 4 + R() * 3], [R(), R(), R()], [0.6 + R(), 0.4, 0.6 + R()]);
      return grp;
    };
    ruin(30, -18, -0.7); ruin(-30, 20, 2.4); ruin(26, 26, 3.9);
    g.traverse((o) => { if (o.isMesh && (o.parent?.userData.noShadow || o.position.length() > 24 && o.parent === g)) o.castShadow = false; });

    // --- mountain ranges, hazier with distance (fog does the atmospheric perspective)
    const mtn = [[110, 26, 0x5a2c30], [150, 40, 0x4a2434], [205, 60, 0x3c2038]];
    mtn.forEach(([rad, h, c], k) => { const m = new THREE.MeshLambertMaterial({ color: c }); put(g, ridge(rad, 0, Math.PI * 2, h, 70 + k), m, [0, 0, 0], [0, k * 0.7, 0], [1, 1, 1], false).castShadow = false; });

    // --- drifting dust banks (soft sprites lit by the sunset)
    this.dustBanks = [];
    const dt = softTex('255,190,140');
    for (let i = 0; i < [8, 18, 28][D]; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: dt, color: 0xe09a68, transparent: true, depthWrite: false, opacity: 0.12 + R() * 0.12, fog: true }));
      const a = R() * Math.PI * 2, d = 9 + R() * 34, s = 6 + R() * 12;
      sp.position.set(Math.cos(a) * d, 0.6 + R() * 2.4, Math.sin(a) * d); sp.scale.set(s * 1.8, s * 0.55, 1);
      sp.userData.keep = true; sp.userData.v = 0.3 + R() * 0.6; sp.renderOrder = 3; g.add(sp); this.dustBanks.push(sp);
    }
    // God rays: faint additive shafts from the low sun
    const rayT = softTex('255,200,140');
    for (let i = 0; i < 5; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(6, 80), new THREE.MeshBasicMaterial({ map: rayT, color: 0xffa060, transparent: true, opacity: 0.06, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
      m.position.set(-26 + i * 7, 18, -40 - i * 3); m.rotation.set(0, 0.5, 1.15 + i * 0.05); m.userData.keep = true; g.add(m);
    }
    this.dustColor = 0xa86a44; this.embers = 0xff8a30; this.ambient = 'embers';
  }

  // Chandrashila: a moonlit temple courtyard. Polished granite slabs strewn with marigold petals, a glowing
  // mandala, a ring of carved pillars hung with garlands and bells, brass lamp towers, an enclosure wall with
  // gateways, the main shikhara and shrines beyond, banyan trees, mist and moonbeams.
  buildTemple(g, q) {
    const D = q.detail ?? 1, T = D >= 2 ? 1024 : 512, R = seeded(41);
    this.scene.fog = new THREE.FogExp2(0x1a2848, 0.019);
    this.grade = { contrast: 1.05, sat: 1.08, shadow: 0x24345a, high: 0xffd8a4, tint: 0.14, vignette: 0.22, exposure: 1.42, lift: 0.05 };
    this.rim = { color: 0xa8c6ff, strength: 0.24 }; // moonlight rim
    this.sky = addSky(g, { top: 0x02040d, mid: 0x1a2a55, bot: 0x0a0c18, sunDir: new THREE.Vector3(0.45, 0.45, -0.75), sunCol: 0xcfe0ff, sunSize: 0.004, stars: 1.2, clouds: 0.35, cloudCol: 0x101a38, haze: 0.35 });
    this.hemi = new THREE.HemisphereLight(0x6078b8, 0x3a2a1e, 1.15); g.add(this.hemi);
    this.sun = sunLight(g, 0xa8c0ff, 2.0, new THREE.Vector3(18, 22, -28), q); // moon: cool rim light and shadows
    const fill = new THREE.DirectionalLight(0xffc488, 1.15); fill.position.set(6, 7, 20); g.add(fill); // lamp glow on faces
    const cool = new THREE.DirectionalLight(0x6a86c8, 0.35); cool.position.set(-14, 8, 12); g.add(cool);

    // --- materials
    const granite = [96, 92, 88], gold = M({ color: 0xd8a63a, metalness: 1, roughness: 0.3 }), brass = M({ color: 0xc9962e, metalness: 1, roughness: 0.35 });
    const fr = relief(T / 2, drawFrieze, granite, 5), pn = relief(T / 2, drawPanel, [88, 84, 80], 9);
    const friezeM = (rx, ry) => { const t = cloneTex(fr); rep(t, rx, ry); return M({ ...t, roughness: 0.75, color: 0xffffff }); };
    const lintelM = friezeM(3, 1), plinthM = friezeM(1, 1), copingM = friezeM(12, 1);
    const panelM = (() => { const t = cloneTex(pn); rep(t, 1, 1); return M({ ...t, roughness: 0.85, color: 0xffffff }); })();
    const st = sandstone(T / 2, 1, 6, [100, 94, 86]);
    const stoneM = (rx, ry) => { const m = M({ map: st.map.clone(), normalMap: st.normalMap.clone(), roughness: 0.82, color: 0xffffff }); m.map.repeat.set(rx, ry); m.normalMap.repeat.set(rx, ry); m.map.needsUpdate = m.normalMap.needsUpdate = true; return m; };
    const towerM = stoneM(4, 6), wallStone = stoneM(1, 1);

    // --- polished granite floor with petals, powder and oil stains around the circle
    const fl = flagstones(T, { seed: 12, tone: [108, 102, 96], rows: 6, polish: 0.55 }); rep(fl, 30);
    const gm = M({ ...fl, color: 0xffffff, roughness: 1, normalScale: new THREE.Vector2(0.9, 0.9) }); macroVariation(gm, 0.05, 0.22);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), gm); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; g.add(floor);
    const dec = new THREE.Mesh(new THREE.PlaneGeometry(24, 24), new THREE.MeshStandardMaterial({ map: offeringDecal(1024), transparent: true, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 }));
    dec.rotation.x = -Math.PI / 2; dec.position.y = 0.01; dec.receiveShadow = true; g.add(dec);
    // Glowing mandala inlay
    const mand = canvasTex(1024, (c, s) => {
      c.clearRect(0, 0, s, s); c.translate(s / 2, s / 2); c.strokeStyle = '#ffd27a'; c.lineCap = 'round';
      for (const [r, w] of [[490, 6], [470, 2], [380, 4], [250, 3], [120, 4], [60, 2]]) { c.lineWidth = w; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.stroke(); }
      for (let k = 0; k < 16; k++) { c.save(); c.rotate((k / 16) * Math.PI * 2); c.lineWidth = 3; c.beginPath(); c.moveTo(0, 120); c.quadraticCurveTo(60, 250, 0, 380); c.quadraticCurveTo(-60, 250, 0, 120); c.stroke(); c.beginPath(); c.moveTo(0, 380); c.quadraticCurveTo(40, 430, 0, 470); c.quadraticCurveTo(-40, 430, 0, 380); c.stroke(); c.restore(); }
      for (let k = 0; k < 8; k++) { c.save(); c.rotate((k / 8) * Math.PI * 2 + 0.2); c.lineWidth = 2; c.beginPath(); c.moveTo(0, 60); c.lineTo(40, 120); c.lineTo(0, 250); c.lineTo(-40, 120); c.closePath(); c.stroke(); c.restore(); }
    }, 1);
    const mm = new THREE.Mesh(new THREE.PlaneGeometry(17, 17), new THREE.MeshBasicMaterial({ map: mand, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, color: new THREE.Color(0xffb84a).multiplyScalar(0.5) }));
    mm.rotation.x = -Math.PI / 2; mm.position.y = 0.015; g.add(mm); this.mandala = mm;

    // --- ring of carved pillars: frieze plinth, square-octagonal-round shaft, pot capital, corbels, lintels
    const shaft = lathe([[0.46, 0], [0.46, 0.5], [0.4, 0.56], [0.4, 1.4], [0.46, 1.48], [0.46, 1.66], [0.36, 1.76], [0.34, 2.7], [0.42, 2.8], [0.42, 2.95], [0.32, 3.05], [0.3, 3.5], [0.5, 3.75], [0.56, 3.95], [0.42, 4.1], [0.5, 4.2]], 8, 0, 0);
    const corbel = new THREE.BoxGeometry(1.5, 0.26, 0.5), capBox = new THREE.BoxGeometry(1.1, 0.3, 1.1), plinthG = new THREE.BoxGeometry(1.2, 0.6, 1.2);
    const bell = lathe([[0.001, 0.34], [0.07, 0.32], [0.1, 0.22], [0.13, 0.08], [0.17, 0.0], [0.16, -0.02]], 16), chain = new THREE.CylinderGeometry(0.012, 0.012, 0.6, 4);
    const gar = marigoldTex(); gar.repeat.set(10, 1); const garM = M({ map: gar, roughness: 0.9, emissive: 0x401000, emissiveIntensity: 0.2 });
    const N = 12, PR = 11.5;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2, x = Math.cos(a) * PR, z = Math.sin(a) * PR;
      put(g, plinthG, plinthM, [x, 0.3, z], [0, -a, 0]);
      put(g, shaft, towerM, [x, 0.6, z], [0, -a + Math.PI / 8, 0]);
      put(g, capBox, plinthM, [x, 4.95, z], [0, -a, 0]);
      put(g, corbel, wallStone, [x, 5.2, z], [0, -a, 0]); put(g, corbel, wallStone, [x, 5.2, z], [0, -a + Math.PI / 2, 0]);
      const b = ((i + 1) / N) * Math.PI * 2, x2 = Math.cos(b) * PR, z2 = Math.sin(b) * PR, len = Math.hypot(x2 - x, z2 - z), mx = (x + x2) / 2, mz = (z + z2) / 2;
      put(g, new THREE.BoxGeometry(len + 0.6, 0.55, 0.8), lintelM, [mx, 5.6, mz], [0, -Math.atan2(z2 - z, x2 - x), 0]);
      // brass bell hanging from the middle of the lintel, just inside the ring
      const ib = 0.93; put(g, chain, brass, [mx * ib, 5.0, mz * ib], [0, 0, 0], [1, 1, 1], false); put(g, bell, brass, [mx * ib, 4.4, mz * ib]);
      // marigold garland swinging between pillar tops, slightly outside
      const o = 1.03, pts = []; for (let k = 0; k <= 8; k++) { const t = k / 8; pts.push(new THREE.Vector3(THREE.MathUtils.lerp(x, x2, t) * o, 5.2 - Math.sin(t * Math.PI) * 0.75, THREE.MathUtils.lerp(z, z2, t) * o)); }
      put(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.075, 6), garM, [0, 0, 0], [0, 0, 0], [1, 1, 1], false);
      if (i % 2 === 0) for (const t of [0.3, 0.7]) { const px = THREE.MathUtils.lerp(x, x2, t) * o, pz = THREE.MathUtils.lerp(z, z2, t) * o; put(g, new THREE.CylinderGeometry(0.05, 0.05, 0.8, 6), garM, [px, 4.15, pz], [0, 0, 0], [1, 1, 1], false); }
    }

    // --- brass deepa-stambha lamp towers (tiers of little flames) with warm lights and incense smoke
    this.smokers = [];
    const stamb = lathe([[0.34, 0], [0.3, 0.2], [0.12, 0.3], [0.1, 2.6], [0.2, 2.7], [0.12, 2.8]], 14);
    const tier = lathe([[0.05, 0], [0.42, 0.04], [0.46, 0.1], [0.4, 0.12]], 18), diyaG = new THREE.SphereGeometry(0.045, 6, 4), flameM = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffa040).multiplyScalar(4) });
    const lampPos = [[-6.5, -9.5], [6.5, -9.5], [-9.5, 6], [9.5, 6]];
    lampPos.forEach(([x, z], i) => {
      put(g, stamb, brass, [x, 0, z]);
      for (let k = 0; k < 4; k++) {
        const y = 0.7 + k * 0.55, rr = 0.4 - k * 0.06; put(g, tier, brass, [x, y, z], [0, 0, 0], [1 - k * 0.15, 1, 1 - k * 0.15], false);
        for (let j = 0; j < 8 - k; j++) { const b = (j / (8 - k)) * Math.PI * 2; put(g, diyaG, flameM, [x + Math.cos(b) * rr, y + 0.14, z + Math.sin(b) * rr], [0, 0, 0], [1, 1.5, 1], false); }
      }
      this.fires.push({ p: new THREE.Vector3(x, 2.85, z), s: 0.5 }); this.smokers.push(new THREE.Vector3(x, 3.2, z));
      if (i < (q.shadows ? 4 : 2)) { const L = new THREE.PointLight(0xffa040, 8, 13, 1.7); L.position.set(x, 2.9, z); g.add(L); this.flickers.push(L); }
    });
    // Small diyas around the mandala
    for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; const m = new THREE.Mesh(diyaG, flameM); m.position.set(Math.cos(a) * 9.2, 0.08, Math.sin(a) * 9.2); g.add(m); }
    // Offerings at the lamp towers: brass kalash pots, flower plates
    const kalash = lathe([[0.001, 0], [0.12, 0.02], [0.2, 0.14], [0.19, 0.26], [0.09, 0.36], [0.08, 0.42], [0.13, 0.46]], 14), plate = new THREE.CylinderGeometry(0.28, 0.24, 0.04, 16), heap = new THREE.SphereGeometry(0.2, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    lampPos.forEach(([x, z]) => { const k = 1.05; put(g, kalash, brass, [x * k + 0.6, 0, z * k]); put(g, kalash, brass, [x * k - 0.5, 0, z * k + 0.4], [0, 0, 0], [0.8, 0.8, 0.8]); put(g, plate, brass, [x * k, 0.02, z * k - 0.6]); put(g, heap, garM, [x * k, 0.04, z * k - 0.6]); });

    // --- enclosure wall (prakara) with carved panels, coping and three gopuram gateways
    const WR = 24, segs = 40, gates = [0, Math.PI, Math.PI / 2]; // gates at +x, -x and behind the camera side (+z); the back (-z) opens to the shrine
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2 + Math.PI / segs; if (Math.abs(Math.atan2(Math.sin(a + Math.PI / 2), Math.cos(a + Math.PI / 2))) < 0.3) continue; // opening at -z
      if (gates.some((gA) => Math.abs(Math.atan2(Math.sin(a - gA), Math.cos(a - gA))) < 0.12)) continue;
      const x = Math.cos(a) * WR, z = Math.sin(a) * WR, len = (Math.PI * 2 * WR) / segs + 0.05;
      put(g, new THREE.BoxGeometry(len, 4.2, 1.2), panelM, [x, 2.1, z], [0, -a + Math.PI / 2, 0], [1, 1, 1], false);
      put(g, new THREE.BoxGeometry(len + 0.1, 0.5, 1.5), copingM, [x, 4.45, z], [0, -a + Math.PI / 2, 0], [1, 1, 1], false);
      for (const t of [-0.3, 0.3]) { const b = a + t * (Math.PI * 2 / segs); put(g, diyaG, flameM, [Math.cos(b) * (WR - 0.5), 4.78, Math.sin(b) * (WR - 0.5)], [0, 0, 0], [1.6, 2.2, 1.6], false); } // diyas along the wall top
    }
    const gopuram = (a, scale) => {
      const grp = new THREE.Group(); grp.position.set(Math.cos(a) * WR, 0, Math.sin(a) * WR); grp.rotation.y = -a + Math.PI / 2; grp.scale.setScalar(scale); g.add(grp);
      put(grp, new THREE.BoxGeometry(7, 6, 3.2), panelM, [0, 3, 0], [0, 0, 0], [1, 1, 1], false);
      put(grp, new THREE.BoxGeometry(2.2, 4, 3.4), M({ color: 0x0a0806, roughness: 1 }), [0, 2, 0], [0, 0, 0], [1, 1, 1], false); // doorway
      for (let k = 0; k < 5; k++) { const w = 6.6 - k * 1.05; put(grp, new THREE.BoxGeometry(w, 1.4, 2.8 - k * 0.3), k % 2 ? copingM : lintelM, [0, 6.7 + k * 1.4, 0], [0, 0, 0], [1, 1, 1], false); }
      put(grp, new THREE.CylinderGeometry(0.8, 0.8, 1.6, 12, 1, false, 0, Math.PI), towerM, [0, 13.4, 0], [0, 0, Math.PI / 2], [1, 1, 1], false); // barrel-vault crown
      for (const dx of [-0.9, 0, 0.9]) put(grp, kalash, gold, [dx, 14.2, 0], [0, 0, 0], [1.6, 1.6, 1.6], false);
    };
    gopuram(0, 1); gopuram(Math.PI, 1); gopuram(Math.PI / 2, 1);
    // Torana arch at the -z opening
    put(g, new THREE.BoxGeometry(0.8, 6, 0.8), plinthM, [-3.4, 3, -WR], [0, 0, 0], [1, 1, 1], false); put(g, new THREE.BoxGeometry(0.8, 6, 0.8), plinthM, [3.4, 3, -WR], [0, 0, 0], [1, 1, 1], false);
    put(g, new THREE.TorusGeometry(3.4, 0.35, 8, 24, Math.PI), lintelM, [0, 6, -WR], [0, 0, 0], [1, 1, 1], false);
    put(g, new THREE.BoxGeometry(8.4, 0.6, 1), lintelM, [0, 6.1, -WR], [0, 0, 0], [1, 1, 1], false);

    // --- main shrine: curved nagara shikhara with clustered spires, amalaka and gold kalash; mandapa in front
    const tower = new THREE.Group(); tower.position.set(0, 0, -46); g.add(tower);
    put(tower, new THREE.BoxGeometry(22, 3, 18), plinthM, [0, 1.5, 0], [0, 0, 0], [1, 1, 1], false);
    const shik = lathe([[6, 0], [5.9, 4], [5.4, 11], [4.4, 17], [3.0, 22], [1.7, 24.6], [0, 25]], 24, 16, 0.08);
    put(tower, shik, towerM, [0, 3, -2], [0, 0, 0], [1, 1, 1], false);
    const sub = lathe([[2.4, 0], [2.3, 4], [1.6, 8], [0.7, 10], [0, 10.3]], 16, 10, 0.08);
    for (let k = 0; k < 8; k++) { const b = (k / 8) * Math.PI * 2; put(tower, sub, towerM, [Math.cos(b) * 5.2, 3, -2 + Math.sin(b) * 5.2], [0, 0, 0], [1, 0.8 + (k % 2) * 0.3, 1], false); }
    put(tower, lathe([[1.2, 0], [2.0, 0.35], [2.0, 0.7], [1.2, 1.05]], 24, 20, 0.12), towerM, [0, 27.6, -2], [0, 0, 0], [1, 1, 1], false); // amalaka
    put(tower, kalash, gold, [0, 28.6, -2], [0, 0, 0], [4, 4, 4], false);
    put(tower, new THREE.CylinderGeometry(0.06, 0.06, 4, 6), gold, [0.6, 31, -2], [0, 0, 0], [1, 1, 1], false);
    { // saffron dhvaja flying from the summit
      const fg = new THREE.PlaneGeometry(2.4, 1.3, 10, 4); fg.translate(1.2, 0, 0);
      const flag = new THREE.Mesh(fg, M({ color: 0xff7a1a, emissive: 0xff5a10, emissiveIntensity: 0.25, roughness: 0.85, side: THREE.DoubleSide }));
      flag.position.set(0.6, 32.3, -48); flag.rotation.y = 0.4; flag.userData.rest = Float32Array.from(fg.attributes.position.array); flag.userData.ph = 1; g.add(flag); this.cloths.push(flag);
    }
    put(tower, new THREE.BoxGeometry(12, 6, 10), panelM, [0, 6, 9], [0, 0, 0], [1, 1, 1], false); // mandapa
    for (let k = 0; k < 4; k++) put(tower, new THREE.BoxGeometry(13 - k * 2.6, 1.3, 11 - k * 2.2), k % 2 ? copingM : lintelM, [0, 9.6 + k * 1.3, 9], [0, 0, 0], [1, 1, 1], false);
    put(tower, kalash, gold, [0, 14.4, 9], [0, 0, 0], [2.4, 2.4, 2.4], false);
    // Side shrines
    for (const sx of [-1, 1]) {
      const sh = new THREE.Group(); sh.position.set(sx * 34, 0, -20); sh.rotation.y = -sx * 0.6; g.add(sh);
      put(sh, new THREE.BoxGeometry(7, 2, 7), plinthM, [0, 1, 0], [0, 0, 0], [1, 1, 1], false);
      put(sh, lathe([[2.6, 0], [2.5, 3], [1.9, 7], [0.9, 9.5], [0, 9.8]], 16, 12, 0.08), towerM, [0, 2, 0], [0, 0, 0], [1, 1, 1], false);
      put(sh, kalash, gold, [0, 11.6, 0], [0, 0, 0], [1.6, 1.6, 1.6], false);
    }

    // --- banyan trees over the wall: thick trunks, aerial roots, dark canopies
    const bark = M({ color: 0x3a3028, roughness: 0.95 }), leaf = new THREE.MeshLambertMaterial({ color: 0x1c3020 });
    const treeN = [4, 7, 10][D];
    for (let i = 0; i < treeN; i++) {
      const a = (i / treeN) * Math.PI * 2 + 0.5 + R() * 0.3; if (Math.abs(Math.atan2(Math.sin(a + Math.PI / 2), Math.cos(a + Math.PI / 2))) < 0.5) continue;
      const d = 31 + R() * 10, x = Math.cos(a) * d, z = Math.sin(a) * d, h = 7 + R() * 4;
      put(g, lathe([[1.4, 0], [0.9, 1], [0.8, h * 0.6], [1.1, h]], 10, 7, 0.15), bark, [x, 0, z], [0, R() * 6, 0], [1, 1, 1], false);
      for (let k = 0; k < 6; k++) put(g, new THREE.CylinderGeometry(0.06, 0.08, h * 0.7, 4), bark, [x + (R() - 0.5) * 7, h * 0.35, z + (R() - 0.5) * 7], [0, 0, 0], [1, 1, 1], false); // aerial roots
      for (let k = 0; k < 7; k++) put(g, rockGeo(k % 6), leaf, [x + (R() - 0.5) * 8, h + R() * 3, z + (R() - 0.5) * 8], [R(), R(), R()], [3 + R() * 2.5, 1.6 + R(), 3 + R() * 2.5], false);
    }
    g.traverse((o) => { if (o.isMesh && o.parent === g && o.position.length() > 20) o.castShadow = false; });

    // --- atmosphere: low moonlit mist, moonbeams through the colonnade, fireflies
    addBanks(this, g, R, [8, 14, 22][D], 0x8aa0d0, '190,210,255', 0.11, 10, 40, 1.4);
    addShafts(g, 5, 0x9ab8ff, 0.05, (m, i) => { const a = -0.9 + i * 0.35; m.position.set(Math.cos(a) * 16, 14, Math.sin(a) * 16 - 4); m.rotation.set(0, -a, -0.75); });
    this.dustColor = 0x8a8070; this.embers = 0xc8ff7a; this.ambient = 'fireflies';
  }

  // Varsha Ghats: river steps in the monsoon. Rain-soaked stone with puddles and moss, the long flight of
  // ghats down to the river, chhatri pavilions and bamboo parasols, brass lanterns, saffron flags, diyas along
  // the steps, wooden boats on a rain-dimpled river, weathered havelis with lit windows, mist and lightning.
  buildGhats(g, q) {
    const D = q.detail ?? 1, T = D >= 2 ? 1024 : 512, R = seeded(21);
    this.scene.fog = new THREE.FogExp2(0x34424f, 0.019);
    this.grade = { contrast: 1.05, sat: 1.1, shadow: 0x26405a, high: 0xffd8a8, tint: 0.16, vignette: 0.22, exposure: 1.38, lift: 0.05 };
    this.rim = { color: 0xcfe2ff, strength: 0.2 }; // overcast sky rim
    this.sky = addSky(g, { top: 0x18222e, mid: 0x4a5866, bot: 0x1a2028, sunDir: new THREE.Vector3(0.2, 0.3, -1), sunCol: 0x8090a0, sunSize: 0.0, clouds: 0.95, cloudCol: 0x2a323c });
    this.hemi = new THREE.HemisphereLight(0x9ab0c8, 0x2a2826, 1.2); g.add(this.hemi); this.hemiBase = 1.2;
    this.sun = sunLight(g, 0xb8c8dc, 1.3, new THREE.Vector3(10, 25, 18), q);
    const fill = new THREE.DirectionalLight(0xffc89a, 0.95); fill.position.set(-6, 6, 20); g.add(fill); // lantern glow on faces
    const rim = new THREE.DirectionalLight(0x9ab4d8, 0.3); rim.position.set(4, 9, -24); g.add(rim); // cool sky light from the river (kept low: it glints off the puddles)

    // --- materials
    const gold = M({ color: 0xd4a23a, metalness: 1, roughness: 0.3 }), brass = M({ color: 0xc9962e, metalness: 1, roughness: 0.3 });
    const wood = M({ color: 0x4a3222, roughness: 0.75 }), darkWood = M({ color: 0x2a1c12, roughness: 0.8 });
    const wetStone = flagstones(T, { seed: 31, tone: [96, 90, 84], rows: 6, wet: 0.65 });
    const stepTex = cloneTex(wetStone);
    rep(wetStone, 24, 10.5);
    const gm = M({ ...wetStone, color: 0xffffff, roughness: 1, metalness: 0.05, normalScale: new THREE.Vector2(0.9, 0.9) }); macroVariation(gm, 0.06, 0.25);
    put(g, new THREE.PlaneGeometry(100, 44), gm, [0, 0, 11], [-Math.PI / 2, 0, 0], [1, 1, 1], false).castShadow = false;
    rep(stepTex, 30, 0.7);
    const stepM = M({ ...stepTex, color: 0xd8d0c8, roughness: 1, metalness: 0.05 });
    const st = sandstone(T / 2, 1, 15, [118, 100, 84]);
    const stoneM = (rx, ry) => { const m = M({ map: st.map.clone(), normalMap: st.normalMap.clone(), roughness: 0.55, color: 0xc8c0b8 }); m.map.repeat.set(rx, ry); m.normalMap.repeat.set(rx, ry); m.map.needsUpdate = m.normalMap.needsUpdate = true; return m; };
    const pavM = stoneM(1, 2), domeM = stoneM(3, 1);
    const fr = relief(T / 4, drawFrieze, [110, 96, 82], 23); rep(fr, 4, 1); const friezeM = M({ ...fr, roughness: 0.6, color: 0xffffff });

    // --- the ghat steps down to the river (behind the fighters, -Z side), with landings
    for (let i = 0; i < 14; i++) { const landing = i === 5; put(g, new THREE.BoxGeometry(100, 0.35, landing ? 3 : 1.2), stepM, [0, -0.17 - i * 0.35, -11.6 - i * 1.2 - (i > 5 ? 1.8 : landing ? 0.9 : 0)]); }
    // diyas burning along the top step and the landing
    const diyaG = new THREE.SphereGeometry(0.05, 6, 4), flameM = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffa040).multiplyScalar(4) }), clay = M({ color: 0x7a3e1e, roughness: 0.9 });
    const cup = new THREE.CylinderGeometry(0.08, 0.05, 0.05, 8);
    for (let i = 0; i < [24, 40, 56][D]; i++) {
      const top = i % 3 !== 0, x = -26 + R() * 52, z = top ? -11.15 : -18.6, y = top ? 0.02 : -1.73;
      put(g, cup, clay, [x, y + 0.025, z], [0, 0, 0], [1, 1, 1], false); put(g, diyaG, flameM, [x, y + 0.1, z], [0, 0, 0], [0.8, 1.4, 0.8], false);
    }

    // --- river: rain rings, sky reflection toward the horizon, lamp glints
    const water = new THREE.Mesh(new THREE.PlaneGeometry(260, 140, 1, 1), new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, fogColor: { value: new THREE.Color(0x34424f) } }, fog: false,
      vertexShader: 'varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
      fragmentShader: `uniform float uT; uniform vec3 fogColor; varying vec3 vW;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
        float rings(vec2 p, float sc, float sp){ vec2 c=p*sc, id=floor(c), f=fract(c)-0.5; f-= (vec2(h(id+0.7),h(id+3.1))-0.5)*0.5;
          float t=fract(uT*sp+h(id)); float d=length(f); return smoothstep(0.05,0.0,abs(d-t*0.48))*(1.0-t); }
        void main(){ vec2 p=vW.xz*0.6; float r=sin(p.x*2.0+uT*1.3)*sin(p.y*3.0-uT*0.9)+sin((p.x+p.y)*5.0+uT*2.0)*0.4;
          vec3 c=mix(vec3(0.05,0.075,0.095), vec3(0.17,0.22,0.28), 0.5+0.25*r);
          float dist=length(vW.xz-cameraPosition.xz);
          c=mix(c, vec3(0.3,0.36,0.42), smoothstep(8.0,70.0,dist)*0.55); // grazing sky reflection
          c+=vec3(0.55,0.62,0.7)*(rings(vW.xz,1.6,1.1)+rings(vW.xz+7.3,2.3,1.4))*0.16*(1.0-smoothstep(10.0,45.0,dist));
          c+=vec3(1.0,0.55,0.2)*0.07*smoothstep(0.75,1.0,sin(vW.x*1.3+r*0.8))*smoothstep(0.6,1.0,sin(vW.z*0.4+uT*0.5))*smoothstep(50.0,12.0,dist);
          float f=1.0-exp(-pow(length(vW.xz)*0.019,2.0)); gl_FragColor=vec4(mix(c,fogColor,f),1.0); }`,
    }));
    water.rotation.x = -Math.PI / 2; water.position.set(0, -2.6, -70); g.add(water); this.water = water;

    // --- wooden boats bobbing on the river, some with canopies and lamps
    this.boats = [];
    const hullShape = new THREE.Shape(); hullShape.moveTo(-3.2, 0.9); hullShape.quadraticCurveTo(-2.6, 0, -1.6, 0); hullShape.lineTo(1.6, 0); hullShape.quadraticCurveTo(2.6, 0, 3.2, 0.9); hullShape.lineTo(-3.2, 0.9);
    const hull = new THREE.ExtrudeGeometry(hullShape, { depth: 1.3, bevelEnabled: false }); hull.translate(0, 0, -0.65);
    const canopyM = [M({ color: 0xc8501a, roughness: 0.9, side: THREE.DoubleSide }), M({ color: 0xd8b060, roughness: 0.9, side: THREE.DoubleSide }), M({ color: 0x8a1c22, roughness: 0.9, side: THREE.DoubleSide })];
    for (let i = 0; i < [4, 7, 9][D]; i++) {
      const b = new THREE.Group(); b.position.set(-34 + i * 8 + R() * 3, -2.65, -27 - R() * 18); b.rotation.y = (R() - 0.5) * 0.8; g.add(b);
      put(b, hull, darkWood, [0, 0, 0], [0, 0, 0], [1, 0.6, 1], false);
      for (let k = -2; k <= 2; k++) put(b, new THREE.BoxGeometry(0.12, 0.08, 1.3), wood, [k * 0.9, 0.52, 0], [0, 0, 0], [1, 1, 1], false);
      if (R() < 0.6) {
        for (const [dx, dz] of [[-1, -0.5], [1, -0.5], [-1, 0.5], [1, 0.5]]) put(b, new THREE.CylinderGeometry(0.03, 0.03, 1.2, 4), wood, [dx, 1.1, dz], [0, 0, 0], [1, 1, 1], false);
        put(b, new THREE.CylinderGeometry(0.75, 0.75, 2.3, 10, 1, true, 0, Math.PI), canopyM[i % 3], [0, 1.65, 0], [0, 0, Math.PI / 2], [1, 1, 1], false);
        put(b, new THREE.SphereGeometry(0.09, 8, 6), flameM, [1.5, 0.9, 0], [0, 0, 0], [1, 1, 1], false);
      }
      b.userData.ph = R() * 6; b.userData.y = b.position.y; b.userData.ry = b.rotation.y; this.boats.push(b);
    }
    // Floating diyas on leaf boats
    this.diyas = [];
    const dg = new THREE.SphereGeometry(0.08, 6, 4);
    for (let i = 0; i < 40; i++) { const m = new THREE.Mesh(dg, flameM); m.position.set(rand(-40, 40), -2.55, rand(-55, -23)); g.add(m); this.diyas.push(m); }

    // --- chhatri pavilions on the ghat edges: carved columns, frieze, ribbed dome, gold finial
    const col = lathe([[0.2, 0], [0.2, 0.25], [0.15, 0.32], [0.14, 2.3], [0.2, 2.45], [0.24, 2.6], [0.18, 2.7]], 8);
    const dome = lathe([[1.6, 0], [1.62, 0.3], [1.4, 0.9], [0.9, 1.4], [0.3, 1.65], [0, 1.7]], 20, 12, 0.03);
    for (const x of [-13, 13]) {
      put(g, new THREE.BoxGeometry(4, 0.4, 4), pavM, [x, 0.2, -8]);
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put(g, col, pavM, [x + dx * 1.3, 0.4, -8 + dz * 1.3]);
      put(g, new THREE.BoxGeometry(3.6, 0.45, 3.6), friezeM, [x, 3.3, -8]);
      put(g, new THREE.BoxGeometry(4.0, 0.12, 4.0), pavM, [x, 3.58, -8]);
      put(g, dome, domeM, [x, 3.62, -8]);
      put(g, lathe([[0.001, 0], [0.12, 0.05], [0.16, 0.2], [0.06, 0.35], [0.03, 0.8]], 10), gold, [x, 5.3, -8]);
      // bell rail inside the pavilion
      put(g, new THREE.CylinderGeometry(0.03, 0.03, 2.4, 5), brass, [x, 2.9, -8], [0, 0, Math.PI / 2], [1, 1, 1], false);
      for (const bx of [-0.7, 0, 0.7]) put(g, lathe([[0.001, 0.22], [0.05, 0.2], [0.08, 0.12], [0.1, 0], [0.09, -0.02]], 12), brass, [x + bx, 2.6, -8]);
    }
    // --- big bamboo parasols over wooden takhts (priests' platforms)
    const straw = canvasTex(256, (c, s) => { c.fillStyle = '#8a6a3a'; c.fillRect(0, 0, s, s); for (let i = 0; i < s; i += 3) { c.strokeStyle = `rgba(${R() < 0.5 ? '60,40,20' : '200,170,110'},.5)`; c.beginPath(); c.moveTo(s / 2, s / 2); c.lineTo(s / 2 + Math.cos(i / s * 6.28) * s, s / 2 + Math.sin(i / s * 6.28) * s); c.stroke(); } }, 1);
    const strawM = M({ map: straw, roughness: 0.95, side: THREE.DoubleSide });
    const canopy = new THREE.ConeGeometry(1.9, 0.7, 16, 1, true);
    for (const [x, z] of [[-6.5, -10.2], [6.8, -10.2], [-19, -10.2], [20, -10.2], [-10, -18.8], [11, -18.8]]) {
      const y0 = z < -15 ? -1.75 : 0;
      put(g, new THREE.CylinderGeometry(0.05, 0.06, 3.2, 6), darkWood, [x, y0 + 1.6, z], [0.04, 0, 0.03]);
      put(g, canopy, strawM, [x, y0 + 3.2, z]);
      put(g, new THREE.BoxGeometry(1.8, 0.4, 1.2), wood, [x + 0.3, y0 + 0.2, z + 0.3]);
      if (R() < 0.7) put(g, new THREE.BoxGeometry(1.4, 0.06, 0.8), canopyM[(x > 0) | 0], [x + 0.3, y0 + 0.43, z + 0.3], [0, 0, 0], [1, 1, 1], false);
    }
    // --- brass lanterns on posts with warm lights
    const glassM = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb060).multiplyScalar(2.5) });
    const lp = [[-8, -9], [8, -9], [0, 12]];
    lp.forEach(([x, z]) => {
      put(g, new THREE.CylinderGeometry(0.07, 0.1, 2.6, 8), darkWood, [x, 1.3, z]);
      put(g, new THREE.BoxGeometry(0.34, 0.06, 0.34), brass, [x, 2.62, z]); put(g, new THREE.BoxGeometry(0.26, 0.36, 0.26), glassM, [x, 2.83, z], [0, 0, 0], [1, 1, 1], false);
      put(g, new THREE.ConeGeometry(0.26, 0.25, 4), brass, [x, 3.13, z], [0, Math.PI / 4, 0]);
      const L = new THREE.PointLight(0xff9a40, 7, 13, 1.6); L.position.set(x, 2.9, z); g.add(L); this.flickers.push(L);
    });
    // Saffron flags on bamboo along the top of the steps
    for (let i = 0; i < 6; i++) banner(g, i % 2 ? 0xff7a1a : 0xe8a42a, -24 + i * 9.6 + (R() - 0.5) * 2, -10.8, 5 + R() * 1.5, this.cloths);
    // Offerings: brass pots, marigold baskets
    const kalash = lathe([[0.001, 0], [0.12, 0.02], [0.2, 0.14], [0.19, 0.26], [0.09, 0.36], [0.08, 0.42], [0.13, 0.46]], 12);
    const basket = new THREE.CylinderGeometry(0.32, 0.24, 0.22, 12), heap = new THREE.SphereGeometry(0.3, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), garM = M({ map: marigoldTex(), roughness: 0.9 });
    for (let i = 0; i < [8, 14, 20][D]; i++) {
      const x = (R() < 0.5 ? -1 : 1) * (10 + R() * 16), z = -10.5 + R() * 3;
      if (R() < 0.5) put(g, kalash, brass, [x, 0, z], [0, R() * 6, 0], [1, 1, 1].map(() => 0.9 + R() * 0.4));
      else { put(g, basket, wood, [x, 0.11, z]); put(g, heap, garM, [x, 0.2, z], [0, 0, 0], [0.95, 0.6, 0.95]); }
    }

    // --- havelis and riverside temples rising behind the platform and along its sides
    const walls = [0xb89a78, 0xa0786a, 0xc8b08a, 0x8a8a7a, 0xb07a5a];
    const facades = walls.map((w, i) => { const f = facadeTex(60 + i, w); return M({ map: f.map, emissiveMap: f.emissiveMap, emissive: 0xffffff, emissiveIntensity: 0.75, roughness: 0.85 }); });
    const roofM = stoneM(2, 0.5), jhar = M({ color: 0x8a6a4a, roughness: 0.8 });
    const haveli = (x, z, w, h, ry, i) => {
      const grp = new THREE.Group(); grp.position.set(x, 0, z); grp.rotation.y = ry; g.add(grp);
      put(grp, new THREE.BoxGeometry(w, h, 6), facades[i % facades.length], [0, h / 2, 0], [0, 0, 0], [1, 1, 1], false);
      put(grp, new THREE.BoxGeometry(w + 0.4, 0.4, 6.4), roofM, [0, h + 0.2, 0], [0, 0, 0], [1, 1, 1], false);
      for (let k = 0; k < Math.floor(w / 3); k++) { // parapet merlons
        put(grp, new THREE.BoxGeometry(0.5, 0.6, 0.3), roofM, [-w / 2 + 0.8 + k * 3, h + 0.7, 3.05], [0, 0, 0], [1, 1, 1], false);
      }
      if (R() < 0.7) { // jharokha balcony with a little dome
        const by = h * (0.45 + R() * 0.25); put(grp, new THREE.BoxGeometry(2, 0.2, 1), jhar, [0, by, 3.4], [0, 0, 0], [1, 1, 1], false);
        put(grp, new THREE.BoxGeometry(2, 1.3, 0.9), jhar, [0, by + 0.75, 3.35], [0, 0, 0], [1, 0.9, 1], false);
        put(grp, new THREE.SphereGeometry(0.9, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), roofM, [0, by + 1.4, 3.35], [0, 0, 0], [1, 0.7, 0.6], false);
      }
      if (R() < 0.4) { put(grp, new THREE.SphereGeometry(1.6, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), domeM, [w * 0.25, h + 0.4, 0], [0, 0, 0], [1, 1, 1], false); put(grp, new THREE.ConeGeometry(0.12, 0.7, 6), gold, [w * 0.25, h + 2.2, 0], [0, 0, 0], [1, 1, 1], false); }
    };
    for (let i = 0; i < 9; i++) { const w = 6 + R() * 4; haveli(-34 + i * 8.5, 30 + R() * 3, w, 9 + R() * 9, Math.PI, i); } // behind (+z), facing the river
    for (const sx of [-1, 1]) for (let i = 0; i < 4; i++) haveli(sx * (40 + R() * 3), -6 + i * 9, 7, 8 + R() * 10, -sx * Math.PI / 2, i + 2); // sides
    // riverside temple spires at both ends of the ghat
    for (const sx of [-1, 1]) {
      const tg = new THREE.Group(); tg.position.set(sx * 30, -1.75, -17); g.add(tg);
      put(tg, new THREE.BoxGeometry(6, 3, 6), pavM, [0, 1.5, 0], [0, 0, 0], [1, 1, 1], false);
      put(tg, lathe([[2.6, 0], [2.5, 3], [1.9, 7], [0.9, 9.5], [0, 9.8]], 16, 12, 0.08), domeM, [0, 3, 0], [0, 0, 0], [1, 1, 1], false);
      put(tg, kalash, gold, [0, 12.6, 0], [0, 0, 0], [1.8, 1.8, 1.8], false);
    }
    g.traverse((o) => { if (o.isMesh && o.parent !== g && o.parent.parent === g && o.parent.position.length() > 24) o.castShadow = false; });

    // --- rain, river mist
    const n = q.shadows ? 2200 : 1100; const pos = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) { const x = rand(-20, 20), y = rand(0, 18), z = rand(-16, 16); pos.set([x, y, z, x + 0.03, y + 0.45, z], i * 6); }
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xaabbd0, transparent: true, opacity: 0.35, depthWrite: false }));
    this.rain.frustumCulled = false; g.add(this.rain);
    addBanks(this, g, R, [6, 12, 18][D], 0x8a98a8, '200,215,230', 0.14, 14, 44, 1.2, -22);
    this.dustColor = 0x5a6470; this.embers = 0xffffff; this.ambient = 'rain'; this.lightning = 4;
  }

  update(dt, fx, cam) {
    this.t += dt;
    if (this.sky) { this.sky.material.uniforms.uT.value = this.t; if (cam) this.sky.position.copy(cam.position); }
    for (const c of this.cloths) waveCloth(c, this.t);
    for (const f of this.fires) if (Math.random() < 0.9) fx.fire(f.p, f.s);
    for (const L of this.flickers) L.intensity = (L.userData.base ??= L.intensity) * (0.82 + Math.random() * 0.25);
    if (this.mandala) this.mandala.material.opacity = 0.42 + Math.sin(this.t * 1.3) * 0.1;
    if (this.water) this.water.material.uniforms.uT.value = this.t;
    if (this.diyas) this.diyas.forEach((d, i) => { d.position.x += dt * 0.3; if (d.position.x > 40) d.position.x = -40; d.position.y = -2.55 + Math.sin(this.t * 2 + i) * 0.04; });
    if (this.boats) for (const b of this.boats) { const p = b.userData.ph; b.position.y = b.userData.y + Math.sin(this.t * 1.3 + p) * 0.06; b.rotation.z = Math.sin(this.t * 1.1 + p) * 0.035; b.rotation.y = b.userData.ry + Math.sin(this.t * 0.3 + p) * 0.05; }
    if (this.dustBanks) for (const d of this.dustBanks) { d.position.x += d.userData.v * dt; if (d.position.x > 45) d.position.x = -45; }
    if (this.smokers) for (const p of this.smokers) if (Math.random() < 0.35) fx.smoke.emit(p.x + rand(-0.6, 0.6), p.y, p.z + rand(-0.6, 0.6), rand(0.1, 0.4), rand(1.2, 2.0), rand(-0.2, 0.2), rand(1.4, 2.2), 0.14, 0.11, 0.1, 0.42, rand(5, 8), -0.05, 0.05, 2.6);
    if (this.ambient === 'embers' && Math.random() < 0.5) {
      fx.add.emit(rand(-12, 12), 0.2, rand(-12, 12), rand(-0.3, 0.3), rand(0.5, 1.4), rand(-0.3, 0.3), rand(0.04, 0.09), 2, 0.7, 0.2, 1, rand(2, 4), -0.05, 0.2);
    } else if (this.ambient === 'fireflies' && Math.random() < 0.15) {
      fx.add.emit(rand(-11, 11), rand(0.3, 3), rand(-11, 11), rand(-0.3, 0.3), rand(-0.1, 0.2), rand(-0.3, 0.3), rand(0.05, 0.1), 0.9, 1.6, 0.4, 1, rand(2, 5), 0, 0.1);
    } else if (this.ambient === 'rain') {
      const p = this.rain.geometry.attributes.position, a = p.array;
      for (let i = 0; i < a.length; i += 6) {
        a[i + 1] -= 22 * dt; a[i + 4] -= 22 * dt; a[i] -= 1.2 * dt; a[i + 3] -= 1.2 * dt;
        if (a[i + 1] < 0) { const y = 18 + Math.random() * 2; a[i + 1] = y; a[i + 4] = y + 0.45; a[i] += 1.2 * 0.8; a[i + 3] = a[i] + 0.03; }
      }
      p.needsUpdate = true;
      if (Math.random() < 0.6) fx.smoke.emit(rand(-10, 10), 0.03, rand(-10, 10), 0, 0.3, 0, 0.12, 0.7, 0.75, 0.8, 0.35, 0.25, 0, 0, 1.5);
      for (let i = 0; i < 3; i++) { const x = rand(-11, 11), z = rand(-10, 11); for (let k = 0; k < 3; k++) fx.add.emit(x, 0.03, z, rand(-0.5, 0.5), rand(0.8, 1.5), rand(-0.5, 0.5), 0.03, 0.55, 0.6, 0.7, 0.6, 0.22, 9, 0); } // splashes
      this.lightning -= dt;
      const fl = this.sky.material.uniforms.flash;
      if (this.lightning < 0) { this.lightning = rand(5, 12); this.bolt = 0.35; setTimeout(() => this.audio?.thunder(), 300 + Math.random() * 700); }
      if (this.bolt > 0) { this.bolt -= dt; const k = Math.max(0, this.bolt) / 0.35 * (Math.random() < 0.6 ? 1 : 0.3); fl.value = k * 0.7; this.hemi.intensity = this.hemiBase + k * 4; } else { fl.value = 0; this.hemi.intensity = this.hemiBase; }
    }
  }
}
