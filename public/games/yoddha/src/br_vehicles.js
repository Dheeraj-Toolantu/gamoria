// Rideable vehicles for Rann Bhoomi: bicycles, tricycles, Luna mopeds and cars parked along the
// roads. Shared by the map generator (placement), the simulation (riding physics, ramming) and the
// view (models). Speeds are metres per second; on foot a warrior runs at 6.8.
import { RD, Z } from './br_mapgen.js';
import { makeRng } from './net.js';

export const VEHICLES = {
  cycle: { name: 'Bicycle', max: 11, acc: 5.5, brake: 9, turn: 2.8, r: 0.65, off: 0.82, seat: 0.98, two: true, ram: 0, pedal: true },
  tricycle: { name: 'Tricycle', max: 8.5, acc: 4.6, brake: 9, turn: 2.4, r: 0.85, off: 0.84, seat: 0.92, ram: 0, pedal: true },
  luna: { name: 'Luna moped', max: 15.5, acc: 7.5, brake: 11, turn: 2.4, r: 0.75, off: 0.72, seat: 0.86, two: true, ram: 0.9 },
  car: { name: 'Car', max: 21, acc: 8.5, brake: 13, turn: 1.75, r: 1.25, off: 0.6, seat: 0.5, ram: 1.6, armour: 0.5, enclosed: true },
};
export const VEHICLE_KINDS = Object.keys(VEHICLES);
export const MAX_RIDE_SPEED = 22;

// One vehicle every 100 to 700 metres of real road, at random. The battlefield is drawn smaller than
// the real map (5 km becomes 2 km), so that is `scale` times as many game units.
export const VEHICLE_GAP = [100, 700];
// Parked along the road edges, more cars on the big roads and more cycles in the lanes. The same seed
// gives the same vehicles on every device, whatever its graphics quality.
export function placeVehicles(map, seed, scale = 0.4) {
  const R = makeRng(seed ^ 0x7e11), out = [], gap = () => (VEHICLE_GAP[0] + R() * (VEHICLE_GAP[1] - VEHICLE_GAP[0])) * scale;
  const free = (x, z, r) => {
    for (let dz = -r; dz <= r; dz += 2) for (let dx = -r; dx <= r; dx += 2) {
      const k = map.idx(x + dx, z + dz); if (k < 0 || map.block[k] || map.home[k] || map.zone[k] === Z.WATER || map.zone[k] === Z.EXCLUDED || map.zone[k] === Z.SANCT || map.h[k] < 0.2) return false;
    }
    return !out.some((v) => Math.hypot(v.x - x, v.z - z) < 14);
  };
  // All the roads one after the other, as one long line of straight pieces: many short lanes together
  // get as many vehicles as one long road.
  const legs = []; let len = 0;
  for (const r of map.roads) for (let i = 2; i < r.pts.length; i += 2) {
    const ax = r.pts[i - 2], az = r.pts[i - 1], dx = r.pts[i] - ax, dz = r.pts[i + 1] - az, L = Math.hypot(dx, dz); if (L < 0.1) continue;
    legs.push({ r, ax, az, dx: dx / L, dz: dz / L, from: len }); len += L;
  }
  const legAt = (s) => { let a = 0, b = legs.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (legs[m].from <= s) a = m; else b = m - 1; } return legs[a]; };
  // Park one at distance `s` along that line, on either side of the road. False where the spot is taken.
  const park = (s) => {
    const { r, ax, az, dx, dz, from } = legAt(s), t = s - from, first = R() < 0.5 ? 1 : -1, off = r.w / 2 - 0.4, big = r.cls !== 'local', q = R();
    const kind = big ? (q < 0.42 ? 'car' : q < 0.72 ? 'luna' : q < 0.92 ? 'cycle' : 'tricycle') : (q < 0.15 ? 'car' : q < 0.45 ? 'luna' : q < 0.88 ? 'cycle' : 'tricycle');
    for (const side of [first, -first]) {
      const x = ax + dx * t - dz * off * side, z = az + dz * t + dx * off * side, k = map.idx(x, z);
      if (k < 0 || !map.road[k] || map.road[k] === RD.BRIDGE || !free(x, z, kind === 'car' ? 2 : 1)) continue;
      return out.push({ id: out.length, kind, x, z, rot: Math.atan2(dx, dz) + (R() < 0.5 ? Math.PI : 0) + (R() - 0.5) * 0.3, tint: Math.floor(R() * 6) });
    }
    return false;
  };
  let last = -gap() * R();
  while (legs.length) {
    let s = 0, ok = false;
    for (let i = 0; i < 16 && !ok; i++) { s = last + gap(); if (s >= 0 && s < len) ok = park(s); } // another random distance if the spot is taken
    // a stretch with no room at all (water, a long bridge, a sanctuary): the first free spot after it
    if (!ok) for (s = Math.max(0, last + VEHICLE_GAP[1] * scale); s < len && !ok; s += 5) if (park(s)) { ok = true; break; }
    if (!ok) break; last = s;
  }
  return out;
}
