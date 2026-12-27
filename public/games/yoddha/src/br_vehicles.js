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

// One chariot every 800 to 2600 metres of real road, at random: about 40 for 100 warriors, so finding one matters. The battlefield is drawn smaller than
// the real map (5 km becomes 2 km), so that is `scale` times as many game units.
export const VEHICLE_GAP = [800, 2600];
// A real city has several times more road than open land: there the gaps grow, so the count stays about this.
const CHARIOTS = 40;
// and never closer together than this (game units), also across neighbouring roads
const APART = 110;
// Standing along the road edges, more war chariots on the big roads and more one-horse ones
// in the lanes. The same seed gives the same chariots on every device, whatever its graphics quality.
export function placeVehicles(map, seed, scale = 0.4) {
  const R = makeRng(seed ^ 0x7e11), out = []; let spread = 1; const gap = () => (VEHICLE_GAP[0] + R() * (VEHICLE_GAP[1] - VEHICLE_GAP[0])) * scale * spread;
  const free = (x, z, r) => {
    for (let dz = -r; dz <= r; dz += 2) for (let dx = -r; dx <= r; dx += 2) {
      const k = map.idx(x + dx, z + dz); if (k < 0 || map.block[k] || map.home[k] || map.zone[k] === Z.WATER || map.zone[k] === Z.EXCLUDED || map.zone[k] === Z.SANCT || map.h[k] < 0.2) return false;
    }
    return !out.some((v) => Math.hypot(v.x - x, v.z - z) < APART);
  };
  // All the roads one after the other, as one long line of straight pieces: many short lanes together
  // get as many vehicles as one long road.
  const legs = []; let len = 0;
  for (const r of map.roads) for (let i = 2; i < r.pts.length; i += 2) {
    const ax = r.pts[i - 2], az = r.pts[i - 1], dx = r.pts[i] - ax, dz = r.pts[i + 1] - az, L = Math.hypot(dx, dz); if (L < 0.1) continue;
    legs.push({ r, ax, az, dx: dx / L, dz: dz / L, from: len }); len += L;
  }
  spread = Math.max(1, len / (CHARIOTS * scale * (VEHICLE_GAP[0] + VEHICLE_GAP[1]) / 2));
  const legAt = (s) => { let a = 0, b = legs.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (legs[m].from <= s) a = m; else b = m - 1; } return legs[a]; };
  // Park one at distance `s` along that line, on either side of the road. False where the spot is taken.
  const park = (s) => {
    const { r, ax, az, dx, dz, from } = legAt(s), t = s - from, first = R() < 0.5 ? 1 : -1, off = r.w / 2 - 0.4, big = r.cls !== 'local', q = R();
    const kind = big ? (q < 0.42 ? 'rath' : q < 0.8 ? 'ekka' : 'gajrath') : (q < 0.2 ? 'rath' : q < 0.82 ? 'ekka' : 'gajrath'), way = R() < 0.5 ? 1 : -1, K = VEHICLES[kind];
    for (const side of [first, -first]) {
      const x = ax + dx * t - dz * off * side, z = az + dz * t + dx * off * side, k = map.idx(x, z);
      if (k < 0 || !map.road[k] || map.road[k] === RD.BRIDGE || !free(x, z, 1) || !free(x + dx * way * K.front, z + dz * way * K.front, 1) || map.road[map.idx(x + dx * way * K.front, z + dz * way * K.front)] === RD.BRIDGE) continue; // room for the animals too
      return out.push({ id: out.length, kind, x, z, rot: Math.atan2(dx * way, dz * way) + (R() - 0.5) * 0.16, tint: Math.floor(R() * 6) });
    }
    return false;
  };
  let last = -gap() * R();
  while (legs.length) {
    let s = 0, ok = false;
    for (let i = 0; i < 16 && !ok; i++) { s = last + gap(); if (s >= 0 && s < len) ok = park(s); } // another random distance if the spot is taken
    // a stretch with no room at all (water, a long bridge, a sanctuary): the first free spot after it
    if (!ok) for (s = Math.max(0, last + VEHICLE_GAP[1] * scale * spread); s < len && !ok; s += 5) if (park(s)) { ok = true; break; }
    if (!ok) break; last = s;
  }
  return out;
}
