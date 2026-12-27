// Procedural models for the Rann Bhoomi chariots: a light one-horse chariot, a two-horse war chariot
// and an elephant chariot. Everything is made in code. Each animal is one smooth skinned mesh (one
// draw call) with jointed legs, neck, tail, ears and trunk, moved by animateVehicle(). Models face +z,
// the rider stands at the origin and wheels and hooves touch y = 0. Metres, before the view's scale.
import * as THREE from 'three';

const { sin, cos, max, min, abs, PI } = Math, TAU = PI * 2;
const lerp = (a, b, t) => a + (b - a) * t, clamp01 = (v) => max(0, min(1, v)), smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const col = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
// smooth noise for coats and skin
const hash = (x, y, z) => { const s = sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
function noise(x, y, z) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), f = (v) => v * v * (3 - 2 * v), u = f(x - X), v = f(y - Y), w = f(z - Z);
  const L = (a, b, t) => a + (b - a) * t, n = (i, j, k) => hash(X + i, Y + j, Z + k);
  return L(L(L(n(0, 0, 0), n(1, 0, 0), u), L(n(0, 1, 0), n(1, 1, 0), u), v), L(L(n(0, 0, 1), n(1, 0, 1), u), L(n(0, 1, 1), n(1, 1, 1), u), v), w);
}

// ------------------------------------------------------------------ mesh builder
// Collects vertices with colours (and bone weights) into one geometry.
class Builder {
  constructor(skinned, q = 1) { this.q = q; this.pr = PRIMS[q < 1 ? 1 : 0]; this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; this.si = skinned ? [] : null; this.sw = []; }
  // A tube through `pts`: [x, y, z, half width, half height, bone]. `bones` maps the bone number (which may
  // lie between two bones, for a soft joint) to the skeleton. Ring points run from the underside round.
  loft(pts, color, { seg = 14, sub = 3, bones = [0], right = [1, 0, 0], arc = 1, pow = 1, cap = true, bulge = null } = {}) {
    if (this.q < 1) { seg = max(4, Math.round(seg * this.q)); sub = max(1, Math.round(sub * this.q)); }
    const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t), R = [];
    for (let i = 0; i < pts.length - 1; i++) for (let s = 0; s < sub; s++) {
      const t = s / sub, a = pts[max(0, i - 1)], b = pts[i], c = pts[i + 1], d = pts[min(pts.length - 1, i + 2)];
      R.push(b.map((_, k) => k === 5 ? lerp(b[5] || 0, c[5] || 0, t) : k > 2 ? max(0.002, cr(a[k], b[k], c[k], d[k], t)) : cr(a[k], b[k], c[k], d[k], t)));
    }
    R.push([...pts.at(-1)]);
    const base = this.p.length / 3, rx = new THREE.Vector3(...right), T = new THREE.Vector3(), U = new THREE.Vector3(), P = new THREE.Vector3(), W = seg + 1, pos = [];
    let len = 0;
    for (let i = 0; i < R.length; i++) {
      const a = R[max(0, i - 1)], b = R[min(R.length - 1, i + 1)], r = R[i]; T.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(); U.crossVectors(T, rx).normalize(); const X = new THREE.Vector3().crossVectors(U, T);
      if (i) len += Math.hypot(r[0] - a[0], r[1] - a[1], r[2] - a[2]) / (i === R.length - 1 ? 1 : 1);
      for (let j = 0; j <= seg; j++) {
        const th = PI + (j / seg - 0.5) * TAU * arc, sx = sin(th), sy = -cos(th), e = (v) => Math.sign(v) * abs(v) ** pow;
        P.set(r[0], r[1], r[2]).addScaledVector(X, r[3] * e(sx) * -1).addScaledVector(U, r[4] * e(sy));
        // muscles: smooth swellings [x, y, z, reach x, y, z, height] pushed out of the surface
        if (bulge) { let h = 0; for (const m of bulge) for (const s of m[0] ? [1, -1] : [1]) h += m[6] * Math.exp(-(((P.x - m[0] * s) / m[3]) ** 2 + ((P.y - m[1]) / m[4]) ** 2 + ((P.z - m[2]) / m[5]) ** 2)); P.addScaledVector(X, -h * sx).addScaledVector(U, h * sy); }
        pos.push(P.clone());
        this.p.push(P.x, P.y, P.z); this.u.push(j / seg * 2, len * 0.9); this.c.push(...color(P, i / (R.length - 1), th));
        if (this.si) { const b0 = min(bones.length - 1, Math.floor(r[5] || 0)), b1 = min(bones.length - 1, b0 + 1), f = (r[5] || 0) - b0; this.si.push(bones[b0], bones[b1], 0, 0); this.sw.push(1 - f, f, 0, 0); }
      }
    }
    const idx = [];
    for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < seg; j++) { const a = i * W + j, b = a + 1, c = a + W, d = c + 1; idx.push(a, c, b, b, c, d); }
    // normals: average of the faces round each vertex, joined across the seam
    const N = pos.map(() => new THREE.Vector3()), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
    for (let k = 0; k < idx.length; k += 3) { const [a, b, c] = [idx[k], idx[k + 1], idx[k + 2]]; e1.subVectors(pos[b], pos[a]); e2.subVectors(pos[c], pos[a]); e1.cross(e2); N[a].add(e1); N[b].add(e1); N[c].add(e1); }
    if (arc === 1) for (let i = 0; i < R.length; i++) { const a = N[i * W], b = N[i * W + seg]; a.add(b); b.copy(a); }
    if (cap) for (const i of [0, R.length - 1]) { // close the ends
      const r = R[i], o = pos.length; const q = i ? R[i - 1] : R[1]; const c = new THREE.Vector3(r[0], r[1], r[2]); pos.push(c); N.push(new THREE.Vector3(r[0] - q[0], r[1] - q[1], r[2] - q[2]));
      this.p.push(c.x, c.y, c.z); this.u.push(0.5, 0); this.c.push(...color(c, i ? 1 : 0, 0)); if (this.si) { const b0 = min(bones.length - 1, Math.round(r[5] || 0)); this.si.push(bones[b0], 0, 0, 0); this.sw.push(1, 0, 0, 0); }
      for (let j = 0; j < seg; j++) i ? idx.push(i * W + j + 1, i * W + j, o) : idx.push(j, j + 1, o);
    }
    for (const v of N) { v.normalize(); this.n.push(v.x, v.y, v.z); }
    for (const k of idx) this.i.push(base + k);
  }
  // Any three.js geometry, placed with a matrix, in one colour (or a colour function).
  add(geo, color, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0, bone = 0) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)); return this.addM(geo, color, m, bone);
  }
  addM(geo, color, m, bone = 0) {
    const nm = new THREE.Matrix3().getNormalMatrix(m), a = geo.attributes, base = this.p.length / 3, v = new THREE.Vector3(), fn = typeof color === 'function' ? color : () => color;
    for (let i = 0; i < a.position.count; i++) {
      v.fromBufferAttribute(a.position, i).applyMatrix4(m); this.p.push(v.x, v.y, v.z); this.c.push(...fn(v)); v.fromBufferAttribute(a.normal, i).applyMatrix3(nm).normalize(); this.n.push(v.x, v.y, v.z); this.u.push(a.uv ? a.uv.getX(i) : 0, a.uv ? a.uv.getY(i) : 0);
      if (this.si) { this.si.push(bone, 0, 0, 0); this.sw.push(1, 0, 0, 0); }
    }
    const flip = m.determinant() < 0; const I = geo.index ? geo.index.array : null, n = I ? I.length : a.position.count;
    for (let k = 0; k < n; k += 3) { const q = [0, 1, 2].map((d) => base + (I ? I[k + d] : k + d)); this.i.push(q[0], q[flip ? 2 : 1], q[flip ? 1 : 2]); }
  }
  rod(color, a, b, r, r2 = r, bone = 0) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), L = d.length(), g = new THREE.CylinderGeometry(r2, r, 1, this.q < 1 ? 4 : 8, 1, this.q < 1);
    this.addM(g, color, new THREE.Matrix4().compose(A.addScaledVector(d, 0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(1, L, 1)), bone);
  }
  ring(r, tube, rs, ts) { return new THREE.TorusGeometry(r, tube, this.q < 1 ? 4 : rs, this.q < 1 ? Math.round(ts * 0.5) : ts); }
  geometry() {
    const g = new THREE.BufferGeometry(), F = (n, a, s) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, s)); F('position', this.p, 3); F('normal', this.n, 3); F('uv', this.u, 2); F('color', this.c, 3);
    if (this.si) { g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4)); F('skinWeight', this.sw, 4); }
    g.setIndex(this.i); g.computeBoundingSphere(); g.boundingSphere.radius *= 1.25; g.userData.shared = true; return g;
  }
}
const PRIMS = [1, 0].map((hi) => ({ box: new THREE.BoxGeometry(1, 1, 1), ball: hi ? new THREE.SphereGeometry(1, 14, 10) : new THREE.SphereGeometry(1, 6, 5), cyl: new THREE.CylinderGeometry(1, 1, 1, hi ? 18 : 8), cone: new THREE.ConeGeometry(1, 1, hi ? 10 : 5), disc: new THREE.CylinderGeometry(1, 1, 1, hi ? 24 : 10) }));

// ------------------------------------------------------------------ horse
const HORSE_BONES = [ // name, parent, pivot
  ['root', -1, [0, 1.2, 0]], ['neck', 0, [0, 1.34, 0.62]], ['head', 1, [0, 1.98, 1.2]], ['tail1', 0, [0, 1.44, -0.95]], ['tail2', 3, [0, 1.0, -1.16]],
  ['flU', 0, [0.17, 1.08, 0.6]], ['flK', 5, [0.17, 0.53, 0.6]], ['flF', 6, [0.17, 0.17, 0.59]], ['frU', 0, [-0.17, 1.08, 0.6]], ['frK', 8, [-0.17, 0.53, 0.6]], ['frF', 9, [-0.17, 0.17, 0.59]],
  ['hlU', 0, [0.17, 1.14, -0.62]], ['hlS', 11, [0.18, 0.84, -0.5]], ['hlK', 12, [0.18, 0.54, -0.8]], ['hlF', 13, [0.18, 0.17, -0.78]], ['hrU', 0, [-0.17, 1.14, -0.62]], ['hrS', 15, [-0.18, 0.84, -0.5]], ['hrK', 16, [-0.18, 0.54, -0.8]], ['hrF', 17, [-0.18, 0.17, -0.78]],
  ['earL', 2, [0.06, 2.06, 1.17]], ['earR', 2, [-0.06, 2.06, 1.17]], ['jaw', 2, [0, 1.8, 1.3]],
];
// coat, darker shade, mane, lower legs, muzzle, dapples, white face mark
const COATS = [
  { coat: 0xe6e1d8, shade: 0xaaa49c, mane: 0xf2efe8, leg: 0x9a948e, muzzle: 0x5c5552, dapple: 0.5 }, // grey
  { coat: 0x7a3d1a, shade: 0x482110, mane: 0x15100e, leg: 0x17110f, muzzle: 0x241713, blaze: 0.4 }, // bay
  { coat: 0x2a211d, shade: 0x110d0c, mane: 0x0d0b0b, leg: 0x120e0d, muzzle: 0x1a1413 }, // black
  { coat: 0x96501f, shade: 0x5f2d10, mane: 0xa9652c, leg: 0xe8e2d6, muzzle: 0x6b4230, blaze: 1 }, // chestnut with white socks
  { coat: 0xb98a4c, shade: 0x80592a, mane: 0xeadfc4, leg: 0xc9a56a, muzzle: 0x6e5238 }, // palomino
  { coat: 0x9b9a9b, shade: 0x5c5b60, mane: 0x3a393d, leg: 0x3f3d41, muzzle: 0x2f2d30, dapple: 0.9 }, // dapple grey
];
const TRIM = [0xa81c22, 0x1f3f8f, 0x0f6b4a, 0xb8860b, 0x7a1f5c, 0xc2501a], GOLD = 0xd9a62e;

function horseGeometry(tint, q) {
  const K = COATS[tint % COATS.length], B = new Builder(true, q), C = col(K.coat), S = col(K.shade), H = col(K.mane), LG = col(K.leg), MZ = col(K.muzzle), white = col(0xefe9df), leather = col(0x2a1710), gold = col(GOLD), cloth = col(TRIM[tint % TRIM.length]);
  const coat = (p) => {
    let c = mix(C, S, 0.55 * smooth(1.12, 0.82, p.y) + 0.12 * noise(p.x * 9, p.y * 9, p.z * 9)); // darker belly
    c = mix(c, S, 0.25 * smooth(1.52, 1.6, p.y) * (abs(p.x) < 0.06 ? 1 : 0));
    if (K.dapple) { const d = noise(p.x * 17 + 3, p.y * 17, p.z * 17); c = mix(c, white, K.dapple * 0.55 * smooth(0.55, 0.8, d) * smooth(0.8, 1.05, p.y)); }
    return c.map((v) => v * (0.94 + 0.1 * noise(p.x * 40, p.y * 14, p.z * 40)));
  };
  // trunk
  B.loft([[0, 1.36, -1.0, 0.05, 0.07], [0, 1.31, -0.95, 0.15, 0.17], [0, 1.25, -0.84, 0.235, 0.28], [0, 1.225, -0.66, 0.285, 0.345], [0, 1.215, -0.42, 0.29, 0.335], [0, 1.185, -0.12, 0.3, 0.335], [0, 1.155, 0.14, 0.305, 0.355], [0, 1.16, 0.38, 0.28, 0.385], [0, 1.2, 0.58, 0.245, 0.395], [0, 1.2, 0.76, 0.215, 0.34], [0, 1.18, 0.9, 0.17, 0.25], [0, 1.18, 0.98, 0.08, 0.13]], coat, { seg: 24, sub: 4, bulge: [[0.26, 1.2, -0.68, 0.14, 0.26, 0.24, 0.035], [0.25, 1.12, 0.6, 0.13, 0.26, 0.15, 0.035], [0.1, 1.02, 0.86, 0.08, 0.13, 0.12, 0.05], [0.28, 1.2, -0.3, 0.1, 0.2, 0.1, -0.018], [0.24, 1.3, 0.38, 0.1, 0.2, 0.08, -0.014], [0, 1.6, 0.5, 0.06, 0.08, 0.16, 0.02], [0, 0.8, 0.84, 0.05, 0.12, 0.1, -0.02]] });
  // neck, arched and deep where it joins the shoulder
  B.loft([[0, 1.26, 0.56, 0.15, 0.3, 0], [0, 1.4, 0.76, 0.135, 0.275, 0.3], [0, 1.57, 0.92, 0.108, 0.225, 1], [0, 1.74, 1.04, 0.09, 0.18, 1], [0, 1.88, 1.13, 0.082, 0.15, 1.2], [0, 1.99, 1.21, 0.078, 0.125, 1.8], [0, 2.03, 1.27, 0.06, 0.08, 2]], coat, { bones: [0, 1, 2], seg: 18, sub: 4, bulge: [[0.1, 1.5, 0.92, 0.08, 0.22, 0.08, 0.02], [0.08, 1.75, 1.12, 0.06, 0.12, 0.05, 0.012], [0.12, 1.62, 0.82, 0.07, 0.14, 0.07, -0.012]] });
  // head
  const face = (p) => {
    let c = mix(coat(p), MZ, smooth(1.68, 1.58, p.y)); // dark, soft muzzle
    if (K.blaze && abs(p.x) < 0.032 * K.blaze + 0.004 && p.z > 1.33 + (1.95 - p.y) * 0.72) c = mix(c, white, 0.95 * smooth(1.52, 1.62, p.y)); return c;
  };
  B.loft([[0, 2.03, 1.19, 0.055, 0.06, 2], [0, 1.99, 1.27, 0.083, 0.115, 2], [0, 1.92, 1.345, 0.095, 0.145, 2], [0, 1.84, 1.42, 0.088, 0.135, 2], [0, 1.75, 1.495, 0.068, 0.105, 2], [0, 1.665, 1.56, 0.056, 0.082, 2], [0, 1.585, 1.62, 0.055, 0.074, 2], [0, 1.53, 1.66, 0.056, 0.07, 2], [0, 1.49, 1.69, 0.045, 0.052, 2], [0, 1.475, 1.7, 0.02, 0.022, 2]], face, { bones: [0, 1, 2], seg: 18, sub: 4, bulge: [[0.09, 1.87, 1.26, 0.05, 0.09, 0.08, 0.02], [0.08, 1.945, 1.39, 0.03, 0.03, 0.05, 0.016], [0.07, 1.73, 1.47, 0.04, 0.07, 0.06, -0.012], [0.05, 1.55, 1.69, 0.03, 0.04, 0.03, 0.012]] });
  for (const s of [1, -1]) {
    B.add(B.pr.ball, col(0x0d0706), s * 0.083, 1.9, 1.405, 0.021, 0.024, 0.027, 0.75, 0, 0, 2); // eye
    B.add(B.pr.ball, white, s * 0.1015, 1.911, 1.412, 0.0045, 0.0045, 0.0045, 0, 0, 0, 2);
    B.add(B.pr.ball, col(0x120b0a), s * 0.04, 1.555, 1.705, 0.013, 0.021, 0.016, 0.7, s * 0.5, 0, 2); // nostril
    // ears: a cupped leaf with a dark inside
    B.loft([[s * 0.05, 2.04, 1.175, 0.026, 0.024, 0], [s * 0.058, 2.1, 1.18, 0.032, 0.024, 0], [s * 0.062, 2.16, 1.19, 0.024, 0.016, 0], [s * 0.056, 2.215, 1.2, 0.004, 0.004, 0]], (p, t, th) => cos(th) > 0.2 ? mix(S, MZ, 0.6) : coat(p), { bones: [s > 0 ? 19 : 20], seg: 8 });
  }
  B.loft([[0, 1.56, 1.6, 0.03, 0.012, 0], [0, 1.515, 1.625, 0.04, 0.022, 0], [0, 1.475, 1.655, 0.03, 0.016, 0]], () => MZ, { bones: [21], seg: 8 }); // chin
  // mane and forelock: many tapering locks falling to one side
  const hair = (k) => (p, t) => mix(H, H.map((v) => v * 0.55), 0.7 * noise(k * 3.1, t * 5, k) + 0.1);
  const LK = q < 1 ? 14 : 34; for (let i = 0; i < LK; i++) {
    const t = i / (LK - 1), a = t < 0.5 ? lerp(0, 1, t * 2) : 1, y = lerp(1.56, 2.09, t ** 0.92), z = lerp(0.6, 1.17, t ** 1.12) - 0.05 * sin(t * PI), L = 0.2 + 0.13 * sin(t * PI) + 0.06 * hash(i, 3, 1), k = t < 0.25 ? t * 2.4 : t > 0.85 ? 1.6 : 1, w = (0.02 + 0.012 * hash(i, 1, 2)) * (q < 1 ? 2 : 1), j = (hash(i, 5, 5) - 0.5) * 0.05; void a;
    B.loft([[0.012, y - 0.015, z, w, 0.016, k], [0.055, y + 0.022, z + 0.005, w * 1.25, 0.018, k], [0.108 + 0.03 * (1 - t), y - L * 0.42, z + j * 0.5, w * 1.2, 0.014, k], [0.125 + 0.06 * (1 - t), y - L, z + j, 0.003, 0.003, k]], hair(i), { bones: [0, 1, 2], seg: 6, sub: 2, right: [0, 0, 1], cap: false });
    if (i % 2) B.loft([[-0.01, y - 0.02, z, w, 0.014, k], [-0.035, y + 0.012, z, w, 0.014, k], [-0.075, y - 0.09, z + j, 0.004, 0.004, k]], hair(i + 50), { bones: [0, 1, 2], seg: 6, sub: 2, right: [0, 0, 1], cap: false });
  }
  for (let i = 0; i < 7; i++) { const x = (i - 3) * 0.013; B.loft([[x * 0.5, 2.07, 1.19, 0.014, 0.014, 0], [x, 2.06, 1.29, 0.017, 0.013, 0], [x * 1.7, 1.98, 1.4, 0.013, 0.01, 0], [x * 2.2, 1.88 - hash(i, 2, 2) * 0.05, 1.455, 0.003, 0.003, 0]], hair(i + 90), { bones: [2], seg: 6, sub: 2, cap: false }); }
  // tail
  const TL = q < 1 ? 5 : 13; for (let i = 0; i < TL; i++) {
    const a = i / TL * TAU, r = i ? 0.035 : 0, x = cos(a) * r, z = sin(a) * r, l = hash(i, 8, 1) * 0.16;
    B.loft([[x * 0.4, 1.45, -0.94, 0.022, 0.024, 0], [x * 0.7, 1.43, -1.04 + z * 0.5, 0.027, 0.028, 0.3], [x * 1.3, 1.24, -1.13 + z, 0.032, 0.03, 0.8], [x * 2.1, 0.95, -1.17 + z * 1.7, 0.034, 0.034, 1.3], [x * 2.2, 0.68, -1.16 + z * 1.8, 0.024, 0.026, 2], [x * 1.6, 0.44 + l, -1.13 + z * 1.3, 0.003, 0.003, 2]], hair(i + 120), { bones: [0, 3, 4], seg: 7, sub: 3, cap: false });
  }
  // legs
  const sock = (p) => { let c = mix(coat(p), LG, smooth(0.66, 0.44, p.y)); if (p.y < 0.075) c = col(K.leg > 0xb00000 ? 0x8a7460 : 0x231c19).map((v) => v * (0.8 + 0.4 * noise(p.x * 30, p.y * 90, p.z * 30))); return c; };
  for (const s of [1, -1]) {
    const x = s * 0.17, f = s > 0 ? 5 : 8, h = s > 0 ? 11 : 15;
    B.loft([[x * 0.9, 1.26, 0.58, 0.07, 0.14, 0], [x, 1.08, 0.6, 0.095, 0.155, 0.5], [x, 0.93, 0.6, 0.08, 0.115, 1], [x, 0.78, 0.6, 0.062, 0.082, 1], [x, 0.64, 0.6, 0.046, 0.056, 1], [x, 0.56, 0.603, 0.047, 0.054, 1.3], [x, 0.5, 0.606, 0.048, 0.053, 1.7], [x, 0.44, 0.6, 0.037, 0.042, 2], [x, 0.33, 0.597, 0.03, 0.037, 2], [x, 0.225, 0.594, 0.032, 0.039, 2.1], [x, 0.17, 0.588, 0.041, 0.048, 2.5], [x, 0.115, 0.612, 0.034, 0.037, 3], [x, 0.078, 0.632, 0.044, 0.05, 3], [x, 0.07, 0.635, 0.052, 0.058, 3], [x, 0.002, 0.652, 0.062, 0.074, 3]], sock, { bones: [0, f, f + 1, f + 2], seg: 12 });
    const X = s * 0.18;
    B.loft([[X * 0.8, 1.36, -0.62, 0.08, 0.2, 0], [X * 0.95, 1.18, -0.63, 0.12, 0.25, 0.4], [X, 1.0, -0.6, 0.115, 0.205, 1], [X, 0.86, -0.565, 0.09, 0.15, 1.5], [X, 0.75, -0.62, 0.066, 0.1, 2], [X, 0.65, -0.7, 0.048, 0.066, 2], [X, 0.57, -0.77, 0.043, 0.062, 2.4], [X, 0.51, -0.795, 0.043, 0.06, 2.8], [X, 0.43, -0.79, 0.035, 0.045, 3], [X, 0.32, -0.783, 0.031, 0.039, 3], [X, 0.22, -0.778, 0.033, 0.041, 3.1], [X, 0.17, -0.78, 0.042, 0.049, 3.5], [X, 0.115, -0.755, 0.035, 0.038, 4], [X, 0.078, -0.735, 0.045, 0.05, 4], [X, 0.07, -0.732, 0.052, 0.057, 4], [X, 0.002, -0.716, 0.06, 0.071, 4]], sock, { bones: [0, h, h + 1, h + 2, h + 3], seg: 12 });
  }
  // harness: girth, breast collar, bridle, saddle cloth and a plume
  const ring = (z, y, a, b, w, c, k = 1.02) => B.loft([[0, y, z - w, a * k, b * k], [0, y, z + w, a * k, b * k]], () => c, { seg: 24, sub: 1, cap: false });
  ring(0.3, 1.157, 0.292, 0.374, 0.035, leather, 1.03); ring(0.3, 1.157, 0.292, 0.374, 0.012, gold, 1.045);
  B.loft([[0, 1.19, -0.32, 0.302, 0.352], [0, 1.175, -0.05, 0.31, 0.352], [0, 1.168, 0.25, 0.31, 0.38]], (p, t, th) => { const e = abs((th - PI) / PI) * 2; return t < 0.09 || t > 0.91 || e > 0.88 ? gold : cloth; }, { seg: 24, sub: 7, arc: 0.52, cap: false });
  B.add(B.ring(0.27, 0.026, 7, 28), leather, 0, 1.22, 0.74, 0.92, 1.38, 1.6, -0.38, 0, 0); B.add(B.ring(0.27, 0.012, 6, 28), gold, 0, 1.22, 0.775, 0.94, 1.4, 1.4, -0.38, 0, 0);
  const strap = (y, z, a, b, rx) => B.add(B.ring(1, 0.075, 5, 20), leather, 0, y, z, a, b, 0.12, rx, 0, 0, 2);
  strap(1.645, 1.575, 0.062, 0.09, 0.78); strap(1.93, 1.335, 0.1, 0.152, 0.8);
  for (const s of [1, -1]) { B.rod(leather, [s * 0.062, 1.64, 1.56], [s * 0.099, 1.89, 1.33], 0.007, 0.007, 2); B.add(B.pr.ball, gold, s * 0.063, 1.62, 1.57, 0.015, 0.02, 0.02, 0, 0, 0, 2); }
  B.add(B.pr.ball, gold, 0, 2.105, 1.2, 0.022, 0.03, 0.022, 0, 0, 0, 2);
  for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; B.loft([[0, 2.12, 1.2, 0.01, 0.01, 0], [cos(a) * 0.03, 2.22, 1.19 + sin(a) * 0.03, 0.022, 0.018, 0], [cos(a) * 0.07, 2.33, 1.16 + sin(a) * 0.06, 0.004, 0.004, 0]], () => cloth, { bones: [2], seg: 6, sub: 2 }); }
  return B.geometry();
}

// ------------------------------------------------------------------ elephant
const ELE_BONES = [
  ['root', -1, [0, 1.6, 0]], ['head', 0, [0, 2.0, 1.0]], ['t1', 1, [0, 1.8, 1.72]], ['t2', 2, [0, 1.38, 1.95]], ['t3', 3, [0, 0.98, 2.0]], ['t4', 4, [0, 0.6, 1.98]],
  ['earL', 1, [0.4, 2.1, 1.16]], ['earR', 1, [-0.4, 2.1, 1.16]], ['tail', 0, [0, 1.75, -1.3]],
  ['flU', 0, [0.36, 1.45, 0.72]], ['flK', 9, [0.36, 0.72, 0.72]], ['frU', 0, [-0.36, 1.45, 0.72]], ['frK', 11, [-0.36, 0.72, 0.72]], ['hlU', 0, [0.34, 1.45, -0.85]], ['hlK', 13, [0.34, 0.72, -0.8]], ['hrU', 0, [-0.34, 1.45, -0.85]], ['hrK', 15, [-0.34, 0.72, -0.8]],
];
// two domes with a groove between, cheeks, hollow temples and brows
const HEADB = [[0.17, 2.5, 1.2, 0.14, 0.14, 0.24, 0.07], [0, 2.55, 1.25, 0.05, 0.12, 0.3, -0.05], [0.33, 1.8, 1.45, 0.14, 0.2, 0.18, 0.05], [0.33, 2.18, 1.45, 0.1, 0.09, 0.14, -0.045], [0.32, 2.09, 1.56, 0.06, 0.05, 0.07, 0.03]];
function elephantGeometry(tint, q) {
  const B = new Builder(true, q), base = col([0x7d746c, 0x6f6a66, 0x857a70][tint % 3]), dark = col(0x453f3b), pink = col(0xb58d7c), ivory = col(0xeee3c6), gold = col(GOLD), cloth = col(TRIM[tint % TRIM.length]), cloth2 = col(TRIM[(tint + 3) % TRIM.length]);
  const skin = (p) => { const n = noise(p.x * 7, p.y * 7, p.z * 7), f = noise(p.x * 34, p.y * 60, p.z * 34); let c = mix(base, dark, 0.35 * n + 0.28 * f + 0.25 * smooth(0.9, 0.1, p.y)); return mix(c, col(0x9b7a5c), 0.18 * smooth(0.7, 0, p.y)); };
  // the head and trunk of an Asian elephant carry pink freckles
  const headSkin = (p) => { const f = noise(p.x * 60, p.y * 60, p.z * 60); return mix(skin(p), pink, 0.55 * smooth(0.62, 0.78, f) * smooth(1.45, 1.8, p.z)); };
  B.loft([[0, 1.62, -1.34, 0.1, 0.16], [0, 1.58, -1.27, 0.34, 0.42], [0, 1.58, -1.08, 0.52, 0.62], [0, 1.6, -0.75, 0.61, 0.72], [0, 1.6, -0.3, 0.68, 0.79], [0, 1.58, 0.15, 0.68, 0.81], [0, 1.6, 0.55, 0.6, 0.75], [0, 1.68, 0.88, 0.49, 0.62], [0, 1.82, 1.12, 0.38, 0.48], [0, 1.9, 1.28, 0.2, 0.25]], skin, { seg: 28, sub: 4, bulge: [[0.55, 1.4, -0.9, 0.2, 0.5, 0.35, 0.06], [0.5, 1.45, 0.72, 0.2, 0.45, 0.25, 0.06], [0.6, 1.75, -0.5, 0.2, 0.3, 0.2, -0.03], [0.55, 1.6, 0.42, 0.2, 0.4, 0.12, -0.03], [0, 2.4, -0.2, 0.1, 0.1, 0.9, 0.03]] });
  // head: high forehead with two domes, running on into the trunk
  B.loft([[0, 2.0, 0.92, 0.3, 0.36, 0.4], [0, 2.1, 1.1, 0.385, 0.45, 1], [0, 2.1, 1.3, 0.4, 0.47, 1], [0, 2.03, 1.5, 0.35, 0.42, 1], [0, 1.9, 1.67, 0.265, 0.32, 1.1], [0, 1.72, 1.82, 0.2, 0.235, 1.6], [0, 1.52, 1.92, 0.168, 0.19, 2], [0, 1.28, 1.985, 0.145, 0.16, 2.6], [0, 1.03, 2.01, 0.122, 0.134, 3.3], [0, 0.78, 2.005, 0.104, 0.112, 4], [0, 0.55, 1.985, 0.088, 0.094, 4.7], [0, 0.35, 2.0, 0.075, 0.08, 5], [0, 0.21, 2.06, 0.068, 0.07, 5], [0, 0.15, 2.13, 0.066, 0.062, 5]], (p, t) => { const c = headSkin(p); return t > 0.42 ? mix(c, dark, 0.38 * max(0, sin(t * 210))) : c; }, { bones: [0, 1, 2, 3, 4, 5], seg: 20, sub: 7, bulge: HEADB }); // trunk rings
  for (const s of [1, -1]) {
    B.add(B.pr.ball, headSkin, s * 0.31, 2.075, 1.53, 0.065, 0.06, 0.075, 0, 0, 0, 1); B.add(B.pr.ball, dark, s * 0.335, 2.055, 1.565, 0.045, 0.036, 0.048, 0, 0, 0, 1); // eyelid
    B.add(B.pr.ball, col(0x1c0f08), s * 0.35, 2.055, 1.58, 0.033, 0.029, 0.036, 0, 0, 0, 1); B.add(B.pr.ball, ivory, s * 0.378, 2.068, 1.596, 0.006, 0.006, 0.006, 0, 0, 0, 1);
    // tusk, curving forward and up, with a gold band
    const tk = (p) => p.z < 1.86 ? mix(ivory, col(0xb59a6a), 0.5) : ivory;
    B.loft([[s * 0.19, 1.7, 1.6, 0.05, 0.05, 0], [s * 0.225, 1.52, 1.78, 0.052, 0.052, 0], [s * 0.255, 1.36, 1.99, 0.047, 0.047, 0], [s * 0.265, 1.29, 2.2, 0.037, 0.037, 0], [s * 0.25, 1.3, 2.4, 0.024, 0.024, 0], [s * 0.225, 1.36, 2.54, 0.005, 0.005, 0]], tk, { bones: [1], seg: 12 });
    B.add(B.ring(0.052, 0.012, 6, 16), gold, s * 0.249, 1.395, 1.94, 1, 1, 1.6, 0.6, s * 0.1, 0, 1);
    // ear: a big flap hanging from the side of the head, thin, folded at the top and ragged below
    const eb = s > 0 ? 6 : 7, W = 13, H = 11, bi = B.p.length / 3, pos = [];
    for (const side of [1, -1]) for (let j = 0; j <= H; j++) for (let i = 0; i <= W; i++) {
      const u = i / W, v = j / H, top = 0.36 * (1 - 0.35 * u * u), bot = -0.28 - 0.42 * sin(min(1, u * 1.15) * PI * 0.62) + 0.3 * u ** 3 + 0.02 * sin(u * 21), y = lerp(top, bot, v), out = u * (0.62 + 0.1 * sin(v * PI)) * (1 - 0.12 * v);
      const x = 0.39 + out * 0.62 + 0.035 * sin(v * 7 + u * 5) * u + side * 0.009 * (1 - u * 0.6), z = 1.2 - out * 0.74 + 0.05 * sin(v * 9) * u - 0.05 * (1 - v) * u; pos.push(s * x, 2.1 + y, z);
      const c = mix(headSkin({ x: x * 1.3, y: y + 2, z: 1.5 + u * 0.4 }), pink, (side > 0 ? 0.28 : 0.45) * smooth(0.7, 1, max(u, v * 0.92)));
      B.p.push(s * x, 2.1 + y, z); B.u.push(u * 1.5, v * 1.5); B.c.push(...c); B.si.push(1, eb, 0, 0); const w = smooth(0, 0.35, u); B.sw.push(1 - w, w, 0, 0);
    }
    const n0 = (W + 1) * (H + 1), geo = new THREE.BufferGeometry(), ix = [];
    for (const k of [0, 1]) for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const a = k * n0 + j * (W + 1) + i, b = a + 1, c = a + W + 1, d = c + 1, f = (k === 0) === (s > 0); f ? ix.push(a, c, b, b, c, d) : ix.push(a, b, c, b, d, c); }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(ix); geo.computeVertexNormals(); B.n.push(...geo.attributes.normal.array); for (const q of ix) B.i.push(bi + q);
    // legs: thick columns with a soft knee, wide feet and toenails
    const f = s > 0 ? 9 : 11, h = s > 0 ? 13 : 15, x = s * 0.36, X = s * 0.35;
    B.loft([[x * 0.9, 1.62, 0.7, 0.16, 0.26, 0], [x, 1.35, 0.72, 0.22, 0.28, 0.6], [x, 1.08, 0.73, 0.195, 0.225, 1], [x, 0.85, 0.74, 0.17, 0.185, 1.2], [x, 0.7, 0.745, 0.165, 0.178, 1.6], [x, 0.5, 0.73, 0.15, 0.158, 2], [x, 0.3, 0.725, 0.153, 0.16, 2], [x, 0.13, 0.74, 0.175, 0.185, 2], [x, 0.04, 0.745, 0.192, 0.205, 2], [x, 0.0, 0.745, 0.185, 0.198, 2]], (p) => mix(skin(p), dark, 0.4 * max(0, sin(p.y * 58)) * smooth(0.95, 0.75, p.y)), { bones: [0, f, f + 1], seg: 18 });
    B.loft([[X * 0.9, 1.6, -0.86, 0.18, 0.34, 0], [X, 1.32, -0.86, 0.235, 0.36, 0.6], [X, 1.05, -0.82, 0.205, 0.275, 1], [X, 0.84, -0.78, 0.172, 0.21, 1.2], [X, 0.68, -0.8, 0.156, 0.18, 1.6], [X, 0.48, -0.84, 0.144, 0.155, 2], [X, 0.28, -0.84, 0.148, 0.158, 2], [X, 0.12, -0.82, 0.168, 0.182, 2], [X, 0.04, -0.81, 0.18, 0.198, 2], [X, 0, -0.81, 0.174, 0.19, 2]], (p) => mix(skin(p), dark, 0.4 * max(0, sin(p.y * 58)) * smooth(0.95, 0.75, p.y)), { bones: [0, h, h + 1], seg: 18 });
    for (let i = -2; i <= 2; i++) { const a = i * 0.42; B.add(B.pr.ball, mix(ivory, base, 0.35), x + sin(a) * 0.175, 0.055, 0.745 + cos(a) * 0.188, 0.036, 0.04, 0.022, 0, a, 0, f + 1); if (abs(i) < 2) B.add(B.pr.ball, mix(ivory, base, 0.35), X + sin(a) * 0.165, 0.052, -0.81 + cos(a) * 0.18, 0.035, 0.038, 0.022, 0, a, 0, h + 1); }
  }
  B.loft([[0, 1.72, 1.48, 0.13, 0.06, 0], [0, 1.52, 1.63, 0.1, 0.055, 0], [0, 1.4, 1.74, 0.03, 0.02, 0]], headSkin, { bones: [1], seg: 10 }); // lower lip
  B.loft([[0, 1.86, -1.24, 0.055, 0.055, 0], [0, 1.7, -1.37, 0.04, 0.04, 1], [0, 1.3, -1.42, 0.028, 0.028, 1], [0, 0.92, -1.42, 0.02, 0.02, 1]], skin, { bones: [0, 8], seg: 8 });
  for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; B.loft([[0, 0.96, -1.42, 0.01, 0.01, 0], [cos(a) * 0.035, 0.82, -1.42 + sin(a) * 0.035, 0.014, 0.014, 0], [cos(a) * 0.03, 0.66, -1.42 + sin(a) * 0.03, 0.002, 0.002, 0]], () => dark, { bones: [8], seg: 5, sub: 2 }); }
  // royal cloth over the back, a girth, a bell and the gold forehead plate (nettipattam)
  const edge = (p, t, th) => { const e = abs((th - PI) / PI) / 0.62; if (t < 0.06 || t > 0.94 || e > 0.93) return gold; if (t < 0.13 || t > 0.87 || e > 0.86) return cloth2; return abs(sin(t * 27 * PI / 4)) + abs(sin(e * 16 * PI / 4)) < 0.75 ? mix(cloth, gold, 0.85) : cloth; };
  B.loft([[0, 1.6, -0.72, 0.64, 0.75], [0, 1.6, -0.3, 0.715, 0.825], [0, 1.58, 0.15, 0.715, 0.845], [0, 1.6, 0.42, 0.665, 0.805]], edge, { seg: 40, sub: 9, arc: 0.62, cap: false });
  B.loft([[0, 1.6, 0.47, 0.675, 0.82], [0, 1.6, 0.55, 0.66, 0.805]], () => col(0x3a2114), { seg: 30, sub: 1, cap: false });
  B.loft([[0, 2.1, 1.3, 0.425, 0.5, 1], [0, 2.03, 1.5, 0.375, 0.448, 1], [0, 1.9, 1.67, 0.29, 0.345, 1.1], [0, 1.72, 1.82, 0.222, 0.257, 1.6], [0, 1.52, 1.92, 0.186, 0.208, 2]], (p, t, th) => { const e = abs((th - PI) / PI) / 0.27; return e > 0.8 || t < 0.05 || t > 0.93 ? cloth : abs(sin(t * 30)) < 0.35 ? mix(gold, dark, 0.35) : gold; }, { bones: [0, 1, 2, 3], seg: 12, sub: 7, arc: 0.27, cap: false, bulge: HEADB });
  B.rod(gold, [0, 0.98, 0.86], [0, 0.8, 0.88], 0.03, 0.03); B.add(B.pr.cone, gold, 0, 0.72, 0.89, 0.085, 0.17, 0.085);
  return B.geometry();
}

// ------------------------------------------------------------------ chariots
function wheelGeometry(r, tint, q) {
  const B = new Builder(false, q), wood = (p) => mix(col(0x6b3f1e), col(0x3c2110), noise(p.x * 12, p.y * 30, p.z * 30)), gold = col(GOLD), paint = col(TRIM[tint % TRIM.length]);
  B.add(B.ring(r - 0.045, 0.045, 8, 36), wood, 0, 0, 0, 1, 1, 1.25, 0, PI / 2); B.add(B.ring(r - 0.012, 0.018, 5, 36), col(0x55565a), 0, 0, 0, 1, 1, 2.6, 0, PI / 2); // iron tyre
  B.add(B.ring(r * 0.62, 0.014, 5, 28), gold, 0, 0, 0, 1, 1, 1.4, 0, PI / 2);
  for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; B.rod(i % 2 ? wood : paint, [0, sin(a) * 0.07, cos(a) * 0.07], [0, sin(a) * (r - 0.05), cos(a) * (r - 0.05)], 0.026, 0.017); }
  B.add(B.pr.cyl, wood, 0, 0, 0, 0.095, 0.2, 0.095, 0, 0, PI / 2); for (const s of [1, -1]) { B.add(B.pr.cyl, gold, s * 0.105, 0, 0, 0.07, 0.03, 0.07, 0, 0, PI / 2); B.add(B.pr.ball, gold, s * 0.13, 0, 0, 0.045, 0.045, 0.045); }
  return B.geometry();
}
function chariotGeometry(kind, tint, q) {
  const K = SPEC[kind], B = new Builder(false, q), W = K.w, F = K.floor, zf = K.zf, zb = K.zb, gold = col(GOLD), paint = col(TRIM[tint % TRIM.length]), paint2 = col(TRIM[(tint + 3) % TRIM.length]), rope = col(0x3a2114);
  const wood = (p) => mix(col(0x7d4a24), col(0x472711), 0.75 * noise(p.x * 9, p.y * 22, p.z * 4) + 0.2 * noise(p.x * 60, p.y * 60, p.z * 8));
  for (let i = 0; i < 6; i++) B.add(B.pr.box, wood, lerp(-W + W / 6, W - W / 6, i / 5), F - 0.03, (zf + zb) / 2 - 0.02, W / 3.15, 0.055, zf - zb); // floor planks
  B.add(B.pr.box, gold, 0, F - 0.075, zb, W * 2.04, 0.07, 0.04); for (const s of [1, -1]) B.add(B.pr.box, wood, s * W, F - 0.07, (zf + zb) / 2, 0.06, 0.09, zf - zb);
  // the breastwork: a curved, painted wall round the front and sides with a gold rail
  const wall = (t) => { const a = t * PI, r = zf - 0.28; return [cos(a) * W, sin(a) ** 0.6 * 0.5 + r - 0.22 + 0]; }, n = q < 1 ? 14 : 30, path = [[W, zb + 0.12]]; for (let i = 0; i <= n; i++) path.push(wall(i / n)); path.push([-W, zb + 0.12]);
  const high = (z) => F + lerp(K.rail * 0.55, K.rail, smooth(zb, zf - 0.1, z)), pg = [], uvs = [], ix = [];
  path.forEach(([x, z], i) => { for (let j = 0; j <= 14; j++) { const y = lerp(F - 0.04, high(z), j / 14), b = 1 + 0.05 * sin(j / 14 * PI); pg.push(x * b, y, z + (z > 0 ? (b - 1) * 0.6 : 0)); uvs.push(i / path.length, j / 14); } });
  for (let i = 0; i < path.length - 1; i++) for (let j = 0; j < 14; j++) { const a = i * 15 + j, b = a + 1, c = a + 15, d = c + 1; ix.push(a, b, c, b, d, c, a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pg, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(ix.filter((_, i) => i % 12 < 6)); g.computeVertexNormals();
  const panel = (p) => { const h = (p.y - F) / (high(p.z) - F); return h < 0.12 || h > 0.86 ? gold : h > 0.72 || h < 0.24 ? paint2 : paint; };
  B.addM(g, panel, new THREE.Matrix4()); const inner = g.clone(); inner.index.array.reverse(); inner.attributes.normal.array.forEach((v, i, a) => (a[i] = -v)); B.addM(inner, wood, new THREE.Matrix4());
  B.loft(path.map(([x, z]) => [x, high(z) + 0.01, z, 0.03, 0.03]), () => gold, { seg: 8, sub: 1, right: [0, 1, 0] });
  for (let i = 3; i < path.length - 2; i += q < 1 ? 2 : 4) { const [x, z] = path[i]; B.add(B.pr.ball, gold, x * 1.09, F + (high(z) - F) * 0.48, z + 0.05, 0.045, 0.045, 0.045); } // bosses
  { const sun = [0, F + K.rail * 0.5, path[(n >> 1) + 1][1] + 0.07]; B.add(B.pr.disc, gold, ...sun, 0.13, 0.03, 0.13, PI / 2); for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; B.add(B.pr.cone, gold, sin(a) * 0.17, sun[1] + cos(a) * 0.17, sun[2] + 0.01, 0.028, 0.09, 0.015, 0, 0, -a); } } // the sun on the front
  // axles
  for (const z of K.axles) { B.rod(wood, [-K.track, K.r, z], [K.track, K.r, z], 0.05); B.add(B.pr.box, wood, 0, (K.r + F) / 2 - 0.03, z, W * 1.7, max(0.05, F - K.r - 0.06), 0.14); }
  // poles with pennants at the back
  for (const s of K.flags) { const x = s * (W - 0.02), y1 = F + K.pole; B.rod(wood, [x, F, zb + 0.14], [x, y1, zb + 0.14], 0.022, 0.016); B.add(B.pr.ball, gold, x, y1 + 0.03, zb + 0.14, 0.035, 0.05, 0.035); for (let i = 0; i < 7; i++) { const t = i / 7, h = 0.26 * (1 - t * 0.92); B.add(B.pr.box, i % 2 ? paint2 : paint, x, y1 - 0.17 + 0.02 * sin(i * 1.4), zb + 0.1 - t * 0.55, 0.012 + 0.03 * abs(sin(i)), h, 0.085, 0, 0.35 * sin(i * 1.5)); } }
  // shafts, yoke, traces and reins to each animal
  const hold = [s0(-0.12), s0(0.12)]; function s0(x) { return [x, F + K.rail + 0.17, zf - 0.02]; }
  if (kind === 'gajrath') {
    for (const s of [1, -1]) { B.rod(wood, [s * 0.45, F - 0.08, zf - 0.1], [s * 0.8, 1.05, 1.85], 0.055); B.rod(wood, [s * 0.8, 1.05, 1.85], [s * 0.82, 1.22, 3.3], 0.05, 0.04); B.add(B.pr.ball, gold, s * 0.82, 1.225, 3.32, 0.065, 0.065, 0.065); B.rod(rope, [s * 0.82, 1.2, 3.3], [s * 0.67, 1.62, 3.3], 0.022); B.rod(rope, hold[s > 0 ? 1 : 0], [s * 0.34, 2.52, 2.6], 0.011); B.rod(rope, [s * 0.34, 2.52, 2.6], [s * 0.4, 2.3, 3.95], 0.011); }
    // lamps on the front corners
    for (const s of [1, -1]) { B.rod(gold, [s * W * 0.8, F + K.rail, zf - 0.22], [s * W * 0.8, F + K.rail + 0.3, zf - 0.22], 0.016); B.add(B.pr.ball, col(0xffe6a0), s * W * 0.8, F + K.rail + 0.36, zf - 0.22, 0.06, 0.075, 0.06); B.add(B.pr.cone, gold, s * W * 0.8, F + K.rail + 0.46, zf - 0.22, 0.075, 0.09, 0.075); }
  } else {
    const xs = K.animals.map((a) => a[0]), z0 = K.animals[0][1];
    if (xs.length > 1) { B.rod(wood, [0, F - 0.1, zf - 0.1], [0, 0.95, z0 - 0.3], 0.05); B.rod(wood, [0, 0.95, z0 - 0.3], [0, 1.52, z0 + 0.72], 0.048, 0.038); B.rod(wood, [-0.6, 1.66, z0 + 0.68], [0.6, 1.66, z0 + 0.68], 0.04); B.rod(gold, [0, 1.48, z0 + 0.7], [0, 1.74, z0 + 0.68], 0.05); for (const s of [1, -1]) B.add(B.pr.ball, gold, s * 0.63, 1.66, z0 + 0.68, 0.05, 0.05, 0.05); }
    else for (const s of [1, -1]) { B.rod(wood, [s * 0.36, F - 0.06, zf - 0.12], [s * 0.42, 1.0, z0 - 0.75], 0.04); B.rod(wood, [s * 0.42, 1.0, z0 - 0.75], [s * 0.36, 1.1, z0 + 0.72], 0.038, 0.028); B.add(B.pr.ball, gold, s * 0.36, 1.1, z0 + 0.74, 0.042, 0.042, 0.042); B.rod(rope, [s * 0.37, 1.09, z0 + 0.3], [s * 0.31, 1.3, z0 + 0.3], 0.016); }
    for (const x of xs) for (const s of [1, -1]) { B.rod(rope, [x * 0.6 + s * 0.2, F - 0.04, zf - 0.1], [x + s * 0.27, 1.12, z0 + 0.66], 0.011); B.rod(rope, hold[s > 0 ? 1 : 0], [x + s * 0.17, 1.62, z0 + 0.52], 0.0075); B.rod(rope, [x + s * 0.17, 1.62, z0 + 0.52], [x + s * 0.066, 1.62, z0 + 1.56], 0.0075); }
  }
  return B.geometry();
}

// w half width, floor height, zf/zb front and back edge, rail height, r wheel radius, animals [x, z]
const SPEC = {
  ekka: { w: 0.52, floor: 0.62, zf: 0.62, zb: -0.55, rail: 0.7, r: 0.56, track: 0.68, axles: [-0.08], flags: [1], pole: 1.75, animal: 'horse', animals: [[0, 2.35]] },
  rath: { w: 0.68, floor: 0.68, zf: 0.72, zb: -0.68, rail: 0.76, r: 0.62, track: 0.86, axles: [-0.08], flags: [1, -1], pole: 1.9, animal: 'horse', animals: [[0.46, 2.45], [-0.46, 2.45]] },
  gajrath: { w: 0.86, floor: 1.0, zf: 0.9, zb: -1.1, rail: 0.78, r: 0.6, track: 1.04, axles: [0.42, -0.72], flags: [1, -1], pole: 2.0, animal: 'elephant', animals: [[0, 2.8]] },
};
export const WHEEL_R = Object.fromEntries(Object.entries(SPEC).map(([k, s]) => [k, s.r]));

// ------------------------------------------------------------------ materials (made once)
const mats = {};
function wrinkles() { // fine creases for the elephant's skin
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); g.fillStyle = '#999'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 520; i++) { const x = hash(i, 1, 0) * 256, y = hash(i, 2, 0) * 256, l = 12 + hash(i, 3, 0) * 46, a = (hash(i, 4, 0) - 0.5) * 0.9 + (hash(i, 6, 0) < 0.3 ? PI / 2 : 0); g.strokeStyle = `rgba(${hash(i, 5, 0) < 0.7 ? '30,30,30' : '230,230,230'},.35)`; g.lineWidth = 0.7 + hash(i, 7, 0) * 1.3; for (const [ox, oy] of [[0, 0], [-256, 0], [0, -256], [256, 0], [0, 256]]) { g.beginPath(); g.moveTo(x + ox, y + oy); g.quadraticCurveTo(x + ox + cos(a) * l / 2, y + oy + sin(a) * l / 2 + 5, x + ox + cos(a) * l, y + oy + sin(a) * l); g.stroke(); } }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 1.6); t.anisotropy = 4; return t;
}
const mat = (k) => mats[k] ||= k === 'elephant' ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0, bumpMap: wrinkles(), bumpScale: 1.6 })
  : k === 'horse' ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0 }) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.12 });
const geos = new Map(), geo = (k, f) => { let g = geos.get(k); if (!g) geos.set(k, (g = f())); return g; };

function animal(kind, tint, q) {
  const bonesDef = kind === 'horse' ? HORSE_BONES : ELE_BONES, g = kind === 'horse' ? geo('h' + tint % 6 + q, () => horseGeometry(tint, q)) : geo('e' + tint % 6 + q, () => elephantGeometry(tint, q));
  const m = new THREE.SkinnedMesh(g, mat(kind)), bones = [], B = {};
  for (const [n, par, p] of bonesDef) { const b = new THREE.Bone(), q = par < 0 ? [0, 0, 0] : bonesDef[par][2]; b.position.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]); b.userData.y = b.position.y; if (par >= 0) bones[par].add(b); bones.push(b); B[n] = b; }
  m.add(bones[0]); m.updateMatrixWorld(true); m.bind(new THREE.Skeleton(bones), new THREE.Matrix4()); m.castShadow = true; m.receiveShadow = true; m.userData = { kind, B, ph: 0, t: hash(tint, geos.size, 4) * 20 }; return m;
}
// `far`: the same model with about a fifth of the triangles, for a distance and for phones
export function vehicleModel(kind, tint = 0, far = false) {
  const q = far ? 0.42 : 1;
  const K = SPEC[kind] || SPEC.ekka; if (!SPEC[kind]) kind = 'ekka';
  const g = new THREE.Group(), body = new THREE.Mesh(geo(kind + tint + q, () => chariotGeometry(kind, tint, q)), mat('chariot')); body.castShadow = body.receiveShadow = true; g.add(body);
  g.userData.wheels = []; g.userData.animals = [];
  for (const z of K.axles) for (const s of [1, -1]) { const w = new THREE.Mesh(geo('w' + kind + tint + q, () => wheelGeometry(K.r, tint, q)), mat('chariot')); w.castShadow = true; w.position.set(s * K.track, K.r, z); g.add(w); g.userData.wheels.push(w); }
  K.animals.forEach(([x, z], i) => { const a = animal(K.animal, kind === 'rath' ? tint : tint + i, q); a.position.set(x, 0, z); a.userData.t += i * 1.7; a.userData.off = i * 0.13; g.add(a); g.userData.animals.push(a); });
  return g;
}
// Build the shapes ahead of time, a piece at a time in the background, so none is made in the middle of a battle.
let warming = null; const warmed = new Set();
export function warmVehicles(light) {
  if (warmed.has(light)) return warming; warmed.add(light);
  const jobs = []; for (const far of light ? [true] : [true, false]) for (let t = 0; t < 6; t++) for (const k of Object.keys(SPEC)) jobs.push(() => disposeVehicle(vehicleModel(k, t, far)));
  return (warming = (warming || Promise.resolve()).then(async () => { for (const j of jobs) { j(); await new Promise((r) => setTimeout(r, 25)); } }));
}
export function disposeVehicle(g) { for (const a of g.userData.animals || []) a.skeleton.dispose(); } // geometry and materials are shared

// ------------------------------------------------------------------ movement
// Leg order: front left, front right, hind left, hind right. When each hoof lands, as a share of the stride.
const GAITS = { walk: [0.25, 0.75, 0, 0.5], trot: [0.5, 0, 0, 0.5], gallop: [0.55, 0.42, 0.12, 0] };
// One leg through its stride (u 0..1): the hoof pushes back on the ground, then folds and swings forward.
function stride(u, duty) { u -= Math.floor(u); if (u < duty) return [lerp(1, -1, u / duty), 0]; const s = (u - duty) / (1 - duty); return [lerp(-1, 1, s * s * (3 - 2 * s)), sin(s * PI)]; }
// Returns how many feet landed in this step, for the sound of hooves.
export function animateVehicle(g, speed, dt, turn = 0) {
  let beats = 0;
  for (const a of g.userData.animals) {
    const U = a.userData, B = U.B, v = (U.v = lerp(U.v || 0, speed, 1 - Math.exp(-8 * dt))), t = (U.t += dt), go = smooth(0.15, 1.2, v), breathe = sin(t * 1.5);
    if (U.kind === 'horse') {
      const tr = smooth(2.2, 4, v), ga = smooth(7.5, 10, v), hz = lerp(lerp(0.55 + v * 0.22, 1.35 + v * 0.05, tr), 1.65 + v * 0.035, ga), p0 = U.ph; U.ph += hz * dt;
      const amp = go * lerp(lerp(0.36, 0.46, tr), 0.66, ga), fold = go * lerp(lerp(0.7, 1.15, tr), 1.5, ga), duty = lerp(lerp(0.62, 0.46, tr), 0.32, ga);
      ['fl', 'fr', 'hl', 'hr'].forEach((n, i) => {
        const off = ga > 0.5 ? GAITS.gallop[i] : tr > 0.5 ? GAITS.trot[i] : GAITS.walk[i], u = U.ph + off + U.off, [s, f] = stride(u, duty); if (Math.floor(u) !== Math.floor(p0 + off + U.off) && go > 0.5) beats++;
        if (i < 2) { B[n + 'U'].rotation.x = -s * amp - f * 0.34 * fold; B[n + 'K'].rotation.x = f * fold; B[n + 'F'].rotation.x = f * fold * 0.75 + (f ? 0 : -s * 0.16 * go); }
        else { B[n + 'U'].rotation.x = -s * amp * 0.95 - f * 0.3 * fold; B[n + 'S'].rotation.x = f * fold * 0.62; B[n + 'K'].rotation.x = -f * fold * 0.62 + s * 0.1 * go; B[n + 'F'].rotation.x = f * fold * 0.85; }
      });
      // at rest: one hind leg cocked now and then
      if (go < 0.05) { const c = smooth(0.4, 0.8, sin(t * 0.23)); B.hlS.rotation.x = 0.2 * c; B.hlK.rotation.x = -0.22 * c; B.hlF.rotation.x = 0.5 * c; B.hlU.rotation.x = -0.05 * c; }
      const w = (U.ph + U.off) * TAU; B.root.position.y = B.root.userData.y + go * (lerp(0.012, 0.035, tr) * sin(w * 2) * (1 - ga) + ga * 0.075 * sin(w)); B.root.rotation.x = ga * 0.055 * cos(w) * go; B.root.scale.x = 1 + 0.008 * breathe;
      const graze = (1 - go) * smooth(0.5, 0.9, sin(t * 0.17 + 1));
      B.neck.rotation.x = lerp(0.05 + 0.03 * breathe, 0.22 + 0.05 * sin(w * 2), go) + ga * (0.08 + 0.1 * cos(w)) + graze * 0.35; B.neck.rotation.y = clampTurn(turn) * 0.35 + (1 - go) * 0.12 * sin(t * 0.41); B.head.rotation.x = -0.12 * go - ga * 0.22 - 0.04 * sin(w * 2) * go + (1 - go) * 0.05 * sin(t * 0.9); B.head.rotation.y = clampTurn(turn) * 0.2 + (1 - go) * 0.1 * sin(t * 0.41 - 0.5);
      B.tail1.rotation.x = lerp(0, 0.4, tr) + ga * 0.25 + 0.05 * sin(w * 2) * go; B.tail1.rotation.z = lerp(0.18 * sin(t * 1.7) * max(0, sin(t * 0.5)), 0.08 * sin(w), go); B.tail2.rotation.x = 0.25 * ga + 0.12 * sin(w * 2 - 1) * go; B.tail2.rotation.z = B.tail1.rotation.z * 1.6;
      const flick = max(0, sin(t * 0.83)) ** 24; B.earL.rotation.x = -0.35 * ga + 0.5 * flick; B.earR.rotation.x = -0.35 * ga + 0.35 * max(0, sin(t * 0.71 + 2)) ** 24; B.earL.rotation.z = -0.15; B.earR.rotation.z = 0.15; B.jaw.rotation.x = 0.06 * max(0, sin(t * 3)) * (1 - go);
    } else {
      // elephants never trot or gallop: the same rolling walk, only faster, with a foot always down
      const run = smooth(3, 9, v), hz = lerp(0.45, 1.3, clamp01(v / 11)), p0 = U.ph; U.ph += hz * dt; const amp = go * lerp(0.24, 0.42, run), fold = go * lerp(0.4, 0.75, run), w = U.ph * TAU;
      ['fl', 'fr', 'hl', 'hr'].forEach((n, i) => { const u = U.ph + GAITS.walk[i], [s, f] = stride(u, 0.64); if (Math.floor(u) !== Math.floor(p0 + GAITS.walk[i]) && go > 0.5) beats++; B[n + 'U'].rotation.x = -s * amp - f * 0.25 * fold; B[n + 'K'].rotation.x = f * fold; });
      B.root.position.y = B.root.userData.y + 0.02 * go * sin(w * 2) + 0.006 * breathe; B.root.rotation.z = 0.028 * go * sin(w); B.root.rotation.x = 0.012 * go * sin(w * 2 + 1);
      B.head.rotation.x = 0.05 * go * sin(w * 2) + 0.03 * sin(t * 0.7); B.head.rotation.y = clampTurn(turn) * 0.3 + 0.05 * sin(t * 0.5) * (1 - go); B.head.rotation.z = 0.02 * go * sin(w);
      const curl = (1 - go) * smooth(0.3, 0.9, sin(t * 0.33)); // the trunk swings, and now and then curls up
      ['t1', 't2', 't3', 't4'].forEach((n, i) => { B[n].rotation.z = (0.07 + 0.05 * go) * sin(t * 1.1 + w * go * 0.5 - i * 0.7); B[n].rotation.x = 0.06 * sin(t * 0.8 - i * 0.6) - curl * [0.1, 0.25, 0.5, 0.75][i] - 0.05 * run; });
      const flap = lerp(0.16, 0.3, run) * (0.5 + 0.5 * sin(t * lerp(1.9, 5, go))) * (0.45 + 0.55 * smooth(-0.2, 0.6, sin(t * 0.6))); B.earL.rotation.y = -flap; B.earR.rotation.y = flap;
      B.tail.rotation.z = 0.25 * sin(t * 1.3); B.tail.rotation.x = 0.12 * go;
    }
  }
  return beats;
}
const clampTurn = (v) => max(-1, min(1, v));
