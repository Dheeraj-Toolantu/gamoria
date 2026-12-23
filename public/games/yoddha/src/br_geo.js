// Real-world map data for the battle royale: place search, OpenStreetMap features for the chosen
// square (Overpass API) and an offline fallback that invents a plausible town when the map
// servers cannot be reached. Output is a compact feature set in local metres around the centre
// (x = east, z = south), which br_mapgen.js converts into a battlefield.
//
// Map data © OpenStreetMap contributors (ODbL). Landmarks get a fantasy name, and the real road,
// area and landmark names are kept beside them so the battlefield still reads like the real map.

import { makeRng } from './net.js';

const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const NOMINATIM = 'https://nominatim.openstreetmap.org/search';

export const M_PER_DEG_LAT = 110540;
export const mPerDegLon = (lat) => 111320 * Math.cos(lat * Math.PI / 180);

export function bboxOf(center, sizeM) {
  const h = sizeM / 2;
  const dLat = h / M_PER_DEG_LAT, dLon = h / mPerDegLon(center.lat);
  return { s: center.lat - dLat, n: center.lat + dLat, w: center.lon - dLon, e: center.lon + dLon };
}

export async function searchPlace(q) {
  const u = `${NOMINATIM}?format=json&limit=6&q=${encodeURIComponent(q)}`;
  const r = await fetch(u, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error('search ' + r.status);
  return (await r.json()).map((p) => ({ name: p.display_name, lat: +p.lat, lon: +p.lon }));
}

function overpassQuery(b) {
  const bb = `(${b.s.toFixed(6)},${b.w.toFixed(6)},${b.n.toFixed(6)},${b.e.toFixed(6)})`;
  return `[out:json][timeout:60][maxsize:268435456];
(
  way["highway"~"^(motorway|trunk|motorway_link|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|residential|unclassified|living_street|pedestrian)$"]${bb};
  way["waterway"~"^(river|canal|stream)$"]${bb};
  way["natural"~"^(water|wood|scrub)$"]${bb};
  relation["natural"="water"]${bb};
  way["landuse"~"^(reservoir|basin|forest|commercial|retail|industrial|recreation_ground)$"]${bb};
  way["leisure"~"^(park|garden|stadium|nature_reserve)$"]${bb};
  nwr["amenity"~"^(hospital|clinic|school|college|university|fuel|place_of_worship|marketplace)$"]${bb};
  nwr["railway"~"^(station|halt|subway_entrance)$"]${bb};
  nwr["station"="subway"]${bb};
  node["shop"]${bb};
  node["natural"~"^(peak|hill)$"]${bb};
  node["place"~"^(suburb|neighbourhood|quarter|village|town|hamlet|locality|city_block)$"]${bb};
  nwr["historic"~"^(monument|castle|fort|ruins|archaeological_site|memorial)$"]${bb};
);
out tags geom qt;`;
}

async function fetchOverpass(b, signal, onStatus) {
  const body = 'data=' + encodeURIComponent(overpassQuery(b));
  let lastErr;
  for (const url of OVERPASS) {
    try {
      onStatus?.(`Reading the map (${new URL(url).host})…`);
      const r = await fetch(url, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      if (!j.elements) throw new Error('no data');
      return j.elements;
    } catch (e) { if (signal?.aborted) throw e; lastErr = e; }
  }
  throw lastErr || new Error('map servers unreachable');
}

// ------------------------------------------------------------------ OSM -> features
function classify(t) {
  const hw = t.highway;
  if (hw) {
    if (/^(motorway|trunk)/.test(hw)) return { type: 'road', cls: 'highway' };
    if (/^(primary|secondary|tertiary)/.test(hw)) return { type: 'road', cls: 'arterial' };
    return { type: 'road', cls: 'local' };
  }
  if (t.waterway) return { type: 'river', w: t.waterway === 'river' ? 22 : t.waterway === 'canal' ? 12 : 5 };
  if (t.natural === 'water' || t.landuse === 'reservoir' || t.landuse === 'basin') return { type: 'area', cls: 'water' };
  if (t.leisure === 'stadium') return { type: 'poi', cls: 'stadium', area: true };
  if (t.natural === 'wood' || t.natural === 'scrub' || t.landuse === 'forest' || t.leisure === 'park' || t.leisure === 'garden' || t.leisure === 'nature_reserve' || t.landuse === 'recreation_ground') return { type: 'area', cls: 'park' };
  if (t.landuse === 'commercial' || t.landuse === 'retail' || t.amenity === 'marketplace') return { type: 'area', cls: 'commercial' };
  if (t.landuse === 'industrial') return { type: 'area', cls: 'industrial' };
  const a = t.amenity;
  if (a === 'hospital' || a === 'clinic') return { type: 'poi', cls: 'hospital' };
  if (a === 'school' || a === 'college' || a === 'university') return { type: 'poi', cls: 'school' };
  if (a === 'fuel') return { type: 'poi', cls: 'fuel' };
  if (a === 'place_of_worship' || t.historic) return { type: 'poi', cls: 'worship', area: true };
  if (t.railway === 'subway_entrance' || t.station === 'subway' || t.subway === 'yes') return { type: 'poi', cls: 'metro' };
  if (t.railway === 'station' || t.railway === 'halt') return { type: 'poi', cls: 'railway' };
  if (t.natural === 'peak' || t.natural === 'hill') return { type: 'poi', cls: 'hill' };
  if (t.shop) return { type: 'shop' };
  return null;
}

export function normalizeOsm(elements, center, sizeM) {
  const kx = mPerDegLon(center.lat), kz = M_PER_DEG_LAT;
  const P = (lat, lon) => [Math.round((lon - center.lon) * kx), Math.round(-(lat - center.lat) * kz)];
  const flat = (geom) => { const a = []; for (const g of geom) { const [x, z] = P(g.lat, g.lon); a.push(x, z); } return a; };
  const out = { source: 'osm', center, sizeM, roads: [], rivers: [], areas: [], points: [], names: { roads: [], places: [] } };
  const nm = (t) => { const n = t['name:en'] || t.name_en || t['name:latin'] || t.name; return n ? String(n).slice(0, 48) : ''; };
  const roadNames = new Map();
  const lim = sizeM * 0.75;
  const inside = (x, z) => Math.abs(x) < lim && Math.abs(z) < lim;
  const centroid = (pts) => { let x = 0, z = 0; const n = pts.length / 2; for (let i = 0; i < pts.length; i += 2) { x += pts[i]; z += pts[i + 1]; } return [x / n, z / n]; };
  const span = (pts) => { let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity; for (let i = 0; i < pts.length; i += 2) { a = Math.min(a, pts[i]); b = Math.max(b, pts[i]); c = Math.min(c, pts[i + 1]); d = Math.max(d, pts[i + 1]); } return Math.max(b - a, d - c); };
  for (const el of elements) {
    const t = el.tags || {};
    if (t.place && el.type === 'node') { const n = nm(t); if (n) { const [x, z] = P(el.lat, el.lon); if (inside(x, z)) out.names.places.push({ n, x, z, k: t.place }); } continue; }
    const c = classify(t); if (!c) continue;
    let pts = null;
    if (el.type === 'node') pts = P(el.lat, el.lon);
    else if (el.type === 'way' && el.geometry) pts = flat(el.geometry);
    else if (el.type === 'relation' && el.members) {
      // Multipolygon water: keep the outer rings as separate areas.
      if (c.type === 'area') for (const m of el.members) if (m.role === 'outer' && m.geometry?.length > 2) out.areas.push({ cls: c.cls, ring: flat(m.geometry) });
      continue;
    }
    if (!pts || pts.length < 2) continue;
    if (c.type === 'road') {
      if (pts.length >= 4 && !t._nameOnly) out.roads.push({ cls: c.cls, pts, bridge: t.bridge && t.bridge !== 'no' ? 1 : 0, tunnel: t.tunnel && t.tunnel !== 'no' ? 1 : 0 });
      const n = nm(t); if (n && pts.length >= 4) (roadNames.get(n) || roadNames.set(n, { n, cls: c.cls, segs: [] }).get(n)).segs.push(pts);
    }
    else if (c.type === 'river') { if (pts.length >= 4 && !(t.tunnel && t.tunnel !== 'no')) out.rivers.push({ w: c.w, pts }); }
    else if (c.type === 'area') { if (pts.length >= 6) out.areas.push({ cls: c.cls, ring: pts }); }
    else if (c.type === 'shop') { if (inside(pts[0], pts[1])) out.points.push({ cls: 'shop', x: pts[0], z: pts[1] }); }
    else if (c.type === 'poi') {
      const [x, z] = pts.length > 2 ? centroid(pts) : pts;
      if (inside(x, z)) out.points.push({ cls: c.cls, x: Math.round(x), z: Math.round(z), size: pts.length > 2 ? Math.round(span(pts)) : 0, name: nm(t) || undefined });
    }
  }
  out.names.roads = roadLabels(roadNames, lim);
  out.names.places = dedupePlaces(out.names.places);
  return out;
}

// Road names: per name, its segments (simplified, inside the area), longest first, at most 260 names.
function roadLabels(byName, lim) {
  const rank = { highway: 3, arterial: 2, local: 1 }, out = [];
  for (const r of byName.values()) {
    const segs = []; let len = 0;
    for (const pts of r.segs) {
      const q = [];
      for (let i = 0; i < pts.length; i += 2) { if (Math.abs(pts[i]) > lim || Math.abs(pts[i + 1]) > lim) continue; const k = q.length; if (k && Math.hypot(pts[i] - q[k - 2], pts[i + 1] - q[k - 1]) < 25 && i < pts.length - 2) continue; q.push(pts[i], pts[i + 1]); }
      if (q.length >= 4) { segs.push(q); for (let i = 2; i < q.length; i += 2) len += Math.hypot(q[i] - q[i - 2], q[i + 1] - q[i - 1]); }
    }
    if (segs.length) out.push({ n: r.n, cls: r.cls, segs: segs.slice(0, 12), len: Math.round(len) });
  }
  return out.sort((a, b) => rank[b.cls] - rank[a.cls] || b.len - a.len).slice(0, 260);
}
function dedupePlaces(list) {
  const out = [];
  for (const p of list) if (!out.some((q) => q.n === p.n && Math.hypot(q.x - p.x, q.z - p.z) < 600)) out.push(p);
  return out.slice(0, 80);
}

// ------------------------------------------------------------------ offline fallback
// A fictional town with the same kinds of features, seeded by the chosen coordinates so the same
// spot always gives the same place.
export function syntheticArea(center, sizeM, seed) {
  const R = makeRng(seed ?? (Math.abs(Math.round(center.lat * 1e4) * 73856093 ^ Math.round(center.lon * 1e4) * 19349663) >>> 0));
  const h = sizeM / 2, out = { source: 'synthetic', center, sizeM, roads: [], rivers: [], areas: [], points: [] };
  const rr = (a, b) => a + R() * (b - a);
  const line = (x0, z0, x1, z1, n, jit) => { const p = []; for (let i = 0; i <= n; i++) { const t = i / n; p.push(Math.round(x0 + (x1 - x0) * t + (i && i < n ? rr(-jit, jit) : 0)), Math.round(z0 + (z1 - z0) * t + (i && i < n ? rr(-jit, jit) : 0))); } return p; };
  const blob = (cx, cz, r, n = 10) => { const p = []; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, k = r * rr(0.65, 1.15); p.push(Math.round(cx + Math.cos(a) * k), Math.round(cz + Math.sin(a) * k)); } return p; };
  // River across the map
  const rv = []; const rz = rr(-h * 0.4, h * 0.4), amp = rr(200, 500), ph = rr(0, 6);
  for (let i = 0; i <= 40; i++) { const x = -h * 1.1 + i / 40 * sizeM * 1.1; rv.push(Math.round(x), Math.round(rz + Math.sin(x / 700 + ph) * amp)); }
  out.rivers.push({ w: 26, pts: rv });
  // Highway diagonal, arterial grid, local lanes
  out.roads.push({ cls: 'highway', pts: line(-h * 1.05, rr(-h, h), h * 1.05, rr(-h, h), 12, 60), bridge: 0 });
  const av = [], ah = [];
  for (let i = 0; i < 4; i++) { const x = -h + (i + 0.5) * sizeM / 4 + rr(-150, 150); av.push(x); out.roads.push({ cls: 'arterial', pts: line(x, -h * 1.05, x + rr(-200, 200), h * 1.05, 10, 40), bridge: 0 }); }
  for (let i = 0; i < 4; i++) { const z = -h + (i + 0.5) * sizeM / 4 + rr(-150, 150); ah.push(z); out.roads.push({ cls: 'arterial', pts: line(-h * 1.05, z, h * 1.05, z + rr(-200, 200), 10, 40), bridge: 0 }); }
  for (let i = 0; i < 70; i++) {
    const x = rr(-h, h), z = rr(-h, h), len = rr(150, 450), vert = R() < 0.5;
    out.roads.push({ cls: 'local', pts: vert ? line(x, z, x + rr(-30, 30), z + len, 3, 10) : line(x, z, x + len, z + rr(-30, 30), 3, 10), bridge: 0 });
  }
  // Areas
  out.areas.push({ cls: 'water', ring: blob(rr(-h * 0.6, h * 0.6), rr(-h * 0.6, h * 0.6), rr(160, 260), 14) });
  for (let i = 0; i < 6; i++) out.areas.push({ cls: 'park', ring: blob(rr(-h * 0.85, h * 0.85), rr(-h * 0.85, h * 0.85), rr(120, 320), 12) });
  for (let i = 0; i < 3; i++) out.areas.push({ cls: 'commercial', ring: blob(av[i] ?? 0, ah[(i + 1) % 4] ?? 0, rr(120, 200), 8) });
  for (let i = 0; i < 2; i++) out.areas.push({ cls: 'industrial', ring: blob(rr(-h * 0.8, h * 0.8), rr(-h * 0.8, h * 0.8), rr(150, 230), 8) });
  // Points
  const pt = (cls, n) => { for (let i = 0; i < n; i++) out.points.push({ cls, x: Math.round(rr(-h * 0.9, h * 0.9)), z: Math.round(rr(-h * 0.9, h * 0.9)), size: 0 }); };
  pt('railway', 2); pt('metro', 4); pt('hospital', 3); pt('school', 5); pt('fuel', 4); pt('stadium', 1); pt('hill', 3); pt('worship', 4);
  // Generic street and sector names, so the offline land reads like a map too.
  const rn = new Map(), give = (n, r) => rn.set(n, { n, cls: r.cls, segs: [r.pts] });
  give('Ring Road', out.roads[0]);
  ['Station Road', 'Market Road', 'Temple Street', 'College Road'].forEach((n, i) => give(n, out.roads[1 + i]));
  ['Lake Road', 'Fort Road', 'Garden Avenue', 'Mill Road'].forEach((n, i) => give(n, out.roads[5 + i]));
  for (let i = 9; i < out.roads.length && i < 45; i++) give(`Lane ${i - 8}`, out.roads[i]);
  const places = [];
  for (let i = 0; i < 9; i++) places.push({ n: `Sector ${i + 1}`, x: Math.round(-h + ((i % 3) + 0.5) * sizeM / 3 + rr(-200, 200)), z: Math.round(-h + (Math.floor(i / 3) + 0.5) * sizeM / 3 + rr(-200, 200)), k: 'suburb' });
  out.names = { roads: roadLabels(rn, sizeM * 0.75), places };
  return out;
}

// Main entry: real data when possible, otherwise the offline fallback (and say so).
export async function loadArea(center, sizeM, { signal, onStatus, forceOffline, fromMap } = {}) {
  if (fromMap && !forceOffline) { // first choice: the features of the world map already on screen
    try {
      const f = await fromMap();
      if (f && f.roads.length >= 6) return f;
      if (f) onStatus?.('The world map shows little here; asking the OpenStreetMap servers…');
    } catch (e) { if (signal?.aborted) throw e; }
  }
  if (!forceOffline) {
    try {
      const els = await fetchOverpass(bboxOf(center, sizeM), signal, onStatus);
      const f = normalizeOsm(els, center, sizeM);
      if (f.roads.length + f.areas.length + f.points.length > 0) return f;
      onStatus?.('The map has almost nothing here; inventing the land instead…');
    } catch (e) {
      if (signal?.aborted) throw e;
      onStatus?.('Map servers unreachable; inventing a fictional land for this spot…');
    }
  }
  return syntheticArea(center, sizeM);
}

// Real ground height for the square: Terrarium elevation tiles (open data on AWS, the same tiles
// MapLibre's terrain examples use). Returns an n x n grid of metres, north row first, or null.
export const ELEV_TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export async function loadElevation(center, sizeM, { signal, n = 129, z = 13 } = {}) {
  const T = 256, Z2 = 2 ** z, lat0 = center.lat, lon0 = center.lon;
  const hLat = sizeM / 2 / 111320, hLon = sizeM / 2 / (111320 * Math.cos(lat0 * Math.PI / 180));
  const gx = (lon) => (lon + 180) / 360 * Z2 * T;
  const gy = (lat) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * Z2 * T; };
  const x0 = Math.floor(gx(lon0 - hLon) / T), x1 = Math.floor(gx(lon0 + hLon) / T), y0 = Math.floor(gy(lat0 + hLat) / T), y1 = Math.floor(gy(lat0 - hLat) / T);
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > 16) return null;
  const tiles = new Map();
  await Promise.all([...Array(x1 - x0 + 1)].flatMap((_, a) => [...Array(y1 - y0 + 1)].map(async (_, b) => {
    const tx = x0 + a, ty = y0 + b, url = ELEV_TILES.replace('{z}', z).replace('{x}', tx).replace('{y}', ty);
    const r = await fetch(url, { signal, mode: 'cors' }); if (!r.ok) throw new Error('elevation ' + r.status);
    const bmp = await createImageBitmap(await r.blob());
    const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(T, T) : Object.assign(document.createElement('canvas'), { width: T, height: T });
    const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
    tiles.set(tx + ',' + ty, g.getImageData(0, 0, T, T).data);
  })));
  const px = (X, Y) => { // metres at a global pixel
    const tx = Math.floor(X / T), ty = Math.floor(Y / T), d = tiles.get(tx + ',' + ty); if (!d) return null;
    const i = ((Math.floor(Y) - ty * T) * T + (Math.floor(X) - tx * T)) * 4; return d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768;
  };
  const out = new Array(n * n); let lo = Infinity, hi = -Infinity;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const X = gx(lon0 - hLon + (i / (n - 1)) * 2 * hLon), Y = gy(lat0 + hLat - (j / (n - 1)) * 2 * hLat), fx = X - Math.floor(X), fy = Y - Math.floor(Y);
    const a = px(X, Y), b = px(X + 1, Y), c = px(X, Y + 1), d = px(X + 1, Y + 1);
    const v = a == null ? 0 : (b == null || c == null || d == null) ? a : (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
    out[j * n + i] = Math.round(v * 10) / 10; lo = Math.min(lo, v); hi = Math.max(hi, v);
  }
  return { n, size: sizeM, h: out, lo: Math.round(lo), hi: Math.round(hi), src: 'terrarium' };
}

// Compact transfer form (host -> players in an online match).
export function packFeatures(f) { return JSON.stringify(f); }
export function unpackFeatures(s) { return typeof s === 'string' ? JSON.parse(s) : s; }

// ------------------------------------------------------------------ features from the loaded world map
// The picker map shows OpenStreetMap vector tiles (OpenMapTiles schema, served by OpenFreeMap). The
// features already loaded for the chosen square are turned into OSM-like elements, so the battlefield
// is built from exactly the map the player is looking at, with no second download.
const OMT_SHOP = /shop|store|grocery|bakery|butcher|clothes|clothing|supermarket|mall|marketplace|jewelry|books|hardware|furniture|electronics|mobile_phone|optician|pharmacy|chemist|convenience|kiosk|beauty|hairdresser|gift|toys|shoes|bag|florist/;
function omtTags(layer, p) {
  const c = p.class || '', s = p.subclass || '';
  const name = p.name_en || p['name:en'] || p['name:latin'] || p.name;
  const t = omtBase(layer, p, c, s);
  if (t && name) t.name = name;
  return t;
}
function omtBase(layer, p, c, s) {
  switch (layer) {
    case 'transportation_name': { // names only: these lines are not roads of their own
      if (/^(rail|transit|ferry|path|track|aerialway|pier)$/.test(c)) return null;
      return { highway: c === 'motorway' || c === 'trunk' ? c : /^(primary|secondary|tertiary)$/.test(c) ? c : 'residential', _nameOnly: 1 };
    }
    case 'place': return /^(suburb|neighbourhood|quarter|village|town|hamlet|locality|city_block|city)$/.test(c) ? { place: c } : null;
    case 'transportation': {
      if (/^(rail|transit|ferry|path|track|aerialway|pier|bridge)$/.test(c) || p.brunnel === 'ford') return null;
      const hw = c === 'motorway' || c === 'trunk' ? c : /^(primary|secondary|tertiary)$/.test(c) ? c : /^(minor|service|living_street|residential|unclassified|pedestrian)$/.test(c) ? 'residential' : null;
      if (!hw) return null;
      const t = { highway: hw }; if (p.brunnel === 'bridge') t.bridge = 'yes'; if (p.brunnel === 'tunnel') t.tunnel = 'yes'; return t;
    }
    case 'waterway': return /^(river|canal|stream)$/.test(c) ? { waterway: c, ...(p.brunnel === 'tunnel' ? { tunnel: 'yes' } : {}) } : null;
    case 'water': return c === 'swimming_pool' ? null : { natural: 'water' };
    case 'park': return { leisure: 'park' };
    case 'landcover': return c === 'wood' ? { natural: 'wood' } : (c === 'grass' && /park|garden|recreation/.test(s)) ? { leisure: 'park' } : null;
    case 'landuse': return /^(commercial|retail)$/.test(c) ? { landuse: 'commercial' } : c === 'industrial' ? { landuse: 'industrial' } : c === 'stadium' ? { leisure: 'stadium' } : /^(school|college|university)$/.test(c) ? { amenity: 'school' } : c === 'hospital' ? { amenity: 'hospital' } : null;
    case 'mountain_peak': return { natural: 'peak' };
    case 'poi': {
      if (c === 'hospital' || /^(hospital|clinic)$/.test(s)) return { amenity: 'hospital' };
      if (/^(school|college)$/.test(c) || /^(school|college|university)$/.test(s)) return { amenity: 'school' };
      if (c === 'fuel') return { amenity: 'fuel' };
      if (c === 'place_of_worship' || /^(monument|castle|fort|ruins|archaeological_site|memorial)$/.test(s) || c === 'castle' || c === 'monument') return c === 'place_of_worship' ? { amenity: 'place_of_worship' } : { historic: s || c };
      if (c === 'railway') return /subway/.test(s) ? { railway: 'subway_entrance' } : /^(station|halt)$/.test(s) ? { railway: 'station' } : null;
      if (c === 'stadium' || s === 'stadium') return { leisure: 'stadium' };
      if (OMT_SHOP.test(c) || OMT_SHOP.test(s)) return { shop: s || c };
      return null;
    }
  }
  return null;
}
export const TILE_LAYERS = ['transportation', 'transportation_name', 'place', 'waterway', 'water', 'park', 'landcover', 'landuse', 'poi', 'mountain_peak'];
export function elementsFromTiles(byLayer) {
  const out = [], seen = new Set(), g = (c) => c.map(([lon, lat]) => ({ lat, lon }));
  for (const layer in byLayer) for (const f of byLayer[layer]) {
    const tags = omtTags(layer, f.properties || {}); if (!tags) continue;
    const G = f.geometry; if (!G) continue;
    const key = layer + '|' + (f.id ?? '') + '|' + JSON.stringify(G.coordinates).slice(0, 80); // the same feature comes once per tile
    if (seen.has(key)) continue; seen.add(key);
    if (G.type === 'Point') out.push({ type: 'node', tags, lat: G.coordinates[1], lon: G.coordinates[0] });
    else if (G.type === 'MultiPoint') for (const c of G.coordinates) out.push({ type: 'node', tags, lat: c[1], lon: c[0] });
    else if (G.type === 'LineString') out.push({ type: 'way', tags, geometry: g(G.coordinates) });
    else if (G.type === 'MultiLineString') for (const l of G.coordinates) out.push({ type: 'way', tags, geometry: g(l) });
    else if (G.type === 'Polygon') out.push({ type: 'way', tags, geometry: g(G.coordinates[0]) });
    else if (G.type === 'MultiPolygon') for (const p of G.coordinates) out.push({ type: 'way', tags, geometry: g(p[0]) });
  }
  return out;
}
export function featuresFromTiles(byLayer, center, sizeM) {
  const f = normalizeOsm(elementsFromTiles(byLayer), center, sizeM); f.source = 'worldmap'; return f;
}
