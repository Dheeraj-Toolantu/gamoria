import * as THREE from 'three';
import { JOINTS } from './anim.js';
import { mergeChildren } from './merge.js';
import { buildSkinnedBody, bindBody, buildCuirass, buildHead, buildFist, buildFoot, animateFace, hairTexture, skinTexture } from './human.js';

// Procedural, rigged warrior models: everything is built from primitives at runtime,
// so the game ships with no external art assets.

const std = (o) => new THREE.MeshStandardMaterial(o);

function mesh(parent, geo, mat, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(...p); m.rotation.set(...r); m.scale.set(...s);
  m.castShadow = true; m.receiveShadow = true;
  parent.add(m);
  return m;
}
function joint(parent, name, p, rig) {
  const o = new THREE.Bone(); o.name = name; o.position.set(...p); parent.add(o); rig[name] = o; return o;
}

// Shared geometry cache (models are rebuilt between rounds/menus).
const G = {};
const geo = (key, make) => G[key] || (G[key] = make());

function lathe(points, seg = 20, folds = 0, amp = 0) {
  const pts = points.map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(pts, seg);
  if (folds) {
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), y = pos.getY(i);
      const a = Math.atan2(z, x); const k = 1 + Math.sin(a * folds) * amp * Math.min(1, Math.abs(y) * 3);
      pos.setX(i, x * k); pos.setZ(i, z * k);
    }
    g.computeVertexNormals();
  }
  return g;
}

function bladeGeo(len, width, curve, wavy = 0) {
  const s = new THREE.Shape();
  const n = 14;
  const top = [], bot = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n; const y = t * len;
    const c = curve * t * t * len;
    const w = width * (1 - t * 0.85) + (wavy ? Math.sin(t * 18) * wavy * (1 - t) : 0);
    top.push([c + w * 0.5, y]); bot.push([c - w * 0.5, y]);
  }
  s.moveTo(...bot[0]);
  bot.forEach((p) => s.lineTo(...p));
  s.lineTo(curve * len + 0.002, len + width * 0.6);
  for (let i = top.length - 1; i >= 0; i--) s.lineTo(...top[i]);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 });
  g.translate(0, 0, -0.003);
  return g;
}

// Wood grain for bows and shafts (shared).
let WOOD_TEX = null;
function woodTexture() {
  if (WOOD_TEX) return WOOD_TEX;
  const w = 64, h = 512, c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  g.fillStyle = '#8a5a30'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 70; i++) {
    const x = Math.random() * w, a = 0.08 + Math.random() * 0.25;
    g.strokeStyle = Math.random() < 0.5 ? `rgba(60,30,12,${a})` : `rgba(200,150,90,${a * 0.6})`; g.lineWidth = 0.5 + Math.random() * 2;
    g.beginPath(); g.moveTo(x, 0); for (let y = 0; y <= h; y += 16) g.lineTo(x + Math.sin(y * 0.03 + i) * 2.5, y); g.stroke();
  }
  for (let i = 0; i < 6; i++) { const y = Math.random() * h; const gr = g.createRadialGradient(w / 2, y, 0, w / 2, y, 14); gr.addColorStop(0, 'rgba(50,24,10,.5)'); gr.addColorStop(1, 'rgba(50,24,10,0)'); g.fillStyle = gr; g.fillRect(0, y - 14, w, 28); }
  WOOD_TEX = new THREE.CanvasTexture(c); WOOD_TEX.colorSpace = THREE.SRGBColorSpace; WOOD_TEX.wrapS = WOOD_TEX.wrapT = THREE.RepeatWrapping;
  return WOOD_TEX;
}
// Woven dhoti cloth with a zari (gold thread) border near the hem. Lathe UV v runs top (0) to hem (1).
function dhotiTexture(cloth, border) {
  const s = 256, c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d');
  const col = new THREE.Color(cloth), b = new THREE.Color(border);
  const css = (k, m = 1) => `rgb(${Math.min(255, k.r * 255 * m) | 0},${Math.min(255, k.g * 255 * m) | 0},${Math.min(255, k.b * 255 * m) | 0})`;
  g.fillStyle = css(col); g.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y += 2) { g.fillStyle = `rgba(0,0,0,${0.025 + Math.random() * 0.03})`; g.fillRect(0, y, s, 1); }
  for (let x = 0; x < s; x += 2) { g.fillStyle = `rgba(255,255,255,${0.015 + Math.random() * 0.02})`; g.fillRect(x, 0, 1, s); }
  for (let i = 0; i < 26; i++) { const x = Math.random() * s; g.fillStyle = 'rgba(0,0,0,.05)'; g.fillRect(x, 0, 2 + Math.random() * 5, s * 0.9); } // pleat shading
  const band = (y0, y1, m) => { g.fillStyle = css(b, m); g.fillRect(0, y0 * s, s, (y1 - y0) * s); };
  // Zari border at the hem (lathe v runs waist→hem and canvas rows are flipped, so the hem is the canvas top).
  band(0.05, 0.16, 1.0); band(0.2, 0.22, 0.95); band(0.02, 0.035, 0.9);
  g.fillStyle = css(b, 0.55); for (let x = 0; x < s; x += 16) { g.beginPath(); g.moveTo(x, 0.135 * s); g.lineTo(x + 8, 0.16 * s - 1); g.lineTo(x + 16, 0.135 * s); g.lineTo(x + 8, 0.075 * s); g.closePath(); g.fill(); } // woven motif
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.set(3, 1); return t;
}
// Woven cloth with zari (gold thread) work: scattered buttis, a broad hem band and optional side borders.
// Canvas bottom = hem (plane UVs run bottom→top).
function zariTexture(cloth, border, { sides = true, dark = false } = {}) {
  const s = 256, c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d');
  const col = new THREE.Color(cloth), b = new THREE.Color(border);
  const css = (k, m = 1, a = 1) => `rgba(${Math.min(255, k.r * 255 * m) | 0},${Math.min(255, k.g * 255 * m) | 0},${Math.min(255, k.b * 255 * m) | 0},${a})`;
  g.fillStyle = css(col); g.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y += 2) { g.fillStyle = `rgba(0,0,0,${0.03 + Math.random() * 0.03})`; g.fillRect(0, y, s, 1); }
  for (let x = 0; x < s; x += 2) { g.fillStyle = `rgba(255,255,255,${0.015 + Math.random() * 0.02})`; g.fillRect(x, 0, 1, s); }
  for (let j = 0, y = 14; y < s * 0.78; y += 28, j++) for (let x = (j % 2) * 16 + 8; x < s; x += 32) { // buttis
    g.fillStyle = css(b, dark ? 0.7 : 1, 0.55); g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x + 3.5, y); g.lineTo(x, y + 5); g.lineTo(x - 3.5, y); g.closePath(); g.fill();
    g.beginPath(); g.arc(x, y - 7, 1.3, 0, 7); g.fill();
  }
  const band = (y0, y1, m) => { g.fillStyle = css(b, m); g.fillRect(0, y0 * s, s, (y1 - y0) * s); };
  band(0.84, 0.95, 1); band(0.8, 0.815, 0.9); band(0.97, 0.985, 0.85);
  g.fillStyle = css(col, 0.55); for (let x = 0; x < s; x += 16) { g.beginPath(); g.moveTo(x, 0.865 * s); g.lineTo(x + 8, 0.93 * s); g.lineTo(x + 16, 0.865 * s); g.closePath(); g.fill(); } // woven chevrons
  if (sides) for (const x0 of [0.03, 0.92]) { g.fillStyle = css(b, 0.95); g.fillRect(x0 * s, 0, 0.05 * s, s); g.fillStyle = css(col, 0.6); for (let y = 4; y < s; y += 10) g.fillRect(x0 * s + 0.018 * s, y, 0.014 * s, 4); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
// Spiral cloth wrapping (forearm and upper-arm bindings).
function wrapTexture(cloth, line) {
  const s = 128, c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d');
  const a = new THREE.Color(cloth), l = new THREE.Color(line);
  g.fillStyle = `rgb(${a.r * 255 | 0},${a.g * 255 | 0},${a.b * 255 | 0})`; g.fillRect(0, 0, s, s);
  g.strokeStyle = `rgba(${l.r * 255 | 0},${l.g * 255 | 0},${l.b * 255 | 0},.85)`; g.lineWidth = 3;
  for (let k = -s; k < s * 2; k += 16) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + s * 0.5, s); g.stroke(); }
  g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 1; for (let k = -s; k < s * 2; k += 16) { g.beginPath(); g.moveTo(k + 3, 0); g.lineTo(k + 3 + s * 0.5, s); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 1); return t;
}
// Feather: pale vane with a dark rachis and a coloured tip.
function featherTexture(base, tip) {
  const s = 64, c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d');
  const b = new THREE.Color(base), t2 = new THREE.Color(tip);
  const gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, `rgb(${t2.r * 255 | 0},${t2.g * 255 | 0},${t2.b * 255 | 0})`); gr.addColorStop(0.3, `rgb(${b.r * 255 | 0},${b.g * 255 | 0},${b.b * 255 | 0})`); gr.addColorStop(1, `rgb(${b.r * 200 | 0},${b.g * 200 | 0},${b.b * 200 | 0})`);
  g.fillStyle = gr; g.fillRect(0, 0, s, 128); g.strokeStyle = 'rgba(0,0,0,.18)'; for (let y = 4; y < 128; y += 4) { g.beginPath(); g.moveTo(32, y); g.lineTo(2, y - 8); g.moveTo(32, y); g.lineTo(62, y - 8); g.stroke(); }
  g.fillStyle = 'rgba(40,30,20,.8)'; g.fillRect(31, 0, 2, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// Tube whose radius varies along the curve (tapered bow limbs).
function taperTube(curve, segs, radial, rFn) {
  const frames = curve.computeFrenetFrames(segs, false), pos = [], uv = [], idx = [], P = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs; curve.getPointAt(t, P); const r = rFn(t), N = frames.normals[i], B = frames.binormals[i];
    for (let j = 0; j <= radial; j++) { const a = (j / radial) * Math.PI * 2, cx = Math.cos(a) * r, cy = Math.sin(a) * r * 0.75; pos.push(P.x + N.x * cx + B.x * cy, P.y + N.y * cx + B.y * cy, P.z + N.z * cx + B.z * cy); uv.push(j / radial, t * 3); }
    if (i) for (let j = 0; j < radial; j++) { const a = (i - 1) * (radial + 1) + j, b2 = a + radial + 1; idx.push(a, b2, a + 1, a + 1, b2, b2 + 1); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// Character rim light: a fresnel edge glow on fighters only (the arena sets colour and strength), the
// fighting-game trick that separates characters from the background in any lighting.
export const RIM = { rimColor: { value: new THREE.Color(0xbfd4ff) }, rimStrength: { value: 0.2 } };
function addRim(m) {
  if (!m || !m.isMaterial || m.userData.rim || m.side === THREE.DoubleSide) return m; // thin cloth is seen edge-on: no rim
  m.userData.rim = true;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.rimColor = RIM.rimColor; sh.uniforms.rimStrength = RIM.rimStrength;
    sh.fragmentShader = 'uniform vec3 rimColor; uniform float rimStrength;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n  { float fr = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0); float f2 = fr * fr; totalEmissiveRadiance += rimColor * rimStrength * f2 * f2 * diffuseColor.a; }');
  };
  m.customProgramCacheKey = () => 'rim1';
  return m;
}
export function makeMaterials(colors, skin) {
  const c = { ...colors, ...(skin || {}) };
  const M = makeMaterialSet(c);
  for (const k in M) addRim(M[k]);
  return M;
}
function makeMaterialSet(c) {
  return {
    skin: new THREE.MeshPhysicalMaterial({ color: c.skin, map: skinTexture(), roughness: 0.56, metalness: 0, sheen: 0.18, sheenColor: new THREE.Color(0xff8866), sheenRoughness: 0.45, clearcoat: 0.06, clearcoatRoughness: 0.6 }),
    lip: std({ color: new THREE.Color(c.skin).multiply(new THREE.Color(0xc07a74)), roughness: 0.42 }),
    sclera: std({ color: 0xece6dc, roughness: 0.18 }),
    iris: std({ color: c.iris || 0x2a1608, roughness: 0.15, emissive: c.irisGlow ? c.accent : 0x000000, emissiveIntensity: c.irisGlow ? 1.2 : 0 }),
    pupil: std({ color: 0x050403, roughness: 0.1 }),
    cloth: std({ color: c.cloth, roughness: 0.82, side: THREE.DoubleSide }),
    cloth2: std({ color: c.cloth2, roughness: 0.78, side: THREE.DoubleSide }),
    gold: std({ color: c.metal, roughness: 0.25, metalness: 1 }),
    trim: std({ color: c.trim ?? c.metal, roughness: 0.28, metalness: 1 }),
    pants: std({ color: c.pants ?? c.cloth, roughness: 0.86 }),
    leather: std({ color: 0x3a2416, roughness: 0.7, metalness: 0.05 }),
    hair: std({ color: c.hair, map: hairTexture(), roughness: 0.55, metalness: 0.05 }),
    steel: std({ color: 0xdfe4ec, roughness: 0.14, metalness: 1 }),
    wood: std({ color: 0xa07850, map: woodTexture(), roughness: 0.55 }),
    dhoti: new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: dhotiTexture(c.cloth, c.trim ?? c.metal), roughness: 0.88, sheen: 0.7, sheenRoughness: 0.6, sheenColor: new THREE.Color(0xffffff).lerp(new THREE.Color(c.cloth), 0.4), side: THREE.DoubleSide }),
    cape: new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: zariTexture(c.cloth, c.trim ?? c.metal, { dark: c.capeDark }), roughness: 0.82, sheen: 0.6, sheenRoughness: 0.55, sheenColor: new THREE.Color(0xffffff).lerp(new THREE.Color(c.cloth), 0.5), side: THREE.DoubleSide }),
    sash: new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: zariTexture(c.cloth2, c.trim ?? c.metal, { sides: true }), roughness: 0.8, sheen: 0.6, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xffffff).lerp(new THREE.Color(c.cloth2), 0.5), side: THREE.DoubleSide }),
    wrap: std({ color: 0xffffff, map: wrapTexture(c.cloth2, c.cloth), roughness: 0.9 }),
    feather: std({ color: 0xffffff, map: featherTexture(c.cloth2, c.accent), roughness: 0.8, side: THREE.DoubleSide, alphaTest: 0.5 }),
    bead: std({ color: 0x5a2a14, roughness: 0.65 }),
    pearl: std({ color: 0xf4eee2, roughness: 0.25, metalness: 0.1 }),
    bowGlow: std({ color: c.accent, emissive: c.accent, emissiveIntensity: c.bowGlow ?? 0.35, roughness: 0.4 }),
    string: std({ color: 0xf2ead6, emissive: c.accent, emissiveIntensity: 0.12, roughness: 0.5 }),
    glow: std({ color: c.accent, emissive: c.accent, emissiveIntensity: 2.6, roughness: 0.4 }),
    eye: std({ color: 0xffffff, emissive: c.accent, emissiveIntensity: 3.5 }),
    accent: c.accent,
  };
}

function buildWeapon(type, M, side) {
  const g = new THREE.Group();
  const tip = new THREE.Object3D(); const base = new THREE.Object3D();
  g.add(tip); g.add(base);
  // Weapons point along the hand's -Y, tilted slightly forward (+Z).
  if (type === 'talwar') {
    // Curved Indian sabre: disc pommel, knuckle guard, broad curved blade.
    const len = 0.88, curve = 0.3;
    const hilt = new THREE.Group(); g.add(hilt);
    hilt.rotation.x = -0.35 * Math.PI;
    mesh(hilt, geo('tGrip', () => new THREE.CylinderGeometry(0.017, 0.02, 0.13, 10)), M.leather, [0, 0, 0]);
    mesh(hilt, geo('tGuard', () => new THREE.BoxGeometry(0.15, 0.022, 0.035)), M.trim, [0, 0.075, 0]);
    mesh(hilt, geo('tQuill', () => new THREE.SphereGeometry(0.016, 8, 6)), M.trim, [0.075, 0.075, 0]);
    mesh(hilt, geo('tQuill', () => new THREE.SphereGeometry(0.016, 8, 6)), M.trim, [-0.075, 0.075, 0]);
    mesh(hilt, geo('tPommel', () => new THREE.CylinderGeometry(0.038, 0.038, 0.012, 16)), M.trim, [0, -0.075, 0]);
    mesh(hilt, geo('tKnuckle', () => new THREE.TorusGeometry(0.075, 0.006, 5, 16, Math.PI)), M.trim, [0, 0, 0.012], [0, Math.PI / 2, -Math.PI / 2], [1, 1, 1]);
    const bl = mesh(hilt, geo('tBlade', () => bladeGeo(len, 0.062, curve, 0)), M.steel, [0, 0.085, 0]);
    bl.rotation.y = Math.PI / 2;
    hilt.add(tip); tip.position.set(0, 0.085 + len, curve * len * 0.85);
    hilt.add(base); base.position.set(0, 0.12, 0);
  } else if (type === 'sword' || type === 'dagger') {
    const len = type === 'sword' ? 0.82 : 0.42;
    const hilt = new THREE.Group(); g.add(hilt);
    hilt.rotation.x = -0.35 * Math.PI;
    mesh(hilt, geo('grip', () => new THREE.CylinderGeometry(0.018, 0.02, 0.14, 8)), M.leather, [0, 0, 0]);
    mesh(hilt, geo('guard', () => new THREE.BoxGeometry(0.16, 0.025, 0.04)), M.gold, [0, 0.08, 0]);
    mesh(hilt, geo('pommel', () => new THREE.SphereGeometry(0.028, 10, 8)), M.gold, [0, -0.08, 0]);
    const bl = mesh(hilt, geo('blade' + type, () => bladeGeo(len, type === 'sword' ? 0.06 : 0.05, type === 'sword' ? 0.12 : 0, type === 'dagger' ? 0.01 : 0)), M.steel, [0, 0.085, 0]);
    bl.rotation.y = Math.PI / 2;
    const edge = mesh(hilt, geo('edge' + type, () => new THREE.BoxGeometry(0.006, len * 0.85, 0.008)), M.glow, [0, 0.085 + len * 0.45, type === 'sword' ? -0.035 : -0.02]);
    edge.castShadow = false;
    hilt.add(tip); tip.position.set(0, 0.085 + len, type === 'sword' ? 0.1 : 0);
    hilt.add(base); base.position.set(0, 0.1, 0);
  } else if (type === 'gada') {
    const h = new THREE.Group(); g.add(h);
    h.rotation.x = -0.42 * Math.PI;
    mesh(h, geo('gadaShaft', () => new THREE.CylinderGeometry(0.03, 0.035, 1.0, 10)), M.wood, [0, 0.35, 0]);
    mesh(h, geo('gadaRing', () => new THREE.TorusGeometry(0.04, 0.012, 6, 14)), M.gold, [0, 0.0, 0], [Math.PI / 2, 0, 0]);
    const headGeo = geo('gadaHead', () => {
      const pts = []; for (let i = 0; i <= 16; i++) { const t = i / 16; pts.push([Math.sin(t * Math.PI) * 0.2 * (1 + 0.06 * Math.sin(t * 40)), t * 0.42 - 0.21]); }
      return lathe(pts, 24, 10, 0.08);
    });
    mesh(h, headGeo, M.gold, [0, 0.95, 0]);
    const band = mesh(h, geo('gadaBand', () => new THREE.TorusGeometry(0.2, 0.014, 6, 32)), M.glow, [0, 0.95, 0], [Math.PI / 2, 0, 0]);
    band.castShadow = false;
    mesh(h, geo('gadaTip', () => new THREE.ConeGeometry(0.05, 0.16, 10)), M.gold, [0, 1.22, 0]);
    h.add(tip); tip.position.set(0, 1.15, 0); h.add(base); base.position.set(0, 0.6, 0);
  } else if (type === 'spear') {
    const h = new THREE.Group(); g.add(h);
    h.rotation.x = -0.5 * Math.PI;
    mesh(h, geo('spearShaft', () => new THREE.CylinderGeometry(0.02, 0.022, 2.0, 8)), M.wood, [0, 0.35, 0]);
    const head = mesh(h, geo('spearHead', () => bladeGeo(0.36, 0.09, 0, 0)), M.steel, [0, 1.33, 0]);
    head.rotation.y = Math.PI / 2;
    mesh(h, geo('spearCollar', () => new THREE.CylinderGeometry(0.032, 0.028, 0.08, 8)), M.gold, [0, 1.32, 0]);
    const tassel = mesh(h, geo('tassel', () => new THREE.ConeGeometry(0.05, 0.16, 8, 1, true)), M.glow, [0, 1.24, 0], [Math.PI, 0, 0]);
    tassel.castShadow = false;
    h.add(tip); tip.position.set(0, 1.7, 0); h.add(base); base.position.set(0, 1.1, 0);
  } else if (type === 'staff') {
    // Warrior staff (battle royale): long bamboo shaft with gold-banded ends.
    const h = new THREE.Group(); g.add(h);
    h.rotation.x = -0.5 * Math.PI;
    mesh(h, geo('staffShaft', () => new THREE.CylinderGeometry(0.024, 0.024, 1.9, 8)), M.wood, [0, 0.25, 0]);
    for (const y of [-0.68, 1.18]) mesh(h, geo('staffCap', () => new THREE.CylinderGeometry(0.034, 0.034, 0.12, 8)), M.gold, [0, y, 0]);
    mesh(h, geo('staffBand', () => new THREE.TorusGeometry(0.03, 0.008, 6, 12)), M.glow, [0, 1.05, 0], [Math.PI / 2, 0, 0]).castShadow = false;
    h.add(tip); tip.position.set(0, 1.2, 0); h.add(base); base.position.set(0, 0.7, 0);
  } else if (type === 'bow') {
    // Recurve composite bow: tapered wood limbs with gold tips, a glowing inlay, a leather
    // grip with gold bands, and a string that bends back to the nock when drawn.
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, -0.72), new THREE.Vector3(0, -0.3, 0), new THREE.Vector3(0, 0, 0.72));
    const pts = curve.getPoints(24);
    pts[0].y += 0.07; pts[1].y += 0.02; pts[pts.length - 1].y += 0.07; pts[pts.length - 2].y += 0.02; // recurve tips
    const bowCurve = new THREE.CatmullRomCurve3(pts);
    const limbR = (t) => 0.009 + 0.014 * Math.pow(Math.sin(Math.PI * t), 0.7);
    mesh(g, geo('bowLimb2', () => taperTube(bowCurve, 60, 8, limbR)), M.wood, [0, 0.12, 0]);
    mesh(g, geo('bowInlay2', () => taperTube(bowCurve, 60, 5, (t) => limbR(t) * 0.42)), M.bowGlow, [0.0, 0.12 - 0.012, 0]).castShadow = false;
    for (const z of [-1, 1]) {
      mesh(g, geo('bowTip', () => new THREE.ConeGeometry(0.012, 0.07, 8)), M.gold, [0, 0.19, z * 0.73], [z * Math.PI / 2 - z * 0.4, 0, 0]);
      mesh(g, geo('bowTipRing', () => new THREE.TorusGeometry(0.013, 0.004, 5, 12)), M.gold, [0, 0.17, z * 0.68], [0, 0, 0]);
    }
    for (const t of [0.12, 0.3, 0.7, 0.88]) { const p = bowCurve.getPointAt(t), r = limbR(t) + 0.004; mesh(g, geo('bowBand', () => new THREE.TorusGeometry(1, 0.22, 5, 12)), M.gold, [p.x, p.y + 0.12, p.z], [0, 0, 0], [r, r * 0.85, r]); }
    mesh(g, geo('bowGrip', () => new THREE.CylinderGeometry(0.027, 0.027, 0.15, 10)), M.leather, [0, -0.17, 0], [Math.PI / 2, 0, 0]);
    for (const z of [-0.08, 0.08]) mesh(g, geo('gripBand', () => new THREE.TorusGeometry(0.028, 0.006, 6, 14)), M.gold, [0, -0.17, z]);
    mesh(g, geo('gripGem', () => new THREE.OctahedronGeometry(0.014)), M.bowGlow, [0, -0.2, 0]).castShadow = false;
    // String: two segments from the tips to the nock point (moved when drawing).
    const sg = geo('bowStr', () => { const c = new THREE.CylinderGeometry(0.0028, 0.0028, 1, 4); c.translate(0, 0.5, 0); return c; });
    const sA = mesh(g, sg, M.string), sB = mesh(g, sg, M.string); sA.castShadow = sB.castShadow = false; sA.userData.keep = sB.userData.keep = true;
    // Nocked arrow, visible while drawing.
    const nock = new THREE.Group(); nock.userData.keep = true; nock.visible = false; g.add(nock);
    const ash = mesh(nock, geo('nArrow', () => { const c = new THREE.CylinderGeometry(0.006, 0.006, 0.82, 5); c.translate(0, -0.41, 0); return c; }), M.wood); ash.userData.keep = true;
    const ahd = mesh(nock, geo('nHead', () => new THREE.ConeGeometry(0.016, 0.07, 4)), M.steel, [0, -0.85, 0], [Math.PI, 0, 0]); ahd.userData.keep = true;
    const aglow = mesh(nock, geo('nGlow', () => new THREE.ConeGeometry(0.011, 0.05, 4)), M.bowGlow, [0, -0.86, 0], [Math.PI, 0, 0]); aglow.userData.keep = true; aglow.castShadow = false;
    for (let k = 0; k < 3; k++) { const v = mesh(nock, geo('nVane', () => new THREE.PlaneGeometry(0.03, 0.11)), M.cloth2, [Math.cos(k * 2.09) * 0.012, -0.08, Math.sin(k * 2.09) * 0.012], [0, -k * 2.09, 0]); v.userData.keep = true; v.castShadow = false; }
    g.userData.bow = { sA, sB, nock, top: new THREE.Vector3(0, 0.19, 0.72), bot: new THREE.Vector3(0, 0.19, -0.72), rest: 0.17 };
    g.add(tip); tip.position.set(0, 0.1, 0.72); g.add(base); base.position.set(0, 0.1, -0.72);
  } else if (type === 'shield') {
    const s = new THREE.Group(); g.add(s);
    s.position.set(0.05, 0.14, 0); s.rotation.set(0, Math.PI / 2, 0);
    mesh(s, geo('shield', () => new THREE.SphereGeometry(0.34, 28, 10, 0, Math.PI * 2, 0, 0.55)), M.gold, [0, 0, -0.15], [Math.PI / 2, 0, 0], [1, 0.35, 1]);
    const sun = mesh(s, geo('shieldSun', () => new THREE.CircleGeometry(0.1, 24)), M.glow, [0, 0, 0.012]);
    sun.castShadow = false;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const ray = mesh(s, geo('ray', () => new THREE.ConeGeometry(0.025, 0.12, 4)), M.glow, [Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0.008], [0, 0, a - Math.PI / 2]);
      ray.castShadow = false;
    }
    mesh(s, geo('shieldRim', () => new THREE.TorusGeometry(0.335, 0.016, 6, 40)), M.leather, [0, 0, -0.012]);
    g.add(tip); tip.position.set(0, 0, 0.3); g.add(base); base.position.set(0, 0, 0);
  } else if (type === 'chakram') {
    const r = new THREE.Group(); g.add(r);
    r.position.set(0, -0.05, 0); r.rotation.set(0, 0, Math.PI / 2);
    mesh(r, geo('chakram', () => new THREE.TorusGeometry(0.17, 0.018, 8, 36)), M.steel);
    mesh(r, geo('chakramGlow', () => new THREE.TorusGeometry(0.13, 0.008, 6, 36)), M.glow).castShadow = false;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      mesh(r, geo('chSpike', () => new THREE.ConeGeometry(0.02, 0.07, 4)), M.steel, [Math.cos(a) * 0.2, Math.sin(a) * 0.2, 0], [0, 0, a - Math.PI / 2]);
    }
    r.userData.spin = true;
    g.userData.spinner = r;
    g.add(tip); tip.position.set(0, -0.25, 0.1); g.add(base); base.position.set(0, 0.05, 0);
  }
  return { group: g, tip, base };
}

// Signature pieces per warrior, layered over the shared dhoti, armbands and wrist guards.
function beadsOnRing(parent, n, geoB, mats, c, rx, rz, tilt, every = 6) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, x = Math.cos(a) * rx, z0 = Math.sin(a) * rz;
    const y = c[1] - z0 * Math.sin(tilt), z = c[2] + z0 * Math.cos(tilt);
    mesh(parent, geoB, i % every === 0 ? mats[1] : mats[0], [c[0] + x, y, z]).castShadow = false;
  }
}
function sashEnds(hips, M, b, x) { // patka: knotted waist sash with two hanging, zari-bordered ends
  mesh(hips, geo('patkaKnot', () => new THREE.SphereGeometry(0.03, 10, 8)), M.sash, [x * b, 0.04, 0.155 * b], [0, 0, 0], [1.2, 0.9, 0.7]);
  for (const [dx, l, r] of [[-0.012, 0.32, 0.12], [0.022, 0.26, -0.1]]) {
    const g2 = new THREE.PlaneGeometry(0.06, l, 1, 4); g2.translate(0, -l / 2, 0);
    mesh(hips, g2, M.sash, [x * b + dx, 0.03, 0.162 * b], [-0.08, 0, r]).castShadow = false;
  }
}
function tassets(hips, M, b, mat, n = 4) { // leather war-skirt strips at the hips, studded and gold-tipped
  for (let i = 0; i < n; i++) {
    const a = (i < n / 2 ? -1 : 1) * (0.9 + (i % (n / 2)) * 0.5), x = Math.sin(a) * 0.2 * b, z = Math.cos(a) * 0.16 * b;
    const t = mesh(hips, geo('tasset', () => { const g2 = new THREE.BoxGeometry(0.075, 0.2, 0.012); g2.translate(0, -0.1, 0); return g2; }), mat, [x, 0.03, z], [-0.12, a, 0]);
    mesh(t, geo('tassetTip', () => new THREE.BoxGeometry(0.08, 0.02, 0.016)), M.trim, [0, -0.2, 0]);
    for (const y of [-0.05, -0.13]) mesh(t, geo('stud', () => new THREE.SphereGeometry(0.008, 6, 4)), M.trim, [0, y, 0.008]).castShadow = false;
  }
}
function kada(rig, M, b, thick = 0.011) { for (const s of ['L', 'R']) mesh(rig['el' + s], geo('kada' + thick, () => new THREE.TorusGeometry(0.046, thick, 6, 18)), M.gold, [0, -0.258, 0], [Math.PI / 2, 0, 0], [b, b, 1]); }
function armWraps(rig, M, b) { for (const s of ['L', 'R']) mesh(rig['sh' + s], geo('uWrap', () => new THREE.CylinderGeometry(0.066, 0.06, 0.1, 14, 1, true)), M.wrap, [0, -0.12, 0], [0, 0, 0], [b, 1, b]); }
function buildOutfit(id, rig, M, b) {
  const { chest, hips } = rig;
  if (id === 'vajra') {
    // Angavastram draped from the left shoulder to the right hip, rudraksha mala, lion buckle, heavy kadas, tassets.
    mesh(chest, geo('angav', () => { const g2 = new THREE.TorusGeometry(0.215, 0.05, 6, 44); g2.scale(1, 1, 0.3); return g2; }), M.cape, [0, 0.13, 0], [Math.PI / 2, 0.62, 0], [1.08 * b, 0.9 * b, 1]);
    beadsOnRing(chest, 26, geo('rudra', () => new THREE.SphereGeometry(0.013, 8, 6)), [M.bead, M.gold], [0, 0.31, 0.02], 0.14 * b, 0.235 * b, 0.78, 7);
    mesh(hips, geo('lionDisc', () => new THREE.CylinderGeometry(0.058, 0.058, 0.016, 24)), M.gold, [0, 0.05, 0.175 * b], [Math.PI / 2, 0, 0]);
    mesh(hips, geo('lionMane', () => new THREE.TorusGeometry(0.058, 0.012, 6, 16)), M.trim, [0, 0.05, 0.18 * b]);
    for (const sx of [-1, 1]) mesh(hips, geo('lionEar', () => new THREE.ConeGeometry(0.016, 0.03, 6)), M.gold, [sx * 0.035, 0.1, 0.18 * b], [0, 0, -sx * 0.4]);
    mesh(hips, geo('lionGem', () => new THREE.OctahedronGeometry(0.016)), M.glow, [0, 0.05, 0.188 * b]).castShadow = false;
    kada(rig, M, b, 0.016); tassets(hips, M, b, M.leather, 4);
  } else if (id === 'twinblade') {
    // Patka sash at the waist, gold kadas, leather scabbards for both talwars.
    sashEnds(hips, M, b, 0.1); kada(rig, M, b, 0.009);
    for (const sx of [-1, 1]) {
      const sc = new THREE.Group(); hips.add(sc); sc.position.set(sx * 0.19 * b, 0.0, -0.07 * b); sc.rotation.set(0.75, 0, sx * 0.16);
      mesh(sc, geo('scab', () => { const g2 = new THREE.CylinderGeometry(0.022, 0.014, 0.62, 10); g2.translate(0, -0.31, 0); g2.scale(1, 1, 0.55); return g2; }), M.leather);
      for (const y of [-0.02, -0.3, -0.6]) mesh(sc, geo('scabRing', () => new THREE.TorusGeometry(0.022, 0.005, 5, 14)), M.trim, [0, y, 0], [Math.PI / 2, 0, 0], [1, 0.55, 1]);
    }
  } else if (id === 'suryaveer') {
    // Sun-disc pauldrons, pearl mala, gold-tipped tassets.
    for (const s of ['L', 'R']) {
      const sx = s === 'L' ? 1 : -1, d = new THREE.Group(); rig['sh' + s].add(d); d.position.set(sx * 0.105 * b, -0.01, 0); d.rotation.set(0, sx * Math.PI / 2, sx * 0.4);
      mesh(d, geo('sunDisc', () => new THREE.CylinderGeometry(0.05, 0.05, 0.012, 20)), M.gold, [0, 0, 0], [Math.PI / 2, 0, 0]);
      mesh(d, geo('sunCore', () => new THREE.CircleGeometry(0.022, 16)), M.glow, [0, 0, 0.008]).castShadow = false;
      for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; mesh(d, geo('sunRay', () => new THREE.ConeGeometry(0.012, 0.035, 4)), M.trim, [Math.cos(a) * 0.064, Math.sin(a) * 0.064, 0], [0, 0, a - Math.PI / 2]); }
    }
    beadsOnRing(chest, 28, geo('pearlB', () => new THREE.SphereGeometry(0.011, 8, 6)), [M.pearl, M.gold], [0, 0.31, 0.02], 0.14 * b, 0.23 * b, 0.78, 7);
    tassets(hips, M, b, M.leather, 6);
  } else if (id === 'vayurakshak') {
    // Fans of feathers on the shoulders, cloth arm bindings, patka sash.
    for (const s of ['L', 'R']) {
      const sx = s === 'L' ? 1 : -1;
      for (let k = 0; k < 5; k++) {
        const fg = geo('featherG', () => { const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.quadraticCurveTo(0.03, -0.08, 0, -0.2); sh.quadraticCurveTo(-0.03, -0.08, 0, 0); const g2 = new THREE.ShapeGeometry(sh, 6); const uv = g2.attributes.uv, p = g2.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 0.06 + 0.5, 1 + p.getY(i) / 0.2); return g2; });
        mesh(rig['sh' + s], fg, M.feather, [sx * 0.08 * b, 0.03, -0.03 + k * 0.018], [0.15 - k * 0.12, 0, sx * (0.5 + k * 0.18)]).castShadow = false;
      }
    }
    armWraps(rig, M, b); sashEnds(hips, M, b, -0.1); kada(rig, M, b, 0.008);
  } else if (id === 'chhayaketu') {
    // Shadow mantle over the shoulders, arm bindings, a silver chain across the chest, thigh straps with knives.
    mesh(chest, geo('mantle', () => new THREE.CylinderGeometry(0.13, 0.28, 0.17, 24, 1, true)), M.cape, [0, 0.27, -0.005], [0.08, 0, 0], [b, 1, 0.82 * b]);
    armWraps(rig, M, b);
    for (let i = 0; i <= 13; i++) {
      const t = i / 13, x = THREE.MathUtils.lerp(0.13, -0.15, t) * b, y = THREE.MathUtils.lerp(0.29, -0.02, t), z = (0.152 + Math.sin(t * Math.PI) * 0.025) * b;
      mesh(chest, geo('link', () => new THREE.TorusGeometry(0.011, 0.0035, 4, 10)), M.steel, [x, y, z], [0, i % 2 ? Math.PI / 2 : 0, 0.83]).castShadow = false;
    }
    for (const s of ['L', 'R']) {
      const sx = s === 'L' ? 1 : -1;
      mesh(rig['th' + s], geo('thStrap', () => new THREE.TorusGeometry(0.085, 0.01, 6, 18)), M.leather, [0, -0.2, 0], [Math.PI / 2, 0, 0], [b, b, 1]);
      mesh(rig['th' + s], geo('knife', () => { const g2 = new THREE.CylinderGeometry(0.014, 0.008, 0.18, 8); g2.scale(1, 1, 0.5); return g2; }), M.leather, [sx * 0.085 * b, -0.22, 0], [0, 0, sx * 0.08]);
      mesh(rig['th' + s], geo('knifeHilt', () => new THREE.CylinderGeometry(0.009, 0.009, 0.06, 6)), M.steel, [sx * 0.085 * b, -0.1, 0]);
    }
  }
}

export function buildFighterModel(def, skinIdx = 0, opts = {}) {
  const M = makeMaterials(def.colors, def.skins[skinIdx] || def.skins[0]);
  if (opts.shadow) {
    // Shadow clone / boss variant: dark translucent body with glowing edges.
    const dark = std({ color: 0x1a1024, roughness: 0.3, metalness: 0.6, emissive: def.colors.accent, emissiveIntensity: 0.12, transparent: opts.alpha != null, opacity: opts.alpha ?? 1 });
    addRim(dark);
    for (const k of ['skin', 'cloth', 'cloth2', 'gold', 'trim', 'pants', 'leather', 'hair', 'steel', 'wood', 'lip', 'pupil']) M[k] = dark;
    M.sclera = M.iris = M.eye;
    if (opts.alpha != null) { M.glow = M.glow.clone(); M.glow.transparent = true; M.glow.opacity = opts.alpha; }
  }
  const rig = {};
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const b = def.bulk || 1;
  const look = def.look || {};

  const hips = joint(body, 'hips', [0, 0.98, 0], rig);
  const spine = joint(hips, 'spine', [0, 0.1, 0], rig);
  const chest = joint(spine, 'chest', [0, 0.17, 0], rig);
  const neck = joint(chest, 'neck', [0, 0.3, 0], rig);
  const head = joint(neck, 'head', [0, 0.07, 0], rig);

  // Belt / waist sash
  const kit = look.kit === 'warrior';
  if (kit) {
    // Broad gold belt with a round medallion buckle.
    mesh(hips, geo('beltWide', () => new THREE.CylinderGeometry(0.163, 0.168, 0.07, 32, 1, true)), M.trim, [0, 0.05, 0], [0, 0, 0], [b, 1, 0.76 * b]);
    mesh(hips, geo('medal', () => new THREE.CylinderGeometry(0.042, 0.042, 0.014, 24)), M.trim, [0, 0.05, 0.13 * b], [Math.PI / 2, 0, 0]);
    mesh(hips, geo('medalRing', () => new THREE.TorusGeometry(0.03, 0.005, 5, 20)), M.steel, [0, 0.05, 0.139 * b]);
    mesh(hips, geo('medalGem', () => new THREE.CircleGeometry(0.014, 16)), M.glow, [0, 0.05, 0.1395 * b]).castShadow = false;
  } else {
    mesh(hips, geo('belt', () => new THREE.TorusGeometry(0.158, 0.03, 8, 28)), M.gold, [0, 0.05, 0], [Math.PI / 2, 0, 0], [b, 0.75 * b, 1]);
    mesh(hips, geo('beltGem', () => new THREE.OctahedronGeometry(0.03)), M.glow, [0, 0.05, 0.125 * b]).castShadow = false;
  }

  // Skirt (dhoti) and front flap
  const long = look.skirt === 'long';
  const skirtGeo = geo('skirt' + (long ? 'L' : 'S'), () => lathe(long ? [[0.165, 0.04], [0.19, -0.1], [0.25, -0.3], [0.29, -0.5], [0.3, -0.54]] : [[0.165, 0.04], [0.2, -0.1], [0.25, -0.26], [0.27, -0.3]], 26, 9, 0.06));
  const skirt = mesh(hips, skirtGeo.clone(), M.dhoti, [0, 0, 0], [0, 0, 0], [b, 1, 0.82 * b]);
  skirt.userData.keep = true; skirt.userData.owned = true; skirt.userData.rest = Float32Array.from(skirt.geometry.attributes.position.array);
  skirt.userData.len = long ? 0.58 : 0.34; rig.skirt = skirt;
  let flap;
  if (kit) {
    // Gold hem on the skirt and a pointed white front panel with a gold border.
    mesh(hips, geo('hem', () => new THREE.TorusGeometry(0.268, 0.009, 6, 40)), M.trim, [0, -0.29, 0], [Math.PI / 2, 0, 0], [b, 0.82 * b, 1]);
    const panel = (w, l) => { const s = new THREE.Shape(); s.moveTo(-w, 0); s.lineTo(w, 0); s.lineTo(w, -l * 0.8); s.lineTo(0, -l); s.lineTo(-w, -l * 0.8); s.closePath(); return new THREE.ShapeGeometry(s); };
    flap = mesh(hips, panel(0.075, 0.4), M.cloth2, [0, 0.02, 0.165 * b]);
    flap.material = M.cloth2;
    const border = mesh(flap, panel(0.086, 0.43), M.trim, [0, 0.005, -0.003]);
    const dia = new THREE.Shape(); dia.moveTo(0, 0.03); dia.lineTo(0.022, 0); dia.lineTo(0, -0.03); dia.lineTo(-0.022, 0); dia.closePath();
    mesh(flap, new THREE.ShapeGeometry(dia), M.cloth, [0, -0.24, 0.002]);
    border.castShadow = false;
  } else {
    const flapGeo = new THREE.PlaneGeometry(0.16, long ? 0.6 : 0.42, 1, 6);
    flapGeo.translate(0, -(long ? 0.3 : 0.21), 0);
    flap = mesh(hips, flapGeo, M.sash, [0, 0.02, 0.16 * b]);
  }
  rig.flap = flap;

  buildHead(head, M, look, rig);
  if (look.head === 'mukut') {
    mesh(head, geo('crown', () => new THREE.CylinderGeometry(0.075, 0.1, 0.12, 16, 1, true)), M.gold, [0, 0.2, 0]);
    mesh(head, geo('crownTop', () => new THREE.ConeGeometry(0.075, 0.16, 16)), M.gold, [0, 0.33, 0]);
    mesh(head, geo('crownGem', () => new THREE.OctahedronGeometry(0.026)), M.glow, [0, 0.21, 0.095]).castShadow = false;
    mesh(head, geo('crownBand', () => new THREE.TorusGeometry(0.1, 0.01, 6, 24)), M.glow, [0, 0.15, 0], [Math.PI / 2, 0, 0]).castShadow = false;
    mesh(head, geo('hairLong', () => new THREE.CylinderGeometry(0.08, 0.05, 0.3, 10)), M.hair, [0, -0.05, -0.08], [0.3, 0, 0]);
  } else if (look.head === 'beard') {
    mesh(head, geo('topknot', () => new THREE.SphereGeometry(0.05, 10, 8)), M.hair, [0, 0.21, -0.03]);
    mesh(head, geo('headband', () => new THREE.TorusGeometry(0.104, 0.014, 6, 24)), M.gold, [0, 0.14, 0], [Math.PI / 2 - 0.15, 0, 0]);
  } else if (look.head === 'bun') {
    mesh(head, geo('bun', () => new THREE.SphereGeometry(0.055, 12, 10)), M.hair, [0, 0.19, -0.07]);
    mesh(head, geo('bunRing', () => new THREE.TorusGeometry(0.04, 0.009, 6, 16)), M.gold, [0, 0.17, -0.06], [0.9, 0, 0]);
    mesh(head, geo('headwrap', () => new THREE.TorusGeometry(0.104, 0.016, 6, 24)), M.cloth, [0, 0.13, 0], [Math.PI / 2 - 0.1, 0, 0]);
  } else if (look.head === 'turban') {
    // Navy pagdi: crown, layered wraps tilted low at the front, gold trim and emblem, topknot.
    mesh(head, geo('pagdiTop', () => new THREE.SphereGeometry(0.108, 26, 12, 0, Math.PI * 2, 0, Math.PI * 0.5)), M.cloth, [0, 0.15, -0.008], [-0.12, 0, 0], [1.04, 0.62, 1.08]);
    const wraps = [[0.138, 0.104, 0.024, -0.24, 0.05], [0.158, 0.106, 0.022, -0.16, -0.07], [0.176, 0.1, 0.02, -0.06, 0.06]];
    wraps.forEach(([y, r, t, tx, tz], i) => mesh(head, geo('pagdiWrap' + i, () => new THREE.TorusGeometry(r, t, 8, 36)), M.cloth, [0, y, -0.004], [Math.PI / 2 + tx, tz, 0], [1, 1.08, 1]));
    mesh(head, geo('pagdiBadge', () => new THREE.CylinderGeometry(0.02, 0.02, 0.008, 16)), M.trim, [0, 0.142, 0.134], [Math.PI / 2 - 0.3, 0, 0]);
    mesh(head, geo('pagdiGem', () => new THREE.OctahedronGeometry(0.011)), M.glow, [0, 0.143, 0.141]).castShadow = false;
    mesh(head, geo('topknot2', () => new THREE.SphereGeometry(0.04, 12, 10)), M.hair, [0, 0.235, -0.01], [0, 0, 0], [1, 0.9, 1]);
    mesh(head, geo('knotRing', () => new THREE.TorusGeometry(0.032, 0.007, 6, 16)), M.trim, [0, 0.212, -0.01], [Math.PI / 2, 0, 0]);
  } else if (look.head === 'helm') {
    mesh(head, geo('helm', () => new THREE.SphereGeometry(0.122, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.52)), M.gold, [0, 0.1, 0], [0, 0, 0], [0.95, 1.1, 1.05]);
    mesh(head, geo('helmCrest', () => new THREE.ConeGeometry(0.04, 0.2, 8)), M.gold, [0, 0.31, 0]);
    mesh(head, geo('helmSun', () => new THREE.CircleGeometry(0.035, 16)), M.glow, [0, 0.19, 0.115]).castShadow = false;
    const plume = mesh(head, geo('plume', () => new THREE.ConeGeometry(0.06, 0.32, 8, 1, true)), M.cloth, [0, 0.3, -0.12], [-2.2, 0, 0]);
    rig.plume = plume;
  } else if (look.head === 'mohawk') {
    for (let i = 0; i < 6; i++) mesh(head, geo('spike', () => new THREE.ConeGeometry(0.022, 0.13, 5)), M.hair, [0, 0.2 - i * 0.005, 0.06 - i * 0.04], [-0.4 - i * 0.18, 0, 0]);
    mesh(head, geo('circlet', () => new THREE.TorusGeometry(0.104, 0.01, 6, 24)), M.glow, [0, 0.13, 0], [Math.PI / 2 - 0.1, 0, 0]).castShadow = false;
  } else if (look.head === 'hood') {
    // Hood open at the front so the face shows.
    mesh(head, geo('hood', () => new THREE.SphereGeometry(0.128, 24, 16, Math.PI / 2 + 0.95, Math.PI * 2 - 1.9, 0, Math.PI * 0.66)), M.cloth, [0, 0.09, -0.012], [-0.12, 0, 0], [1, 1.12, 1.08]);
    mesh(head, geo('hoodTip', () => new THREE.ConeGeometry(0.08, 0.2, 10)), M.cloth, [0, 0.12, -0.13], [-2.0, 0, 0]);
  }
  if (look.mask) {
    mesh(head, geo('mask', () => new THREE.SphereGeometry(0.1, 18, 10, Math.PI * 0.1, Math.PI * 0.8, Math.PI * 0.42, Math.PI * 0.35)), M.gold, [0, 0.06, 0.012], [0, 0, 0], [0.98, 1, 1.12]);
  }

  // Necklace
  if (!kit) {
    mesh(chest, geo('necklace', () => new THREE.TorusGeometry(0.11, 0.012, 6, 24)), M.gold, [0, 0.3, 0.02], [Math.PI / 2 + 0.5, 0, 0], [b, 0.8, 1]);
    mesh(chest, geo('pendant', () => new THREE.OctahedronGeometry(0.022)), M.glow, [0, 0.235, 0.115 * b]).castShadow = false;
    mesh(chest, geo('necklace2', () => new THREE.TorusGeometry(0.125, 0.007, 6, 28)), M.gold, [0, 0.27, 0.025], [Math.PI / 2 + 0.62, 0, 0], [b, 0.82, 1]);
    for (let k = -2; k <= 2; k++) if (k) mesh(chest, geo('neckBead', () => new THREE.SphereGeometry(0.009, 8, 6)), M.gold, [k * 0.035 * b, 0.215 + Math.abs(k) * 0.012, 0.118 * b - Math.abs(k) * 0.008]);
  }

  // Armour styles
  if (look.armor === 'plate') {
    buildCuirass(chest, M, b).userData.owned = true;
    mesh(chest, geo('plateSun', () => new THREE.CircleGeometry(0.035, 18)), M.glow, [0, 0.16, 0.162 * b]).castShadow = false;
  } else if (look.armor === 'harness') {
    // Leather sword harness: one diagonal strap in front, crossed straps on the back.
    mesh(chest, geo('hStrap', () => new THREE.BoxGeometry(0.05, 0.58, 0.012)), M.leather, [0, 0.15, 0.162 * b], [-0.12, 0, 0.62]);
    for (const r of [0.62, -0.62]) mesh(chest, geo('hStrap', () => new THREE.BoxGeometry(0.05, 0.58, 0.012)), M.leather, [0, 0.16, -0.158 * b], [0.12, 0, r]);
    mesh(chest, geo('hBuckle', () => new THREE.CylinderGeometry(0.022, 0.022, 0.01, 16)), M.trim, [0.005, 0.16, 0.172 * b], [Math.PI / 2, 0, 0]);
    mesh(chest, geo('hBuckleB', () => new THREE.CylinderGeometry(0.026, 0.026, 0.01, 16)), M.trim, [0, 0.16, -0.168 * b], [Math.PI / 2, 0, 0]);
  } else {
    // Cross-body leather baldric, front and back.
    for (const z of [1, -1]) mesh(chest, geo('strap', () => new THREE.BoxGeometry(0.055, 0.56, 0.012)), M.leather, [0, 0.15, z * 0.158 * b], [z * -0.12, 0, 0.62]);
  }

  // Arms
  const arm = (side) => {
    const sx = side === 'L' ? 1 : -1;
    const sh = joint(chest, 'sh' + side, [sx * 0.215 * b, 0.25, 0], rig);
    if (kit) {
      // Layered steel pauldron with gold rims, gold armband.
      const p = new THREE.Group(); sh.add(p); p.position.set(sx * 0.014, 0.004, 0); p.rotation.set(0, 0, sx * -0.42); p.scale.set(b, 0.78 * b, 1.08 * b);
      const capH = Math.cos(Math.PI * 0.42);
      mesh(p, geo('pCap', () => new THREE.SphereGeometry(0.094, 18, 9, 0, Math.PI * 2, 0, Math.PI * 0.42)), M.steel);
      mesh(p, geo('pRim', () => new THREE.TorusGeometry(0.094 * Math.sin(Math.PI * 0.42), 0.008, 6, 28)), M.trim, [0, 0.094 * capH, 0], [Math.PI / 2, 0, 0]);
      mesh(p, geo('pLame', () => new THREE.CylinderGeometry(0.093, 0.1, 0.045, 24, 1, true, Math.PI * 0.15, Math.PI * 1.1)), M.steel, [sx * 0.006, -0.03, 0], [0, sx > 0 ? 0 : Math.PI, 0]);
      mesh(p, geo('pBoss', () => new THREE.SphereGeometry(0.016, 10, 8)), M.trim, [0, 0.094, 0]);
      mesh(sh, geo('armband', () => new THREE.TorusGeometry(0.06, 0.009, 6, 18)), M.trim, [0, -0.2, 0], [Math.PI / 2, 0, 0], [b, b, 1]);
    } else {
      mesh(sh, geo('pauldron', () => new THREE.SphereGeometry(0.085, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.45)), M.gold, [sx * 0.012, 0.0, 0], [0, 0, sx * -0.35], [b, b, b]);
      mesh(sh, geo('bajuband', () => new THREE.TorusGeometry(0.06, 0.011, 6, 20)), M.gold, [0, -0.2, 0], [Math.PI / 2, 0, 0], [b, b, 1]);
      mesh(sh, geo('bajuband2', () => new THREE.TorusGeometry(0.059, 0.006, 6, 20)), M.gold, [0, -0.225, 0], [Math.PI / 2, 0, 0], [b, b, 1]);
      mesh(sh, geo('bajuGem', () => new THREE.OctahedronGeometry(0.016)), M.glow, [sx * 0.058 * b, -0.21, 0], [0, 0, 0], [0.7, 1.2, 0.7]).castShadow = false;
    }
    const el = joint(sh, 'el' + side, [0, -0.29, 0], rig);
    if (kit) {
      // Navy cloth bracers with gold rims.
      mesh(el, geo('kBracer', () => new THREE.CylinderGeometry(0.053, 0.046, 0.14, 14)), M.cloth, [0, -0.165, 0], [0, 0, 0], [b, 1, b]);
      for (const y of [-0.098, -0.232]) mesh(el, geo('kBracerRim', () => new THREE.TorusGeometry(0.05, 0.007, 6, 18)), M.trim, [0, y, 0], [Math.PI / 2, 0, 0], [b * (y < -0.2 ? 0.94 : 1.05), b * (y < -0.2 ? 0.94 : 1.05), 1]);
    } else {
      // Leather wrist guard laced with gold rims and a gold boss.
      mesh(el, geo('lBracer', () => new THREE.CylinderGeometry(0.053, 0.046, 0.15, 14)), M.leather, [0, -0.17, 0], [0, 0, 0], [b, 1, b]);
      for (const y of [-0.1, -0.24]) mesh(el, geo('lBracerRim', () => new THREE.TorusGeometry(0.05, 0.007, 6, 18)), M.gold, [0, y, 0], [Math.PI / 2, 0, 0], [b * (y < -0.2 ? 0.93 : 1.05), b * (y < -0.2 ? 0.93 : 1.05), 1]);
      mesh(el, geo('lBracerBoss', () => new THREE.SphereGeometry(0.014, 10, 8)), M.gold, [0, -0.17, 0.052 * b]);
    }
    const ha = joint(el, 'ha' + side, [0, -0.27, 0], rig);
    buildFist(ha, M, side, b);
  };
  arm('L'); arm('R');

  // Legs
  const leg = (side) => {
    const sx = side === 'L' ? 1 : -1;
    const th = joint(hips, 'th' + side, [sx * 0.1 * b, -0.04, 0], rig);
    const kn = joint(th, 'kn' + side, [0, -0.45, 0], rig);
    if (kit) {
      // Round steel knee guard with gold rim; steel greave banded in gold.
      mesh(kn, geo('kGuard', () => new THREE.SphereGeometry(0.058, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5)), M.steel, [0, 0.005, 0.03], [Math.PI / 2, 0, 0], [b, b, 0.75 * b]);
      mesh(kn, geo('kGuardRim', () => new THREE.TorusGeometry(0.057, 0.007, 6, 22)), M.trim, [0, 0.005, 0.03], [0, 0, 0], [b, b, b]);
      mesh(kn, geo('kGreave', () => new THREE.CylinderGeometry(0.061, 0.052, 0.24, 16)), M.steel, [0, -0.25, 0.004], [0, 0, 0], [b, 1, b]);
      for (const [y, r] of [[-0.135, 1.04], [-0.25, 0.98], [-0.365, 0.9]]) mesh(kn, geo('kGreaveBand', () => new THREE.TorusGeometry(0.058, 0.007, 6, 22)), M.trim, [0, y, 0.004], [Math.PI / 2, 0, 0], [b * r, b * r, 1]);
    } else {
      mesh(kn, geo('kneeCap', () => new THREE.SphereGeometry(0.05, 10, 8)), M.gold, [0, 0, 0.03], [0, 0, 0], [b, b, b]);
      mesh(kn, geo('greave', () => new THREE.CylinderGeometry(0.06, 0.052, 0.22, 12)), M.gold, [0, -0.25, 0.005], [0, 0, 0], [b, 1, b]);
    }
    const ft = joint(kn, 'ft' + side, [0, -0.44, 0], rig);
    buildFoot(ft, M, b);
    mesh(ft, geo('anklet', () => new THREE.TorusGeometry(0.05, 0.008, 6, 14)), M.glow, [0, 0.02, 0], [Math.PI / 2, 0, 0]).castShadow = false;
  };
  leg('L'); leg('R');
  buildOutfit(def.id, rig, M, b);

  // Cape / scarf: animated cloth strip hanging from the shoulders.
  if (look.cape && look.cape !== 'none') {
    const w = look.cape === 'scarf' ? 0.2 : 0.42 * b, h = look.cape === 'scarf' ? 0.8 : 0.95;
    const cg = new THREE.PlaneGeometry(w, h, 4, 12);
    cg.translate(0, -h / 2, 0);
    const cape = mesh(chest, cg, look.cape === 'scarf' ? M.sash : M.cape, [look.cape === 'scarf' ? 0.08 : 0, 0.3, -0.158 * b]);
    cape.userData.rest = Float32Array.from(cg.attributes.position.array);
    cape.userData.h = h;
    rig.cape = cape;
  }
  if (def.weapons?.back === 'quiver') {
    const q = new THREE.Group(); chest.add(q); q.position.set(-0.08, 0.15, -0.16 * b); q.rotation.set(0.2, 0, 0.45);
    mesh(q, geo('quiver', () => new THREE.CylinderGeometry(0.06, 0.05, 0.45, 12)), M.leather);
    for (let i = 0; i < 5; i++) mesh(q, geo('qArrow', () => new THREE.ConeGeometry(0.02, 0.1, 4)), M.glow, [Math.cos(i * 1.3) * 0.025, 0.27, Math.sin(i * 1.3) * 0.025]).castShadow = false;
  }

  // Weapons + trail anchor points
  const trails = {};
  for (const side of ['L', 'R']) {
    const type = def.weapons?.[side];
    const hand = rig['ha' + side];
    if (type) {
      const w = buildWeapon(type, M, side);
      hand.add(w.group);
      trails[side] = { base: w.base, tip: w.tip, weapon: type };
      if (w.group.userData.spinner) (rig.spinners ||= []).push(w.group.userData.spinner);
      if (w.group.userData.bow) { rig.bow = w.group.userData.bow; setBowDraw(rig.bow, 0); }
    } else {
      const tip = new THREE.Object3D(); tip.position.set(0, -0.06, 0.04); hand.add(tip);
      const base = new THREE.Object3D(); base.position.set(0, 0.12, 0); hand.add(base);
      trails[side] = { base, tip, weapon: null };
    }
  }
  for (const side of ['L', 'R']) {
    const ft = rig['ft' + side]; const tip = new THREE.Object3D(); tip.position.set(0, -0.03, 0.16); ft.add(tip);
    trails['F' + side] = { base: rig['kn' + side], tip, weapon: null };
  }
  // Weapon held in both hands ("W") uses the right hand trail.
  trails.W = trails.R.weapon ? trails.R : trails.L;

  // Merge static parts per joint to keep draw calls low on phones.
  for (const k of ['cape', 'flap', 'plume']) if (rig[k]) rig[k].userData.keep = true;
  for (const n of JOINTS) mergeChildren(rig[n], true);

  // Smooth skinned body (torso, neck, arms, legs) bound to the joints in rest pose.
  const skinned = buildSkinnedBody(rig, M, b, look);
  body.add(skinned);
  bindBody(skinned, rig);
  rig.skinned = skinned;

  root.scale.setScalar(def.scale || 1);
  // Collect body materials for hit flashes.
  const flashMats = [...new Set(Object.values(M).filter((m) => m && m.isMaterial && m !== M.glow && m !== M.eye && m !== M.pupil))];
  flashMats.forEach((m) => { m.emissive = m.emissive || new THREE.Color(0); m.userData.baseEm = m.emissive.clone(); m.userData.baseEI = m.emissiveIntensity; });

  const joints = JOINTS.map((n) => rig[n]);
  return { root, body, rig, joints, trails, M, flashMats };
}

// Per-frame cloth and accessory animation.
// Bow string: two segments from the limb tips to the nock point, pulled back by `draw` (0..1).
const _v = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
function placeSeg(m, a, b) { _v.subVectors(b, a); const l = _v.length(); m.position.copy(a); m.scale.set(1, l, 1); m.quaternion.setFromUnitVectors(_up, _v.normalize()); }
export function setBowDraw(bow, draw) {
  const nockP = new THREE.Vector3(0, bow.rest + draw * 0.32, 0);
  placeSeg(bow.sA, bow.top, nockP); placeSeg(bow.sB, bow.bot, nockP);
  bow.nock.visible = draw > 0.05; bow.nock.position.copy(nockP);
}
export function animateCloth(model, t, speed, lean, ex) {
  // Dhoti: the hem follows each thigh, sways with movement and flutters in the wind.
  const sk = model.rig.skirt;
  if (sk) {
    const pos = sk.geometry.attributes.position, rest = sk.userData.rest, len = sk.userData.len;
    const tl = model.rig.thL.rotation.x, tr = model.rig.thR.rotation.x;
    for (let i = 0; i < pos.count; i++) {
      const x = rest[i * 3], y = rest[i * 3 + 1], z = rest[i * 3 + 2];
      const v = Math.min(1, Math.max(0, -y / len)), v2 = v * v;
      const sideL = THREE.MathUtils.smoothstep(x, -0.12, 0.12);
      const legA = tl * sideL + tr * (1 - sideL);
      const front = z > 0 ? 1 : 0.55;
      const dz = Math.sin(legA) * (-y) * 0.85 * front * v + Math.sin(t * 4.1 + x * 9 + v * 3) * 0.012 * v2 * (1 + speed) - speed * 0.03 * v2 - lean * 0.05 * v2;
      const dy = (1 - Math.cos(legA)) * (-y) * 0.45 * v;
      pos.setXYZ(i, x + Math.sin(t * 3.3 + z * 12) * 0.006 * v2, y + dy, z + dz);
    }
    pos.needsUpdate = true; sk.geometry.computeVertexNormals();
  }
  if (model.rig.bow && ex) setBowDraw(model.rig.bow, ex.draw || 0);
  if (ex && model.M.bowGlow) {
    const base = model.M.bowGlow.userData.base ??= model.M.bowGlow.emissiveIntensity;
    model.M.bowGlow.emissiveIntensity = base * (1 + (ex.draw || 0) * 0.8) + (ex.draw || 0) * 2.2 + (ex.power || 0) * (1.4 + 0.6 * Math.sin(t * 9)); // inlay lights up while drawing
    model.M.string.emissiveIntensity = 0.12 + (ex.draw || 0) * 3.5 + (ex.power || 0) * 0.8;
  }
  const cape = model.rig.cape;
  if (cape) {
    const pos = cape.geometry.attributes.position; const rest = cape.userData.rest; const h = cape.userData.h;
    for (let i = 0; i < pos.count; i++) {
      const x = rest[i * 3], y = rest[i * 3 + 1];
      const v = -y / h; // 0 at top, 1 at bottom
      const flow = 0.12 + speed * 0.22;
      const z = -(v * v) * flow - Math.sin(t * 3.2 + v * 5 + x * 6) * 0.035 * v - lean * v * 0.4;
      pos.setXYZ(i, x + Math.sin(t * 2.1 + v * 4) * 0.02 * v, y + v * v * flow * 0.3, z);
    }
    pos.needsUpdate = true;
    cape.geometry.computeVertexNormals();
  }
  animateFace(model, t, ex);
  if (model.rig.flap) model.rig.flap.rotation.x = -0.08 - Math.min(0.9, speed * 0.25) + Math.sin(t * 4) * 0.05;
  if (model.rig.plume) model.rig.plume.rotation.x = -2.2 + Math.sin(t * 3) * 0.1 - speed * 0.1;
  if (model.rig.spinners) for (const s of model.rig.spinners) s.rotation.z += 0.05 + speed * 0.05;
}
