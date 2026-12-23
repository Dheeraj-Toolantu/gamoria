// Recognisable 3D models for Rann Bhoomi loot: every weapon, armour, potion and relic looks like
// what it is (a curved talwar, a gada, a round dhal, a bow, a vial...). Built from a few primitives,
// cached per kind, and cloned (shared geometry and materials) into the loot slots.
import * as THREE from 'three';

const mats = {};
const M = (key, color, o = {}) => mats[key] ||= new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0, ...o });
const steel = () => M('steel', 0xd8dde4, { metalness: 0.85, roughness: 0.22 });
const gold = () => M('gold', 0xe2b13c, { metalness: 0.8, roughness: 0.3 });
const wood = () => M('wood', 0x7a4f2a, { roughness: 0.75 });
const darkWood = () => M('dwood', 0x4a2e1a, { roughness: 0.8 });
const leather = () => M('leather', 0x8a5a32, { roughness: 0.85 });
const red = () => M('red', 0xc0392b, { roughness: 0.7 });
const glass = (c) => M('glass' + c, c, { transparent: true, opacity: 0.55, roughness: 0.08, metalness: 0.1 });
const glow = (c, k = 1.4) => M('glow' + c + k, c, { emissive: c, emissiveIntensity: k });

const G = {
  box: new THREE.BoxGeometry(1, 1, 1), cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 12), cyl6: new THREE.CylinderGeometry(0.5, 0.5, 1, 6),
  ball: new THREE.SphereGeometry(0.5, 14, 10), cone: new THREE.ConeGeometry(0.5, 1, 10), cone4: new THREE.ConeGeometry(0.5, 1, 4),
  torus: new THREE.TorusGeometry(0.5, 0.08, 8, 28), gem: new THREE.OctahedronGeometry(0.5, 0), rock: new THREE.DodecahedronGeometry(0.5, 0),
  arc: new THREE.TorusGeometry(0.55, 0.035, 6, 24, Math.PI * 0.9), leaf: new THREE.SphereGeometry(0.5, 8, 6),
  torso: new THREE.CylinderGeometry(0.5, 0.36, 1, 16, 1, false, -Math.PI * 0.62, Math.PI * 1.24), // a curved breastplate (front shell)
};
for (const g of Object.values(G)) g.userData.shared = true;

function part(grp, geo, mat, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.set(rx, ry, rz); m.castShadow = true; grp.add(m); return m;
}

const BUILD = {
  sword(g) { // curved talwar: grip, gold cross-guard and knuckle, a blade that bends near the tip
    part(g, G.cyl, darkWood(), 0, -0.42, 0, 0.07, 0.24, 0.07);
    part(g, G.ball, gold(), 0, -0.56, 0, 0.11, 0.09, 0.11);
    part(g, G.box, gold(), 0, -0.28, 0, 0.36, 0.05, 0.09);
    part(g, G.box, steel(), 0, 0.08, 0, 0.1, 0.66, 0.025);
    part(g, G.box, steel(), 0.035, 0.5, 0, 0.09, 0.3, 0.025, 0, 0, -0.22);
    part(g, G.cone4, steel(), 0.09, 0.72, 0, 0.07, 0.18, 0.025, 0, Math.PI / 4, -0.5);
  },
  gada(g) { // mace: wooden haft with gold bands, a big ribbed gold head and a spike
    part(g, G.cyl, wood(), 0, -0.2, 0, 0.07, 0.9, 0.07);
    part(g, G.torus, gold(), 0, -0.55, 0, 0.12, 0.12, 0.25, Math.PI / 2);
    part(g, G.ball, gold(), 0, 0.38, 0, 0.42, 0.46, 0.42);
    for (let i = 0; i < 4; i++) part(g, G.torus, M('goldDark', 0xb8862a, { metalness: 0.8, roughness: 0.35 }), 0, 0.38, 0, 0.42, 0.42, 0.6, 0, i * Math.PI / 4, 0);
    part(g, G.cone, gold(), 0, 0.68, 0, 0.1, 0.2, 0.1);
  },
  dhal(g) { // round leather shield with a gold rim and four bosses
    part(g, G.cyl, leather(), 0, 0, 0, 0.84, 0.07, 0.84, Math.PI / 2);
    part(g, G.torus, gold(), 0, 0, 0, 0.82, 0.82, 0.6);
    part(g, G.ball, gold(), 0, 0, 0.05, 0.16, 0.16, 0.1);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; part(g, G.ball, gold(), Math.cos(a) * 0.2, Math.sin(a) * 0.2, 0.045, 0.08, 0.08, 0.06); }
  },
  bhala(g) { // spear: long shaft, red tassel, steel leaf-shaped head
    part(g, G.cyl, wood(), 0, -0.15, 0, 0.05, 1.5, 0.05);
    part(g, G.torus, gold(), 0, 0.6, 0, 0.09, 0.09, 0.3, Math.PI / 2);
    part(g, G.cone, red(), 0, 0.56, 0, 0.13, 0.2, 0.13, Math.PI);
    part(g, G.ball, steel(), 0, 0.78, 0, 0.13, 0.22, 0.035);
    part(g, G.cone4, steel(), 0, 0.98, 0, 0.09, 0.26, 0.035, 0, Math.PI / 4, 0);
  },
  bow(g) { // recurved bow with gold tips and a taut string
    part(g, G.arc, wood(), 0, 0, 0, 1, 1, 1.3, 0, 0, Math.PI / 2 + Math.PI * 0.05);
    for (const s of [-1, 1]) part(g, G.ball, gold(), 0.07, s * 0.54, 0, 0.06, 0.06, 0.06);
    part(g, G.cyl6, M('string', 0xf4efe0), 0.08, 0, 0, 0.012, 1.08, 0.012);
    part(g, G.box, leather(), -0.53, 0, 0, 0.05, 0.16, 0.06);
  },
  chakra(g) { // spinning disc: steel ring with gold inner ring and teeth
    part(g, G.torus, steel(), 0, 0, 0, 0.62, 0.62, 0.5);
    part(g, G.torus, gold(), 0, 0, 0, 0.42, 0.42, 0.4);
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; part(g, G.cone4, steel(), Math.cos(a) * 0.38, Math.sin(a) * 0.38, 0, 0.06, 0.12, 0.025, 0, 0, a - Math.PI / 2); }
  },
  staff(g) { // lathi: tall wooden staff with gold caps and a gem
    part(g, G.cyl, wood(), 0, 0, 0, 0.06, 1.55, 0.06);
    for (const y of [-0.74, -0.45, 0.45, 0.66]) part(g, G.torus, gold(), 0, y, 0, 0.09, 0.09, 0.4, Math.PI / 2);
    part(g, G.gem, glow(0x6ad8ff, 1.2), 0, 0.84, 0, 0.12, 0.18, 0.12);
  },
  relic(g, it) { // glowing elemental gem in a gold cage
    const c = it?.color || 0xffa040;
    part(g, G.gem, glow(c, 1.8), 0, 0, 0, 0.32, 0.46, 0.32);
    part(g, G.torus, gold(), 0, 0, 0, 0.42, 0.42, 0.3);
    part(g, G.torus, gold(), 0, 0, 0, 0.42, 0.42, 0.3, 0, Math.PI / 2, 0);
    part(g, G.cyl6, gold(), 0, -0.3, 0, 0.18, 0.08, 0.18);
  },
  armour(g, it) { // kavach: a curved breastplate with a chest medallion, shoulder guards and a belt
    const c = it?.tier === 'epic' ? 0xd9a83a : it?.tier === 'rare' ? 0xa8b4c2 : 0x9a6a3a;
    const body = M('kav' + c, c, { metalness: it?.tier === 'common' ? 0.15 : 0.75, roughness: 0.35, side: THREE.DoubleSide });
    part(g, G.torso, body, 0, 0, 0, 0.7, 0.62, 0.5);
    for (const s of [-1, 1]) part(g, G.ball, body, s * 0.36, 0.26, -0.02, 0.28, 0.16, 0.3, 0, 0, s * 0.35);
    part(g, G.torus, gold(), 0, 0.31, 0, 0.36, 0.36, 0.5, Math.PI / 2);
    part(g, G.torus, M('belt', 0x5a3a1a), 0, -0.28, 0, 0.5, 0.5, 0.7, Math.PI / 2);
    part(g, G.ball, gold(), 0, 0.06, 0.22, 0.16, 0.16, 0.06);
    part(g, G.gem, glow(0xff3a5a, 1), 0, 0.06, 0.25, 0.07, 0.09, 0.04);
  },
  herb(g) { // a tied bundle of healing leaves
    const lf = M('leafHeal', 0x4caf50, { roughness: 0.6 });
    for (let i = 0; i < 5; i++) { const a = (i - 2) * 0.3; part(g, G.leaf, lf, Math.sin(a) * 0.12, 0.12, 0, 0.13, 0.5, 0.05, 0, 0, -a); }
    part(g, G.cyl, M('stem', 0x2e7d32), 0, -0.22, 0, 0.06, 0.25, 0.06);
    part(g, G.torus, red(), 0, -0.14, 0, 0.12, 0.12, 0.3, Math.PI / 2);
  },
  vial(g) { // glass flask of red restorative, cork stopper
    part(g, G.ball, glass(0xe8f4ff), 0, -0.12, 0, 0.42, 0.42, 0.42);
    part(g, G.ball, glow(0xe0303a, 0.7), 0, -0.15, 0, 0.34, 0.3, 0.34);
    part(g, G.cyl, glass(0xe8f4ff), 0, 0.17, 0, 0.13, 0.26, 0.13);
    part(g, G.cyl, M('cork', 0xb08850), 0, 0.33, 0, 0.14, 0.1, 0.14);
  },
  tonic(g) { // tall blue bottle of stamina tonic
    part(g, G.cyl, glass(0xd8f0ff), 0, -0.05, 0, 0.3, 0.5, 0.3);
    part(g, G.cyl, glow(0x2a8aff, 0.8), 0, -0.1, 0, 0.24, 0.36, 0.24);
    part(g, G.cyl, glass(0xd8f0ff), 0, 0.27, 0, 0.1, 0.16, 0.1);
    part(g, G.ball, gold(), 0, 0.38, 0, 0.12, 0.08, 0.12);
  },
  ammo(g, it) { // a bundle of arrows, fire-tipped when elemental
    const tip = it?.el ? glow(0xff6a1a, 1.6) : steel();
    for (let i = 0; i < 5; i++) {
      const x = (i - 2) * 0.07, z = (i % 2) * 0.05;
      part(g, G.cyl6, wood(), x, 0, z, 0.025, 1.0, 0.025);
      part(g, G.cone4, tip, x, 0.55, z, 0.05, 0.12, 0.05);
      part(g, G.box, M('fletch', 0xf0f0f0), x, -0.42, z, 0.012, 0.16, 0.08);
    }
    part(g, G.torus, leather(), 0, -0.05, 0.02, 0.26, 0.26, 0.4, Math.PI / 2);
  },
  coin(g) { // a stack of gold mudras
    for (let i = 0; i < 4; i++) part(g, G.cyl, gold(), (i % 2) * 0.04, -0.2 + i * 0.07, 0, 0.42, 0.06, 0.42);
    part(g, G.cyl, gold(), 0.25, 0.05, 0, 0.42, 0.06, 0.42, Math.PI / 2.4, 0, 0);
  },
  ore(g) { // star-iron ore: dark rock with glowing veins
    part(g, G.rock, M('ore', 0x4a4650, { roughness: 0.9 }), 0, 0, 0, 0.5, 0.42, 0.45);
    for (let i = 0; i < 4; i++) part(g, G.gem, glow(0x8ac8ff, 1.3), Math.cos(i * 1.7) * 0.18, Math.sin(i * 2.3) * 0.14, Math.sin(i * 1.3) * 0.18, 0.1, 0.14, 0.1);
  },
  cloth(g) { // a folded bolt of silk with a band
    part(g, G.box, M('silk', 0xc0397a, { roughness: 0.35, metalness: 0.2 }), 0, 0, 0, 0.6, 0.22, 0.4);
    part(g, G.box, M('silk2', 0x2a7ac0, { roughness: 0.35, metalness: 0.2 }), 0, 0.18, 0, 0.56, 0.14, 0.38);
    part(g, G.box, gold(), 0, 0.08, 0, 0.08, 0.42, 0.42);
  },
  scroll(g) { // rolled palm-leaf scroll with wooden ends and a ribbon
    part(g, G.cyl, M('paper', 0xf0e0b8, { roughness: 0.9 }), 0, 0, 0, 0.18, 0.62, 0.18, 0, 0, Math.PI / 2);
    for (const s of [-1, 1]) part(g, G.ball, darkWood(), s * 0.36, 0, 0, 0.1, 0.1, 0.1);
    part(g, G.torus, red(), 0, 0, 0, 0.2, 0.2, 0.4, 0, Math.PI / 2, 0);
  },
  ward(g, it) { // talisman: an amulet disc on a cord, coloured by its element
    part(g, G.torus, M('cord', 0x3a2a1a), 0, 0.22, 0, 0.36, 0.42, 0.3);
    part(g, G.cyl, gold(), 0, -0.1, 0, 0.36, 0.05, 0.36, Math.PI / 2);
    part(g, G.gem, glow(it?.color || 0xffa040, 1.6), 0, -0.1, 0.04, 0.16, 0.2, 0.08);
  },
  fists(g) { part(g, G.ball, leather(), 0, 0, 0, 0.3, 0.3, 0.3); },
};

// Which model an item uses.
export function modelKey(it) {
  if (it.fam && it.fam !== 'relic') return it.fam;
  if (it.fam === 'relic') return 'relic';
  if (it.kind === 'heal') return it.id === 'vial' ? 'vial' : 'herb';
  if (it.kind === 'stam') return 'tonic';
  if (it.kind === 'mat') return it.id === 'cloth' ? 'cloth' : 'ore';
  return BUILD[it.kind] ? it.kind : 'relic';
}

const cache = new Map();
// A fresh clone of the model for an item (geometry and materials are shared).
export function itemModel(it, elColor) {
  const key = modelKey(it), ck = key + ':' + (elColor ?? '') + ':' + (key === 'armour' ? it.tier : '') + (key === 'ammo' && it.el ? 'el' : '');
  let t = cache.get(ck);
  if (!t) { t = new THREE.Group(); (BUILD[key] || BUILD.relic)(t, { ...it, color: elColor }); t.userData.key = key; cache.set(ck, t); }
  const g = t.clone(); g.userData.key = key; return g;
}

// How each model should be held in the air so it reads at a glance.
export function modelPose(key) {
  switch (key) {
    case 'sword': case 'bhala': case 'staff': return { tilt: 0.35, scale: key === 'bhala' ? 1.05 : 1.15, y: 1.0 };
    case 'gada': return { tilt: 0.3, scale: 1.1, y: 0.95 };
    case 'bow': return { tilt: 0.2, scale: 1.2, y: 0.95 };
    case 'dhal': case 'chakra': return { tilt: 0.15, scale: 1.1, y: 0.85 };
    case 'armour': return { tilt: 0, scale: 1.1, y: 0.85 };
    case 'ammo': return { tilt: 0.4, scale: 1, y: 0.85 };
    default: return { tilt: 0, scale: 1.15, y: 0.7 };
  }
}

// A name tag sprite texture for an item, cached per item id.
const tags = new Map();
export function itemTag(it, tierColor) {
  let t = tags.get(it.id); if (t) return t;
  const c = document.createElement('canvas'), x = c.getContext('2d'), name = it.name;
  c.width = 512; c.height = 112; x.font = '700 50px Rajdhani, "Segoe UI", sans-serif';
  const w = Math.min(500, x.measureText(name).width + 56);
  x.fillStyle = 'rgba(14,10,30,.82)'; x.strokeStyle = tierColor; x.lineWidth = 6;
  const rx = (512 - w) / 2; x.beginPath(); x.roundRect(rx, 14, w, 84, 42); x.fill(); x.stroke();
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(name, 256, 58, 470);
  t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; tags.set(it.id, t); return t;
}
