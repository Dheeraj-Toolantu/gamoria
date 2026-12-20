import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { JOINTS } from './anim.js';

// Anatomical human body for the fighters.
// The torso, neck, arms and legs are one smooth SkinnedMesh bound to the fighter's
// joints (which are THREE.Bone objects), so elbows, knees, shoulders and the waist bend
// like flesh instead of rigid capsules. The head is sculpted from a sphere (skull, jaw,
// cheekbones, eye sockets), with a modelled nose, lips, ears, real eyes with blinking
// lids, brows, hair shells and beards. Hands are closed fists with fingers.

const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const gauss = (dx, dy, sx, sy) => Math.exp(-((dx * dx) / (2 * sx * sx) + (dy * dy) / (2 * sy * sy)));

// Catmull-Rom sample of a [y, a, b] profile table (sorted by descending y).
function profile(table, y) {
  const n = table.length;
  if (y >= table[0][0]) return table[0].slice(1);
  if (y <= table[n - 1][0]) return table[n - 1].slice(1);
  let i = 0; while (i < n - 2 && table[i + 1][0] > y) i++;
  const p0 = table[Math.max(0, i - 1)], p1 = table[i], p2 = table[i + 1], p3 = table[Math.min(n - 1, i + 2)];
  const t = (p1[0] - y) / (p1[0] - p2[0]);
  const out = [];
  for (let k = 1; k < p1.length; k++) {
    const a = p0[k], b = p1[k], c = p2[k], d = p3[k];
    out.push(0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t));
  }
  return out;
}

// A vertical sweep of elliptical rings with a displacement function: the building
// block for limbs and the torso. Rings wrap (no seam), ends are left open (they are
// always buried inside another part).
function sweep({ cx = 0, cz = 0, y0, y1, rings, seg, table, disp, sq = 2, weights, bones }) {
  const pos = [], uv = [], idx = [], si = [], sw = [];
  for (let r = 0; r <= rings; r++) {
    const y = y0 + (y1 - y0) * (r / rings);
    const [rx, rz] = profile(table, y);
    for (let s = 0; s < seg; s++) {
      const th = (s / seg) * Math.PI * 2;
      const c = Math.cos(th), sn = Math.sin(th);
      const e = 2 / sq;
      const ux = Math.sign(c) * Math.pow(Math.abs(c), e), uz = Math.sign(sn) * Math.pow(Math.abs(sn), e);
      let x = ux * rx, z = uz * rz;
      const d = disp ? disp(x, y, z, th) : 0;
      const len = Math.hypot(x, z) || 1;
      x += (x / len) * d; z += (z / len) * d;
      pos.push(cx + x, y, cz + z);
      uv.push(s / seg, r / rings);
      const w = weights(cx + x, y, cz + z);
      pushWeights(w, bones, si, sw);
    }
  }
  for (let r = 0; r < rings; r++) for (let s = 0; s < seg; s++) {
    const a = r * seg + s, b = r * seg + ((s + 1) % seg), c = a + seg, d = b + seg;
    // Rings go from y0 to y1; wind so normals point outward.
    if (y1 > y0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function pushWeights(w, bones, si, sw) {
  const ent = Object.entries(w).filter(([, v]) => v > 0.001).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const tot = ent.reduce((s, e) => s + e[1], 0) || 1;
  for (let k = 0; k < 4; k++) {
    if (ent[k]) { si.push(bones[ent[k][0]]); sw.push(ent[k][1] / tot); } else { si.push(0); sw.push(0); }
  }
}

// Linear blend between two bones across a joint at height jy.
function across(y, jy, half, below, above) {
  const t = sm(jy - half, jy + half, y);
  return { [below]: 1 - t, [above]: t };
}
function mix(a, b, t) {
  const out = {};
  for (const k in a) out[k] = (out[k] || 0) + a[k] * (1 - t);
  for (const k in b) out[k] = (out[k] || 0) + b[k] * t;
  return out;
}

// Rest-pose joint heights in model space (match model.js joint offsets).
const Y = { hips: 0.98, spine: 1.08, chest: 1.25, neck: 1.55, head: 1.62, sh: 1.5, el: 1.21, ha: 0.94, th: 0.94, kn: 0.49, ft: 0.05 };

export function buildSkinnedBody(rig, M, b, look) {
  const bones = {}; JOINTS.forEach((n, i) => { bones[n] = i; });
  const plate = look.armor === 'plate';
  const mus = look.kit === 'warrior' ? 1.7 : 1; // extra muscle definition

  // ---------- Torso ----------
  const torsoTable = [
    [1.62, 0.05, 0.05], [1.585, 0.062, 0.06], [1.548, 0.135, 0.092], [1.51, 0.208, 0.12], [1.45, 0.205, 0.132],
    [1.37, 0.188, 0.134], [1.28, 0.168, 0.122], [1.18, 0.15, 0.112], [1.09, 0.142, 0.106], [1.0, 0.156, 0.115],
    [0.92, 0.164, 0.122], [0.84, 0.14, 0.1],
  ].map(([y, rx, rz]) => [y, rx * b, rz * b]);
  const torso = sweep({
    y0: 0.84, y1: 1.62, rings: 56, seg: 44, sq: 2.3, table: torsoTable, bones,
    disp: (x, y, z) => {
      let d = 0;
      const ax = Math.abs(x) / b;
      if (z > 0) {
        const f = sm(0.02, 0.09, z);
        if (!plate) d += 0.026 * mus * gauss(ax - 0.078, y - 1.405, 0.055, 0.04) * f * sm(1.33, 1.37, y + 0.02); // pectorals
        d -= 0.006 * gauss(ax, y - 1.38, 0.012, 0.08) * f; // sternum line
        // Abdominals: six-pack ridges and the centre groove.
        const absZone = sm(1.04, 1.1, y) * (1 - sm(1.3, 1.34, y)) * f;
        d += absZone * mus * (0.006 * Math.max(0, Math.cos((y - 1.1) * 52)) * gauss(ax - 0.035, 0, 0.022, 1) - 0.005 * gauss(ax, 0, 0.008, 1));
        d += 0.004 * gauss(ax - 0.1, y - 1.02, 0.02, 0.05) * f; // iliac crest / obliques
      } else {
        const f = sm(-0.02, -0.08, z);
        d += 0.012 * gauss(ax - 0.085, y - 1.43, 0.04, 0.05) * f; // shoulder blades
        d -= 0.009 * gauss(ax, 0, 0.012, 1) * f * sm(1.0, 1.1, y); // spine groove
        d += 0.008 * gauss(ax - 0.05, y - 1.52, 0.05, 0.035) * f; // trapezius
      }
      d += 0.008 * gauss(ax - 0.17, y - 1.33, 0.02, 0.07); // lats
      return d;
    },
    weights: (x, y) => {
      let w = y < 1.15 ? across(y, 1.03, 0.07, 'hips', 'spine') : across(y, 1.22, 0.08, 'spine', 'chest');
      if (y > 1.5) w = mix(w, { neck: 1 }, sm(1.55, 1.62, y));
      const side = x > 0 ? 'shL' : 'shR';
      const k = sm(0.13 * b, 0.2 * b, Math.abs(x)) * sm(1.38, 1.47, y) * 0.75;
      if (k > 0) w = mix(w, { [side]: 1 }, k);
      return w;
    },
  });

  // ---------- Neck ----------
  const neck = sweep({
    y0: 1.5, y1: 1.73, rings: 14, seg: 24, table: [[1.73, 0.05, 0.05], [1.64, 0.05, 0.054], [1.56, 0.06, 0.06], [1.5, 0.075, 0.07]].map(([y, a, c]) => [y, a * Math.sqrt(b), c * Math.sqrt(b)]),
    cz: -0.005, bones,
    disp: (x, y, z) => (z > 0 ? 0.006 * gauss(Math.abs(x) - 0.03, y - 1.6, 0.012, 0.05) : 0),
    weights: (x, y) => (y < 1.6 ? across(y, 1.555, 0.03, 'chest', 'neck') : across(y, 1.67, 0.03, 'neck', 'head')),
  });

  // ---------- Arms ----------
  const arms = ['L', 'R'].map((side) => {
    const sx = side === 'L' ? 1 : -1;
    const table = [
      [1.57, 0.04, 0.04], [1.51, 0.062, 0.06], [1.45, 0.06, 0.058], [1.39, 0.051, 0.053], [1.33, 0.05, 0.054],
      [1.27, 0.046, 0.049], [1.215, 0.041, 0.043], [1.16, 0.046, 0.046], [1.1, 0.044, 0.042], [1.03, 0.037, 0.034],
      [0.97, 0.031, 0.026], [0.93, 0.029, 0.024],
    ].map(([y, a, c]) => [y, a * b, c * b]);
    return sweep({
      cx: sx * 0.215 * b, y0: 1.57, y1: 0.93, rings: 40, seg: 24, table, bones,
      disp: (x, y, z) => {
        const lx = (x - sx * 0.215 * b) * sx; // + = outer side
        let d = 0;
        d += 0.012 * b * gauss(z / b - 0.05, y - 1.33, 0.025, 0.045); // biceps
        d += 0.008 * b * gauss(z / b + 0.05, y - 1.37, 0.03, 0.05); // triceps
        d += 0.008 * b * gauss(lx / b - 0.05, y - 1.47, 0.03, 0.04); // deltoid
        d += 0.006 * b * gauss(lx / b - 0.03, y - 1.14, 0.03, 0.04); // forearm
        return d;
      },
      weights: (x, y) => {
        if (y > 1.1) return across(y, 1.215, 0.04, 'el' + side, 'sh' + side);
        return across(y, 0.955, 0.02, 'ha' + side, 'el' + side);
      },
    });
  });

  // ---------- Legs: cloth (dhoti) thighs over skin shins ----------
  const thighs = [], shins = [];
  for (const side of ['L', 'R']) {
    const sx = side === 'L' ? 1 : -1;
    const cx = sx * 0.1 * b;
    thighs.push(sweep({
      cx, y0: 1.02, y1: 0.46, rings: 30, seg: 26, bones,
      table: [[1.02, 0.085, 0.09], [0.92, 0.096, 0.098], [0.78, 0.088, 0.09], [0.64, 0.074, 0.076], [0.53, 0.062, 0.064], [0.46, 0.058, 0.06]].map(([y, a, c]) => [y, a * b, c * b]),
      disp: (x, y, z, th) => 0.004 * Math.sin(th * 7 + y * 30) * sm(0.95, 0.6, y), // cloth folds
      weights: (x, y) => (y > 0.9 ? across(y, 0.95, 0.05, 'th' + side, 'hips') : across(y, 0.49, 0.05, 'kn' + side, 'th' + side)),
    }));
    shins.push(sweep({
      cx, y0: 0.54, y1: 0.04, rings: 30, seg: 22, bones,
      table: [[0.54, 0.052, 0.054], [0.49, 0.047, 0.05], [0.43, 0.048, 0.052], [0.36, 0.05, 0.054], [0.27, 0.044, 0.046], [0.18, 0.036, 0.037], [0.1, 0.03, 0.031], [0.04, 0.03, 0.032]].map(([y, a, c]) => [y, a * b, c * b]),
      disp: (x, y, z) => 0.012 * b * gauss(z / b + 0.04, y - 0.36, 0.03, 0.06) + 0.004 * b * gauss(z / b - 0.04, y - 0.47, 0.02, 0.025), // calf, kneecap
      weights: (x, y) => (y > 0.3 ? across(y, 0.49, 0.04, 'kn' + side, 'th' + side) : across(y, 0.07, 0.03, 'ft' + side, 'kn' + side)),
    }));
  }

  const skinGeo = mergeGeometries([torso, neck, ...arms, ...shins], false);
  const clothGeo = mergeGeometries(thighs, false);
  const all = mergeGeometries([skinGeo, clothGeo], true);
  [torso, neck, ...arms, ...shins, ...thighs, skinGeo, clothGeo].forEach((g) => g.dispose());

  const mesh = new THREE.SkinnedMesh(all, [M.skin, M.pants || M.cloth]);
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.userData.owned = true; mesh.userData.keep = true;
  return mesh;
}

// Binds the skinned body once the joint hierarchy is complete and in rest pose.
export function bindBody(mesh, rig) {
  const bones = JOINTS.map((n) => rig[n]);
  mesh.parent.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones), mesh.matrixWorld);
}

// Fitted breastplate (rigid on the chest joint) following the torso's shape.
export function buildCuirass(chest, M, b) {
  const t = [[1.56, 0.15, 0.098], [1.51, 0.2, 0.13], [1.45, 0.2, 0.142], [1.37, 0.188, 0.144], [1.28, 0.17, 0.132], [1.2, 0.155, 0.122]]
    .map(([y, rx, rz]) => [y, rx * b, rz * b]);
  const g = sweep({ y0: 1.2, y1: 1.55, rings: 18, seg: 40, sq: 2.3, table: t, bones: { chest: 0 }, weights: () => ({ chest: 1 }),
    disp: (x, y, z) => (z > 0 ? 0.014 * b * gauss(Math.abs(x) / b - 0.075, y - 1.41, 0.06, 0.05) - 0.006 * gauss(x / b, 0, 0.01, 1) : 0) });
  g.deleteAttribute('skinIndex'); g.deleteAttribute('skinWeight');
  g.translate(0, -Y.chest, 0);
  return add(chest, g, M.gold);
}

// ---------------- Head ----------------
const HC = new THREE.Vector3(0, 0.085, 0); // head centre in head-joint space
const RX = 0.081, RY = 0.115, RZ = 0.099;

function sculpt(ux, uy, uz) {
  let x = ux * RX, y = uy * RY, z = uz * RZ;
  if (uy < 0) {
    const k = sm(0, -1, uy);
    x *= 1 - 0.24 * k * k * (uz > -0.2 ? 1 : 0.6) - 0.06 * k; // jaw taper to chin
    if (uz < 0) z *= 1 - 0.32 * k * sm(0, -0.9, uz); // back of the head meets the neck
  }
  if (uz < 0 && uy > -0.2) z *= 1.04 + 0.04 * sm(-0.2, 0.5, uy); // occiput
  if (uz > 0) z *= 1 - 0.07 * uz * uz; // flatter face plane
  const f = sm(0.25, 0.8, uz);
  const ax = Math.abs(x);
  let d = 0;
  d += 0.009 * gauss(x, y + 0.093, 0.03, 0.016); // chin
  d += 0.007 * gauss(x, y + 0.055, 0.03, 0.022); // mouth muzzle
  d += 0.006 * gauss(ax - 0.048, y + 0.008, 0.018, 0.018); // cheekbones
  d -= 0.012 * gauss(ax - 0.031, y - 0.007, 0.016, 0.011); // eye sockets
  d += 0.006 * gauss(ax - 0.028, y - 0.03, 0.026, 0.007); // brow ridge
  d += 0.004 * gauss(x, y - 0.02, 0.01, 0.02); // glabella
  d -= 0.004 * gauss(ax - 0.062, y - 0.035, 0.012, 0.025) * (1 - f); // temples
  z += d * f;
  x += Math.sign(ux) * 0.007 * gauss(ax - 0.055, y + 0.06, 0.02, 0.022) * sm(-0.3, 0.2, uz); // jaw angle
  return new THREE.Vector3(x + HC.x, y + HC.y, z + HC.z);
}
// Point on the face surface at given head-local x/y (front side).
function facePoint(x, y, out = 0) {
  const nx = (x - HC.x) / RX, ny = (y - HC.y) / RY;
  const nz = Math.sqrt(Math.max(0.0001, 1 - nx * nx - ny * ny));
  const u = new THREE.Vector3(nx, ny, nz).normalize();
  const p = sculpt(u.x, u.y, u.z);
  if (out) p.add(u.multiplyScalar(out));
  return p;
}

function sphereGrid(ws, hs) {
  // Unit sphere directions with uv; pole at +y.
  const dirs = [], uv = [];
  for (let j = 0; j <= hs; j++) {
    const v = j / hs; const phi = v * Math.PI;
    for (let i = 0; i <= ws; i++) {
      const u = i / ws; const th = u * Math.PI * 2;
      dirs.push([-Math.cos(th) * Math.sin(phi), Math.cos(phi), Math.sin(th) * Math.sin(phi)]);
      uv.push(u, 1 - v);
    }
  }
  return { dirs, uv, ws, hs };
}

// Builds a mesh from a sphere grid, mapping each direction through fn and
// keeping only triangles where mask() holds for all three corners.
function gridMesh(grid, fn, mask) {
  const { dirs, uv, ws, hs } = grid;
  const pos = []; const keep = [];
  for (const d of dirs) { const p = fn(d[0], d[1], d[2]); pos.push(p.x, p.y, p.z); keep.push(mask ? mask(d[0], d[1], d[2]) : true); }
  const idx = [];
  for (let j = 0; j < hs; j++) for (let i = 0; i < ws; i++) {
    const a = j * (ws + 1) + i, b = a + 1, c = a + ws + 1, d = c + 1;
    if (keep[a] && keep[b] && keep[c]) idx.push(a, c, b);
    if (keep[b] && keep[c] && keep[d]) idx.push(b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Weld the u seam normals so the back of the head has no visible line.
  const n = g.attributes.normal;
  for (let j = 0; j <= hs; j++) {
    const a = j * (ws + 1), b = a + ws;
    const nx = n.getX(a) + n.getX(b), ny = n.getY(a) + n.getY(b), nz = n.getZ(a) + n.getZ(b);
    const l = Math.hypot(nx, ny, nz) || 1;
    n.setXYZ(a, nx / l, ny / l, nz / l); n.setXYZ(b, nx / l, ny / l, nz / l);
  }
  return g;
}

const cache = {};
const once = (k, f) => cache[k] || (cache[k] = f());

function headGeo() {
  return once('head', () => gridMesh(sphereGrid(72, 54), sculpt));
}

function noseGeo() {
  return once('nose', () => {
    const g = new THREE.SphereGeometry(1, 18, 14);
    const p = g.attributes.position;
    const top = facePoint(0, 0.105, 0), tipY = 0.05;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const t = (1 - y) / 2; // 0 top (bridge) .. 1 bottom (tip/nostrils)
      const w = 0.0055 + 0.012 * Math.pow(t, 1.6);
      const depth = 0.004 + 0.021 * Math.pow(t, 1.25);
      const yy = top.y - 0.012 - t * (top.y - 0.012 - tipY);
      let zz = z > 0 ? z * depth : z * 0.004;
      if (t > 0.85) zz *= 1 - (t - 0.85) * 2.5; // tuck under the tip
      const base = facePoint(0, yy, 0).z - 0.006;
      p.setXYZ(i, x * w, yy, base + zz);
    }
    g.computeVertexNormals();
    return g;
  });
}

function lipGeo(upper) {
  return once('lip' + upper, () => {
    const g = new THREE.CapsuleGeometry(1, 2.4, 4, 10);
    g.rotateZ(Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const t = Math.min(1, Math.abs(x) / 2.2);
      const thick = (upper ? 0.0048 : 0.0058) * (1 - 0.55 * t * t);
      p.setXYZ(i, x * 0.0092, y * thick + (upper ? 0.0012 * (1 - t) * (x === 0 ? 0 : 1) : 0), z * thick * 0.8 - t * t * 0.006);
    }
    g.computeVertexNormals();
    return g;
  });
}

function earGeo() {
  return once('ear', () => {
    const g = new THREE.SphereGeometry(1, 14, 10);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const rim = x > 0 ? 1 : 0.4; // cupped: thick rim, thin inner
      y *= 0.03; z *= 0.019 * (1 + 0.25 * Math.max(0, y / 0.03)); x *= 0.009 * rim;
      if (y < -0.012) z *= 0.75; // lobe
      p.setXYZ(i, x, y, z);
    }
    g.computeVertexNormals();
    return g;
  });
}

// Hair shell over the skull; style decides the coverage. Thickness tapers to the
// skin at the edges so hairlines and beards blend instead of ending in a step.
function hairCover(style, ux, uy, uz) {
  if (style === 'mohawk') return sm(0.3, 0.2, Math.abs(ux)) * sm(-0.3, -0.15, uy) * (1 - sm(0.55, 0.7, uz) * sm(0.62, 0.5, uy));
  const hairline = THREE.MathUtils.lerp(-0.55, 0.46, sm(-0.55, 0.85, uz));
  let c = sm(hairline - 0.04, hairline + 0.2, uy);
  c *= 1 - sm(0.5, 0.68, Math.abs(ux)) * sm(0.15, 0.35, uz) * sm(0.45, 0.3, uy); // temples
  c *= 1 - sm(0.68, 0.82, Math.abs(ux)) * sm(0.38, 0.22, uy) * sm(-0.5, -0.3, uz); // around the ears
  return c;
}
function hairGeo(style) {
  return once('hair' + style, () => gridMesh(sphereGrid(112, 84), (ux, uy, uz) => {
    const p = sculpt(ux, uy, uz);
    const c = hairCover(style, ux, uy, uz);
    const lift = -0.0035 + c * (0.0105 + 0.004 * sm(-0.2, 0.9, uy) + 0.0018 * Math.sin(Math.atan2(uz, ux) * 38 + uy * 6));
    return p.sub(HC).multiplyScalar(1 + lift / 0.1).add(HC);
  }, (ux, uy, uz) => hairCover(style, ux, uy, uz) > 0.001 || uy > 0.2));
}

function beardCover(ux, uy, uz) {
  let c = sm(-0.05, -0.25, uy) * sm(-0.25, 0.0, uz);
  c *= 1 - sm(-0.42, -0.3, uy) * sm(0.62, 0.42, Math.abs(ux)) * sm(0.15, 0.35, uz); // bare upper cheeks
  const x = ux * RX, y = uy * RY;
  c *= 1 - gauss(x, y + 0.054, 0.016, 0.009) * sm(0.4, 0.6, uz); // mouth
  return c;
}
function beardGeo() {
  return once('beard', () => gridMesh(sphereGrid(96, 72), (ux, uy, uz) => {
    const p = sculpt(ux, uy, uz);
    const c = beardCover(ux, uy, uz);
    const thick = -0.003 + c * (0.009 + 0.012 * sm(-0.35, -1, uy) + 0.0015 * Math.sin(ux * 70 + uy * 20));
    return p.sub(HC).multiplyScalar(1 + thick / 0.09).add(HC);
  }, (ux, uy, uz) => beardCover(ux, uy, uz) > 0.001));
}

let hairTex = null;
export function hairTexture() {
  if (hairTex) return hairTex;
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#9a9a9a'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) {
    const px = Math.random() * 256, l = 40 + Math.random() * 120;
    const v = 120 + Math.random() * 135 | 0;
    x.strokeStyle = `rgba(${v},${v},${v},${0.25 + Math.random() * 0.4})`;
    x.lineWidth = 0.6 + Math.random() * 1.4;
    x.beginPath(); x.moveTo(px, Math.random() * 256); x.lineTo(px + (Math.random() - 0.5) * 6, Math.random() * 256 + l); x.stroke();
  }
  hairTex = new THREE.CanvasTexture(c);
  hairTex.wrapS = hairTex.wrapT = THREE.RepeatWrapping; hairTex.repeat.set(3, 1);
  hairTex.colorSpace = THREE.SRGBColorSpace;
  return hairTex;
}

let skinTex = null;
export function skinTexture() {
  if (skinTex) return skinTex;
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#ececec'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    const v = 200 + Math.random() * 55 | 0; const r = 1 + Math.random() * 5;
    x.fillStyle = `rgba(${v},${v - 8},${v - 12},0.18)`;
    x.beginPath(); x.arc(Math.random() * 256, Math.random() * 256, r, 0, 7); x.fill();
  }
  skinTex = new THREE.CanvasTexture(c);
  skinTex.wrapS = skinTex.wrapT = THREE.RepeatWrapping; skinTex.repeat.set(2, 2);
  skinTex.colorSpace = THREE.SRGBColorSpace;
  return skinTex;
}

function add(parent, g, mat, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1], shadow = true) {
  const m = new THREE.Mesh(g, mat);
  m.position.set(...p); m.rotation.set(...r); m.scale.set(...s);
  m.castShadow = shadow; m.receiveShadow = true;
  parent.add(m);
  return m;
}

export function buildHead(head, M, look, rig) {
  add(head, headGeo(), M.skin);
  add(head, noseGeo(), M.skin);
  for (const sx of [-1, 1]) {
    // Nostril wings
    const nw = facePoint(sx * 0.0115, 0.055, -0.004);
    add(head, once('ala', () => new THREE.SphereGeometry(0.0062, 10, 8)), M.skin, [nw.x, nw.y, nw.z], [0, 0, sx * 0.4], [0.8, 0.8, 1]);
    // Ears
    add(head, earGeo(), M.skin, [sx * 0.083, 0.088, -0.006], [0, sx * 0.22, 0], [sx, 1, 1]);
  }
  const ul = facePoint(0, 0.033, 0), ll = facePoint(0, 0.022, 0);
  add(head, lipGeo(1), M.lip, [0, 0.034, ul.z - 0.001]);
  // Lower lip on its own pivot so the mouth can open (effort, pain).
  const jaw = new THREE.Group(); jaw.position.set(0, 0.03, ll.z - 0.012); head.add(jaw); rig.jaw = jaw;
  add(jaw, lipGeo(0), M.lip, [0, 0.0235 - 0.03, 0.01]);

  // Eyes: sclera, iris and pupil, set into the sockets.
  const er = 0.0118;
  const eyes = new THREE.Group(); head.add(eyes);
  const lids = new THREE.Group(); lids.userData.keep = true;
  let ec = null;
  for (const sx of [-1, 1]) {
    const s = facePoint(sx * 0.031, HC.y + 0.006, 0);
    ec = new THREE.Vector3(s.x, s.y, s.z - er * 0.55);
    add(eyes, once('sclera', () => new THREE.SphereGeometry(er, 18, 14)), M.sclera, [ec.x, ec.y, ec.z], [0, 0, 0], [1, 1, 1], false);
    add(eyes, once('iris', () => new THREE.SphereGeometry(er * 1.012, 18, 6, 0, Math.PI * 2, 0, 0.5)), M.iris, [ec.x, ec.y, ec.z], [Math.PI / 2, 0, 0], [1, 1, 1], false);
    add(eyes, once('pupil', () => new THREE.SphereGeometry(er * 1.02, 14, 4, 0, Math.PI * 2, 0, 0.22)), M.pupil, [ec.x, ec.y, ec.z], [Math.PI / 2, 0, 0], [1, 1, 1], false);
    // Lower lid (static) and brow.
    add(head, once('lidLo', () => new THREE.SphereGeometry(er * 1.12, 18, 6, 0, Math.PI * 2, Math.PI - 0.95, 0.95)), M.skin, [ec.x, ec.y, ec.z], [-0.15, 0, 0], [1, 1, 1], false);
    add(lids, once('lidUp', () => new THREE.SphereGeometry(er * 1.14, 18, 8, 0, Math.PI * 2, 0, 1.3)), M.skin, [sx * Math.abs(ec.x), 0, 0], [0, 0, 0], [1, 1, 1], false);
    const bp = facePoint(sx * 0.03, HC.y + 0.026, 0.003);
    const bg = new THREE.Group(); bg.position.set(bp.x, bp.y, bp.z); head.add(bg); (rig.brows ||= []).push(bg); bg.userData.sx = sx;
    add(bg, once('brow', () => {
      const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(-0.022, -0.004, -0.006), new THREE.Vector3(0, 0.003, 0), new THREE.Vector3(0.02, 0.0, -0.008)]);
      const g = new THREE.TubeGeometry(curve, 10, 0.0035, 6, false); g.scale(1, 0.8, 0.6); return g;
    }), M.hair, [0, 0, 0], [0, sx * 0.15, look.stern ? sx * 0.2 : sx * -0.12], [sx, 1, look.stern ? 1.3 : 1], false);
  }
  lids.position.copy(new THREE.Vector3(0, ec.y, ec.z));
  head.add(lids);
  rig.lids = lids;

  // Hair and facial hair.
  const style = look.head;
  if (style !== 'helm') {
    const hair = add(head, hairGeo(style === 'mohawk' ? 'mohawk' : 'cap'), M.hair);
    hair.castShadow = true;
  }
  if (style === 'beard' || look.beard) {
    add(head, beardGeo(), M.hair);
    const mp = facePoint(0, 0.04, 0.004);
    add(head, once('mustache', () => {
      const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(-0.03, -0.02, -0.018), new THREE.Vector3(-0.014, 0, -0.004), new THREE.Vector3(0, 0.002, 0), new THREE.Vector3(0.014, 0, -0.004), new THREE.Vector3(0.03, -0.02, -0.018)]);
      const g = new THREE.TubeGeometry(curve, 16, 0.006, 6, false); g.scale(1, 0.7, 1); return g;
    }), M.hair, [mp.x, mp.y, mp.z]);
  }
  return { eyeCenter: ec };
}

// A closed fist (fingers wrapped around a grip), built in the hand joint's space.
export function buildFist(hand, M, side, b) {
  const sx = side === 'L' ? 1 : -1;
  const s = Math.min(1.15, 0.9 + 0.1 * b);
  const grp = new THREE.Group(); grp.scale.setScalar(s); hand.add(grp);
  add(grp, once('palm', () => {
    const g = new THREE.CapsuleGeometry(0.02, 0.035, 4, 10); g.scale(0.85, 1, 1.75); return g;
  }), M.skin, [sx * 0.006, -0.038, 0.004]);
  const fingerGeo = once('finger', () => new THREE.CapsuleGeometry(0.0085, 0.018, 3, 8));
  const tipGeo = once('fingerTip', () => new THREE.CapsuleGeometry(0.008, 0.012, 3, 8));
  const zs = [0.026, 0.009, -0.008, -0.023];
  zs.forEach((z, i) => {
    const r = i === 3 ? 0.88 : 1;
    // Proximal phalanx: from knuckles across the front of the grip.
    add(grp, fingerGeo, M.skin, [sx * 0.0, -0.077, z], [0, 0, Math.PI / 2], [r, r, r]);
    // Middle/distal: curled back up on the palm side.
    add(grp, tipGeo, M.skin, [-sx * 0.017, -0.064, z * 0.95], [0, 0, sx * 0.35], [r, r, r]);
    // Knuckle
    add(grp, once('knuckle', () => new THREE.SphereGeometry(0.0095, 8, 6)), M.skin, [sx * 0.014, -0.07, z], [0, 0, 0], [r, r, r]);
  });
  // Thumb wraps over the front of the fingers.
  add(grp, once('thumb1', () => new THREE.CapsuleGeometry(0.0095, 0.022, 3, 8)), M.skin, [-sx * 0.012, -0.035, 0.032], [0.5, 0, -sx * 0.5]);
  add(grp, once('thumb2', () => new THREE.CapsuleGeometry(0.0085, 0.014, 3, 8)), M.skin, [-sx * 0.019, -0.058, 0.03], [0.2, 0, sx * 1.1]);
}

// Bare foot with a leather sandal sole and strap.
export function buildFoot(ft, M, b) {
  add(ft, once('foot', () => {
    const g = new THREE.SphereGeometry(1, 24, 14);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const t = (z + 1) / 2; // 0 heel .. 1 toes
      const len = -0.06 + t * 0.235;
      const w = 0.034 + 0.016 * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.6);
      const h = 0.055 * (1 - t * 0.68) + 0.006;
      let yy = -0.045 + (y + 1) * 0.5 * h * 1.5;
      yy = Math.max(yy, -0.046);
      p.setXYZ(i, x * w + (t > 0.6 ? -0.004 : 0), Math.min(yy, 0.03), len);
    }
    g.computeVertexNormals();
    return g;
  }), M.skin, [0, 0, 0], [0, 0, 0], [b, 1, 1]);
  add(ft, once('sole', () => new THREE.BoxGeometry(0.085, 0.012, 0.24)), M.leather, [0, -0.05, 0.055], [0, 0, 0], [b, 1, 1]);
  add(ft, once('sandalStrap', () => new THREE.TorusGeometry(0.036, 0.005, 5, 14)), M.leather, [0, -0.025, 0.09], [Math.PI / 2 - 0.3, 0, 0], [b * 1.1, 1, 0.7]);
}

// Blink and breathing for the face; called from animateCloth.
// Blinking plus simple expressions: `ex.anger` (attacking: brows knit down, eyes narrow,
// teeth-clenched effort) and `ex.pain` (hit: inner brows lift, eyes squeeze, mouth opens).
export function animateFace(model, t, ex) {
  const rig = model.rig, lids = rig.lids;
  if (!lids) return;
  const e = rig.expr ||= { anger: 0, pain: 0 };
  const k = 0.25;
  e.anger += ((ex?.anger || 0) - e.anger) * k; e.pain += ((ex?.pain || 0) - e.pain) * k;
  const seed = rig.blinkSeed ||= Math.random() * 10;
  const cycle = (t + seed) % 4.2;
  const close = cycle < 0.16 ? Math.sin((cycle / 0.16) * Math.PI) : 0;
  lids.rotation.x = -0.12 + Math.max(close * 1.25, e.anger * 0.35 + e.pain * 0.8);
  if (rig.brows) for (const b of rig.brows) {
    const sx = b.userData.sx;
    b.rotation.z = sx * (e.anger * 0.28 - e.pain * 0.3);
    b.position.y = (b.userData.y0 ??= b.position.y) - e.anger * 0.0035 + e.pain * 0.003;
  }
  if (rig.jaw) rig.jaw.rotation.x = Math.max(e.pain * 0.35 + e.anger * 0.12, (ex?.roar || 0) * 0.5) + Math.max(0, Math.sin(t * 1.7)) * 0.015;
}
