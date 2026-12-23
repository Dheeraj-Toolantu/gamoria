// Smart battlefield conversion: real-world features (br_geo.js) -> a playable fantasy map.
// Deterministic for a given feature set, options and seed, so every player in an online match
// builds the same battlefield. Steps:
//   1. rasterise roads, rivers and land use onto a grid (zones, roads, bridges, water)
//   2. height field: gentle noise, hills raised under fortresses, river beds below the water line
//   3. points of interest from the conversion catalogue (br_rules.js FEATURES), with fictional names
//   4. structures, villages along lanes, bazaar stalls, forges, forests, road milestones and gates
//   5. loot spots by risk, landing spots, vault tunnels, safe-zone stages
//   6. validation (section 10.3) with automatic repair; failing maps are regenerated or rejected
import { makeRng } from './net.js';
import { FEATURE, THEMES, VALIDATION } from './br_rules.js';
import { planHome, WALL_H } from './br_house.js';
import { placeVehicles } from './br_vehicles.js';

export const Z = { FIELD: 0, FOREST: 1, BAZAAR: 2, FORGE: 3, WATER: 4, COLOSSEUM: 5, SANCT: 6, EXCLUDED: 7, VILLAGE: 8 };
export const RD = { NONE: 0, LOCAL: 1, ARTERIAL: 2, HIGHWAY: 3, BRIDGE: 4 };
const ROAD_W = { local: 3.8, arterial: 6.5, highway: 9.5 };
const ROAD_CODE = { local: RD.LOCAL, arterial: RD.ARTERIAL, highway: RD.HIGHWAY };
const POI_LIMIT = { railway: 4, metro: 6, hospital: 6, school: 8, fuel: 6, stadium: 2, hill: 5, worship: 10, park: 8, commercial: 6, industrial: 5, water: 4, ruins: 14 };
const POI_MERGE = { railway: 120, metro: 90, hospital: 110, school: 90, fuel: 90, stadium: 150, hill: 120, worship: 70 };
const LOOT_COUNT = { railway: 12, metro: 9, hospital: 7, school: 6, fuel: 6, stadium: 10, hill: 8, park: 6, commercial: 8, industrial: 6, water: 3, ruins: 6, worship: 0 };
export const DECK_Y = 1.7;
export const WADE = -0.7; // ground below this height is deep water (swimming)

// ------------------------------------------------------------------ noise
function valueNoise(seed) {
  const R = makeRng(seed), P = new Float32Array(512); for (let i = 0; i < 512; i++) P[i] = R();
  const h = (x, z) => P[(x * 73 + z * 151) & 511];
  const s = (t) => t * t * (3 - 2 * t);
  const n = (x, z) => { const xi = Math.floor(x), zi = Math.floor(z), fx = s(x - xi), fz = s(z - zi); const a = h(xi, zi), b = h(xi + 1, zi), c = h(xi, zi + 1), d = h(xi + 1, zi + 1); return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz; };
  return (x, z) => n(x, z) * 0.55 + n(x * 2.1 + 5, z * 2.1 + 9) * 0.3 + n(x * 4.3 + 1, z * 4.3 + 3) * 0.15;
}
const smooth = (a, b, t) => { const k = Math.min(1, Math.max(0, (t - a) / (b - a))); return k * k * (3 - 2 * k); };

// ------------------------------------------------------------------ the map
export class BRMap {
  constructor(W, cell) {
    this.W = W; this.cell = cell; this.N = Math.round(W / cell); const n = this.N * this.N;
    this.zone = new Uint8Array(n); this.road = new Uint8Array(n); this.block = new Uint8Array(n);
    this.h = new Float32Array(n); this.comp = new Int32Array(n); this.home = new Uint8Array(n);
    this.pois = []; this.structures = []; this.trees = []; this.props = []; this.loot = []; this.spawns = [];
    this.roads = []; this.rivers = []; this.bridges = []; this.fords = []; this.tunnels = []; this.zones = []; this.objectives = [];
  }
  ci(x) { return Math.floor((x + this.W / 2) / this.cell); }
  idx(x, z) { const i = this.ci(x), j = this.ci(z); return i < 0 || j < 0 || i >= this.N || j >= this.N ? -1 : j * this.N + i; }
  cx(i) { return (i + 0.5) * this.cell - this.W / 2; }
  inBounds(x, z) { const h = this.W / 2 - 2; return x > -h && x < h && z > -h && z < h; }
  // Terrain height (bilinear between cell centres). Bridges lift the walking surface to the deck.
  terrain(x, z) {
    const N = this.N, u = (x + this.W / 2) / this.cell - 0.5, v = (z + this.W / 2) / this.cell - 0.5;
    const i = Math.max(0, Math.min(N - 2, Math.floor(u))), j = Math.max(0, Math.min(N - 2, Math.floor(v)));
    const fx = Math.min(1, Math.max(0, u - i)), fz = Math.min(1, Math.max(0, v - j)), H = this.h, k = j * N + i;
    return (H[k] * (1 - fx) + H[k + 1] * fx) * (1 - fz) + (H[k + N] * (1 - fx) + H[k + N + 1] * fx) * fz;
  }
  ground(x, z) { const t = this.terrain(x, z); const k = this.idx(x, z); return k >= 0 && this.road[k] === RD.BRIDGE ? Math.max(t, DECK_Y) : t; }
  deep(x, z) { const k = this.idx(x, z); if (k >= 0 && this.road[k] === RD.BRIDGE) return false; return this.terrain(x, z) < WADE; }
  zoneAt(x, z) { const k = this.idx(x, z); return k < 0 ? Z.EXCLUDED : this.zone[k]; }
  // Walkable on foot without swimming (used by validation and bots).
  landCell(k) { return !this.block[k] && this.zone[k] !== Z.EXCLUDED && (this.road[k] === RD.BRIDGE || this.h[k] >= WADE); }
  passCell(k) { return !this.block[k] && this.zone[k] !== Z.EXCLUDED; }
}

// ------------------------------------------------------------------ rasterisers
function fillPoly(map, ring, code, layer, skip) {
  const N = map.N, W2 = map.W / 2, c = map.cell, n = ring.length / 2;
  let zmin = Infinity, zmax = -Infinity;
  for (let i = 0; i < n; i++) { zmin = Math.min(zmin, ring[i * 2 + 1]); zmax = Math.max(zmax, ring[i * 2 + 1]); }
  const j0 = Math.max(0, Math.floor((zmin + W2) / c)), j1 = Math.min(N - 1, Math.floor((zmax + W2) / c));
  const xs = []; let count = 0;
  for (let j = j0; j <= j1; j++) {
    const z = map.cx(j); xs.length = 0;
    for (let i = 0, k = n - 1; i < n; k = i++) {
      const zi = ring[i * 2 + 1], zk = ring[k * 2 + 1];
      if ((zi > z) !== (zk > z)) xs.push(ring[i * 2] + (z - zi) / (zk - zi) * (ring[k * 2] - ring[i * 2]));
    }
    xs.sort((a, b) => a - b);
    for (let q = 0; q + 1 < xs.length; q += 2) {
      const i0 = Math.max(0, Math.ceil((xs[q] + W2) / c - 0.5)), i1 = Math.min(N - 1, Math.floor((xs[q + 1] + W2) / c - 0.5));
      for (let i = i0; i <= i1; i++) { const k = j * N + i; if (skip && skip(k)) continue; layer[k] = code; count++; }
    }
  }
  return count;
}
function stampLine(map, pts, r, fn) {
  const N = map.N, W2 = map.W / 2, c = map.cell;
  for (let p = 0; p + 3 < pts.length; p += 2) {
    const ax = pts[p], az = pts[p + 1], bx = pts[p + 2], bz = pts[p + 3];
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - r + W2) / c)), i1 = Math.min(N - 1, Math.floor((Math.max(ax, bx) + r + W2) / c));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz) - r + W2) / c)), j1 = Math.min(N - 1, Math.floor((Math.max(az, bz) + r + W2) / c));
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = map.cx(i), z = map.cx(j); let t = ((x - ax) * dx + (z - az) * dz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = ax + dx * t - x, ez = az + dz * t - z;
      if (ex * ex + ez * ez <= r * r) fn(j * N + i);
    }
  }
}
// Oriented box footprint -> occupied cells.
function boxCells(map, s, pad, fn) {
  const c = Math.cos(s.rot), sn = Math.sin(s.rot), hw = s.w / 2 + pad, hd = s.d / 2 + pad, R = Math.hypot(hw, hd);
  const N = map.N, W2 = map.W / 2, cs = map.cell;
  const i0 = Math.max(0, Math.floor((s.x - R + W2) / cs)), i1 = Math.min(N - 1, Math.floor((s.x + R + W2) / cs));
  const j0 = Math.max(0, Math.floor((s.z - R + W2) / cs)), j1 = Math.min(N - 1, Math.floor((s.z + R + W2) / cs));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const dx = map.cx(i) - s.x, dz = map.cx(j) - s.z;
    const lx = dx * c - dz * sn, lz = dx * sn + dz * c;
    if (Math.abs(lx) <= hw && Math.abs(lz) <= hd) fn(j * N + i);
  }
}

// ------------------------------------------------------------------ generator
export function generateMap(features, opts, qualityName = 'high', seed = 1) {
  const t0 = performance.now();
  let attempt = 0, map, report;
  for (; attempt <= VALIDATION.maxRegenerations; attempt++) {
    map = buildOnce(features, opts, qualityName, seed + attempt * 7919);
    report = validate(map, opts, qualityName, seed + attempt * 7919);
    report.attempt = attempt;
    if (report.status !== 'fail' || report.fatal) break;
  }
  if (report.status === 'fail') report.status = 'rejected';
  if (opts.vehicles !== false) map.vehicles = placeVehicles(map, map.seed, qualityName); else map.vehicles = [];
  report.ms = Math.round(performance.now() - t0);
  map.report = report;
  return map;
}

function buildOnce(F, opts, qualityName, seed) {
  const R = makeRng(seed), rr = (a, b) => a + R() * (b - a);
  const s = opts.scale, W = Math.round(F.sizeM * s), map = new BRMap(W, 4);
  map.seed = seed; map.source = F.source; map.theme = THEMES[opts.theme] ? opts.theme : 'itihasa'; map.opts = opts;
  const TH = THEMES[map.theme], on = (k) => opts.enabled?.[k] !== false;
  const N = map.N, sc = (pts) => pts.map((v) => v * s);
  const H2 = W / 2;

  // Real names, in battlefield units: shown on the maps and the location strip.
  const NM = F.names || { roads: [], places: [] };
  map.labels = {
    roads: NM.roads.map((r) => ({ n: r.n, cls: r.cls, segs: r.segs.map(sc) })),
    places: NM.places.map((p) => ({ n: p.n, k: p.k, x: p.x * s, z: p.z * s })).filter((p) => Math.abs(p.x) < H2 && Math.abs(p.z) < H2),
  };

  // 1. land use (later layers win), water, roads
  for (const a of F.areas) {
    const code = { park: Z.FOREST, commercial: Z.BAZAAR, industrial: Z.FORGE }[a.cls];
    if (code !== undefined && on(a.cls)) fillPoly(map, sc(a.ring), code, map.zone);
  }
  // Shops without a mapped commercial area: dense clusters become bazaars.
  if (on('commercial')) {
    const shops = F.points.filter((p) => p.cls === 'shop').map((p) => [p.x * s, p.z * s]);
    const used = new Uint8Array(shops.length);
    for (let i = 0; i < shops.length; i++) {
      if (used[i]) continue; const near = [];
      for (let k = 0; k < shops.length; k++) if (!used[k] && Math.hypot(shops[k][0] - shops[i][0], shops[k][1] - shops[i][1]) < 34) near.push(k);
      if (near.length >= 5) {
        let x = 0, z = 0; near.forEach((k) => { used[k] = 1; x += shops[k][0]; z += shops[k][1]; }); x /= near.length; z /= near.length;
        const r = 14 + Math.min(26, near.length * 1.4), ring = []; for (let q = 0; q < 10; q++) { const a = q / 10 * Math.PI * 2; ring.push(x + Math.cos(a) * r, z + Math.sin(a) * r * 0.8); }
        fillPoly(map, ring, Z.BAZAAR, map.zone, (k) => map.zone[k] !== Z.FIELD);
      }
    }
  }
  const waterOn = on('water');
  for (const a of F.areas) if (a.cls === 'water') fillPoly(map, sc(a.ring), Z.WATER, map.zone);
  for (const r of F.rivers) { const w = Math.max(3, r.w * s * 1.25); const pts = sc(r.pts); map.rivers.push({ w, pts }); stampLine(map, pts, w / 2, (k) => { map.zone[k] = Z.WATER; }); }
  if (!waterOn) for (let k = 0; k < N * N; k++) if (map.zone[k] === Z.WATER) map.zone[k] = Z.FIELD; // water as plain land when disabled
  for (const rd of F.roads) {
    if (rd.tunnel || !on(rd.cls)) continue;
    const pts = sc(rd.pts), w = ROAD_W[rd.cls], code = ROAD_CODE[rd.cls];
    map.roads.push({ cls: rd.cls, pts, w });
    stampLine(map, pts, w / 2, (k) => { if (map.zone[k] === Z.WATER) { if (on('bridge')) map.road[k] = RD.BRIDGE; } else if (map.road[k] < code || map.road[k] === RD.BRIDGE) map.road[k] = map.road[k] === RD.BRIDGE ? RD.BRIDGE : code; });
  }

  // 2. height field: the real ground (elevation tiles) where we have it, shaped into natural
  // landforms: rolling hills, ridges and valleys, a mountain rim at the edge of the world, and
  // gentle banks down to the water. Towns and roads are kept walkable.
  const noise = valueNoise(seed ^ 0x9e37), noise2 = valueNoise(seed ^ 0x51ed), noise3 = valueNoise(seed ^ 0x2b79);
  const dist = waterDistance(map, 7);
  const E = F.elev && F.elev.h?.length === F.elev.n * F.elev.n ? F.elev : null;
  let realAt = null, realRange = 0;
  if (E) {
    const sorted = E.h.slice().sort((a, b) => a - b), lowRef = sorted[Math.floor(sorted.length * 0.12)], n1 = E.n - 1;
    realRange = sorted[Math.floor(sorted.length * 0.97)] - lowRef;
    // Real relief keeps its shape but is scaled to fit the battlefield: 5 km of land is drawn on
    // 2 km, so a little exaggeration for gentle places and a cap for mountain towns.
    const amp = Math.min(48, Math.max(0, realRange) * s * 1.4), lift = amp / Math.max(1, realRange);
    realAt = (x, z) => {
      const u = Math.min(n1, Math.max(0, (x / s / E.size + 0.5) * n1)), v = Math.min(n1, Math.max(0, (z / s / E.size + 0.5) * n1));
      const i0 = Math.min(n1 - 1, Math.floor(u)), j0 = Math.min(n1 - 1, Math.floor(v)), fx = u - i0, fz = v - j0, H = E.h;
      const e = (H[j0 * E.n + i0] * (1 - fx) + H[j0 * E.n + i0 + 1] * fx) * (1 - fz) + (H[(j0 + 1) * E.n + i0] * (1 - fx) + H[(j0 + 1) * E.n + i0 + 1] * fx) * fz;
      const r = Math.max(0, e - lowRef) * lift; return r > amp ? amp + 8 * Math.tanh((r - amp) / 8) : r; // peaks above the 97th percentile are softened, not clipped
    };
  }
  map.relief = { real: !!E, realRangeM: Math.round(realRange) };
  const natK = E ? Math.min(1, Math.max(0.3, 1 - realRange / 30)) : 1; // flat real places still get natural ground
  const flatten = { [Z.BAZAAR]: 0.35, [Z.FORGE]: 0.35, [Z.COLOSSEUM]: 0.15, [Z.VILLAGE]: 0.6, [Z.SANCT]: 0.55 };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i, x = map.cx(i), z = map.cx(j);
    let h;
    if (map.zone[k] === Z.WATER) h = -2.6 - noise(x / 40, z / 40) * 0.8;
    else {
      const rolling = (noise(x / 260, z / 260) - 0.45) * 9;                          // broad hills and hollows
      const r1 = 1 - Math.abs(noise2(x / 110, z / 110) * 2 - 1), ridge = r1 * r1 * r1 * 7; // sharp ridgelines
      const bumps = (noise3(x / 38, z / 38) - 0.5) * 1.4;                              // small undulation
      let nat = (rolling + ridge * smooth(0.35, 0.7, noise(x / 500 + 7, z / 500 + 3)) + bumps) * natK * (flatten[map.zone[k]] ?? 1);
      const edge = H2 - Math.max(Math.abs(x), Math.abs(z)); // mountains rise at the edge of the world
      if (edge < 170) { const t = 1 - edge / 170; nat += t * t * (14 + noise2(x / 90, z / 90) * 26) * (0.6 + 0.4 * r1); }
      h = 1.2 + Math.max(-0.6, nat) + (realAt ? realAt(x, z) : 0);
      h = 0.35 + (h - 0.35) * smooth(0, 7, dist[k]); // banks slope down to the water
      if (map.road[k] && map.road[k] !== RD.BRIDGE) h = h * 0.92 + 0.08;
    }
    map.h[k] = h;
  }
  // Two smoothing passes over land so slopes stay walkable (elevation data is coarse and steppy).
  for (let pass = 0; pass < 2; pass++) {
    const src = map.h.slice();
    for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
      const k = j * N + i; if (map.zone[k] === Z.WATER) continue;
      let a = 0, c = 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const q = k + dj * N + di; if (map.zone[q] === Z.WATER) continue; a += src[q]; c++; }
      map.h[k] = Math.max(0.35, a / c);
    }
  }
  // Narrow streams are shallow enough to wade.
  for (const r of map.rivers) if (r.w <= 5) stampLine(map, r.pts, r.w / 2, (k) => { map.h[k] = Math.max(map.h[k], -0.45); });

  // 3. points of interest
  const usedNames = new Set();
  const nameFor = (cat) => {
    for (let t = 0; t < 40; t++) { const n = `${TH.prefixes[Math.floor(R() * TH.prefixes.length)]} ${TH.names[cat]}`; if (!usedNames.has(n)) { usedNames.add(n); return n; } }
    const n = `${TH.names[cat]} ${usedNames.size + 1}`; usedNames.add(n); return n;
  };
  const addPoi = (cat, x, z, r, extra = {}) => {
    if (!map.inBounds(x, z)) return null;
    const near = Math.hypot(x, z) < W * 0.22 ? 1 : 0; // contested centre: a bit riskier
    const p = { id: map.pois.length, cat, x, z, r, name: nameFor(cat), risk: Math.min(5, (FEATURE[cat]?.risk ?? 2) + near), ...extra };
    map.pois.push(p); return p;
  };
  const byCat = {};
  for (const p of F.points) {
    if (p.cls === 'shop' || !on(p.cls)) continue;
    const x = p.x * s, z = p.z * s; if (!map.inBounds(x, z)) continue;
    const L = (byCat[p.cls] ||= []);
    if (L.some((q) => Math.hypot(q.x - x, q.z - z) < POI_MERGE[p.cls] * s * 2.5)) continue;
    L.push({ x, z, size: (p.size || 0) * s, real: p.name });
  }
  for (const cat of Object.keys(byCat)) {
    const L = byCat[cat].sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z)); // keep the most central ones
    const lim = POI_LIMIT[cat] ?? 6, pick = [];
    // spread: greedily take points far from those already taken
    while (pick.length < lim && L.length) {
      let best = 0, bd = -1;
      for (let i = 0; i < L.length; i++) { const d = pick.length ? Math.min(...pick.map((q) => Math.hypot(q.x - L[i].x, q.z - L[i].z))) : 1e9 - i; if (d > bd) { bd = d; best = i; } }
      pick.push(L.splice(best, 1)[0]);
    }
    for (const q of pick) {
      const r = { railway: 22, metro: 12, hospital: 14, school: 18, fuel: 13, stadium: 34, hill: 30, worship: Math.max(12, Math.min(26, q.size / 2)) }[cat] ?? 15;
      let x = q.x, z = q.z;
      // keep landmarks out of rivers and off major roads
      const spot = findLand(map, x, z, r * 0.6, 60); if (!spot) continue; [x, z] = spot;
      addPoi(cat, x, z, r, q.real ? { real: q.real } : {});
    }
  }
  // Zone landmarks (forest groves, bazaars, forges, spirit pools) from connected regions.
  for (const [code, cat, min] of [[Z.FOREST, 'park', 60], [Z.BAZAAR, 'commercial', 30], [Z.FORGE, 'industrial', 40], [Z.WATER, 'water', 120]]) {
    if (!on(cat)) continue;
    const regs = regions(map, (k) => map.zone[k] === code).filter((r) => r.cells.length >= min).sort((a, b) => b.cells.length - a.cells.length).slice(0, POI_LIMIT[cat]);
    for (const rg of regs) {
      let x = rg.cx, z = rg.cz;
      if (cat === 'water') { const sh = shoreNear(map, x, z); if (!sh) continue; [x, z] = sh; }
      else { const k = rg.cells.reduce((b, c) => (Math.hypot(map.cx(c % N) - x, map.cx((c / N) | 0) - z) < Math.hypot(map.cx(b % N) - x, map.cx((b / N) | 0) - z) ? c : b), rg.cells[0]); x = map.cx(k % N); z = map.cx((k / N) | 0); }
      if (map.pois.some((p) => Math.hypot(p.x - x, p.z - z) < 30)) continue;
      addPoi(cat, x, z, cat === 'water' ? 10 : Math.min(30, 8 + Math.sqrt(rg.cells.length) * 1.2), { region: rg.cells.length });
    }
  }
  // Hills raise the ground (fortress on top, gentle slopes on every side).
  for (const p of map.pois) if (p.cat === 'hill') {
    const Hh = 11 + R() * 5, Rr = 70;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const d = Math.hypot(map.cx(i) - p.x, map.cx(j) - p.z); if (d > Rr) continue;
      const k = j * N + i; if (map.zone[k] === Z.WATER) continue;
      const t = d / Rr; map.h[k] += Hh * (t < 0.28 ? 1 : 1 - smooth(0.28, 1, t));
    }
    p.top = map.terrain(p.x, p.z);
  }
  // Fill empty quarters with forgotten ruins so loot covers the whole map.
  if (on('ruins') !== false) {
    const G = 7, step = W / G;
    for (let a = 0; a < G; a++) for (let b = 0; b < G; b++) {
      const cx = -H2 + (a + 0.5) * step, cz = -H2 + (b + 0.5) * step;
      if (map.pois.some((p) => Math.abs(p.x - cx) < step * 0.55 && Math.abs(p.z - cz) < step * 0.55)) continue;
      if (R() < 0.3) continue;
      const spot = findLand(map, cx + rr(-step * 0.3, step * 0.3), cz + rr(-step * 0.3, step * 0.3), 4, 40, true); if (!spot) continue;
      if (map.pois.filter((p) => p.cat === 'ruins').length >= POI_LIMIT.ruins) break;
      addPoi('ruins', spot[0], spot[1], 14);
    }
  }
  // Sanctuaries: neutral by default, or removed from the play area.
  for (const p of map.pois) if (p.cat === 'worship') {
    p.neutral = opts.sanctuary !== 'exclude'; p.excluded = opts.sanctuary === 'exclude';
    const ring = []; for (let q = 0; q < 14; q++) { const a = q / 14 * Math.PI * 2; ring.push(p.x + Math.cos(a) * p.r, p.z + Math.sin(a) * p.r); }
    fillPoly(map, ring, p.excluded ? Z.EXCLUDED : Z.SANCT, map.zone, (k) => map.zone[k] === Z.WATER);
  }
  for (const p of map.pois) if (p.cat === 'stadium') {
    const ring = []; for (let q = 0; q < 16; q++) { const a = q / 16 * Math.PI * 2; ring.push(p.x + Math.cos(a) * p.r, p.z + Math.sin(a) * p.r); }
    fillPoly(map, ring, Z.COLOSSEUM, map.zone, (k) => map.zone[k] === Z.WATER);
  }

  // 4. structures
  const S = map.structures;
  const addS = (o) => { const st = { solid: true, rot: 0, h: 4, ...o }; let clash = false; if (st.solid && !st.force) boxCells(map, st, 0.5, (k) => { if (map.block[k] || map.home[k] || map.road[k] || map.h[k] < WADE) clash = true; }); if (clash) return null; S.push(st); if (st.solid) boxCells(map, st, 0, (k) => { map.block[k] = 1; }); return st; };
  const ring = (p, n, rad, w, d, h, k, gaps = [], extra = {}) => { for (let q = 0; q < n; q++) { if (gaps.includes(q)) continue; const a = q / n * Math.PI * 2; addS({ k, x: p.x + Math.cos(a) * rad, z: p.z + Math.sin(a) * rad, w, d, h, rot: -a + Math.PI / 2, poi: p.id, force: true, ...extra }); } };
  const obj = (p, type, x, z, extra = {}) => { const o = { id: map.objectives.length, poi: p.id, type, x, z, ...extra }; map.objectives.push(o); return o; };
  for (const p of map.pois) {
    const rot = R() * Math.PI * 2, at = (dx, dz) => [p.x + dx * Math.cos(rot) - dz * Math.sin(rot), p.z + dx * Math.sin(rot) + dz * Math.cos(rot)];
    const put = (k, dx, dz, w, d, h, extra = {}) => { const [x, z] = at(dx, dz); return addS({ k, x, z, w, d, h, rot: -rot, poi: p.id, ...extra }); };
    p.rot = rot;
    switch (p.cat) {
      case 'railway': // warrior armoury: long pillared hall, weapon racks, training yard
        put('hall', 0, -8, 26, 9, 7); put('rack', -8, 3, 3, 1, 2, { solid: false }); put('rack', 0, 4, 3, 1, 2, { solid: false }); put('rack', 8, 3, 3, 1, 2, { solid: false });
        put('banner', -14, 4, 1, 1, 6, { solid: false }); put('banner', 14, 4, 1, 1, 6, { solid: false });
        obj(p, 'armoury', ...at(0, 2)); break;
      case 'metro': // underground vault entrance
        put('vault', 0, 0, 9, 7, 3.2); obj(p, 'vault', ...at(0, 5.5)); break;
      case 'hospital': // healing cave: rock mound with a glowing mouth; heals warriors resting in front
        put('cave', 0, -4, 14, 10, 7); put('lamp', -5, 3, 1, 1, 2, { solid: false }); put('lamp', 5, 3, 1, 1, 2, { solid: false });
        obj(p, 'heal', ...at(0, 3.5), { r: 5 }); break;
      case 'school': // gurukul: open pavilion, training dummies, scroll altar
        put('pavilion', 0, 0, 12, 12, 5, { solid: false });
        for (const [dx, dz] of [[-5.5, -5.5], [5.5, -5.5], [-5.5, 5.5], [5.5, 5.5]]) put('pillar', dx, dz, 0.9, 0.9, 5);
        for (let q = 0; q < 4; q++) put('dummy', -9 + q * 6, 12, 0.8, 0.8, 2.2);
        obj(p, 'trial', ...at(0, 12), { r: 10 }); obj(p, 'altar', ...at(0, 0)); break;
      case 'fuel': // agni shrine: fire temple with braziers (risk/reward: flames flare at intervals)
        put('shrine', 0, -3, 8, 8, 9); for (const dx of [-6, 6]) put('brazier', dx, 4, 1.4, 1.4, 2.2);
        obj(p, 'agni', ...at(0, 3), { r: 7 }); break;
      case 'stadium': // colosseum: ring of walls with four gates and a guardian
        ring(p, 24, p.r, 9.5, 2.2, 8, 'colwall', [0, 6, 12, 18]); obj(p, 'boss', p.x, p.z, { required: true }); break;
      case 'hill': // fortress: walls with three gates, a central watchtower lookout
        ring(p, 16, 22, 9.4, 1.8, 4.5, 'fwall', [0, 5, 11], { y: p.top }); put('tower', 0, 0, 6, 6, 14, { y: p.top });
        obj(p, 'lookout', ...at(0, 5), { r: 4, required: true }); break;
      case 'worship': // sanctuary: low stone fence with openings, a lore stone and a great tree
        if (!p.excluded) { ring(p, 14, p.r, p.r * 0.38, 0.6, 1.1, 'fence', [0, 4, 7, 11], { solid: false }); put('lorestone', 0, 0, 1.6, 1, 2.4); put('banyan', 4, -4, 2, 2, 9); obj(p, 'lore', p.x, p.z, { r: 4 }); }
        break;
      case 'ruins': for (let q = 0; q < 5; q++) put('ruin', rr(-9, 9), rr(-9, 9), rr(3, 7), 1.2, rr(1.5, 4), { rot: -rot + rr(-0.4, 0.4) }); break;
      case 'park': obj(p, 'herbs', p.x, p.z, { r: 6 }); break;
      case 'commercial': put('trader', 0, 0, 5, 4, 3.4); obj(p, 'trade', ...at(0, 3.5), { r: 4 }); break;
      case 'industrial': put('forgehall', 0, -5, 14, 10, 7); put('anvil', 0, 4, 1.4, 0.8, 1); obj(p, 'forge', ...at(0, 5.5), { r: 4 }); break;
      case 'water': put('pooldais', 0, 0, 3, 3, 1.2, { solid: false }); obj(p, 'pool', p.x, p.z, { r: 6 }); break;
    }
  }
  // Vault tunnels: pair each underground vault with its nearest unpaired one.
  const vaults = map.objectives.filter((o) => o.type === 'vault'), paired = new Set();
  for (const v of vaults) { if (paired.has(v.id)) continue; let best = null, bd = Infinity; for (const u of vaults) if (u !== v && !paired.has(u.id)) { const d = Math.hypot(u.x - v.x, u.z - v.z); if (d < bd) { bd = d; best = u; } } if (best) { paired.add(v.id); paired.add(best.id); map.tunnels.push([v.id, best.id]); } }

  // Bazaar stalls, forge halls and village houses along the lanes.
  const zoneFill = (code, step, make) => { for (let z = -H2 + step / 2; z < H2; z += step) for (let x = -H2 + step / 2; x < H2; x += step) { const px = x + rr(-step * 0.3, step * 0.3), pz = z + rr(-step * 0.3, step * 0.3); const k = map.idx(px, pz); if (k >= 0 && map.zone[k] === code && !map.road[k]) make(px, pz); } };
  // Walk-in houses: rooms, doors, furniture and loot inside (see br_house.js). The footprint is not
  // blocked (players walk in); its walls are collision boxes of their own.
  let homeSeq = 0;
  const addHome = (o) => {
    const st = { k: 'house', solid: false, walk: true, h: WALL_H, ...o }; let clash = false;
    if (Math.max(Math.abs(st.x), Math.abs(st.z)) > H2 - 14) return null; // never against the world's edge
    boxCells(map, st, 1.2, (k) => { if (map.block[k] || map.home[k] || map.road[k] || map.h[k] < WADE + 0.3 || map.zone[k] === Z.WATER) clash = true; });
    if (clash) return null;
    const plan = planHome(R, st.w, st.d, st.side || 1, !!st.big); Object.assign(st, plan);
    // A level plot: flatten the ground under the house so floors sit true.
    const base = map.terrain(st.x, st.z); boxCells(map, st, 4, (k) => { map.h[k] = base; });
    boxCells(map, st, 2.2, (k) => { map.home[k] = 1; }); // keeps stalls, trees and rocks off the doorsteps
    const c = Math.cos(st.rot), sn = Math.sin(st.rot), W = (lx, lz) => [st.x + lx * c + lz * sn, st.z - lx * sn + lz * c];
    st.walls = st.pieces.map((p) => { const [x, z] = W(p.x, p.z); return { x, z, w: p.w, d: p.d, h: WALL_H, rot: st.rot }; })
      .concat(st.furn.filter((f) => f.solid).map((f) => { const [x, z] = W(f.x, f.z); return { x, z, w: f.w, d: f.d, h: f.h, rot: st.rot, furn: true }; }));
    st.hid = ++homeSeq; for (const l of st.loot) { const [x, z] = W(l.x, l.z); map.loot.push({ x, z, pool: 'house', risk: st.big ? 2 : 1, hid: st.hid }); }
    S.push(st); return st;
  };
  zoneFill(Z.BAZAAR, 13, (x, z) => { const r = R(); if (r < 0.62) addS({ k: 'stall', x, z, w: 4.5, d: 3.5, h: 3, rot: rr(0, 3.14), solid: true }); else if (r < 0.8) addHome({ x, z, w: rr(12, 14), d: rr(10.5, 12), rot: Math.round(rr(0, 3.14) / (Math.PI / 2)) * Math.PI / 2, big: true, style: 'haveli', side: R() < 0.5 ? 1 : -1 }); });
  zoneFill(Z.FORGE, 26, (x, z) => { if (R() < 0.7) addS({ k: R() < 0.6 ? 'forgehall' : 'kiln', x, z, w: 12, d: 9, h: 6, rot: rr(0, 3.14) }); });
  for (const rd of map.roads) if (rd.cls === 'local') walkLine(rd.pts, 15, (x, z, dx, dz) => {
    for (const side of [-1, 1]) {
      if (R() > 0.5) continue;
      const D = rr(7.6, 9.6), W = R() < 0.25 ? rr(7, 8.2) : rr(8.8, 11.5);
      const off = rd.w / 2 + D / 2 + 2.2, hx = x - dz * off * side, hz = z + dx * off * side, k = map.idx(hx, hz);
      if (k < 0 || (map.zone[k] !== Z.FIELD && map.zone[k] !== Z.VILLAGE)) continue;
      const st = addHome({ x: hx, z: hz, w: W, d: D, rot: -Math.atan2(dz, dx), side, style: R() < 0.55 ? 'tile' : 'flat' });
      if (st) { boxCells(map, st, 3, (kk) => { if (map.zone[kk] === Z.FIELD) map.zone[kk] = Z.VILLAGE; }); if (R() < 0.3) map.loot.push({ x: x - dz * (rd.w / 2 + 1.2) * side, z: z + dx * (rd.w / 2 + 1.2) * side, pool: 'village', risk: 1 }); }
    }
  });
  // Milestones, lamps and torana gates along the royal roads.
  for (const rd of map.roads) if (rd.cls !== 'local') {
    let n = 0;
    walkLine(rd.pts, 64, (x, z, dx, dz) => {
      n++; const off = rd.w / 2 + 1.2;
      if (n % 6 === 3 && map.idx(x, z) >= 0 && map.road[map.idx(x, z)] !== RD.BRIDGE) { // gate across the road: two pillars and a lintel
        const st = addS({ k: 'arch', x, z, w: rd.w + 4, d: 1.6, h: 7.5, rot: -Math.atan2(dz, dx) + Math.PI / 2, solid: false });
        if (st) for (const sd of [-1, 1]) addS({ k: 'pillarc', x: x - dz * (rd.w / 2 + 1.2) * sd, z: z + dx * (rd.w / 2 + 1.2) * sd, w: 1.4, d: 1.4, h: 7, force: true });
      } else addS({ k: 'milestone', x: x - dz * off, z: z + dx * off, w: 0.8, d: 0.5, h: 1.3, rot: -Math.atan2(dz, dx) });
    });
  }
  // Bridges: one deck per connected run of bridge cells, guard posts at both ends.
  for (const rg of regions(map, (k) => map.road[k] === RD.BRIDGE)) {
    if (rg.cells.length < 3) continue;
    const pc = pca(map, rg.cells); map.bridges.push({ x: pc.cx, z: pc.cz, len: pc.len + 6, w: pc.wid + 2, rot: pc.ang, cells: rg.cells.length });
    for (const e of [-1, 1]) { const ex = pc.cx + Math.cos(pc.ang) * (pc.len / 2 + 5) * e, ez = pc.cz + Math.sin(pc.ang) * (pc.len / 2 + 5) * e, ox = -Math.sin(pc.ang) * (pc.wid / 2 + 3), oz = Math.cos(pc.ang) * (pc.wid / 2 + 3); addS({ k: 'guardpost', x: ex + ox, z: ez + oz, w: 2.6, d: 2.6, h: 6 }); }
  }
  // Trees: dense in forests (trunks thin and canopies high, so sightlines stay fair), sparse in fields.
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i, zc = map.zone[k]; if (map.road[k] || map.block[k] || map.home[k] || map.h[k] < 0.1) continue;
    const pr = zc === Z.FOREST ? 0.42 : zc === Z.FIELD ? 0.018 : zc === Z.SANCT ? 0.08 : zc === Z.VILLAGE ? 0.03 : 0;
    if (R() < pr) map.trees.push({ x: map.cx(i) + rr(-1.5, 1.5), z: map.cx(j) + rr(-1.5, 1.5), s: rr(0.8, 1.35), kind: zc === Z.FOREST ? (R() < 0.6 ? 0 : 1) : 2 });
  }
  // Bushes and rocks as small props (cover).
  for (let q = 0; q < N * 3; q++) { const x = rr(-H2, H2), z = rr(-H2, H2), k = map.idx(x, z); if (k < 0 || map.road[k] || map.block[k] || map.home[k] || map.h[k] < 0.2) continue; const zc = map.zone[k]; if (zc === Z.FIELD || zc === Z.FOREST) map.props.push({ k: R() < 0.7 ? 'bush' : 'rock', x, z, s: rr(0.7, 1.6), rot: rr(0, 6.28) }); }

  // 5. loot spots by place (risk-based tiers are rolled later by the authority)
  for (const p of map.pois) {
    const n = LOOT_COUNT[p.cat] ?? 4; if (!n || p.excluded) continue;
    for (let q = 0; q < n; q++) { const a = R() * Math.PI * 2, d = p.r * (0.25 + R() * 0.75); map.loot.push({ x: p.x + Math.cos(a) * d, z: p.z + Math.sin(a) * d, pool: p.cat, risk: p.risk, poi: p.id }); }
  }
  for (let q = 0; q < 90; q++) { const x = rr(-H2 * 0.95, H2 * 0.95), z = rr(-H2 * 0.95, H2 * 0.95); const k = map.idx(x, z); if (k >= 0 && map.zone[k] === Z.FIELD && !map.home[k]) map.loot.push({ x, z, pool: 'field', risk: 1 }); }
  // Landing spots for CPU warriors and auto-drop.
  for (const p of map.pois) if (!p.neutral && !p.excluded) map.spawns.push({ x: p.x + rr(-p.r, p.r), z: p.z + rr(-p.r, p.r), poi: p.id });
  for (let q = 0; q < 30; q++) map.spawns.push({ x: rr(-H2 * 0.9, H2 * 0.9), z: rr(-H2 * 0.9, H2 * 0.9) });
  map.buildMs = 0;
  // Landmarks without a real name of their own are tagged with the nearest real area.
  for (const p of map.pois) if (!p.real) {
    let best = null, bd = 260;
    for (const q of map.labels.places) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; best = q; } }
    if (best) p.near = best.n;
  }
  return map;
}

// ------------------------------------------------------------------ helpers
function walkLine(pts, step, fn) {
  let carry = step / 2;
  for (let p = 0; p + 3 < pts.length; p += 2) {
    const ax = pts[p], az = pts[p + 1], bx = pts[p + 2], bz = pts[p + 3], L = Math.hypot(bx - ax, bz - az); if (L < 1e-3) continue;
    const dx = (bx - ax) / L, dz = (bz - az) / L;
    let t = carry; for (; t < L; t += step) fn(ax + dx * t, az + dz * t, dx, dz);
    carry = t - L;
  }
}
function waterDistance(map, max) {
  const N = map.N, d = new Float32Array(N * N).fill(max), q = [];
  for (let k = 0; k < N * N; k++) if (map.zone[k] === Z.WATER && map.road[k] !== RD.BRIDGE) { d[k] = 0; q.push(k); }
  for (let h = 0; h < q.length; h++) { const k = q[h], i = k % N, j = (k / N) | 0, nd = d[k] + 1; if (nd >= max) continue; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= N || jj >= N) continue; const kk = jj * N + ii; if (d[kk] > nd) { d[kk] = nd; q.push(kk); } } }
  return d;
}
function regions(map, test) {
  const N = map.N, seen = new Uint8Array(N * N), out = [];
  for (let k0 = 0; k0 < N * N; k0++) {
    if (seen[k0] || !test(k0)) continue;
    const cells = [k0]; seen[k0] = 1; let sx = 0, sz = 0;
    for (let h = 0; h < cells.length; h++) { const k = cells[h], i = k % N, j = (k / N) | 0; sx += i; sz += j; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= N || jj >= N) continue; const kk = jj * N + ii; if (!seen[kk] && test(kk)) { seen[kk] = 1; cells.push(kk); } } }
    out.push({ cells, cx: map.cx(sx / cells.length), cz: map.cx(sz / cells.length) });
  }
  return out;
}
function pca(map, cells) {
  const N = map.N; let mx = 0, mz = 0; for (const k of cells) { mx += map.cx(k % N); mz += map.cx((k / N) | 0); } mx /= cells.length; mz /= cells.length;
  let a = 0, b = 0, c = 0; for (const k of cells) { const x = map.cx(k % N) - mx, z = map.cx((k / N) | 0) - mz; a += x * x; b += x * z; c += z * z; }
  const ang = 0.5 * Math.atan2(2 * b, a - c), ca = Math.cos(ang), sa = Math.sin(ang);
  let lmin = Infinity, lmax = -Infinity, wmin = Infinity, wmax = -Infinity;
  for (const k of cells) { const x = map.cx(k % N) - mx, z = map.cx((k / N) | 0) - mz, l = x * ca + z * sa, w = -x * sa + z * ca; lmin = Math.min(lmin, l); lmax = Math.max(lmax, l); wmin = Math.min(wmin, w); wmax = Math.max(wmax, w); }
  return { cx: mx + ca * (lmin + lmax) / 2 - sa * (wmin + wmax) / 2, cz: mz + sa * (lmin + lmax) / 2 + ca * (wmin + wmax) / 2, ang, len: lmax - lmin + map.cell, wid: wmax - wmin + map.cell };
}
// Nearest dry, unroaded, unblocked spot within `max` (spiral search).
function findLand(map, x, z, clear, max, avoidPoi) {
  for (let r = 0; r <= max; r += 4) for (let a = 0; a < Math.PI * 2; a += r ? 4 / r : 7) {
    const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; if (!map.inBounds(px, pz)) continue;
    let ok = true;
    for (const [dx, dz] of [[0, 0], [clear, 0], [-clear, 0], [0, clear], [0, -clear]]) { const k = map.idx(px + dx, pz + dz); if (k < 0 || map.zone[k] === Z.WATER || map.road[k] >= RD.ARTERIAL || map.block[k]) { ok = false; break; } }
    if (ok && avoidPoi && map.pois.some((p) => Math.hypot(p.x - px, p.z - pz) < p.r + 20)) ok = false;
    if (ok) return [px, pz];
  }
  return null;
}
function shoreNear(map, x, z) {
  for (let r = 0; r < 300; r += 4) for (let a = 0; a < Math.PI * 2; a += r ? 4 / r : 7) {
    const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, k = map.idx(px, pz); if (k < 0) continue;
    if (map.zone[k] !== Z.WATER && !map.road[k] && !map.block[k]) { const k2 = map.idx(px + 6, pz), k3 = map.idx(px - 6, pz), k4 = map.idx(px, pz + 6), k5 = map.idx(px, pz - 6); if ([k2, k3, k4, k5].some((q) => q >= 0 && map.zone[q] === Z.WATER)) return [px, pz]; }
  }
  return null;
}

// ------------------------------------------------------------------ 10.3 validation and repair
function validate(map, opts, qualityName, seed) {
  const N = map.N, V = VALIDATION, R = makeRng(seed ^ 0x5bd1), checks = [];
  const add = (id, label, status, detail) => checks.push({ id, label, status, detail });
  let total = N * N, land = 0;
  for (let k = 0; k < total; k++) if (map.zone[k] !== Z.EXCLUDED && map.h[k] >= WADE) land++;
  const landShare = land / total;
  if (landShare < V.minLandShare) {
    add('land', 'Enough land to fight on', 'fail', `Only ${Math.round(landShare * 100)}% of this area is land (needs ${V.minLandShare * 100}%). Pick an area with less sea.`);
    return { status: 'fail', fatal: true, checks };
  }
  add('land', 'Enough land to fight on', 'pass', `${Math.round(landShare * 100)}% land`);
  { let lo = Infinity, hi = -Infinity; for (let k = 0; k < total; k++) if (map.h[k] >= WADE) { lo = Math.min(lo, map.h[k]); hi = Math.max(hi, map.h[k]); }
    add('terrain', 'Natural ground with real height', 'pass', `${map.relief?.real ? `real elevation (${map.relief.realRangeM} m of relief in the area)` : 'no elevation data: natural hills and valleys'}; ${Math.round(hi - lo)} m from the lowest bank to the highest ridge`); }

  // Budgets first (repairs thin decoration), so later checks see the final layout.
  const B = V.budget[qualityName] || V.budget.high; const before = { s: map.structures.length, t: map.trees.length, p: map.props.length };
  const optional = new Set(['house', 'stall', 'haveli', 'forgehall', 'kiln', 'milestone']);
  if (map.structures.length > B.structures) {
    const keep = map.structures.filter((s) => !optional.has(s.k)), opt = map.structures.filter((s) => optional.has(s.k));
    const room = Math.max(0, B.structures - keep.length), stride = opt.length / Math.max(1, room);
    const kept = []; for (let q = 0; q < room && Math.floor(q * stride) < opt.length; q++) kept.push(opt[Math.floor(q * stride)]);
    const removed = opt.filter((s) => !kept.includes(s)); removed.forEach((s) => s.solid && boxCells(map, s, 0, (k) => { map.block[k] = 0; }));
    map.structures = keep.concat(kept); map.structures.filter((s) => s.solid).forEach((s) => boxCells(map, s, 0, (k) => { map.block[k] = 1; }));
  }
  if (map.trees.length > B.trees) { const st = map.trees.length / B.trees; map.trees = map.trees.filter((_, i) => Math.floor(i % st) === 0).slice(0, B.trees); }
  if (map.props.length > B.props) map.props.length = B.props;
  const trimmed = before.s - map.structures.length + before.t - map.trees.length + before.p - map.props.length;
  add('perf', 'Performance budget', trimmed ? 'repaired' : 'pass', `${map.structures.length} structures, ${map.trees.length} trees, ${map.props.length} props (budget ${B.structures}/${B.trees}/${B.props})${trimmed ? `; thinned ${trimmed} decorations` : ''}`);

  // Sightlines along the royal roads and highways: add cover where a straight open run is too long.
  let cover = 0;
  for (const rd of map.roads) if (rd.cls !== 'local') {
    let run = 0, lastAng = null;
    walkLine(rd.pts, 8, (x, z, dx, dz) => {
      const ang = Math.atan2(dz, dx);
      const covered = map.structures.some((s) => s.k !== 'milestone' && Math.abs(s.x - x) < rd.w + 9 && Math.abs(s.z - z) < rd.w + 9);
      if (covered || (lastAng !== null && Math.abs(((ang - lastAng + 9.42) % 6.283) - 3.14) > 0.14)) run = 0; else run += 8;
      lastAng = ang;
      const k = map.idx(x, z);
      if (run > V.maxSightline && k >= 0 && map.road[k] !== RD.BRIDGE) {
        const side = R() < 0.5 ? -1 : 1, off = rd.w / 2 - 0.5, st = { k: R() < 0.5 ? 'ruinarch' : 'boulders', x: x - dz * off * side, z: z + dx * off * side, w: 4.5, d: 3, h: 3.4, rot: -ang, solid: true, cover: true };
        map.structures.push(st); boxCells(map, st, 0, (kk) => { map.block[kk] = 1; }); cover++; run = 0;
      }
    });
  }
  add('los', 'Long sightlines broken up', cover ? 'repaired' : 'pass', cover ? `Added ${cover} ruins and boulder covers along open royal roads` : 'No open straight run longer than ' + V.maxSightline + ' units');

  // Bridges: every crossing needs an alternative (another bridge nearby, a ford, or swimmable water).
  let fords = 0;
  for (const b of map.bridges) {
    const alt = map.bridges.some((o) => o !== b && Math.hypot(o.x - b.x, o.z - b.z) < 320) || map.fords.some((f) => Math.hypot(f.x - b.x, f.z - b.z) < 320);
    if (alt) continue;
    // Ford: raise a strip of the river bed to wading depth some way along the river.
    const river = map.rivers.find((r) => { for (let p = 0; p + 1 < r.pts.length; p += 2) if (Math.hypot(r.pts[p] - b.x, r.pts[p + 1] - b.z) < 60) return true; return false; });
    if (!river) continue;
    let best = null; walkLine(river.pts, 20, (x, z, dx, dz) => { const d = Math.hypot(x - b.x, z - b.z); if (d > 130 && d < 220 && !best && map.inBounds(x, z)) best = { x, z, dx, dz }; });
    if (!best) continue;
    const w = river.w * 0.9 + 4, pts = [best.x + best.dz * w, best.z - best.dx * w, best.x - best.dz * w, best.z + best.dx * w];
    stampLine(map, pts, 3.2, (k) => { map.h[k] = Math.max(map.h[k], -0.35); });
    map.fords.push({ x: best.x, z: best.z, rot: Math.atan2(best.dz, best.dx), len: w * 2 }); fords++;
  }
  add('bridges', 'Alternate crossings for bridges', fords ? 'repaired' : 'pass', `${map.bridges.length} bridges${fords ? `; added ${fords} stepping-stone fords` : ''}; rivers can also be swum`);

  // Navigation: main connected region (on foot or swimming).
  const comp = map.comp; comp.fill(-1);
  let bestC = -1, bestN = 0, cid = 0;
  for (let k0 = 0; k0 < total; k0++) {
    if (comp[k0] >= 0 || !map.passCell(k0)) continue;
    const q = [k0]; comp[k0] = cid;
    for (let h = 0; h < q.length; h++) { const k = q[h], i = k % N, j = (k / N) | 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= N || jj >= N) continue; const kk = jj * N + ii; if (comp[kk] < 0 && map.passCell(kk)) { comp[kk] = cid; q.push(kk); } } }
    if (q.length > bestN) { bestN = q.length; bestC = cid; } cid++;
  }
  map.mainComp = bestC;
  let landMain = 0; for (let k = 0; k < total; k++) if (comp[k] === bestC && map.h[k] >= WADE) landMain++;
  const share = landMain / Math.max(1, land);
  add('nav', 'Navigation: one connected battlefield', share >= V.mainComponentShare ? 'pass' : 'fail', `${Math.round(share * 100)}% of the land is reachable from the main area`);
  const reach = (x, z) => { const k = map.idx(x, z); return k >= 0 && comp[k] === bestC && map.passCell(k); };
  const relocate = (o, rad) => { for (let r = 2; r <= rad; r += 2) for (let a = 0; a < 6.283; a += 2 / r) { const x = o.x + Math.cos(a) * r, z = o.z + Math.sin(a) * r; if (reach(x, z) && !map.deep(x, z)) { o.x = x; o.z = z; return true; } } return false; };

  // Objectives reachable.
  let movedO = 0, lostO = 0, failO = 0;
  for (const o of map.objectives) {
    if (reach(o.x, o.z)) continue;
    if (relocate(o, 16)) movedO++; else { o.disabled = true; lostO++; if (o.required) failO++; }
  }
  add('objectives', 'Objectives reachable', failO ? 'fail' : movedO + lostO ? 'repaired' : 'pass', `${map.objectives.length} objectives${movedO ? `; moved ${movedO}` : ''}${lostO ? `; disabled ${lostO} unreachable` : ''}`);

  // Loot never inside geometry or unreachable places.
  let movedL = 0, lostL = 0;
  map.loot = map.loot.filter((l) => { if (reach(l.x, l.z) && !map.deep(l.x, l.z)) return true; if (relocate(l, 12)) { movedL++; return true; } lostL++; return false; });
  add('loot', 'Loot placed in reachable spots', movedL + lostL ? 'repaired' : 'pass', `${map.loot.length} loot spots${movedL ? `; moved ${movedL} out of walls or water` : ''}${lostL ? `; removed ${lostL}` : ''}`);

  // Spawn / landing spots need two escape or rotation routes. Lane dead ends are checked the same way.
  let movedS = 0, lostS = 0;
  map.spawns = map.spawns.filter((sp) => {
    if (escapeRoutes(map, sp.x, sp.z) >= V.escapeRoutes) return true;
    for (let t = 0; t < 10; t++) { const x = sp.x + (R() - 0.5) * 60, z = sp.z + (R() - 0.5) * 60; if (map.inBounds(x, z) && reach(x, z) && !map.deep(x, z) && escapeRoutes(map, x, z) >= V.escapeRoutes) { sp.x = x; sp.z = z; movedS++; return true; } }
    lostS++; return false;
  });
  let deadOpened = 0;
  for (const rd of map.roads) if (rd.cls === 'local') for (const e of [0, rd.pts.length - 2]) {
    const x = rd.pts[e], z = rd.pts[e + 1]; if (!map.inBounds(x, z) || !reach(x, z)) continue;
    if (escapeRoutes(map, x, z) >= V.escapeRoutes) continue;
    // Open the lane end: clear houses that wall it in.
    const near = map.structures.filter((s) => s.k === 'house' && Math.hypot(s.x - x, s.z - z) < 16);
    for (const s of near) { boxCells(map, s, 0, (k) => { map.block[k] = 0; }); map.structures.splice(map.structures.indexOf(s), 1); }
    if (near.length) deadOpened++;
  }
  { const live = new Set(map.structures.filter((s) => s.walk).map((s) => s.hid)); map.loot = map.loot.filter((l) => !l.hid || live.has(l.hid)); }
  const spOk = map.spawns.length >= 12;
  add('spawns', 'Every spawn has 2+ escape routes', !spOk ? 'fail' : movedS + lostS + deadOpened ? 'repaired' : 'pass', `${map.spawns.length} landing spots${movedS ? `; moved ${movedS}` : ''}${lostS ? `; dropped ${lostS}` : ''}${deadOpened ? `; opened ${deadOpened} boxed-in lane ends` : ''}`);

  // Safe-zone stages: enough playable, connected room, and never mostly water.
  const zs = planZones(map, R, reach);
  add('zones', 'Safe-zone stages leave room to fight', zs.ok ? (zs.retries ? 'repaired' : 'pass') : 'fail', zs.detail);

  const status = checks.some((c) => c.status === 'fail') ? 'fail' : checks.some((c) => c.status === 'repaired') ? 'repaired' : 'pass';
  return { status, checks };
}

// Escape routes: flood the walkable ground within a radius and count the separate directions
// through which the flood reaches the edge of that circle.
export function escapeRoutes(map, x, z) {
  const N = map.N, R = VALIDATION.escapeRadius / map.cell, ci = map.ci(x), cj = map.ci(z);
  if (ci < 0 || cj < 0 || ci >= N || cj >= N) return 0;
  const start = cj * N + ci; if (!map.landCell(start)) return 0;
  const seen = new Map([[start, 1]]), q = [start], angs = [];
  for (let h = 0; h < q.length; h++) {
    const k = q[h], i = k % N, j = (k / N) | 0, d = Math.hypot(i - ci, j - cj);
    if (d >= R - 1.5) { angs.push(Math.atan2(j - cj, i - ci)); continue; }
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= N || jj >= N) { angs.push(Math.atan2(j - cj, i - ci)); continue; }
      const kk = jj * N + ii; if (seen.has(kk) || !map.landCell(kk)) continue; seen.set(kk, 1); q.push(kk);
    }
  }
  if (!angs.length) return 0;
  angs.sort((a, b) => a - b);
  const gaps = []; for (let i = 0; i < angs.length; i++) gaps.push(((i + 1 < angs.length ? angs[i + 1] : angs[0] + Math.PI * 2) - angs[i]));
  const GAP = 0.35; const clusters = gaps.filter((g) => g > GAP).length || 1;
  const span = Math.PI * 2 - gaps.filter((g) => g > GAP).reduce((a, b) => a + b, 0);
  return Math.max(clusters, Math.floor(span / (Math.PI / 2))); // wide open ground counts as several routes
}

function planZones(map, R, reach) {
  const W = map.W, radii = [0.62, 0.42, 0.27, 0.16, 0.08, 0.03].map((f) => f * W);
  const test = (x, z, r) => {
    const N = map.N, c = map.cell, i0 = Math.max(0, map.ci(x - r)), i1 = Math.min(N - 1, map.ci(x + r)), j0 = Math.max(0, map.ci(z - r)), j1 = Math.min(N - 1, map.ci(z + r));
    let all = 0, play = 0; const cells = [];
    const step = Math.max(1, Math.round(r / c / 40));
    for (let j = j0; j <= j1; j += step) for (let i = i0; i <= i1; i += step) { const dx = map.cx(i) - x, dz = map.cx(j) - z; if (dx * dx + dz * dz > r * r) continue; all++; const k = j * N + i; if (map.landCell(k) && map.zone[k] !== Z.SANCT) { play++; cells.push(k); } }
    // connected share of the playable cells (coarse flood on the sampled cells)
    const set = new Set(cells); let best = 0; const seen = new Set();
    for (const k0 of cells) { if (seen.has(k0)) continue; let n = 0; const q = [k0]; seen.add(k0); for (let h = 0; h < q.length; h++) { const k = q[h]; n++; const i = k % N, j = (k / N) | 0; for (const [a, b] of [[step, 0], [-step, 0], [0, step], [0, -step]]) { const kk = (j + b) * N + (i + a); if (set.has(kk) && !seen.has(kk)) { seen.add(kk); q.push(kk); } } } best = Math.max(best, n); }
    return { playable: play / Math.max(1, all), connected: best / Math.max(1, play) };
  };
  const zones = [{ x: 0, z: 0, r: W * 0.72 }]; let retries = 0, worst = 1;
  for (const r of radii) {
    const prev = zones[zones.length - 1]; let best = null, bs = -1;
    for (let t = 0; t < 40; t++) {
      const a = R() * Math.PI * 2, d = Math.sqrt(R()) * Math.max(0, prev.r - r) * 0.9;
      const x = Math.max(-W / 2 + r * 0.6, Math.min(W / 2 - r * 0.6, prev.x + Math.cos(a) * d)), z = Math.max(-W / 2 + r * 0.6, Math.min(W / 2 - r * 0.6, prev.z + Math.sin(a) * d));
      if (!reach(x, z) || map.deep(x, z)) continue;
      const q = test(x, z, r), score = Math.min(q.playable / VALIDATION.zoneMinPlayable, 1) + Math.min(q.connected / VALIDATION.zoneMinConnected, 1) + q.playable * 0.1;
      if (q.playable >= VALIDATION.zoneMinPlayable && q.connected >= VALIDATION.zoneMinConnected) { best = { x, z, r, q }; if (t > 0) retries++; break; }
      if (score > bs) { bs = score; best = { x, z, r, q }; }
    }
    if (!best) return { ok: false, detail: `No reachable dry ground for safe zone stage ${zones.length}` };
    worst = Math.min(worst, best.q.playable);
    zones.push({ x: best.x, z: best.z, r });
  }
  map.zones = zones;
  const ok = worst >= VALIDATION.zoneMinPlayable * 0.8;
  return { ok, retries, detail: `${zones.length - 1} shrinking stages; the tightest is ${Math.round(worst * 100)}% playable${retries ? ` (re-rolled ${retries} stage centres)` : ''}` };
}
