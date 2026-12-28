// The Rann Bhoomi world map: MapLibre GL (open source) with free OpenStreetMap vector tiles from
// OpenFreeMap (no API key), in the same game palette as the AR kite battle map: lush greens, bright
// water, warm roads, pastel 3D buildings and a sky with horizon haze when tilted. Falls back to the
// standard OSM raster tiles. The player picks the 5 km square on this map, the battlefield is built
// from the features it has loaded, and the converted battlefield is laid back over the same map.
import { VEHICLES, drawVehicleIcon } from './br_vehicles.js';
import { TILE_LAYERS, featuresFromTiles, mPerDegLon, M_PER_DEG_LAT } from './br_geo.js';

const VER = '5.24.2';
const VECTOR_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const OSM_ATTR = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';
const RASTER_STYLE = {
  version: 8,
  sources: { osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19, attribution: OSM_ATTR } },
  layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
};
const PAL = { land: '#bfe3a8', residential: '#cfe9bd', park: '#8fd47e', wood: '#74c26a', sand: '#f1e2b0', water: '#4fc3f7', waterLine: '#2ea8e6', road: '#fff8e1', roadMajor: '#ffe7a3', casing: '#d5be86', building: '#e9ddf7', building3d: '#d8c6f2' };
export const POI_ICON = { railway: '⚔️', metro: '🗝️', hospital: '🌿', school: '📜', fuel: '🔥', park: '🌳', commercial: '🪙', industrial: '⚒️', water: '🌊', stadium: '🏟️', hill: '🏰', worship: '🕊️', ruins: '🏚️' };

function loadTag(tag, attrs) {
  return new Promise((ok, fail) => { const e = document.createElement(tag); Object.assign(e, attrs); e.onload = ok; e.onerror = fail; document.head.append(e); });
}
let libP = null;
export function loadMapLibre() {
  if (window.maplibregl) return Promise.resolve(window.maplibregl);
  const cdn = `https://cdn.jsdelivr.net/npm/maplibre-gl@${VER}/dist/`;
  return (libP ||= (async () => {
    // bundled copy first (Android app), then the CDN
    loadTag('link', { rel: 'stylesheet', href: './vendor/maplibre/maplibre-gl.css' }).catch(() => loadTag('link', { rel: 'stylesheet', href: cdn + 'maplibre-gl.css' })).catch(() => {});
    await loadTag('script', { src: './vendor/maplibre/maplibre-gl.js' }).catch(() => loadTag('script', { src: cdn + 'maplibre-gl.js' }));
    if (!window.maplibregl) throw new Error('map library missing');
    return window.maplibregl;
  })().catch((e) => { libP = null; throw e; }));
}

function setP(map, id, prop, v) { try { map.setPaintProperty(id, prop, v); } catch (e) { /* not supported by this layer */ } }
function gameMapStyle(map) {
  const style = map.getStyle(); if (!style?.layers) return;
  for (const l of style.layers) {
    const src = l['source-layer'] || '', id = l.id;
    if (l.type === 'background') setP(map, id, 'background-color', PAL.land);
    else if (l.type === 'raster') { setP(map, id, 'raster-saturation', 0.25); setP(map, id, 'raster-contrast', 0.08); setP(map, id, 'raster-brightness-min', 0.06); }
    else if (src === 'water' && l.type === 'fill') { setP(map, id, 'fill-color', PAL.water); setP(map, id, 'fill-outline-color', PAL.waterLine); }
    else if (src === 'waterway' && l.type === 'line') setP(map, id, 'line-color', PAL.waterLine);
    else if ((src === 'park' || /park|grass|pitch|garden/.test(id)) && l.type === 'fill') setP(map, id, 'fill-color', PAL.park);
    else if (src === 'landcover' && l.type === 'fill') setP(map, id, 'fill-color', /wood|forest/.test(id) ? PAL.wood : /sand|beach/.test(id) ? PAL.sand : PAL.park);
    else if (src === 'landuse' && l.type === 'fill') setP(map, id, 'fill-color', /residential|suburb|neighbourhood/.test(id) ? PAL.residential : PAL.land);
    else if (src === 'transportation' && l.type === 'line' && !/rail|ferry|aerialway|path|track|pier/.test(id)) setP(map, id, 'line-color', /casing|outline/.test(id) ? PAL.casing : /motorway|trunk|primary|secondary/.test(id) ? PAL.roadMajor : PAL.road);
    else if (src === 'building' && l.type === 'fill') setP(map, id, 'fill-color', PAL.building);
    else if (src === 'building' && l.type === 'fill-extrusion') { setP(map, id, 'fill-extrusion-color', PAL.building3d); setP(map, id, 'fill-extrusion-opacity', 0.9); }
    if (l.type === 'symbol' && l.layout?.['text-field']) clearLabel(map, l, src);
  }
  try { map.setSky({ 'sky-color': '#3d8df5', 'horizon-color': '#cfe9ff', 'fog-color': '#e6f4ff', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.35, 'atmosphere-blend': 0.6 }); } catch (e) { /* older renderer */ }
}

// Real names stay readable over the battlefield: dark text on a thick light halo, road names and
// neighbourhoods from lower zooms so a 5 km square already shows them.
function clearLabel(map, l, src) {
  const id = l.id, place = src === 'place', road = src === 'transportation_name';
  setP(map, id, 'text-halo-color', place ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,250,0.95)');
  setP(map, id, 'text-halo-width', place ? 2.2 : 1.8); setP(map, id, 'text-halo-blur', 0.3);
  setP(map, id, 'text-color', place ? '#1e1438' : road ? '#3b2a12' : '#2a2440');
  try {
    if (road) map.setLayerZoomRange(id, /minor|path|service/.test(id) ? 13.4 : 11.6, 24);
    else if (place && /suburb|neighbourhood|quarter|village|town|other/.test(id)) map.setLayerZoomRange(id, Math.min(l.minzoom ?? 11, 11), l.maxzoom ?? 24);
  } catch (e) { /* layer not found */ }
}

// square corners [lng, lat] for a centre and side in metres (NW, NE, SE, SW)
export function squareCorners(c, sizeM) {
  const h = sizeM / 2, dl = h / mPerDegLon(c.lat), dp = h / M_PER_DEG_LAT;
  return [[c.lon - dl, c.lat + dp], [c.lon + dl, c.lat + dp], [c.lon + dl, c.lat - dp], [c.lon - dl, c.lat - dp]];
}

export class WorldMap {
  constructor(lib, container, center, sizeKm) {
    this.lib = lib; this.sizeM = sizeKm * 1000; this.center = { ...center }; this.locked = false; this.fellBack = false; this.markers = [];
    const map = this.map = new lib.Map({ container, style: VECTOR_STYLE, center: [center.lon, center.lat], zoom: 12.3, pitch: 0, maxPitch: 70, attributionControl: { compact: true } });
    map.addControl(new lib.NavigationControl({ visualizePitch: true }), 'bottom-right');
    map.on('error', (e) => {
      const msg = String(e?.error?.message ?? '');
      if (!this.fellBack && !map.isStyleLoaded() && /style|fetch|Failed|NetworkError|load/i.test(msg)) { this.fellBack = true; map.setStyle(RASTER_STYLE); }
    });
    // place names only when zoomed in (the big landmarks always)
    map.on('zoom', () => container.classList.toggle('brFar', map.getZoom() < 13.6));
    map.on('style.load', () => { gameMapStyle(map); this.addOverlays(); if (this.bf) this.drawBattlefield(this.bf); });
    map.on('move', () => { if (!this.locked) { const c = map.getCenter(); this.center = { lat: c.lat, lon: ((c.lng + 540) % 360) - 180 }; this.drawSquare(); } this.onMove?.(this.center); });
    const lbl = document.createElement('div'); lbl.className = 'brSqTag'; lbl.textContent = `${sizeKm} km × ${sizeKm} km battlefield`;
    this.tag = new lib.Marker({ element: lbl, anchor: 'bottom-left' });
  }
  get vectorSource() { const s = this.map.getStyle()?.sources || {}; return Object.keys(s).find((k) => s[k].type === 'vector'); }
  addOverlays() {
    const m = this.map;
    if (m.getSource('brSquare')) return;
    m.addSource('brSquare', { type: 'geojson', data: this.squareGeo() });
    m.addLayer({ id: 'brMask', type: 'fill', source: 'brSquare', filter: ['==', ['get', 'k'], 'mask'], paint: { 'fill-color': '#0a060e', 'fill-opacity': 0.42 } });
    m.addLayer({ id: 'brEdge', type: 'line', source: 'brSquare', filter: ['==', ['get', 'k'], 'edge'], paint: { 'line-color': '#f2c14e', 'line-width': 3 } });
    this.drawSquare();
  }
  squareGeo() {
    const q = squareCorners(this.center, this.sizeM), ring = [...q, q[0]];
    return { type: 'FeatureCollection', features: [
      { type: 'Feature', properties: { k: 'mask' }, geometry: { type: 'Polygon', coordinates: [[[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]], [...ring].reverse()] } },
      { type: 'Feature', properties: { k: 'edge' }, geometry: { type: 'LineString', coordinates: ring } },
    ] };
  }
  drawSquare() {
    this.map.getSource('brSquare')?.setData(this.squareGeo());
    this.tag.setLngLat(squareCorners(this.center, this.sizeM)[0]).addTo(this.map);
  }
  setCenter(c, fly = true) { this.unlock(); this.center = { ...c }; if (fly) this.map.flyTo({ center: [c.lon, c.lat], zoom: 12.3, pitch: 0, bearing: 0, speed: 1.6 }); else this.map.jumpTo({ center: [c.lon, c.lat] }); this.drawSquare(); }
  resize() { this.map.resize(); }
  // Frame the square from above and wait until its tiles are loaded.
  async frame() {
    const q = squareCorners(this.center, this.sizeM);
    this.locked = true;
    this.map.fitBounds([q[3], q[1]], { padding: 24, pitch: 0, bearing: 0, duration: 700 });
    await new Promise((r) => { let done = false; const fin = () => { if (!done) { done = true; r(); } }; setTimeout(() => this.map.once('idle', fin), 750); setTimeout(fin, 9000); });
  }
  // The features of the loaded vector tiles inside the square, as battlefield input.
  async features() {
    const src = this.vectorSource; if (!src) return null; // raster fallback has no features
    await this.frame();
    const byLayer = {};
    for (const L of TILE_LAYERS) { try { byLayer[L] = this.map.querySourceFeatures(src, { sourceLayer: L }); } catch (e) { byLayer[L] = []; } }
    return featuresFromTiles(byLayer, { ...this.center }, this.sizeM);
  }
  // Lay the converted battlefield over the same map, tilt for a 3D look, and pin the fantasy places.
  showBattlefield(bf) { this.bf = bf; this.locked = true; this.drawBattlefield(bf); }
  drawBattlefield(bf) {
    const m = this.map, q = squareCorners(bf.center, this.sizeM);
    const url = bf.canvas.toDataURL('image/jpeg', 0.9);
    if (m.getSource('brField')) { m.getSource('brField').updateImage({ url, coordinates: q }); }
    else if (m.isStyleLoaded()) {
      m.addSource('brField', { type: 'image', url, coordinates: q });
      m.addLayer({ id: 'brField', type: 'raster', source: 'brField', paint: { 'raster-opacity': 0, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, this.fieldBefore());
      this.fadeField(bf.opacity ?? this.defaultOpacity());
    }
    if (m.getSource('brZone')) m.getSource('brZone').setData(bf.zone);
    else if (m.isStyleLoaded()) { m.addSource('brZone', { type: 'geojson', data: bf.zone }); m.addLayer({ id: 'brZone', type: 'line', source: 'brZone', paint: { 'line-color': '#5ab8ff', 'line-width': 2.5, 'line-dasharray': [2, 1.5] } }); }
    this.clearMarkers();
    for (const v of bf.rides || []) {
      const el = document.createElement('canvas'); el.className = 'brRide'; el.width = el.height = 44; el.title = v.name; drawVehicleIcon(el.getContext('2d'), 22, 22, 19, v.kind);
      this.markers.push(new this.lib.Marker({ element: el, anchor: 'center' }).setLngLat([v.lon, v.lat]).addTo(m));
    }
    const rides = this.markers.length;
    for (const p of bf.pois) {
      const el = document.createElement('div'); el.className = 'brPin' + (p.big ? ' big' : '') + (p.neutral ? ' calm' : '') + (p.cat === 'ruins' ? ' minor' : '');
      el.innerHTML = `<span><em>${POI_ICON[p.cat] || '✦'}</em></span><b></b>`; el.querySelector('b').textContent = p.name; el.title = p.fn + (p.real ? ` · ${p.real}` : '');
      if (p.real) { const r = document.createElement('i'); r.textContent = p.real; el.querySelector('b').append(r); }
      el.style.animationDelay = ((this.markers.length - rides) * 18) + 'ms';
      this.markers.push(new this.lib.Marker({ element: el, anchor: 'bottom' }).setLngLat([p.lon, p.lat]).addTo(m));
    }
    // Area names: the vector map labels them itself; over plain tiles or invented land add them here.
    if (!this.vectorSource || bf.synthetic) for (const a of bf.places) {
      const el = document.createElement('div'); el.className = 'brAreaTag'; el.textContent = a.n;
      this.markers.push(new this.lib.Marker({ element: el, anchor: 'center' }).setLngLat([a.lon, a.lat]).addTo(m));
    }
    const c = squareCorners(bf.center, this.sizeM);
    m.fitBounds([c[3], c[1]], { padding: 30, pitch: 48, bearing: -12, duration: 1400 });
    this.tag.setLngLat(c[0]);
  }
  // The battlefield goes under the real roads, buildings and names (vector map), so the converted
  // map still reads as the real one; over raster tiles (names baked in) it is kept lighter.
  fieldBefore() {
    const L = this.map.getStyle()?.layers || [];
    const f = L.find((l) => l['source-layer'] === 'transportation' || l['source-layer'] === 'building' || l.type === 'symbol');
    return f ? f.id : this.map.getLayer('brMask') ? 'brMask' : undefined;
  }
  defaultOpacity() { return this.vectorSource ? 0.78 : 0.5; }
  fadeField(to) {
    const m = this.map, t0 = performance.now(), D = 1100;
    cancelAnimationFrame(this.fadeRaf);
    const step = () => { const k = Math.min(1, (performance.now() - t0) / D); if (m.getLayer('brField')) m.setPaintProperty('brField', 'raster-opacity', to * k * k * (3 - 2 * k)); if (k < 1) this.fadeRaf = requestAnimationFrame(step); };
    step();
  }
  setFieldOpacity(o) { if (this.bf) this.bf.opacity = o; if (this.map.getLayer('brField')) this.map.setPaintProperty('brField', 'raster-opacity', o); }
  clearMarkers() { this.markers.forEach((k) => k.remove()); this.markers = []; }
  clearBattlefield() {
    const m = this.map; this.bf = null; this.clearMarkers();
    for (const id of ['brField', 'brZone']) { if (m.getLayer(id)) m.removeLayer(id); if (m.getSource(id)) m.removeSource(id); }
  }
  unlock() { if (this.bf) this.clearBattlefield(); this.locked = false; this.map.easeTo({ pitch: 0, bearing: 0, duration: 500 }); }
}

// Convert a generated battlefield into what showBattlefield draws (lat/lon pins, barrier ring).
export function battlefieldOverlay(map, features, canvas, theme, FEATURE) {
  const c = features.center, sizeM = features.sizeM, k = sizeM / map.W;
  const ll = (x, z) => ({ lon: c.lon + (x * k) / mPerDegLon(c.lat), lat: c.lat - (z * k) / M_PER_DEG_LAT });
  const pois = map.pois.map((p) => ({ ...ll(p.x, p.z), name: p.name, real: p.real || (p.near ? 'near ' + p.near : ''), cat: p.cat, neutral: p.neutral, big: p.cat === 'stadium' || p.cat === 'railway' || p.cat === 'metro', fn: theme.names[p.cat] + (FEATURE[p.cat] ? ' · ' + FEATURE[p.cat].fn : '') }));
  const z0 = map.zones[0], ring = [];
  for (let i = 0; i <= 64; i++) { const a = (i / 64) * Math.PI * 2, p = ll(z0.x + Math.cos(a) * z0.r, z0.z + Math.sin(a) * z0.r); ring.push([p.lon, p.lat]); }
  const places = (map.labels?.places || []).map((p) => ({ ...ll(p.x, p.z), n: p.n }));
  const rides = (map.vehicles || []).map((v) => ({ ...ll(v.x, v.z), kind: v.kind, name: VEHICLES[v.kind].name }));
  return { center: c, canvas, pois, places, rides, synthetic: features.source === 'synthetic', zone: { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: ring } }] } };
}
