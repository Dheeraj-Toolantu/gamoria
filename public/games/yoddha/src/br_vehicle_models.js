// Procedural models for the Rann Bhoomi vehicles: a roadster bicycle, a cycle tricycle with a
// cargo box, a Luna-style moped and a small hatchback. Built from shared primitives; each model
// faces +z with its wheels touching y = 0. userData.wheels lists the meshes that spin.
import * as THREE from 'three';

const mats = {};
const M = (key, color, o = {}) => mats[key] ||= new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0, ...o });
const TINTS = [0xb8281f, 0x2456a8, 0x1f7a4a, 0xe0b52a, 0xe8e8e4, 0x2a2a30];
const paint = (t) => M('paint' + t, TINTS[t % TINTS.length], { metalness: 0.35, roughness: 0.35 });
const tyre = () => M('tyre', 0x161616, { roughness: 0.9 });
const chrome = () => M('chrome', 0xd8dde4, { metalness: 0.9, roughness: 0.2 });
const black = () => M('black', 0x222226, { roughness: 0.6 });
const seat = () => M('seat', 0x3a2618, { roughness: 0.8 });
const glass = () => M('glass', 0x9fc4d8, { metalness: 0.2, roughness: 0.05, transparent: true, opacity: 0.55 });
const lamp = () => M('lamp', 0xfff4c0, { emissive: 0xfff0b0, emissiveIntensity: 0.6 });
const tail = () => M('tail', 0xc01818, { emissive: 0x801010, emissiveIntensity: 0.4 });
const wood = () => M('vwood', 0x8a5a30, { roughness: 0.8 });

const G = {
  box: new THREE.BoxGeometry(1, 1, 1), cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 14), ball: new THREE.SphereGeometry(0.5, 12, 8),
  ring: new THREE.TorusGeometry(0.5, 0.045, 6, 26), fat: new THREE.TorusGeometry(0.5, 0.16, 8, 22), hub: new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
  spokes: (() => { const g = new THREE.BufferGeometry(), p = []; for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; p.push(0, 0, 0, 0, Math.sin(a) * 0.48, Math.cos(a) * 0.48); } g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); return g; })(),
};
for (const g of Object.values(G)) g.userData.shared = true;
const spokeMat = new THREE.LineBasicMaterial({ color: 0xbfc4cc });

function part(grp, geo, mat, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.set(rx, ry, rz); m.castShadow = true; grp.add(m); return m;
}
// a tube from a to b
function tube(grp, mat, a, b, r) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), L = d.length();
  const m = new THREE.Mesh(G.cyl, mat); m.position.copy(A).addScaledVector(d, 0.5); m.scale.set(r * 2, L, r * 2);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); m.castShadow = true; grp.add(m); return m;
}
function wheel(grp, x, y, z, r, fat) {
  const w = new THREE.Group(); w.position.set(x, y, z); grp.add(w);
  const t = new THREE.Mesh(fat ? G.fat : G.ring, tyre()); t.scale.setScalar(r * 2); t.rotation.y = Math.PI / 2; t.castShadow = true; w.add(t);
  if (fat) { const h = new THREE.Mesh(G.hub, chrome()); h.scale.set(r * 1.1, 0.12, r * 1.1); h.rotation.z = Math.PI / 2; w.add(h); }
  else { const s = new THREE.LineSegments(G.spokes, spokeMat); s.scale.setScalar(r * 2); w.add(s); }
  grp.userData.wheels.push(w); return w;
}

const BUILD = {
  cycle(g, t) {
    const r = 0.34, P = paint(t);
    wheel(g, 0, r, 0.55, r); wheel(g, 0, r, -0.5, r);
    const bb = [0, 0.3, 0], st = [0, 0.86, -0.12], hd = [0, 0.88, 0.42];
    tube(g, P, bb, st, 0.022); tube(g, P, st, hd, 0.022); tube(g, P, bb, hd, 0.024); tube(g, P, bb, [0, r, -0.5], 0.016); tube(g, P, st, [0, r, -0.5], 0.016);
    tube(g, chrome(), hd, [0, r, 0.55], 0.018); tube(g, chrome(), hd, [0, 1.02, 0.36], 0.016);
    tube(g, chrome(), [-0.26, 1.04, 0.32], [0.26, 1.04, 0.32], 0.014);
    part(g, G.box, seat(), 0, 0.95, -0.14, 0.13, 0.05, 0.24);
    tube(g, black(), [0, 0.3, 0], [0.14, 0.3, 0.06], 0.012); tube(g, black(), [0, 0.3, 0], [-0.14, 0.3, -0.06], 0.012); // cranks
    part(g, G.box, black(), 0, 0.72, -0.64, 0.16, 0.02, 0.3); // carrier
    part(g, G.ball, lamp(), 0, 0.86, 0.5, 0.07, 0.07, 0.06);
  },
  tricycle(g, t) {
    const r = 0.3, P = paint(t);
    wheel(g, 0, r + 0.02, 0.75, r + 0.02); wheel(g, 0.52, r, -0.45, r); wheel(g, -0.52, r, -0.45, r);
    tube(g, P, [0, 0.36, 0.05], [0, 0.8, -0.05], 0.026); tube(g, P, [0, 0.8, -0.05], [0, 0.86, 0.58], 0.026); tube(g, P, [0, 0.36, 0.05], [0, 0.86, 0.58], 0.026);
    tube(g, chrome(), [0, 0.86, 0.58], [0, r, 0.75], 0.02); tube(g, chrome(), [0, 0.86, 0.58], [0, 1.0, 0.5], 0.018); tube(g, chrome(), [-0.26, 1.0, 0.48], [0.26, 1.0, 0.48], 0.015);
    tube(g, P, [0, 0.36, 0.05], [0, r, -0.45], 0.024); tube(g, black(), [-0.55, r, -0.45], [0.55, r, -0.45], 0.022);
    part(g, G.box, seat(), 0, 0.88, -0.08, 0.16, 0.06, 0.26);
    part(g, G.box, wood(), 0, 0.62, -0.72, 1.0, 0.36, 0.52); part(g, G.box, P, 0, 0.82, -0.72, 1.04, 0.05, 0.56); // cargo box
    part(g, G.ball, lamp(), 0, 0.9, 0.62, 0.07, 0.07, 0.06);
  },
  luna(g, t) {
    const r = 0.27, P = paint(t);
    wheel(g, 0, r, 0.6, r, true); wheel(g, 0, r, -0.58, r, true);
    tube(g, chrome(), [0, 0.95, 0.45], [0, r, 0.6], 0.03); // front fork
    tube(g, P, [0, 0.95, 0.45], [0, 0.42, 0.0], 0.05); tube(g, P, [0, 0.42, 0.0], [0, 0.48, -0.5], 0.05); // step-through frame
    part(g, G.box, P, 0, 0.52, -0.35, 0.3, 0.32, 0.5); // engine cover
    part(g, G.box, black(), 0, 0.33, -0.18, 0.2, 0.18, 0.3); // engine
    tube(g, chrome(), [0.12, 0.3, -0.2], [0.12, 0.26, -0.75], 0.03); // exhaust
    part(g, G.box, seat(), 0, 0.78, -0.28, 0.26, 0.1, 0.5);
    part(g, G.box, P, 0, 0.5, -0.62, 0.22, 0.06, 0.4); // rear mudguard
    part(g, G.box, P, 0, 0.55, 0.6, 0.12, 0.05, 0.32); // front mudguard
    tube(g, chrome(), [-0.3, 1.02, 0.4], [0.3, 1.02, 0.4], 0.018); part(g, G.box, black(), 0, 1.0, 0.44, 0.22, 0.09, 0.1);
    part(g, G.ball, lamp(), 0, 0.98, 0.52, 0.1, 0.1, 0.06); part(g, G.box, tail(), 0, 0.6, -0.84, 0.1, 0.05, 0.03);
    part(g, G.box, P, 0, 0.62, -0.05, 0.36, 0.06, 0.16); // footboard leg shield
  },
  car(g, t) {
    const r = 0.3, P = paint(t), W = 1.5, L = 3.5;
    for (const [x, z] of [[0.68, 1.1], [-0.68, 1.1], [0.68, -1.1], [-0.68, -1.1]]) { const w = wheel(g, x, r, z, r, true); w.scale.x = 1.3; }
    part(g, G.box, P, 0, 0.62, 0, W, 0.5, L); // lower body
    part(g, G.box, P, 0, 0.55, 1.72, W * 0.96, 0.32, 0.1); // bumper front
    part(g, G.box, black(), 0, 0.42, 1.76, W * 0.98, 0.14, 0.08); part(g, G.box, black(), 0, 0.42, -1.76, W * 0.98, 0.14, 0.08);
    part(g, G.box, P, 0, 1.47, -0.32, W * 0.92, 0.06, 1.7); // roof
    for (const [x, z] of [[0.66, 0.5], [-0.66, 0.5], [0.66, -1.15], [-0.66, -1.15], [0.66, -0.3], [-0.66, -0.3]]) part(g, G.box, P, x, 1.17, z, 0.07, 0.6, 0.08); // pillars
    part(g, G.box, glass(), 0, 1.18, 0.62, W * 0.86, 0.6, 0.04, -0.45); // windscreen
    part(g, G.box, glass(), 0, 1.18, -1.2, W * 0.84, 0.56, 0.04, 0.35);
    for (const s of [1, -1]) { part(g, G.box, glass(), s * W * 0.465, 1.17, -0.32, 0.02, 0.56, 1.66); part(g, G.ball, lamp(), s * 0.52, 0.7, 1.75, 0.22, 0.14, 0.05); part(g, G.box, tail(), s * 0.55, 0.72, -1.76, 0.24, 0.12, 0.03); }
    part(g, G.box, black(), 0, 0.68, 1.76, 0.5, 0.16, 0.03); // grille
    part(g, G.box, seat(), 0, 0.98, -0.42, W * 0.7, 0.44, 0.12, -0.12); part(g, G.box, seat(), 0, 0.98, -1.0, W * 0.8, 0.4, 0.3); // seat backs
    part(g, G.box, black(), 0, 1.0, 0.42, W * 0.84, 0.16, 0.3); part(g, G.cyl, black(), 0, 1.08, 0.24, 0.32, 0.03, 0.32, -1.1); // dash, steering wheel
  },
};

const proto = new Map();
export function vehicleModel(kind, tint = 0) {
  const key = kind + ':' + tint; let p = proto.get(key);
  if (!p) { p = new THREE.Group(); p.userData.wheels = []; (BUILD[kind] || BUILD.cycle)(p, tint); proto.set(key, p); }
  const g = p.clone(true); g.userData.wheels = [];
  // the clone keeps the same child order, so pick the spinning wheels by index
  p.userData.wheels.forEach((w) => g.userData.wheels.push(g.children[p.children.indexOf(w)]));
  return g;
}
export const WHEEL_R = { cycle: 0.34, tricycle: 0.3, luna: 0.27, car: 0.3 };
