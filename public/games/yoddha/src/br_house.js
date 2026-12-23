// Walk-in houses for Rann Bhoomi: real rooms with walls, door gaps, furniture and loot spots.
// A house is planned in its own local space (x along the street, z across it; the front faces
// the road), then turned into oriented wall boxes that the simulation collides with and the
// world draws. Bots route through the doors with a small room graph.

export const WALL_T = 0.3, WALL_H = 3.3, DOOR_W = 1.8, DOOR_H = 2.4;

// Furniture: [width, depth, height, solid]
const FURN = {
  cot: [2.0, 1.0, 0.55, true], chest: [1.1, 0.65, 0.75, true], table: [1.3, 0.8, 0.8, true], shelf: [1.5, 0.45, 1.9, true],
  chulha: [1.1, 0.65, 0.6, true], pots: [0.7, 0.7, 0.7, false], sacks: [0.9, 0.7, 0.7, false], lamp: [0.35, 0.35, 1.5, false],
};
const ROOM_FURN = { hall: ['table', 'pots', 'lamp'], bed: ['cot', 'chest'], kitchen: ['chulha', 'shelf', 'pots'], store: ['shelf', 'sacks', 'chest'] };

// Plan the rooms of one house. side: which side of the road it stands on (+1/-1).
export function planHome(R, W, D, side, big) {
  const rr = (a, b) => a + R() * (b - a), fz = -side, hw = W / 2, hd = D / 2;
  const rooms = [], lines = [], doors = [];
  // Lines are in front-relative space (x, u): u = +hd is the front wall that faces the road.
  const line = (x0, u0, x1, u1, outer) => { const L = { x0, u0, x1, u1, gaps: [], outer, vert: x0 === x1 }; lines.push(L); return L; };
  const front = line(-hw, hd, hw, hd, true), back = line(-hw, -hd, hw, -hd, true); line(-hw, -hd, -hw, hd, true); line(hw, -hd, hw, hd, true);
  const room = (x0, x1, u0, u1, kind) => { const r = { x0, x1, u0, u1, kind, id: rooms.length }; rooms.push(r); return r; };
  const pick = (lo, hi) => rr(lo + DOOR_W / 2 + 0.4, hi - DOOR_W / 2 - 0.4);
  const door = (L, c, a, b) => { L.gaps.push(c); doors.push({ L, c, a, b }); };
  const kinds = ['bed', 'kitchen', 'store'], kindAt = () => kinds[Math.floor(R() * kinds.length)];
  let layout;
  if (big) { // haveli: four rooms around a cross of walls
    layout = 'four';
    const mu = rr(-0.8, 0.8), px = rr(-1.2, 1.2), cross = line(-hw, mu, hw, mu), part = line(px, -hd, px, hd);
    const FL = room(-hw, px, mu, hd, 'hall'), FR = room(px, hw, mu, hd, 'store'), BL = room(-hw, px, -hd, mu, 'bed'), BR = room(px, hw, -hd, mu, 'kitchen');
    door(front, pick(-hw, px), FL.id, -1); if (R() < 0.6) door(front, pick(px, hw), FR.id, -1);
    door(part, pick(mu, hd), FL.id, FR.id); door(part, pick(-hd, mu), BL.id, BR.id);
    door(cross, pick(-hw, px), FL.id, BL.id); door(cross, pick(px, hw), FR.id, BR.id);
    door(back, pick(px, hw), BR.id, -1);
  } else if (W < 8.4) { // one-room hut
    layout = 'one';
    const A = room(-hw, hw, -hd, hd, R() < 0.5 ? 'hall' : 'bed'); door(front, pick(-hw, hw), A.id, -1); if (R() < 0.5) door(back, pick(-hw, hw), A.id, -1);
  } else if (R() < 0.45) { // two rooms side by side
    layout = 'two';
    const px = rr(-hw + 3.9, hw - 3.9), part = line(px, -hd, px, hd);
    const A = room(-hw, px, -hd, hd, 'hall'), B = room(px, hw, -hd, hd, kindAt());
    const fr = px > 0 ? A : B; door(front, pick(fr.x0, fr.x1), fr.id, -1);
    door(part, pick(-hd, hd), A.id, B.id);
    if (R() < 0.5) { const o = fr === A ? B : A; door(back, pick(o.x0, o.x1), o.id, -1); }
  } else { // hall at the front, two rooms behind
    layout = 'three';
    const hh = D * rr(0.42, 0.5), mu = hd - hh, px = rr(-hw + 3.8, hw - 3.8), cross = line(-hw, mu, hw, mu), part = line(px, -hd, px, mu);
    const H = room(-hw, hw, mu, hd, 'hall'), L = room(-hw, px, -hd, mu, 'bed'), Rm = room(px, hw, -hd, mu, R() < 0.6 ? 'kitchen' : 'store');
    door(front, pick(-hw, hw), H.id, -1);
    door(cross, pick(-hw, px), H.id, L.id); door(cross, pick(px, hw), H.id, Rm.id);
    if (R() < 0.5) { const o = R() < 0.5 ? L : Rm; door(back, pick(o.x0, o.x1), o.id, -1); }
  }
  // Wall pieces between the door gaps, door lintels and windows (local x, z).
  const pieces = [], lintels = [], windows = [], T = WALL_T;
  for (const L of lines) {
    const a = L.vert ? L.u0 : L.x0, b = L.vert ? L.u1 : L.x1, ext = L.outer ? T / 2 : 0;
    const cuts = [a - ext]; for (const g of L.gaps.slice().sort((p, q) => p - q)) cuts.push(g - DOOR_W / 2, g + DOOR_W / 2); cuts.push(b + ext);
    for (let i = 0; i < cuts.length; i += 2) {
      const s0 = cuts[i], s1 = cuts[i + 1], len = s1 - s0; if (len < 0.05) continue;
      const c = (s0 + s1) / 2, cx = L.vert ? L.x0 : c, cu = L.vert ? c : L.u0;
      const pc = { x: cx, z: cu * fz, w: L.vert ? T : len, d: L.vert ? len : T, outer: L.outer };
      pieces.push(pc);
      if (L.outer && len > 2.6 && R() < 0.85) { // a window on the outside face
        const out = L.vert ? [Math.sign(L.x0), 0] : [0, Math.sign(L.u0) * fz];
        windows.push({ x: pc.x + out[0] * (T / 2 + 0.02), z: pc.z + out[1] * (T / 2 + 0.02), along: L.vert ? 'z' : 'x', out });
      }
    }
    for (const g of L.gaps) {
      const cx = L.vert ? L.x0 : g, cu = L.vert ? g : L.u0;
      lintels.push({ x: cx, z: cu * fz, w: L.vert ? T : DOOR_W, d: L.vert ? DOOR_W : T, outer: L.outer, vert: L.vert });
    }
  }
  // Rooms and doors in local x, z (z = u * fz), each door with its unit normal pointing from room a to room b.
  const lr = rooms.map((r) => ({ id: r.id, kind: r.kind, x0: r.x0, x1: r.x1, z0: Math.min(r.u0 * fz, r.u1 * fz), z1: Math.max(r.u0 * fz, r.u1 * fz) }));
  const ld = doors.map((d) => {
    const L = d.L, x = L.vert ? L.x0 : d.c, z = (L.vert ? d.c : L.u0) * fz;
    const ra = lr[d.a], cax = (ra.x0 + ra.x1) / 2, caz = (ra.z0 + ra.z1) / 2;
    const n = L.vert ? [Math.sign(x - cax) || 1, 0] : [0, Math.sign(z - caz) || 1];
    return { x, z, nx: n[0], nz: n[1], a: d.a, b: d.b, outer: L.outer };
  });
  // Furniture in the room corners, clear of every door.
  const furn = [], loot = [];
  for (const r of lr) {
    // Fisher-Yates with the seeded RNG: a random sort comparator is not deterministic across JS
    // engines or JIT tiers, and host and players must plan the same houses.
    const corners = [[0, 0], [1, 0], [0, 1], [1, 1]]; for (let i = 3; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [corners[i], corners[j]] = [corners[j], corners[i]]; }
    for (const f of ROOM_FURN[r.kind] || []) {
      const [fw0, fd0, fh, solid] = FURN[f];
      for (let tries = 0; tries < corners.length; tries++) {
        const cn = corners.shift(); if (!cn) break;
        const turn = R() < 0.5, fw = turn ? fd0 : fw0, fd = turn ? fw0 : fd0;
        const x = cn[0] ? r.x1 - T / 2 - fw / 2 - 0.05 : r.x0 + T / 2 + fw / 2 + 0.05, z = cn[1] ? r.z1 - T / 2 - fd / 2 - 0.05 : r.z0 + T / 2 + fd / 2 + 0.05;
        const clear = ld.every((d) => Math.abs(d.x - x) > DOOR_W / 2 + fw / 2 + 0.7 || Math.abs(d.z - z) > DOOR_W / 2 + fd / 2 + 0.7);
        if (clear && (r.x1 - r.x0) > fw + 1.8 && (r.z1 - r.z0) > fd + 1.8) { furn.push({ k: f, x, z, w: fw, d: fd, h: fh, solid, turn, room: r.id }); break; }
        corners.push(cn);
      }
    }
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    furn.push({ k: 'rug', x: cx, z: cz, w: Math.max(1.4, (r.x1 - r.x0) * 0.45), d: Math.max(1.2, (r.z1 - r.z0) * 0.4), h: 0.03, solid: false, room: r.id });
    if (R() < (r.kind === 'hall' ? 0.5 : 0.65) + (big ? 0.15 : 0)) loot.push({ x: cx + rr(-0.4, 0.4), z: cz + rr(-0.4, 0.4), room: r.id });
  }
  return { layout, rooms: lr, doors: ld, pieces, lintels, windows, furn, loot };
}

// Local <-> world, the same convention as the structure boxes (see sim.collide).
export function toWorld(h, lx, lz) { const c = Math.cos(h.rot), s = Math.sin(h.rot); return [h.x + lx * c + lz * s, h.z - lx * s + lz * c]; }
export function toLocal(h, x, z) { const c = Math.cos(h.rot), s = Math.sin(h.rot), dx = x - h.x, dz = z - h.z; return [dx * c - dz * s, dx * s + dz * c]; }

// Which room of house h holds the point (-1: outside).
export function roomOf(h, x, z) {
  const [lx, lz] = toLocal(h, x, z); if (Math.abs(lx) > h.w / 2 || Math.abs(lz) > h.d / 2) return -1;
  let best = -1, bd = Infinity;
  for (const r of h.rooms) { const ex = Math.max(r.x0 - lx, 0, lx - r.x1), ez = Math.max(r.z0 - lz, 0, lz - r.z1), d = ex + ez; if (d < bd) { bd = d; best = r.id; } }
  return best;
}

// Spatial index of the walk-in houses (8-unit buckets).
export class HomeIndex {
  constructor(homes, W) {
    this.G = 8; this.H = W / 2; this.cells = new Map(); this.list = homes;
    for (const h of homes) {
      const r = Math.hypot(h.w, h.d) / 2 + 1;
      for (let gx = Math.floor((h.x - r + this.H) / this.G); gx <= Math.floor((h.x + r + this.H) / this.G); gx++) for (let gz = Math.floor((h.z - r + this.H) / this.G); gz <= Math.floor((h.z + r + this.H) / this.G); gz++) {
        const k = gx * 4096 + gz; let L = this.cells.get(k); if (!L) this.cells.set(k, (L = [])); L.push(h);
      }
    }
  }
  near(x, z) { return this.cells.get(Math.floor((x + this.H) / this.G) * 4096 + Math.floor((z + this.H) / this.G)) || []; }
  // The house whose footprint (plus pad) holds the point.
  at(x, z, pad = 0) { for (const h of this.near(x, z)) { const [lx, lz] = toLocal(h, x, z); if (Math.abs(lx) <= h.w / 2 + pad && Math.abs(lz) <= h.d / 2 + pad) return h; } return null; }
}

// First door on the way from room ra to room rb (-1 = outside), breadth first.
function firstDoor(h, ra, rb) {
  if (ra === rb) return null;
  const prev = new Map([[ra, null]]), q = [ra];
  while (q.length) {
    const r = q.shift(); if (r === rb) break; if (r === -1 && r !== ra) continue; // never route through the street
    for (const d of h.doors) { const o = d.a === r ? d.b : d.b === r ? d.a : null; if (o === null || prev.has(o)) continue; prev.set(o, { r, d }); q.push(o); }
  }
  if (!prev.has(rb)) return null;
  let cur = rb, step = prev.get(cur); while (step && step.r !== ra) { cur = step.r; step = prev.get(cur); }
  return step ? step.d : null;
}

// A waypoint that leads from (px, pz) towards (gx, gz) through the doors of a house, or null to go straight.
export function navThrough(index, px, pz, gx, gz) {
  const ha = index.at(px, pz, 0.2), hb = index.at(gx, gz, 0.2);
  if (!ha && !hb) return roundHouse(index, px, pz, gx, gz);
  const h = ha || hb, ra = ha === h ? roomOf(h, px, pz) : -1, rb = hb === h ? roomOf(h, gx, gz) : -1; // in two houses: leave this one first
  if (ra === -1 && rb === -1) return roundHouse(index, px, pz, gx, gz);
  let d;
  if (rb === -1 && ra !== -1) { // leaving: use the way out nearest the goal
    const [gl, gm] = toLocal(h, gx, gz); let best = null, bs = Infinity;
    for (const o of h.doors) if (o.a === -1 || o.b === -1) { const sc = Math.hypot(o.x - gl, o.z - gm); if (sc < bs) { bs = sc; best = o; } }
    const inner = best.a === -1 ? best.b : best.a; d = inner === ra ? best : firstDoor(h, ra, inner);
  } else d = firstDoor(h, ra, rb);
  if (!d) return null;
  // Normal from the side we are on towards the other side.
  const s = d.a === ra ? 1 : -1, nx = d.nx * s, nz = d.nz * s;
  const [lx, lz] = toLocal(h, px, pz);
  if (ra === -1) { // outside: first walk round to the face of the house that has the door
    const outC = -(lx * nx + lz * nz), half = nx ? h.w / 2 : h.d / 2, span = nx ? h.d / 2 : h.w / 2, perp = nx ? lz : lx;
    if (outC < half - 0.3) {
      const pp = Math.abs(perp) < span + 0.9 ? (Math.sign(perp) || 1) * (span + 1.4) : perp, oc = half + 1.4;
      return nx ? toWorld(h, -nx * oc, pp) : toWorld(h, pp, -nz * oc);
    }
  }
  const ox = lx - d.x, oz = lz - d.z, t = ox * nx + oz * nz, lat = Math.abs(ox * nz - oz * nx);
  if (lat > DOOR_W / 2 - 0.3 || (t < -0.5 && lat > 0.35)) return toWorld(h, d.x - nx * 1.1, d.z - nz * 1.1); // line up with the door
  return toWorld(h, d.x + nx * 1.4, d.z + nz * 1.4); // step through
}

// Does the segment a->b (local coords) cross the rectangle |x| < hw, |z| < hd?
function crosses(ax, az, bx, bz, hw, hd) {
  let t0 = 0, t1 = 1; const dx = bx - ax, dz = bz - az;
  for (const [p, q] of [[-dx, ax + hw], [dx, hw - ax], [-dz, az + hd], [dz, hd - az]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const r = q / p; if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return t1 > t0;
}
// Outside, with a house in the way: head for the corner that goes round it.
function roundHouse(index, px, pz, gx, gz) {
  const h = index.at(px, pz, 2.5); if (!h) return null;
  const [ax, az] = toLocal(h, px, pz), [bx, bz] = toLocal(h, gx, gz), hw = h.w / 2, hd = h.d / 2;
  if (!crosses(ax, az, bx, bz, hw, hd)) return null;
  let best = null, bs = Infinity;
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const cx = sx * (h.w / 2 + 1.4), cz = sz * (h.d / 2 + 1.4);
    if (Math.hypot(cx - ax, cz - az) < 1 || crosses(ax, az, cx, cz, hw, hd)) continue; // a corner we already stand at is no help
    const sc = Math.hypot(cx - ax, cz - az) + Math.hypot(bx - cx, bz - cz) + (crosses(cx, cz, bx, bz, hw, hd) ? h.w + h.d : 0);
    if (sc < bs) { bs = sc; best = [cx, cz]; }
  }
  return best ? toWorld(h, best[0], best[1]) : null;
}
