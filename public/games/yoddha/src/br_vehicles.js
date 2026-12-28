// Rideable chariots for Rann Bhoomi, standing along the roads: a quick one-horse chariot, a fast
// two-horse war chariot and a slow, strong elephant chariot. Shared by the map generator (placement),
// the simulation (riding, ramming) and the view (models). Speeds are metres per second; on foot a
// warrior runs at 6.8.
import { RD, Z } from './br_mapgen.js';
import { makeRng } from './net.js';

// r: size of the chariot; front/fr: how far ahead of the rider the animals stand and their size.
// armour: the share of a blow the rider takes (such riders are not knocked off). seat: hip height.
export const VEHICLES = {
  ekka: { name: 'Horse chariot', note: 'Quick; a hit knocks you off', max: 15.5, acc: 6, brake: 10, turn: 2.2, r: 0.95, front: 3.4, fr: 0.95, off: 0.78, seat: 1.94, ram: 0.9, cam: 3 },
  rath: { name: 'Two-horse chariot', note: 'The fastest; takes half the damage and rams warriors', max: 21, acc: 7, brake: 12, turn: 1.7, r: 1.2, front: 3.5, fr: 1.25, off: 0.68, seat: 2.0, ram: 1.6, armour: 0.5, cam: 3.6 },
  gajrath: { name: 'Elephant chariot', note: 'Slow but very strong; takes a third of the damage', max: 10.5, acc: 3.4, brake: 7, turn: 1.3, r: 1.4, front: 4, fr: 1.35, off: 0.9, seat: 2.38, ram: 2.8, armour: 0.33, ramAt: 4, cam: 5.5 },
};
export const VEHICLE_KINDS = Object.keys(VEHICLES);
export const MAX_RIDE_SPEED = 22;

// About this many on every battlefield, spread evenly over all of it: few enough that finding one
// matters, with one never far away, in a dense city as in open country.
export const CHARIOTS = 40;
// never closer together than this (game units; the 5 km battlefield is 2000 across)
const APART = 110;
// Standing along the road edges, more war chariots on the big roads and more one-horse ones in the
// lanes; in open country without roads, on the grass or in a clearing. The same seed gives the same chariots on every
// device, whatever its graphics quality.
export function placeVehicles(map, seed) {
  const R = makeRng(seed ^ 0x7e11), out = [], H = map.W / 2;
  const free = (x, z, r) => {
    for (let dz = -r; dz <= r; dz += 2) for (let dx = -r; dx <= r; dx += 2) {
      const k = map.idx(x + dx, z + dz); if (k < 0 || map.block[k] || map.home[k] || map.zone[k] === Z.WATER || map.zone[k] === Z.EXCLUDED || map.zone[k] === Z.SANCT || map.h[k] < 0.2) return false;
    }
    return true;
  };
  const alone = (x, z, d) => !out.some((v) => Math.hypot(v.x - x, v.z - z) < d);
  // Every spot along the roads of the battlefield (the roads run on outside it), in random order.
  const spots = [], STEP = 9;
  for (const r of map.roads) for (let i = 2; i < r.pts.length; i += 2) {
    const ax = r.pts[i - 2], az = r.pts[i - 1], bx = r.pts[i], bz = r.pts[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.1) continue;
    if (Math.min(ax, bx) > H || Math.max(ax, bx) < -H || Math.min(az, bz) > H || Math.max(az, bz) < -H) continue;
    for (let t = R() * Math.min(L, STEP); t < L; t += STEP) spots.push({ r, x: ax + (bx - ax) * t / L, z: az + (bz - az) * t / L, dx: (bx - ax) / L, dz: (bz - az) / L });
  }
  for (let i = spots.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [spots[i], spots[j]] = [spots[j], spots[i]]; }
  // Park one at that spot, on either side of the road. False where there is no room.
  const park = ({ r, x: cx, z: cz, dx, dz }) => {
    const first = R() < 0.5 ? 1 : -1, off = r.w / 2 - 0.4, big = r.cls !== 'local', q = R();
    const kind = big ? (q < 0.42 ? 'rath' : q < 0.8 ? 'ekka' : 'gajrath') : (q < 0.2 ? 'rath' : q < 0.82 ? 'ekka' : 'gajrath'), way = R() < 0.5 ? 1 : -1, K = VEHICLES[kind];
    for (const side of [first, -first]) {
      const x = cx - dz * off * side, z = cz + dx * off * side, k = map.idx(x, z);
      if (k < 0 || !map.road[k] || map.road[k] === RD.BRIDGE || !free(x, z, 1) || !free(x + dx * way * K.front, z + dz * way * K.front, 1) || map.road[map.idx(x + dx * way * K.front, z + dz * way * K.front)] === RD.BRIDGE) continue; // room for the animals too
      return out.push({ id: out.length, kind, x, z, rot: Math.atan2(dx * way, dz * way) + (R() - 0.5) * 0.16, tint: Math.floor(R() * 6) });
    }
    return false;
  };
  // Out in the open, away from any road.
  const graze = (x, z) => {
    const rot = R() * Math.PI * 2, q = R(), kind = q < 0.3 ? 'rath' : q < 0.75 ? 'ekka' : 'gajrath', f = VEHICLES[kind].front, k = map.idx(x, z);
    if (k < 0 || map.zone[k] === Z.COLOSSEUM || !free(x, z, 3) || !free(x + Math.sin(rot) * f, z + Math.cos(rot) * f, 3)) return false;
    return out.push({ id: out.length, kind, x, z, rot, tint: Math.floor(R() * 6) });
  };
  // First as far apart as that many can be, on the roads and then where no road reaches, then closer
  // and closer until all are placed.
  for (let d = map.W / Math.sqrt(CHARIOTS); d >= APART && out.length < CHARIOTS; d *= 0.88) {
    for (const s of spots) if (out.length < CHARIOTS && alone(s.x, s.z, d)) park(s);
    for (let n = 500; n > 0 && out.length < CHARIOTS; n--) { const x = (R() * 2 - 1) * H * 0.94, z = (R() * 2 - 1) * H * 0.94; if (alone(x, z, d)) graze(x, z); }
  }
  // A clearing around each. (Trees must not decide the places: devices at low quality have fewer.)
  if (map.trees) map.trees = map.trees.filter((t) => !out.some((v) => { const f = VEHICLES[v.kind].front / 2; return Math.hypot(v.x + Math.sin(v.rot) * f - t.x, v.z + Math.cos(v.rot) * f - t.z) < 7; }));
  return out;
}

// The chariot sign on the maps: a wheel, coloured by the kind of chariot.
export const VEHICLE_COLOR = { ekka: '#ffd23c', rath: '#5ab8ff', gajrath: '#ff9a4a' };
export function drawVehicleIcon(g, x, y, r, kind) {
  g.save(); g.translate(x, y); g.lineCap = 'round';
  g.fillStyle = 'rgba(24,10,50,.92)'; g.strokeStyle = '#fff'; g.lineWidth = Math.max(1, r * 0.16); g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill(); g.stroke();
  g.strokeStyle = VEHICLE_COLOR[kind]; g.lineWidth = Math.max(1.2, r * 0.2); g.beginPath(); g.arc(0, 0, r * 0.62, 0, Math.PI * 2);
  for (let i = 0; i < 3; i++) { const a = i * Math.PI / 3 + 0.3, c = Math.cos(a) * r * 0.62, s = Math.sin(a) * r * 0.62; g.moveTo(-c, -s); g.lineTo(c, s); }
  g.stroke(); g.restore();
}
