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

// Parked along the road edges, more cars on the big roads and more cycles in the lanes.
export function placeVehicles(map, seed, quality = 'high') {
  const R = makeRng(seed ^ 0x7e11), out = [], want = { high: 48, ultra: 48, medium: 34, low: 22 }[quality] ?? 34;
  const N = map.N, free = (x, z, r) => {
    for (let dz = -r; dz <= r; dz += 2) for (let dx = -r; dx <= r; dx += 2) {
      const k = map.idx(x + dx, z + dz); if (k < 0 || map.block[k] || map.home[k] || map.zone[k] === Z.WATER || map.zone[k] === Z.EXCLUDED || map.zone[k] === Z.SANCT || map.h[k] < 0.2) return false;
    }
    return !out.some((v) => Math.hypot(v.x - x, v.z - z) < 14);
  };
  const roads = map.roads.filter((r) => r.pts.length >= 4);
  let len = 0; for (const r of roads) for (let i = 2; i < r.pts.length; i += 2) len += Math.hypot(r.pts[i] - r.pts[i - 2], r.pts[i + 1] - r.pts[i - 1]);
  if (!len) return out;
  const gap = Math.max(30, len / want);
  for (const r of roads) {
    let acc = R() * gap;
    for (let i = 2; i < r.pts.length && out.length < want; i += 2) {
      const ax = r.pts[i - 2], az = r.pts[i - 1], bx = r.pts[i], bz = r.pts[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.1) continue;
      for (let t = acc; t < L; t += gap) {
        const dx = (bx - ax) / L, dz = (bz - az) / L, side = R() < 0.5 ? 1 : -1, off = r.w / 2 - 0.4;
        const x = ax + dx * t - dz * off * side, z = az + dz * t + dx * off * side, k = map.idx(x, z);
        if (k < 0 || !map.road[k] || map.road[k] === RD.BRIDGE) continue;
        const big = r.cls !== 'local', q = R();
        const kind = big ? (q < 0.42 ? 'car' : q < 0.72 ? 'luna' : q < 0.9 ? 'cycle' : 'tricycle') : (q < 0.15 ? 'car' : q < 0.45 ? 'luna' : q < 0.8 ? 'cycle' : 'tricycle');
        if (!free(x, z, kind === 'car' ? 2 : 1)) continue;
        out.push({ id: out.length, kind, x, z, rot: Math.atan2(dx, dz) + (R() < 0.5 ? Math.PI : 0) + (R() - 0.5) * 0.3, tint: Math.floor(R() * 6) });
      }
      acc = Math.max(0, acc - L) % gap;
    }
  }
  return out;
}
