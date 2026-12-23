// Builds the 3D battlefield for a generated map (br_mapgen.js): painted terrain, water, sky,
// instanced landmarks, houses, trees and props, bridges and fords, and the shrinking Maya barrier.
import * as THREE from 'three';
import { Z, RD, DECK_Y } from './br_mapgen.js';
import { THEMES } from './br_rules.js';
import { WALL_H, WALL_T, DOOR_H, DOOR_W } from './br_house.js';
import { makeRng } from './net.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const TILE = 320; // metres: the map's static batches are split into tiles this size

// Default look for themes that do not define one.
const LOOK = { hemi: [0xcfe2ff, 0x6a5a40, 1.15], sun: [0xfff0d8, 2.6], sunDir: [0.5, 0.42, -0.6], fog: [190, 1.2], trees: 'broad', leaf: [0x3f6a2c, 0x58782f, 0x2f5a2a], plaster: 0xe8d9bc, roof: 0x9a4a2e, stone: 0xb9a48a, bank: [196, 176, 132], water: 0x2a6f8c, weather: null, grass: 0x7a8a3a, flowers: [], clouds: 0.5 };
// Palm fronds: seven drooping blades in one geometry.
const FROND = (() => {
  const parts = [];
  for (let i = 0; i < 7; i++) { const b = new THREE.BoxGeometry(0.5, 0.05, 3.4).translate(0, 0, 1.7); b.rotateX(0.45 + (i % 2) * 0.2); b.rotateY(i * Math.PI * 2 / 7); parts.push(b); }
  const g = mergeGeometries(parts); parts.forEach((b) => b.dispose()); return g;
})();
// A grass clump: three crossed blades, tips lighter (vertex colour).
const TUFT = (() => {
  const pos = [], col = [];
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4, r = 0.12 + (i % 3) * 0.08, bx = Math.cos(a) * r, bz = Math.sin(a) * r, w = 0.045, h = 0.55 + (i % 4) * 0.14;
    const tx = bx * 2.2, tz = bz * 2.2, px = -Math.sin(a) * w, pz = Math.cos(a) * w;
    pos.push(bx - px, 0, bz - pz, bx + px, 0, bz + pz, tx, h, tz); col.push(0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1.2, 1.2, 1.05);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  return g;
})();
const SHARED = [FROND, TUFT];
// Seeded 2D value noise (for painting the ground).
function noise2(seed) {
  const R = makeRng(seed), P = new Float32Array(256 * 256); for (let i = 0; i < P.length; i++) P[i] = R();
  const at = (x, y) => P[((y & 255) << 8) | (x & 255)];
  const n = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y); let fx = x - xi, fy = y - yi; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1); return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy; };
  return (x, y) => n(x, y) * 0.55 + n(x * 2.1 + 17, y * 2.1 + 9) * 0.3 + n(x * 4.3 + 41, y * 4.3 + 23) * 0.15;
}

const UNIT = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
const CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 10).translate(0, 0.5, 0);
const CYL6 = new THREE.CylinderGeometry(0.5, 0.5, 1, 6).translate(0, 0.5, 0);
const CONE4 = new THREE.ConeGeometry(0.72, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0);
const CONE8 = new THREE.ConeGeometry(0.5, 1, 8).translate(0, 0.5, 0);
const DOME = new THREE.SphereGeometry(0.5, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
const BALL = new THREE.IcosahedronGeometry(0.5, 1);
const ROCK = new THREE.DodecahedronGeometry(0.5, 0);
const BOWL = new THREE.CylinderGeometry(0.5, 0.25, 0.4, 10).translate(0, 0.2, 0);
const FLAME = new THREE.ConeGeometry(0.3, 1, 6).translate(0, 0.5, 0);

function mat(color, o = {}) { return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...o }); }

export class BRWorld {
  constructor(scene, map, q, opts = {}) {
    this.opts = opts;
    this.scene = scene; this.map = map; this.q = q; this.group = new THREE.Group(); scene.add(this.group);
    this.theme = THEMES[map.theme] || THEMES.itihasa;
    const L = this.look = { ...LOOK, ...(this.theme.look || {}) };
    this.grade = L.grade || null;
    this.flames = []; this.t = 0; this.tv = new THREE.Vector3();
    const glow = L.glow || 1;
    const M = this.M = {
      plaster: mat(L.plaster), stone: mat(L.stone), dark: mat(0x5b4f49), roof: mat(L.roof), wood: mat(0x6e4a2c), cloth: mat(0xffffff),
      gold: mat(0xd9a63a, { metalness: 0.7, roughness: 0.35 }), moss: mat(0x7f8a6a), rock: mat(0x8e8578, { flatShading: true }), sand: mat(0xcdb48c),
      leaf: mat(0xffffff, { roughness: 0.9 }), leaf2: mat(0x58782f), snow: mat(0xf4f8ff, { roughness: 0.7 }), bark: mat(L.trees === 'palm' ? 0x8a6a48 : L.trees === 'pine' ? 0x4a3628 : 0x5a4330), bush: mat(L.leaf[0]), black: mat(0x0a0810, { roughness: 1 }),
      glowBlue: mat(0x101820, { emissive: 0x3aa8ff, emissiveIntensity: 2.2 * glow }), glowGreen: mat(0x10201a, { emissive: 0x58ffb0, emissiveIntensity: 1.6 * glow }),
      fire: new THREE.MeshBasicMaterial({ color: 0xffa040, toneMapped: false }), rune: mat(0x40382f, { emissive: 0xffc870, emissiveIntensity: 0.9 * glow }),
      wall: mat(0xffffff, { roughness: 0.92 }), floor: mat(0xffffff, { roughness: 0.8 }), clay: mat(0xb87050, { roughness: 0.85 }),
      glass: mat(0x1a2a3a, { roughness: 0.15, metalness: 0.4, emissive: 0x0a1420, emissiveIntensity: 0.5 }),
      water: new THREE.MeshStandardMaterial({ color: L.water, roughness: L.ice ? 0.3 : 0.06, metalness: L.ice ? 0 : 0.25, transparent: true, opacity: L.ice ? 0.94 : 0.84 }),
    };
    this.buildSky();
    this.buildTerrain();
    this.buildStructures();
    this.buildTrees();
    this.buildBridges();
    this.buildBarrier();
    if (q.detail >= 1 && !L.snowCap) this.buildGrass();
    if (L.weather) this.buildWeather(L.weather, q.detail);
  }
  dispose() {
    this.scene.remove(this.group); this.scene.fog = null; this.scene.background = null;
    this.group.traverse((o) => { if (o.geometry && ![UNIT, CYL, CYL6, CONE4, CONE8, DOME, BALL, ROCK, BOWL, FLAME, ...SHARED].includes(o.geometry)) o.geometry.dispose(); });
    Object.values(this.M).forEach((m) => m.dispose()); this.groundTex?.dispose(); this.detail?.dispose(); this.weatherTex?.dispose();
    for (const m of this.extraMats || []) m.dispose();
  }

  // ---------------------------------------------------------------- sky + light
  buildSky() {
    const T = this.theme.sky, L = this.look, night = L.night ? 1 : 0;
    const sd = new THREE.Vector3(...L.sunDir).normalize(); this.sunDir = sd;
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(T.top) }, hor: { value: new THREE.Color(T.horizon) }, sun: { value: sd }, sunC: { value: new THREE.Color(L.sun[0]) }, night: { value: night }, clouds: { value: L.clouds ?? 0.5 }, uT: { value: 0 } },
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); vec4 p = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*p; gl_Position.z = gl_Position.w; }',
      fragmentShader: `uniform vec3 top, hor, sun, sunC; uniform float night, clouds, uT; varying vec3 vD;
        float h3(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7)))*43758.5453); }
        float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); float a = h3(vec3(i,0.0)), b = h3(vec3(i+vec2(1.0,0.0),0.0)), c = h3(vec3(i+vec2(0.0,1.0),0.0)), d = h3(vec3(i+vec2(1.0,1.0),0.0)); return mix(mix(a,b,f.x), mix(c,d,f.x), f.y); }
        void main(){
          vec3 d = normalize(vD); float h = clamp(d.y, 0.0, 1.0);
          vec3 c = mix(hor, top, pow(h, 0.5));
          float s = max(dot(d, sun), 0.0);
          { // stars and moon fade in with the night; the sun by day
            vec3 q = floor(d*380.0); float st = step(0.9972, h3(q));
            c += vec3(st) * (0.55 + 0.45*sin(uT*2.0 + h3(q+1.0)*40.0)) * smoothstep(0.03, 0.35, d.y) * smoothstep(0.4, 0.9, night);
            c += sunC * mix(smoothstep(0.9994, 0.9997, s)*5.0 + pow(s, 12.0)*0.35 + pow(s, 3.0)*0.12, smoothstep(0.9988, 0.9991, s)*2.2 + pow(s, 40.0)*0.35 + pow(s, 6.0)*0.08, step(0.5, night));
          }
          if (clouds > 0.0) {
            vec2 uv = d.xz / (d.y + 0.3) * 1.2 + vec2(uT*0.006, uT*0.002);
            float cl = n2(uv*2.0)*0.55 + n2(uv*5.3)*0.3 + n2(uv*11.0)*0.15;
            cl = smoothstep(0.62 - clouds*0.18, 0.92, cl) * smoothstep(0.07, 0.32, d.y);
            vec3 cc = mix(hor, vec3(1.0), 0.55) * mix(1.0, 0.18, night) + sunC*pow(s, 4.0)*0.3;
            c = mix(c, cc, cl * 0.85);
          }
          if (d.y < 0.0) c = hor * 0.85;
          gl_FragColor = vec4(c, 1.0);
        }`,
    }));
    sky.scale.setScalar(2400); sky.frustumCulled = false; sky.renderOrder = -1; this.sky = sky; this.group.add(sky);
    const far = (this.q.detail >= 2 ? 760 : this.q.detail === 1 ? 560 : 400) * L.fog[1];
    this.scene.fog = new THREE.Fog(T.fog, L.fog[0], far);
    const hemi = this.hemi = new THREE.HemisphereLight(L.hemi[0], L.hemi[1], L.hemi[2]); this.group.add(hemi);
    const sun = this.sun = new THREE.DirectionalLight(L.sun[0], L.sun[1]);
    this.sunOff = sd.clone().multiplyScalar(120); sun.position.copy(this.sunOff);
    if (this.q.shadows) { sun.castShadow = true; sun.shadow.mapSize.set(this.q.shadows, this.q.shadows); const c = sun.shadow.camera; c.left = c.bottom = -70; c.right = c.top = 70; c.near = 1; c.far = 320; sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.6; }
    this.group.add(sun); this.group.add(sun.target);
    this.initCycle(T, L, sd);
  }
  // Day and night: the theme's light is the daytime reference; the sun crosses the sky (one day per
  // DAY seconds), sets in orange, and the moon takes over with cool light, stars and darker fog.
  // Night themes keep their fixed night.
  initCycle(T, L, sd) {
    const on = this.opts?.dayCycle !== false && !L.night;
    const el = Math.asin(Math.min(1, Math.max(-1, sd.y)));
    this.cyc = { on, DAY: 960, p0: 0.25 + (el / (Math.PI / 2)) * 0.25 + 0.1, az0: Math.atan2(sd.z, sd.x),
      top: new THREE.Color(T.top), hor: new THREE.Color(T.horizon), fog: new THREE.Color(T.fog), sunC: new THREE.Color(L.sun[0]), sunI: L.sun[1],
      h0: new THREE.Color(L.hemi[0]), h1: new THREE.Color(L.hemi[1]), hI: L.hemi[2],
      nTop: new THREE.Color(0x070c22), nHor: new THREE.Color(0x1a2646), nFog: new THREE.Color(0x141c34), moon: new THREE.Color(0xa8bcff), dusk: new THREE.Color(0xff8a48), c: new THREE.Color() };
    this.timeOfDay = on ? this.cyc.p0 % 1 : L.night ? 0 : 0.5;
  }
  stepCycle() {
    const C = this.cyc; if (!C?.on) return;
    const p = (C.p0 + this.t / C.DAY) % 1, e = Math.sin((p - 0.25) * Math.PI * 2); this.timeOfDay = p;
    const day = THREE.MathUtils.smoothstep(e, -0.1, 0.18), dusk = Math.exp(-(((e - 0.04) / 0.16) ** 2)), az = C.az0 + (p - 0.5) * Math.PI;
    const ce = Math.sqrt(Math.max(0, 1 - e * e)), sunV = this.tv.set(Math.cos(az) * ce, e, Math.sin(az) * ce);
    const lightDir = day > 0.35 ? sunV.clone() : sunV.clone().multiplyScalar(-1); if (lightDir.y < 0.12) lightDir.y = 0.12; lightDir.normalize();
    this.sunOff.copy(lightDir).multiplyScalar(120); this.sunDir = lightDir;
    const u = this.sky.material.uniforms, c = C.c;
    u.sun.value.copy(lightDir); u.night.value = 1 - day;
    u.sunC.value.copy(C.sunC).lerp(C.dusk, dusk * 0.75).lerp(C.moon, 1 - day);
    u.top.value.copy(C.nTop).lerp(c.copy(C.top).lerp(C.dusk, dusk * 0.25), day);
    u.hor.value.copy(C.nHor).lerp(c.copy(C.hor).lerp(C.dusk, dusk * 0.55), day);
    this.scene.fog.color.copy(C.nFog).lerp(c.copy(C.fog).lerp(C.dusk, dusk * 0.35), day); this.hazeC?.copy(this.scene.fog.color);
    this.sun.color.copy(C.sunC).lerp(C.dusk, dusk * 0.7).lerp(C.moon, 1 - day);
    this.sun.intensity = C.sunI * (0.28 + 0.72 * day) * (1 - dusk * 0.25) * (this.flashK ? 1 + this.flashK * 3 : 1);
    this.hemi.color.copy(C.h0).lerp(C.moon, (1 - day) * 0.6); this.hemi.groundColor.copy(C.h1).multiplyScalar(0.5 + 0.5 * day);
    this.hemi.intensity = C.hI * (0.45 + 0.55 * day) * (this.flashK ? 1 + this.flashK * 2.5 : 1);
    this.night = 1 - day;
  }
  // Thunderstorms in the rains: a flash over the land, a bolt in the distance, thunder after the delay.
  stepStorm(dt, camPos) {
    if (this.flashK) { this.flashK = Math.max(0, this.flashK - dt * 5); if (!this.cyc?.on) { this.hemi.intensity = this.look.hemi[2] * (1 + this.flashK * 2.5); } }
    if (this.look.weather !== 'rain' || !camPos) return;
    this.stormT = (this.stormT ?? 6 + Math.random() * 10) - dt;
    if (this.stormT > 0) return;
    this.stormT = 9 + Math.random() * 22;
    const a = Math.random() * Math.PI * 2, d = 60 + Math.random() * 160, x = camPos.x + Math.cos(a) * d, z = camPos.z + Math.sin(a) * d;
    this.flashK = 1; this.hooks?.lightning?.({ x, z, y: this.map.terrain(x, z), delay: d / 340 });
  }
  follow(p) { // keep the shadow box around the local player
    this.sun.position.set(p.x + this.sunOff.x, p.y + this.sunOff.y, p.z + this.sunOff.z); this.sun.target.position.set(p.x, p.y, p.z);
    this.sky.position.copy(p);
  }

  // ---------------------------------------------------------------- terrain
  paintGround(size) {
    const map = this.map, N = map.N, C = this.theme.colors, L = this.look;
    const rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
    const col = { [Z.FIELD]: rgb(C.field), [Z.FOREST]: rgb(C.forest), [Z.BAZAAR]: rgb(C.bazaar), [Z.FORGE]: rgb(C.forge), [Z.WATER]: rgb(C.water), [Z.COLOSSEUM]: rgb(C.colosseum), [Z.SANCT]: rgb(C.sanctuary), [Z.EXCLUDED]: rgb(C.excluded), [Z.VILLAGE]: rgb(C.village) };
    const f2 = rgb(C.field2), sandy = L.bank, snow = [238, 244, 250];
    const grassC = new THREE.Color(L.grass), grass = [grassC.r * 255, grassC.g * 255, grassC.b * 255];
    const small = document.createElement('canvas'); small.width = small.height = N; const sx = small.getContext('2d'); const img = sx.createImageData(N, N);
    const R = makeRng(map.seed), nz = noise2(map.seed + 77);
    const mix = (c, t, k) => [c[0] + (t[0] - c[0]) * k, c[1] + (t[1] - c[1]) * k, c[2] + (t[2] - c[2]) * k];
    // light direction for the baked hill shade (soft relief that also shows on the minimap)
    const ld = this.sunDir || new THREE.Vector3(0.5, 0.42, -0.6).normalize();
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, z = map.zone[k], h = map.h[k]; let c = col[z] || col[0];
      const big = nz(i / 38, j / 38), fine = nz(i / 7 + 100, j / 7 + 100);
      if (z === Z.FIELD) { c = mix(c, f2, Math.min(1, Math.max(0, big * 1.6 - 0.3))); c = mix(c, grass, Math.max(0, fine - 0.55) * 0.9); }
      else if (z === Z.FOREST) c = mix(c, [c[0] * 0.6, c[1] * 0.7, c[2] * 0.6], Math.max(0, fine - 0.4));
      else if (z === Z.VILLAGE || z === Z.SANCT) c = mix(c, col[Z.FIELD], Math.max(0, big - 0.45) * 0.8);
      if (z !== Z.WATER && h < 0.8 && h >= -0.7) c = mix(c, sandy, 0.6); // banks and fords
      if (z === Z.WATER) { c = h > -0.7 ? sandy : mix(c, [c[0] * 0.55, c[1] * 0.6, c[2] * 0.7], Math.min(1, -h / 6)); }
      if (z !== Z.WATER) {
        if (L.snowCap) c = mix(c, snow, Math.min(1, Math.max(z === Z.FOREST ? 0.35 : 0, (h - 2) / 8)));
        else { const hi = Math.min(1, Math.max(0, (h - 3) / 12)); c = mix(c, [130, 124, 112], hi * 0.3); }
        // hill shade
        const hx = map.h[j * N + Math.min(N - 1, i + 1)] - map.h[j * N + Math.max(0, i - 1)], hz = map.h[Math.min(N - 1, j + 1) * N + i] - map.h[Math.max(0, j - 1) * N + i];
        const nx = -hx / (2 * map.cell), nzz = -hz / (2 * map.cell), inv = 1 / Math.hypot(nx, 1, nzz);
        const sh = Math.max(0, (nx * ld.x + ld.y + nzz * ld.z) * inv); const f = 0.78 + sh * 0.32;
        c = [c[0] * f, c[1] * f, c[2] * f];
      }
      const n = (R() - 0.5) * 12 + (fine - 0.5) * 16;
      img.data[k * 4] = c[0] + n; img.data[k * 4 + 1] = c[1] + n; img.data[k * 4 + 2] = c[2] + n; img.data[k * 4 + 3] = 255;
    }
    sx.putImageData(img, 0, 0);
    const cv = document.createElement('canvas'); cv.width = cv.height = size; const g = cv.getContext('2d');
    g.imageSmoothingEnabled = true; g.drawImage(small, 0, 0, size, size);
    const s = size / map.W, P = (v) => (v + map.W / 2) * s;
    // Flowers, grass speckles and pebbles painted into the fields.
    const fl = L.flowers || [], hexs = fl.map((c) => '#' + new THREE.Color(c).getHexString());
    const dots = Math.round(size * size / 260);
    for (let n = 0; n < dots; n++) {
      const x = R() * map.W - map.W / 2, z = R() * map.W - map.W / 2, k = map.idx(x, z); if (k < 0 || map.road[k]) continue;
      const zn = map.zone[k]; if (zn !== Z.FIELD && zn !== Z.FOREST && zn !== Z.SANCT && zn !== Z.VILLAGE) continue;
      const r = R(); if (map.h[k] < 0.8) continue;
      if (hexs.length && r < 0.16 && zn !== Z.FOREST) { g.fillStyle = hexs[Math.floor(R() * hexs.length)]; g.globalAlpha = 0.85; g.fillRect(P(x), P(z), s * 0.5, s * 0.5); }
      else { const v = R() < 0.5 ? 'rgba(255,255,230,0.10)' : 'rgba(0,20,0,0.14)'; g.fillStyle = v; g.globalAlpha = 1; g.fillRect(P(x), P(z), s * 0.9, s * 0.9); }
    }
    g.globalAlpha = 1;
    // Roads: soft shadow, stone edge, paved centre; royal roads get a central line of slabs.
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const pass of [0, 1, 2, 3]) for (const rd of map.roads) {
      const w = rd.w * s; if (pass === 3 && rd.cls === 'local') continue;
      g.strokeStyle = pass === 0 ? 'rgba(0,0,0,0.18)' : pass === 1 ? C.roadEdge : pass === 2 ? (rd.cls === 'highway' ? C.highway : C.road) : 'rgba(255,240,210,0.35)';
      g.lineWidth = pass === 0 ? w + 5 * s : pass === 1 ? w + 2 * s : pass === 2 ? w : Math.max(1, w * 0.12);
      if (pass === 3) g.setLineDash([3 * s, 4 * s]); else g.setLineDash([]);
      g.beginPath(); for (let i = 0; i < rd.pts.length; i += 2) (i ? g.lineTo : g.moveTo).call(g, P(rd.pts[i]), P(rd.pts[i + 1])); g.stroke();
    }
    g.setLineDash([]);
    // Wheel ruts / wet sheen down the middle of every road
    g.strokeStyle = L.wet ? 'rgba(160,190,200,0.18)' : 'rgba(0,0,0,0.08)'; g.lineWidth = Math.max(1, s * 0.6);
    for (const rd of map.roads) { if (rd.cls === 'highway') continue; g.beginPath(); for (let i = 0; i < rd.pts.length; i += 2) (i ? g.lineTo : g.moveTo).call(g, P(rd.pts[i]), P(rd.pts[i + 1])); g.stroke(); }
    // Bazaar paving and courtyard rings around landmarks
    for (const p of map.pois) {
      if (p.cat === 'worship' && p.excluded) continue;
      const r = (p.cat === 'stadium' ? p.r : Math.min(p.r, 16)) * s;
      const gr = g.createRadialGradient(P(p.x), P(p.z), r * 0.2, P(p.x), P(p.z), r);
      const inner = p.cat === 'stadium' ? 'rgba(184,154,112,1)' : p.cat === 'hill' ? 'rgba(150,130,100,0.6)' : 'rgba(215,195,160,0.55)';
      gr.addColorStop(0, inner); gr.addColorStop(0.8, inner); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(P(p.x), P(p.z), r, 0, Math.PI * 2); g.fill();
    }
    return cv;
  }
  buildTerrain() {
    const map = this.map, q = this.q;
    const size = q.detail >= 2 ? 4096 : 2048;
    const cv = this.paintGround(size); this.groundCanvas = cv;
    const tex = this.groundTex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    // fine detail (tiled noise), sampled in world space
    const dc = document.createElement('canvas'); dc.width = dc.height = 256; const dg = dc.getContext('2d'); const id = dg.createImageData(256, 256); const R = makeRng(5);
    for (let i = 0; i < 256 * 256; i++) { const v = 150 + (R() - 0.5) * 120; id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255; }
    dg.putImageData(id, 0, 0); dg.filter = 'blur(1px)'; dg.drawImage(dc, 0, 0);
    const det = this.detail = new THREE.CanvasTexture(dc); det.wrapS = det.wrapT = THREE.RepeatWrapping;
    const seg = q.detail >= 2 ? map.N - 1 : q.detail === 1 ? Math.round(map.N / 1.5) : Math.round(map.N / 2);
    const geo = new THREE.PlaneGeometry(map.W, map.W, seg, seg); geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, map.terrain(pos.getX(i), pos.getZ(i)));
    geo.computeVertexNormals();
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: this.look.wet ? 0.8 : 0.95, metalness: 0 });
    const dunes = !!this.look.dunes;
    const rockC = new THREE.Color(this.look.stone).multiplyScalar(0.72), snowy = !!this.look.snowCap;
    // scree and snow start near the top of this battlefield's own height range
    const hs = []; for (let k = 0; k < map.h.length; k += 7) if (map.h[k] > 0.5) hs.push(map.h[k]); hs.sort((a, b) => a - b);
    const hTop = hs.length ? hs[Math.floor(hs.length * 0.97)] : 10, hHi = Math.max(14, hs.length ? hs[Math.floor(hs.length * 0.8)] : 10), f = (v) => v.toFixed(1);
    m.onBeforeCompile = (sh) => {
      sh.uniforms.detailMap = { value: det }; sh.uniforms.rockC = { value: rockC };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp; varying vec3 vWn;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWp = (modelMatrix * vec4(transformed,1.0)).xyz; vWn = normalize(mat3(modelMatrix) * objectNormal);');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp; varying vec3 vWn; uniform sampler2D detailMap; uniform vec3 rockC;')
        .replace('#include <map_fragment>', '#include <map_fragment>\n float dd = texture2D(detailMap, vWp.xz / 7.0).r * 0.6 + texture2D(detailMap, vWp.xz / 31.0).r * 0.4; diffuseColor.rgb *= 0.7 + dd * 0.6;' + (dunes ? ' diffuseColor.rgb *= 0.93 + 0.07 * sin(vWp.x * 0.55 + sin(vWp.z * 0.09) * 4.0 + dd * 2.0);' : '') +
          // Steep ground shows bare rock, streaked down the slope; high ground fades to scree (and snow in the mountains).
          '\n float slope = 1.0 - clamp(vWn.y, 0.0, 1.0); float rk = smoothstep(0.13, 0.3, slope + (dd - 0.5) * 0.12);' +
          '\n float strata = 0.82 + 0.18 * sin(vWp.y * 2.3 + dd * 3.0); vec3 rock = rockC * mix(1.0, strata, rk) * (0.7 + texture2D(detailMap, vec2(vWp.x + vWp.z, vWp.y * 3.0) / 9.0).r * 0.6);' +
          '\n float alt = smoothstep(' + f(hHi) + ', ' + f(Math.max(hHi + 6, hTop + 6)) + ', vWp.y + (dd - 0.5) * 6.0); diffuseColor.rgb = mix(diffuseColor.rgb, rock, max(rk, alt * 0.4));' +
          (snowy ? '\n diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93,0.95,1.0), smoothstep(' + f(hHi + 2) + ', ' + f(Math.max(hHi + 8, hTop)) + ', vWp.y + (dd - 0.5) * 8.0) * (1.0 - rk * 0.6));' : ''))
        // Surface relief from the detail texture: bends the light like a normal map.
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n { vec2 uv = vWp.xz / 3.5; float e = 0.02; float h0 = texture2D(detailMap, uv).r, hx = texture2D(detailMap, uv + vec2(e, 0.0)).r, hz = texture2D(detailMap, uv + vec2(0.0, e)).r; vec3 wb = vec3(h0 - hx, 0.0, h0 - hz) * (1.6 + rk * 2.4); normal = normalize(normal + (viewMatrix * vec4(wb, 0.0)).xyz); }');
    };
    (this.extraMats ||= []).push(m);
    const ground = new THREE.Mesh(geo, m); ground.receiveShadow = true; this.group.add(ground); this.ground = ground;
    // water surface (gently animated by the shader time)
    const wm = this.M.water;
    wm.onBeforeCompile = (sh) => {
      sh.uniforms.uT = this.waterT = { value: 0 };
      sh.fragmentShader = '#define WAVE ' + (this.look.ice ? '0.15' : this.look.wet ? '1.6' : '1.0') + '\n' + sh.fragmentShader;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWp = (modelMatrix * vec4(transformed,1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp; uniform float uT;')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal = normalize(normal + WAVE * vec3(sin(vWp.x*0.35+uT*1.3)*0.06 + sin(vWp.z*0.9+uT*2.1)*0.03, 0.0, cos(vWp.z*0.4-uT*1.1)*0.06));');
    };
    const water = new THREE.Mesh(new THREE.PlaneGeometry(map.W, map.W).rotateX(-Math.PI / 2), wm); water.position.y = 0; this.group.add(water);
    this.buildBackdrop(rockC);
    // far haze beyond the mountains
    const edge = new THREE.Mesh(new THREE.CylinderGeometry(map.W * 1.22, map.W * 1.22, 400, 48, 1, true), new THREE.MeshBasicMaterial({ color: this.theme.sky.fog, side: THREE.BackSide, fog: true, transparent: true, opacity: 0.6 }));
    edge.position.y = 120; edge.material.fog = false; edge.material.opacity = 0.5; this.haze = edge; this.hazeC = edge.material.color; this.group.add(edge); this.extraMats.push(edge.material);
  }
  // Mountains beyond the edge of the battlefield: foothills that continue the rim, then ridges with
  // rock faces and snowy peaks, so the world ends in a range of mountains instead of a wall of fog.
  buildBackdrop(rockC) {
    const map = this.map, H2 = map.W / 2, S = map.W * 2.4, seg = this.q.detail >= 2 ? 320 : this.q.detail === 1 ? 220 : 130, L = this.look;
    const geo = new THREE.PlaneGeometry(S, S, seg, seg).rotateX(-Math.PI / 2), pos = geo.attributes.position;
    const nz = (x, z) => Math.sin(x * 0.011 + Math.sin(z * 0.007) * 2.1) * Math.cos(z * 0.009 - Math.sin(x * 0.005) * 1.7);
    const col = new Float32Array(pos.count * 3), grass = new THREE.Color(L.leaf?.[0] ?? 0x5a7a3a).lerp(new THREE.Color(0x6a6a50), 0.4), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), d = Math.max(Math.abs(x), Math.abs(z)) - H2;
      let y = -30;
      if (d > -6) {
        const ridge = 1 - Math.abs(nz(x, z)), r2 = 1 - Math.abs(nz(x * 2.3 + 40, z * 2.3 - 17)), r3 = nz(x * 6.1 - 9, z * 6.1 + 31);
        y = 10 + Math.pow(Math.min(1, Math.max(0, d) / 420), 0.8) * (60 + ridge * ridge * 140 + r2 * 35 + r3 * 9) + r2 * 6;
      }
      pos.setY(i, y);
      const t = Math.min(1, Math.max(0, (y - 20) / 70)), snow = L.snowCap || L.ice ? Math.min(1, Math.max(0, (y - 70) / 40)) : Math.min(1, Math.max(0, (y - 150) / 40));
      c.copy(grass).lerp(rockC, t).lerp(new THREE.Color(0xf0f4fa), snow); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.computeVertexNormals();
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
    m.onBeforeCompile = (sh) => { // aerial perspective over kilometres instead of the battlefield's short fog
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp2;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWp2 = (modelMatrix * vec4(transformed,1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp2;')
        .replace('#include <fog_fragment>', '#ifdef USE_FOG\n float fdist = length(vWp2 - cameraPosition); gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, smoothstep(150.0, 2300.0, fdist) * 0.88);\n#endif');
    };
    (this.extraMats ||= []).push(m);
    const mesh = new THREE.Mesh(geo, m); mesh.receiveShadow = false; this.group.add(mesh); this.backdrop = mesh;
  }

  // ---------------------------------------------------------------- instanced structures
  buildStructures() {
    const map = this.map, M = this.M, R = makeRng(map.seed + 3);
    const buckets = new Map(); // key -> { geo, mat, list: [Matrix4], colors: [] }
    this.roofs = []; this.homeList = []; this.roofTag = null; this.cutTag = null; // roof instances per walk-in house, hidden while you are inside
    const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sv = new THREE.Vector3();
    const push = (geo, mt, s, dx, dy, dz, sx, sy, sz, color, ry = 0, rx = 0, rz = 0, shadow = true) => {
      const key = geo.uuid + mt.uuid; let b = buckets.get(key); if (!b) buckets.set(key, (b = { geo, mt, list: [], colors: [], shadow }));
      const c = Math.cos(s.rot), sn = Math.sin(s.rot);
      v.set(s.x + dx * c + dz * sn, s.y0 + dy, s.z - dx * sn + dz * c);
      e.set(rx, s.rot + ry, rz); q4.setFromEuler(e); sv.set(sx, sy, sz);
      b.list.push(m4.compose(v, q4, sv).clone()); b.colors.push(color ?? null);
      if (this.roofTag != null) (b.roofOf ||= [])[b.list.length - 1] = [this.roofTag, null];
      else if (this.cutTag != null) { // walls of a walk-in house: a low cut-away version for when you are inside
        const top = 1.05, sy2 = Math.min(sy, top - dy); sv.set(sx, sy2 > 0.02 ? sy2 : 0, sy2 > 0.02 ? sz : 0); if (sy2 <= 0.02) sv.x = 0;
        (b.roofOf ||= [])[b.list.length - 1] = [this.cutTag, m4.compose(v, q4, sv).clone()];
      }
    };
    // Instance colours multiply the material colour, so a tint is a light grey with a small random shift.
    const tint = (base, amt) => new THREE.Color(0xe4e4e4).offsetHSL((R() - 0.5) * 0.04, (R() - 0.5) * 0.08, (R() - 0.5) * amt);
    const cloths = [0xc0392b, 0xe67e22, 0xf1c40f, 0x8e44ad, 0x16a085, 0x2980b9, 0xd35400];
    for (const s of map.structures) {
      s.y0 = Math.min(map.terrain(s.x, s.z), map.terrain(s.x + s.w / 2, s.z), map.terrain(s.x - s.w / 2, s.z), map.terrain(s.x, s.z + s.d / 2), map.terrain(s.x, s.z - s.d / 2)) - 0.15;
      const { w, d, h } = s;
      switch (s.k) {
        case 'house': {
          if (s.walk) { this.buildHome(s, push, R, tint); break; }
          push(UNIT, M.plaster, s, 0, 0, 0, w, h, d, tint(0xe8d9bc, 0.12));
          push(CONE4, M.roof, s, 0, h, 0, w * 1.05, h * 0.55, d * 1.05, tint(0x9a4a2e, 0.12));
          push(UNIT, M.dark, s, 0, 0, d / 2, 1.3, 2.2, 0.12); break;
        }
        case 'haveli': {
          push(UNIT, M.plaster, s, 0, 0, 0, w, h, d, tint(0xe3c9a0, 0.1));
          push(UNIT, M.stone, s, 0, h, 0, w + 0.4, 0.6, d + 0.4);
          push(DOME, M.plaster, s, 0, h + 0.6, 0, 3, 2.6, 3);
          for (const sx of [-1, 1]) push(UNIT, M.wood, s, sx * w * 0.25, h * 0.55, d / 2 + 0.4, w * 0.3, 0.3, 0.8); break;
        }
        case 'stall': {
          const c = new THREE.Color(cloths[Math.floor(R() * cloths.length)]);
          for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) push(CYL6, M.wood, s, a * w * 0.45, 0, b * d * 0.45, 0.16, h, 0.16);
          push(UNIT, M.cloth, s, 0, h, 0, w * 1.1, 0.14, d * 1.1, c, 0, 0.12);
          push(UNIT, M.wood, s, 0, 0, d * 0.25, w * 0.9, 1, 0.8);
          push(BALL, M.cloth, s, -w * 0.25, 1, d * 0.25, 0.7, 0.5, 0.7, new THREE.Color(cloths[Math.floor(R() * 7)]));
          break;
        }
        case 'forgehall': case 'kiln': {
          push(UNIT, M.dark, s, 0, 0, 0, w, h, d, tint(0x5b4f49, 0.1));
          push(UNIT, M.stone, s, 0, h, 0, w + 0.6, 0.5, d + 0.6);
          push(CYL, M.dark, s, w * 0.3, h, -d * 0.2, 1.3, 6, 1.3);
          const fl = { x: 0, z: 0 }; push(UNIT, M.fire, s, 0, 0.3, d / 2 + 0.05, w * 0.3, 1.6, 0.1, null, 0, 0, 0, false);
          this.smoke(s, w * 0.3, h + 6, -d * 0.2); void fl; break;
        }
        case 'hall': {
          push(UNIT, M.stone, s, 0, 0, 0, w + 2, 0.8, d + 2);
          push(UNIT, M.plaster, s, 0, 0.8, -d * 0.3, w, h - 0.8, d * 0.4, tint(0xd8c8a8, 0.08));
          for (let i = 0; i < 7; i++) push(CYL, M.stone, s, -w / 2 + 1 + i * (w - 2) / 6, 0.8, d * 0.35, 0.9, h - 1.6, 0.9);
          push(UNIT, M.roof, s, 0, h - 0.8, 0, w + 1.2, 0.9, d + 1.2, tint(0x8a3a22, 0.05));
          push(UNIT, M.gold, s, 0, h + 0.1, 0, w * 0.5, 0.4, 0.4); break;
        }
        case 'rack': {
          push(UNIT, M.wood, s, 0, 0, 0, w, 0.15, 0.3); push(UNIT, M.wood, s, 0, h * 0.8, 0, w, 0.15, 0.3);
          for (let i = 0; i < 5; i++) push(CYL6, M.stone, s, -w / 2 + 0.3 + i * (w - 0.6) / 4, 0, 0.1, 0.07, h * 1.05, 0.07, null, 0, 0.12); break;
        }
        case 'banner': push(CYL6, M.wood, s, 0, 0, 0, 0.18, h, 0.18); push(UNIT, M.cloth, s, 0.6, h * 0.45, 0, 1.2, h * 0.45, 0.05, new THREE.Color(0xd94a1a)); break;
        case 'vault': {
          push(UNIT, M.stone, s, 0, 0, 0, w + 2, 0.5, d + 2); push(UNIT, M.stone, s, 0, 0.5, -0.5, w, 0.5, d - 1);
          for (const sx of [-1, 1]) push(UNIT, M.dark, s, sx * w * 0.35, 1, d * 0.1, 1.2, h + 1.4, 1.2);
          push(UNIT, M.dark, s, 0, h + 2.2, d * 0.1, w * 0.95, 1, 1.4);
          push(UNIT, M.glowBlue, s, 0, 1, d * 0.1, w * 0.5, h + 1, 0.2, null, 0, 0, 0, false);
          push(UNIT, M.gold, s, 0, h + 3.2, d * 0.1, 1.2, 0.8, 0.5); break;
        }
        case 'cave': {
          push(BALL, M.rock, s, 0, -1, 0, w, h * 1.6, d, tint(0x8e8578, 0.1));
          push(BALL, M.rock, s, w * 0.35, -1, -d * 0.1, w * 0.6, h, d * 0.7, tint(0x7e7568, 0.1));
          push(DOME, M.glowGreen, s, 0, 0, d * 0.45, 3.6, 3.4, 1.6, null, 0, 0, 0, false); break;
        }
        case 'lamp': push(CYL6, M.dark, s, 0, 0, 0, 0.14, 1.8, 0.14); push(FLAME, M.fire, s, 0, 1.8, 0, 0.5, 0.6, 0.5, null, 0, 0, 0, false); this.flamesAt(s, 0, 2.1, 0); break;
        case 'pavilion': push(UNIT, M.stone, s, 0, 0, 0, w + 1, 0.4, d + 1); push(CONE4, M.roof, s, 0, h, 0, w * 1.2, h * 0.6, d * 1.2, tint(0x7a5a2e, 0.06)); push(UNIT, M.gold, s, 0, 0.4, 0, 1.4, 1, 1); push(UNIT, M.rune, s, 0, 1.4, 0, 1, 0.2, 0.7); break;
        case 'pillar': push(CYL, M.stone, s, 0, 0, 0, w, h, w); break;
        case 'pillarc': push(CYL, M.stone, s, 0, 0, 0, w, h, w, tint(0xc2a878, 0.06)); push(UNIT, M.gold, s, 0, h, 0, w * 1.3, 0.5, w * 1.3); break;
        case 'dummy': push(CYL6, M.wood, s, 0, 0, 0, 0.22, h, 0.22); push(UNIT, M.wood, s, 0, h * 0.7, 0, 1.4, 0.16, 0.16); push(CYL, M.sand, s, 0, h * 0.5, 0, 0.6, h * 0.45, 0.6); push(BALL, M.sand, s, 0, h, 0, 0.5, 0.5, 0.5); break;
        case 'shrine': {
          push(UNIT, M.stone, s, 0, 0, 0, w, 1, d); push(UNIT, M.plaster, s, 0, 1, 0, w * 0.7, 3, d * 0.7, tint(0xdcc6a0, 0.06));
          push(CONE8, M.stone, s, 0, 4, 0, w * 0.75, h - 4, d * 0.75, tint(0xc8a070, 0.06)); push(BALL, M.gold, s, 0, h, 0, 0.8, 0.8, 0.8);
          push(FLAME, M.fire, s, 0, 1, d * 0.36, 0.9, 1.4, 0.4, null, 0, 0, 0, false); this.flamesAt(s, 0, 1.8, d * 0.4); break;
        }
        case 'brazier': push(CYL, M.dark, s, 0, 0, 0, 0.5, h - 0.4, 0.5); push(BOWL, M.gold, s, 0, h - 0.4, 0, 1.6, 1, 1.6); push(FLAME, M.fire, s, 0, h, 0, 1.4, 1.6, 1.4, null, 0, 0, 0, false); this.flamesAt(s, 0, h + 0.6, 0, true); break;
        case 'colwall': push(UNIT, M.stone, s, 0, 0, 0, w, h, d, tint(0xc4a67c, 0.05)); push(UNIT, M.sand, s, 0, h, 0, w, 0.6, d + 0.4); for (let i = -1; i <= 1; i++) push(UNIT, M.black, s, i * w / 3.2, 1.5, d / 2 + 0.01, 1.6, 3.6, 0.05, null, 0, 0, 0, false); break;
        case 'fwall': push(UNIT, M.stone, s, 0, 0, 0, w, h, d, tint(0xa89478, 0.06)); for (let i = -2; i <= 2; i++) push(UNIT, M.stone, s, i * w / 5, h, 0, w / 9, 0.9, d); break;
        case 'tower': {
          push(UNIT, M.stone, s, 0, 0, 0, w, h, d, tint(0xa89478, 0.05)); push(UNIT, M.stone, s, 0, h, 0, w + 1.6, 0.8, d + 1.6);
          for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) push(UNIT, M.stone, s, a * (w / 2 + 0.5), h + 0.8, b * (d / 2 + 0.5), 0.8, 1, 0.8);
          push(CYL6, M.wood, s, 0, h + 0.8, 0, 0.2, 5, 0.2); push(UNIT, M.cloth, s, 0.9, h + 4.2, 0, 1.8, 1.1, 0.05, new THREE.Color(0xff8a1f));
          push(UNIT, M.dark, s, 0, 0, d / 2 + 0.01, 1.6, 2.6, 0.06, null, 0, 0, 0, false); break;
        }
        case 'fence': push(UNIT, M.moss, s, 0, 0, 0, w, h, d, tint(0x9a9478, 0.05)); break;
        case 'lorestone': push(BALL, M.stone, s, 0, 0, 0, w, h * 2, d, tint(0x8a8274, 0.05)); push(UNIT, M.rune, s, 0, h * 0.35, d * 0.45, w * 0.5, h * 0.4, 0.05, null, 0, 0, 0, false); for (const a of [-1.5, 1.5]) { push(FLAME, M.fire, s, a, 0, 1.4, 0.2, 0.3, 0.2, null, 0, 0, 0, false); } break;
        case 'banyan': push(CYL, M.bark, s, 0, 0, 0, 2.2, h * 0.6, 2.2); push(BALL, M.bush, s, 0, h * 0.55, 0, 16, 6, 14, tint(0x3f6a2c, 0.08)); for (let i = 0; i < 5; i++) push(CYL6, M.bark, s, Math.cos(i * 1.3) * 5, 0, Math.sin(i * 1.3) * 4, 0.25, h * 0.6, 0.25); break;
        case 'ruin': push(UNIT, M.moss, s, 0, 0, 0, w, h, d, tint(0x9a9078, 0.1), 0, 0, (R() - 0.5) * 0.1); push(UNIT, M.stone, s, w * 0.3, 0, 1.2, 1.2, 0.8, 1, null, 0.4); break;
        case 'trader': push(CONE8, M.cloth, s, 0, 0, 0, w * 1.2, h, d * 1.2, new THREE.Color(0xc0392b)); push(UNIT, M.wood, s, 0, 0, d * 0.6, w * 0.8, 1, 0.8); push(UNIT, M.gold, s, 0, 1, d * 0.6, 0.6, 0.4, 0.5); break;
        case 'anvil': push(UNIT, M.dark, s, 0, 0, 0, 0.6, 0.6, 0.5); push(UNIT, M.dark, s, 0, 0.6, 0, w, 0.4, d); push(BOWL, M.gold, s, 1.4, 0, 0, 1.2, 1.5, 1.2); push(FLAME, M.fire, s, 1.4, 0.6, 0, 0.8, 0.8, 0.8, null, 0, 0, 0, false); this.flamesAt(s, 1.4, 1, 0, true); break;
        case 'pooldais': push(CYL, M.stone, s, 0, 0, 0, w, 0.6, w); push(BALL, M.glowBlue, s, 0, 1, 0, 0.8, 0.8, 0.8, null, 0, 0, 0, false); break;
        case 'arch': push(UNIT, M.stone, s, 0, s.h - 1.2, 0, w, 1.1, 1.4, tint(0xc2a878, 0.05)); push(UNIT, M.gold, s, 0, s.h - 0.1, 0, w * 0.6, 0.5, 0.6); push(UNIT, M.cloth, s, 0, s.h - 2.2, 0.4, w * 0.6, 0.7, 0.05, new THREE.Color(0xff8a1f), 0, 0, 0, false); break;
        case 'milestone': push(UNIT, M.stone, s, 0, 0, 0, w, h, d, tint(0xd8c8a0, 0.05)); push(UNIT, M.roof, s, 0, h, 0, w, 0.2, d); break;
        case 'guardpost': push(UNIT, M.stone, s, 0, 0, 0, w, h, d, tint(0xb09a7a, 0.05)); push(CONE4, M.roof, s, 0, h, 0, w * 1.3, 1.6, d * 1.3); push(FLAME, M.fire, s, 0, h * 0.6, d / 2 + 0.1, 0.25, 0.4, 0.25, null, 0, 0, 0, false); break;
        case 'ruinarch': push(UNIT, M.moss, s, -w / 2 + 0.6, 0, 0, 1.2, h, d); push(UNIT, M.moss, s, w / 2 - 0.6, 0, 0, 1.2, h * 0.6, d); push(UNIT, M.moss, s, -0.5, h, 0, w * 0.7, 0.9, d, null, 0, 0, -0.1); break;
        case 'boulders': for (let i = 0; i < 3; i++) push(ROCK, M.rock, s, (i - 1) * 1.6, 0.4, (R() - 0.5), 2.2 + R(), 2.6 + R() * 1.2, 2.2, tint(0x8e8578, 0.12), R() * 3); break;
      }
    }
    // props: bushes and rocks
    for (const p of map.props) {
      const s = { x: p.x, z: p.z, rot: p.rot, y0: map.terrain(p.x, p.z) - 0.1 };
      if (p.k === 'bush') push(BALL, M.bush, s, 0, 0.4 * p.s, 0, 1.6 * p.s, 1.1 * p.s, 1.5 * p.s, tint(0x4f6e2f, 0.1), 0, 0, 0, false);
      else push(ROCK, M.rock, s, 0, 0.2, 0, 1.2 * p.s, 0.9 * p.s, 1.1 * p.s, tint(0x8e8578, 0.12), p.rot);
    }
    // One instanced batch per kind of part and per map tile, so the GPU only draws (and shadows)
    // the tiles in view instead of every building on the 5 km map.
    for (const b of buckets.values()) {
      const byTile = new Map(), white = new THREE.Color(1, 1, 1), hasCol = b.colors.some((c) => c);
      b.list.forEach((m, i) => { const k = this.tileKey(m.elements[12], m.elements[14]); let t = byTile.get(k); if (!t) byTile.set(k, (t = [])); t.push(i); });
      for (const [k, idx] of byTile) {
        const im = new THREE.InstancedMesh(b.geo, b.mt, idx.length);
        idx.forEach((i, j) => { const m = b.list[i]; im.setMatrixAt(j, m); if (hasCol) im.setColorAt(j, b.colors[i] || white); const r = b.roofOf?.[i]; if (r) (this.roofs[r[0]] ||= []).push([im, j, m, r[1]]); });
        im.castShadow = b.shadow && this.q.shadows > 0; im.receiveShadow = true; im.computeBoundingSphere();
        this.addTiled(im, k);
      }
    }
    // landmark lights: a few glowing points at vaults, caves, shrines (cheap emissive, no real lights)
  }
  // A walk-in house: plinth, floor, walls with door gaps, framed doors and windows, furniture,
  // rugs and a roof (pitched tiles, a flat terrace, or a haveli's chhatris) that lifts away inside.
  buildHome(s, push, R, tint) {
    const M = this.M, L = this.look, map = this.map, H = WALL_H, T = WALL_T;
    s.y0 = map.terrain(s.x, s.z); const hi = this.homeList.length; this.homeList.push(s);
    const pal = s.big ? [0xf0d8b0, 0xf4c890, 0xe8b8a0] : [0xf4efe4, 0xf0dcb0, 0xc8dcec, 0xf2c8c0, 0xd8ecd8, 0xf4e0a8];
    const wallC = new THREE.Color(pal[Math.floor(R() * pal.length)]).lerp(new THREE.Color(L.plaster), 0.35).offsetHSL(0, 0, (R() - 0.5) * 0.06);
    const trim = new THREE.Color(s.big ? 0xb8783a : [0x7a4a2a, 0x3a6a8a, 0x8a3a2a, 0x4a6a3a][Math.floor(R() * 4)]);
    const floorC = new THREE.Color([0xb87050, 0xc8a878, 0x9a8a78, 0xa86a48][Math.floor(R() * 4)]);
    const rugC = new THREE.Color([0xa02a2a, 0x2a4a9a, 0x8a2a6a, 0xc07a1a, 0x2a7a5a][Math.floor(R() * 5)]);
    const { w, d } = s;
    push(UNIT, M.stone, s, 0, -0.35, 0, w + 0.5, 0.42, d + 0.5, tint(0xb0a090, 0.06));      // plinth
    push(UNIT, M.floor, s, 0, -0.05, 0, w - 0.05, 0.08, d - 0.05, floorC);                // floor
    this.cutTag = hi;
    for (const p of s.pieces) {
      push(UNIT, M.wall, s, p.x, 0, p.z, p.w, H, p.d, wallC);
      if (p.outer) push(UNIT, M.stone, s, p.x, H - 0.05, p.z, p.w + 0.12, 0.2, p.d + 0.12, tint(0xd8c8a8, 0.04)); // cornice
      push(UNIT, M.dark, s, p.x, 0, p.z, p.w + 0.02, 0.32, p.d + 0.02, trim);               // skirting
    }
    for (const l of s.lintels) {
      push(UNIT, M.wall, s, l.x, DOOR_H, l.z, l.w, H - DOOR_H, l.d, wallC);
      const along = l.vert ? [0, 1] : [1, 0], fw = DOOR_W / 2;
      for (const sg of [-1, 1]) push(UNIT, M.wood, s, l.x + along[0] * sg * (fw - 0.06), 0, l.z + along[1] * sg * (fw - 0.06), l.vert ? T + 0.08 : 0.12, DOOR_H, l.vert ? 0.12 : T + 0.08, trim);
      push(UNIT, M.wood, s, l.x, DOOR_H - 0.06, l.z, l.vert ? T + 0.1 : DOOR_W + 0.1, 0.16, l.vert ? DOOR_W + 0.1 : T + 0.1, trim);
      if (l.outer) { // a pair of carved door leaves standing open, and a little awning (chhajja)
        const n = l.vert ? [Math.sign(l.x), 0] : [0, Math.sign(l.z)];
        for (const sg of [-1, 1]) push(UNIT, M.wood, s, l.x + along[0] * sg * (fw - 0.05) - n[0] * 0.5, 0.02, l.z + along[1] * sg * (fw - 0.05) - n[1] * 0.5, l.vert ? 0.85 : 0.07, DOOR_H - 0.12, l.vert ? 0.07 : 0.85, tint(0x8a5a32, 0.08));
        push(UNIT, M.roof, s, l.x + n[0] * 0.45, DOOR_H + 0.25, l.z + n[1] * 0.45, l.vert ? 0.9 : DOOR_W + 0.8, 0.1, l.vert ? DOOR_W + 0.8 : 0.9, tint(0x9a4a2e, 0.08), 0, l.vert ? 0 : -n[1] * 0.25, l.vert ? n[0] * 0.25 : 0);
      }
    }
    for (const wd of s.windows) for (const side of this.q.detail >= 1 ? [1, -1] : [1]) { // framed window with shutters, inside and out
      const o = side === 1 ? [0, 0] : [-wd.out[0] * (T + 0.04), -wd.out[1] * (T + 0.04)], ax = wd.along === 'x';
      const x = wd.x + o[0], z = wd.z + o[1];
      push(UNIT, M.wood, s, x, 1.05, z, ax ? 1.2 : 0.07, 1.05, ax ? 0.07 : 1.2, trim);
      push(UNIT, M.glass, s, x + wd.out[0] * 0.02 * side, 1.12, z + wd.out[1] * 0.02 * side, ax ? 0.96 : 0.05, 0.86, ax ? 0.05 : 0.96, null, 0, 0, 0, false);
      push(UNIT, M.wood, s, x + wd.out[0] * 0.03 * side, 1.12, z + wd.out[1] * 0.03 * side, ax ? 0.05 : 0.05, 0.86, ax ? 0.05 : 0.05, trim);
      if (side === 1) push(UNIT, M.stone, s, x + wd.out[0] * 0.06, 0.98, z + wd.out[1] * 0.06, ax ? 1.35 : 0.16, 0.08, ax ? 0.16 : 1.35);
    }
    this.cutTag = null;
    for (const f of s.furn) this.furniture(s, f, push, R, tint, rugC);
    // Roof: everything pushed while roofTag is set hides when the camera's warrior is inside.
    this.roofTag = hi;
    push(UNIT, M.wall, s, 0, H, 0, w + 0.05, 0.14, d + 0.05, wallC); // ceiling
    if (s.style === 'tile') {
      push(CONE4, M.roof, s, 0, H + 0.1, 0, w * 1.2, Math.min(w, d) * 0.32, d * 1.2, tint(0x9a4a2e, 0.14));
    } else {
      push(UNIT, M.stone, s, 0, H + 0.1, 0, w + 0.3, 0.2, d + 0.3, tint(0xc8b898, 0.05));
      for (const [a, b, ww, dd] of [[0, -1, w + 0.3, 0.2], [0, 1, w + 0.3, 0.2], [-1, 0, 0.2, d + 0.3], [1, 0, 0.2, d + 0.3]]) push(UNIT, M.wall, s, a * (w / 2 + 0.05), H + 0.3, b * (d / 2 + 0.05), ww, 0.55, dd, wallC);
      if (s.big) for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { // corner chhatris
        const x = a * (w / 2 - 0.8), z = b * (d / 2 - 0.8);
        for (const [p, q] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) push(CYL6, M.stone, s, x + p * 0.45, H + 0.3, z + q * 0.45, 0.14, 1.3, 0.14);
        push(UNIT, M.stone, s, x, H + 1.6, z, 1.3, 0.14, 1.3); push(DOME, M.wall, s, x, H + 1.72, z, 1.2, 1.1, 1.2, wallC); push(BALL, M.gold, s, x, H + 2.3, z, 0.18, 0.22, 0.18);
      } else if (R() < 0.4) push(CYL, M.dark, s, w * 0.25, H + 0.3, -d * 0.2, 1.1, 1.1, 1.1, tint(0x3a3a3a, 0.05)); // water tank
    }
    this.roofTag = null;
  }
  furniture(s, f, push, R, tint, rugC) {
    const M = this.M, x = f.x, z = f.z, long = f.w >= f.d;
    switch (f.k) {
      case 'rug': push(UNIT, M.cloth, s, x, 0, z, f.w + 0.2, 0.025, f.d + 0.2, rugC.clone().multiplyScalar(0.55)); push(UNIT, M.cloth, s, x, 0.01, z, f.w, 0.03, f.d, rugC); push(UNIT, M.cloth, s, x, 0.02, z, f.w * 0.4, 0.03, f.d * 0.4, new THREE.Color(0xe8c070)); break;
      case 'cot': { // charpai: wooden frame, rope weave, pillow
        for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) push(CYL6, M.wood, s, x + a * (f.w / 2 - 0.08), 0, z + b * (f.d / 2 - 0.08), 0.1, 0.5, 0.1);
        push(UNIT, M.wood, s, x, 0.38, z, f.w, 0.1, f.d); push(UNIT, M.cloth, s, x, 0.47, z, f.w - 0.12, 0.06, f.d - 0.12, new THREE.Color(0xe8dcc0));
        push(UNIT, M.cloth, s, long ? x - f.w / 2 + 0.3 : x, 0.52, long ? z : z - f.d / 2 + 0.3, long ? 0.4 : 0.7, 0.12, long ? 0.7 : 0.4, new THREE.Color(0xffffff));
        push(UNIT, M.cloth, s, long ? x + 0.25 : x, 0.52, long ? z : z + 0.25, long ? f.w * 0.5 : f.w - 0.2, 0.05, long ? f.d - 0.2 : f.d * 0.5, rugC); break;
      }
      case 'chest': push(UNIT, M.wood, s, x, 0, z, f.w, f.h * 0.82, f.d, tint(0x6a3a1a, 0.06)); push(UNIT, M.wood, s, x, f.h * 0.82, z, f.w + 0.04, f.h * 0.18, f.d + 0.04, tint(0x4a2a12, 0.04)); push(UNIT, M.gold, s, x, 0.1, z, long ? 0.08 : f.w + 0.06, f.h * 0.85, long ? f.d + 0.06 : 0.08); break;
      case 'table': {
        for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) push(UNIT, M.wood, s, x + a * (f.w / 2 - 0.08), 0, z + b * (f.d / 2 - 0.08), 0.08, f.h - 0.06, 0.08);
        push(UNIT, M.wood, s, x, f.h - 0.08, z, f.w, 0.08, f.d, tint(0x7a4a24, 0.06)); push(BALL, M.gold, s, x + 0.2, f.h + 0.1, z, 0.24, 0.22, 0.24); push(CYL, M.clay, s, x - 0.3, f.h, z, 0.16, 0.18, 0.16); break;
      }
      case 'shelf': {
        push(UNIT, M.wood, s, x, 0, z, f.w, f.h, f.d, tint(0x4a2e1a, 0.05));
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { const t = (j - 1) * 0.36, px = long ? x + t : x, pz = long ? z : z + t; push(R() < 0.5 ? BALL : CYL, R() < 0.5 ? M.clay : M.gold, s, px, 0.35 + i * 0.55, pz, 0.2, 0.24, 0.2); }
        break;
      }
      case 'chulha': push(UNIT, M.clay, s, x, 0, z, f.w, f.h, f.d, tint(0xa86a48, 0.06)); push(UNIT, M.black, s, x, f.h - 0.02, z, f.w * 0.7, 0.04, f.d * 0.6); push(FLAME, M.fire, s, x, 0.08, z, 0.3, 0.3, 0.3, null, 0, 0, 0, false); push(BALL, M.dark, s, x, f.h + 0.12, z, 0.42, 0.3, 0.42); break;
      case 'pots': for (let i = 0; i < 3; i++) { const a = i * 2.1; push(BALL, M.clay, s, x + Math.cos(a) * 0.18, 0, z + Math.sin(a) * 0.18, 0.36 - i * 0.05, 0.42 - i * 0.06, 0.36 - i * 0.05, tint(0xb87050, 0.08)); } break;
      case 'sacks': for (let i = 0; i < 2; i++) push(BALL, M.sand, s, x + (i - 0.5) * 0.38, 0, z, 0.5, 0.62, 0.45, tint(0xc8b07a, 0.06)); break;
      case 'lamp': push(CYL6, M.gold, s, x, 0, z, 0.08, 1.3, 0.08); push(BOWL, M.gold, s, x, 1.3, z, 0.3, 0.3, 0.3); push(FLAME, M.fire, s, x, 1.4, z, 0.12, 0.22, 0.12, null, 0, 0, 0, false); break;
    }
  }
  // Lift the roof of the house the watched warrior is standing in.
  setInside(h) {
    const i = h ? this.homeList.indexOf(h) : -1; if (i === this.insideI) return;
    const z = new THREE.Matrix4().makeScale(0, 0, 0), touched = new Set();
    for (const [im, k, m] of this.roofs[this.insideI] || []) { im.setMatrixAt(k, m); touched.add(im); }
    for (const [im, k, , low] of this.roofs[i] || []) { im.setMatrixAt(k, low || z); touched.add(im); }
    for (const im of touched) im.instanceMatrix.needsUpdate = true;
    this.insideI = i;
  }
  flamesAt(s, dx, dy, dz, big) { if (this.flames.length > 300) return; const c = Math.cos(s.rot), sn = Math.sin(s.rot); this.flames.push({ x: s.x + dx * c + dz * sn, y: s.y0 + dy, z: s.z - dx * sn + dz * c, big }); }
  smoke(s, dx, dy, dz) { (this.smokes ||= []).push({ x: s.x + dx * Math.cos(s.rot) + dz * Math.sin(s.rot), y: s.y0 + dy, z: s.z - dx * Math.sin(s.rot) + dz * Math.cos(s.rot) }); }

  // Trees follow the theme: broad crowns, pines (snow-capped in the mountains), palms, lush
  // jungle giants or dry, half-bare trees on the war plain.
  buildTrees() {
    const map = this.map, M = this.M, R = makeRng(map.seed + 9), L = this.look, type = L.trees;
    const T = map.trees, n = T.length; if (!n) return;
    const parts = [];
    const part = (geo, mt, shadow = true) => { const im = new THREE.InstancedMesh(geo, mt, n); im.userData.shadow = shadow; parts.push(im); return im; };
    const trunk = part(CYL6, M.bark), crown = part(type === 'pine' ? CONE8 : type === 'palm' ? FROND : BALL, M.leaf);
    const crown2 = type === 'pine' || type === 'jungle' ? part(type === 'pine' ? CONE8 : BALL, M.leaf) : null;
    const cap = type === 'pine' && L.snowCap ? part(CONE8, M.snow, false) : null;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color();
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    T.forEach((t, i) => {
      const y = map.terrain(t.x, t.z) - 0.2, s = t.s, tall = t.kind === 1, rot = R() * 6.28;
      const leaf = L.leaf[t.kind === 2 ? 1 : tall ? 2 : 0];
      c.set(leaf).offsetHSL((R() - 0.5) * 0.05, (R() - 0.5) * 0.08, (R() - 0.5) * 0.1);
      q.setFromAxisAngle(sc.set(0, 1, 0), rot);
      if (type === 'pine') {
        const th = (tall ? 3.2 : 2.2) * s, hh = (tall ? 11 : 7.5) * s, wd = (tall ? 4.2 : 4.8) * s;
        trunk.setMatrixAt(i, m4.compose(p.set(t.x, y, t.z), q, sc.set(0.5 * s, th + 1, 0.5 * s)));
        crown.setMatrixAt(i, m4.compose(p.set(t.x, y + th, t.z), q, sc.set(wd, hh * 0.62, wd)));
        crown2.setMatrixAt(i, m4.compose(p.set(t.x, y + th + hh * 0.38, t.z), q, sc.set(wd * 0.68, hh * 0.62, wd * 0.68)));
        crown.setColorAt(i, c); crown2.setColorAt(i, c.offsetHSL(0, 0, 0.04));
        if (cap) cap.setMatrixAt(i, m4.compose(p.set(t.x, y + th + hh * 0.62, t.z), q, sc.set(wd * 0.42, hh * 0.38, wd * 0.42)));
      } else if (type === 'palm') {
        const th = (tall ? 10 : 7.5) * s, lean = (R() - 0.5) * 0.3;
        e.set(lean, rot, lean * 0.5); q.setFromEuler(e);
        trunk.setMatrixAt(i, m4.compose(p.set(t.x, y, t.z), q, sc.set(0.42 * s, th, 0.42 * s)));
        const top = new THREE.Vector3(0, th, 0).applyQuaternion(q);
        q.setFromAxisAngle(sc.set(0, 1, 0), rot * 2.3);
        crown.setMatrixAt(i, m4.compose(p.set(t.x + top.x, y + top.y, t.z + top.z), q, sc.set(1.1 * s, 1.1 * s, 1.1 * s)));
        crown.setColorAt(i, c);
      } else {
        const bare = type === 'dry' && R() < 0.4, jungle = type === 'jungle';
        const th = (tall ? 7 : 4.6) * s * (jungle ? 1.35 : 1);
        trunk.setMatrixAt(i, m4.compose(p.set(t.x, y, t.z), q, sc.set((jungle ? 0.75 : 0.55) * s, th * (bare ? 1.15 : 1), (jungle ? 0.75 : 0.55) * s)));
        const k = jungle ? 1.3 : type === 'dry' ? 0.75 : 1;
        crown.setMatrixAt(i, bare ? zero : m4.compose(p.set(t.x, y + th + (tall ? 0.5 : 0.8) * s, t.z), q, sc.set((tall ? 3.6 : 5.4) * s * k, (tall ? 5.2 : 3.8) * s * k * (type === 'dry' ? 0.7 : 1), (tall ? 3.6 : 5.0) * s * k)));
        crown.setColorAt(i, c);
        if (crown2) { crown2.setMatrixAt(i, m4.compose(p.set(t.x + 1.6 * s, y + th - 0.6 * s, t.z - 1.2 * s), q, sc.set(3.6 * s, 2.8 * s, 3.4 * s))); crown2.setColorAt(i, c.offsetHSL(0, 0, -0.05)); }
      }
    });
    for (const im of parts) { im.castShadow = im.userData.shadow && this.q.shadows > 0; im.receiveShadow = true; for (const [t, k] of this.splitTiles(im)) this.addTiled(t, k); im.dispose(); }
  }
  // ---------------------------------------------------------------- map tiles (draw only what is near)
  tileKey(x, z) { const T = TILE, H = this.map.W / 2; return Math.floor((x + H) / T) + ',' + Math.floor((z + H) / T); }
  addTiled(im, key) {
    const [i, j] = key.split(',').map(Number), H = this.map.W / 2;
    (this.tiles ||= []).push({ m: im, x: (i + 0.5) * TILE - H, z: (j + 0.5) * TILE - H });
    this.group.add(im);
  }
  // Split one map-wide instanced batch into one batch per tile (same geometry and material).
  splitTiles(im) {
    const n = im.count, byTile = new Map(), m4 = new THREE.Matrix4(), c = new THREE.Color(), out = [];
    for (let i = 0; i < n; i++) { im.getMatrixAt(i, m4); if (m4.elements[0] === 0 && m4.elements[5] === 0) continue; const k = this.tileKey(m4.elements[12], m4.elements[14]); let t = byTile.get(k); if (!t) byTile.set(k, (t = [])); t.push(i); }
    for (const [k, idx] of byTile) {
      const t = new THREE.InstancedMesh(im.geometry, im.material, idx.length);
      idx.forEach((i, j) => { im.getMatrixAt(i, m4); t.setMatrixAt(j, m4); if (im.instanceColor) { im.getColorAt(i, c); t.setColorAt(j, c); } });
      t.castShadow = im.castShadow; t.receiveShadow = im.receiveShadow; t.computeBoundingSphere(); out.push([t, k]);
    }
    return out;
  }
  // Tiles beyond the fog are pure fog colour: skip drawing them at all.
  cullTiles(camPos) {
    if (!this.tiles || !camPos) return;
    const far = (this.scene.fog?.far || 700) + TILE * 0.75, f2 = far * far;
    for (const t of this.tiles) { const dx = t.x - camPos.x, dz = t.z - camPos.z; t.m.visible = dx * dx + dz * dz < f2; }
  }

  // Grass and flower clumps in a patch that follows the camera (rebuilt as it moves).
  buildGrass() {
    const L = this.look, n = this.q.detail >= 2 ? 6400 : 3600, R = makeRng(4); this.grassStep = this.q.detail >= 2 ? 0.85 : 0.95;
    const mt = new THREE.MeshStandardMaterial({ color: new THREE.Color(L.grass).offsetHSL(0, 0, 0.06), vertexColors: true, side: THREE.DoubleSide, roughness: 1 });
    mt.onBeforeCompile = (sh) => {
      sh.uniforms.uT = this.grassT = { value: 0 };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n vec4 gw = instanceMatrix * vec4(0.0,0.0,0.0,1.0); transformed.x += position.y * 0.12 * sin(uT*1.7 + gw.x*0.35 + gw.z*0.21); transformed.z += position.y * 0.12 * cos(uT*1.3 + gw.z*0.3);');
    };
    this.extraMats.push(mt);
    const im = this.grass = new THREE.InstancedMesh(TUFT, mt, n); im.frustumCulled = false; im.receiveShadow = true;
    const fm = new THREE.MeshLambertMaterial({ color: 0xffffff }); this.extraMats.push(fm);
    const fn = Math.round(n * 0.12), flowers = this.flowers = new THREE.InstancedMesh(BALL, fm, fn); flowers.frustumCulled = false;
    const fc = (L.flowers || []).length ? L.flowers : [L.grass];
    const c = new THREE.Color();
    for (let i = 0; i < fn; i++) flowers.setColorAt(i, c.set(fc[i % fc.length]));
    for (let i = 0; i < n; i++) im.setColorAt(i, c.set(0xffffff).offsetHSL((R() - 0.5) * 0.04, 0, (R() - 0.5) * 0.16));
    this.grassAt = null; this.group.add(im, flowers);
    this.grassDen = { [Z.FIELD]: 1, [Z.FOREST]: 0.75, [Z.SANCT]: 0.85, [Z.VILLAGE]: 0.45, [Z.BAZAAR]: 0.08, [Z.FORGE]: 0.05, [Z.COLOSSEUM]: 0.12 };
    this.grassScale = L.dunes ? 0.7 : L.trees === 'jungle' ? 1.3 : 1;
  }
  placeGrass(cx, cz) {
    const map = this.map, im = this.grass, n = im.count, side = Math.ceil(Math.sqrt(n)), step = this.grassStep, half = side * step / 2;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const zero = new THREE.Matrix4().makeScale(0, 0, 0), S = this.grassScale; let f = 0; const fn = this.flowers.count;
    for (let i = 0; i < n; i++) {
      const gx = Math.floor((cx - half) / step) + (i % side), gz = Math.floor((cz - half) / step) + Math.floor(i / side);
      const hsh = Math.abs(Math.sin(gx * 12.9898 + gz * 78.233) * 43758.5453) % 1; // stable per world cell
      const x = (gx + hsh) * step, z = (gz + ((hsh * 7.31) % 1)) * step, k = map.idx(x, z);
      const N = map.N;
      let ok = k >= 0 && !map.road[k] && !map.block[k] && !map.home?.[k] && map.h[k] > 0.6 && !map.road[k + 1] && !map.road[k - 1] && !map.road[k + N] && !map.road[k - N];
      if (ok) ok = ((hsh * 13.7) % 1) < (this.grassDen[map.zone[k]] || 0);
      if (!ok) { im.setMatrixAt(i, zero); continue; }
      const edge = Math.max(Math.abs(x - cx), Math.abs(z - cz)) / half, y = map.terrain(x, z), s = (0.45 + ((hsh * 3.1) % 1) * 0.5) * S * Math.min(1, (1 - edge) * 4);
      if (s < 0.08) { im.setMatrixAt(i, zero); continue; }
      q.setFromAxisAngle(up, hsh * 40);
      im.setMatrixAt(i, m4.compose(p.set(x, y - 0.05, z), q, sc.set(s, s, s)));
      if (f < fn && ((hsh * 29.3) % 1) < 0.13 && map.zone[k] !== Z.FOREST) { this.flowers.setMatrixAt(f++, m4.compose(p.set(x + 0.2 * s, y + s * 0.7, z), q, sc.set(0.14, 0.14, 0.14))); }
    }
    for (; f < fn; f++) this.flowers.setMatrixAt(f, zero);
    im.instanceMatrix.needsUpdate = true; this.flowers.instanceMatrix.needsUpdate = true;
  }

  // Weather: rain, snow, dust, fireflies, petals, embers or light motes around the camera.
  buildWeather(kind, detail) {
    const cfg = {
      rain: { n: 1600, color: 0xbcd0e0, size: 0, box: [44, 30], fall: 26, drift: 2, add: false, op: 0.45 },
      snow: { n: 1400, color: 0xffffff, size: 0.22, box: [50, 30], fall: 1.6, drift: 0.8, add: false, op: 0.9 },
      dust: { n: 900, color: 0xe8c890, size: 0.16, box: [60, 16], fall: -0.1, drift: 7, add: false, op: 0.55 },
      fireflies: { n: 260, color: 0xd8ff6a, size: 0.32, box: [60, 6], fall: 0, drift: 0.6, add: true, op: 1 },
      petals: { n: 220, color: 0xff8aa0, size: 0.2, box: [56, 22], fall: 0.9, drift: 1.2, add: false, op: 0.8 },
      embers: { n: 420, color: 0xff7a2a, size: 0.2, box: [56, 22], fall: -1.4, drift: 1.6, add: true, op: 1 },
      motes: { n: 300, color: 0xfff6d8, size: 0.16, box: [56, 16], fall: -0.15, drift: 0.5, add: true, op: 0.8 },
    }[kind];
    if (!cfg) return;
    const n = Math.round(cfg.n * (detail >= 2 ? 1 : detail === 1 ? 0.7 : 0.4)), R = makeRng(11);
    const W = { cfg, n, pos: new Float32Array(n * 3), ph: new Float32Array(n), base: null };
    for (let i = 0; i < n; i++) { W.pos[i * 3] = (R() - 0.5) * cfg.box[0]; W.pos[i * 3 + 1] = R() * cfg.box[1]; W.pos[i * 3 + 2] = (R() - 0.5) * cfg.box[0]; W.ph[i] = R() * 100; }
    const geo = new THREE.BufferGeometry(); let obj;
    if (kind === 'rain') {
      W.buf = new Float32Array(n * 6); geo.setAttribute('position', new THREE.BufferAttribute(W.buf, 3));
      obj = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: cfg.color, transparent: true, opacity: cfg.op, depthWrite: false }));
    } else {
      W.buf = new Float32Array(n * 3); geo.setAttribute('position', new THREE.BufferAttribute(W.buf, 3));
      const cv = document.createElement('canvas'); cv.width = cv.height = 32; const g = cv.getContext('2d'); const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(kind === 'petals' ? 0.7 : 0.35, 'rgba(255,255,255,0.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
      const tex = this.weatherTex = new THREE.CanvasTexture(cv);
      obj = new THREE.Points(geo, new THREE.PointsMaterial({ color: cfg.color, size: cfg.size, map: tex, transparent: true, opacity: cfg.op, depthWrite: false, blending: cfg.add ? THREE.AdditiveBlending : THREE.NormalBlending, fog: !cfg.add }));
    }
    obj.frustumCulled = false; obj.renderOrder = 4; this.extraMats.push(obj.material);
    this.weather = Object.assign(W, { obj, kind }); this.group.add(obj);
  }
  stepWeather(dt, cam) {
    const W = this.weather, c = W.cfg, P = W.pos, B = W.buf, bx = c.box[0], by = c.box[1], t = this.t;
    const wrap = (v, ctr, size) => { const d = v - ctr + size / 2; return ctr - size / 2 + (((d % size) + size) % size); };
    const gy = W.kind === 'fireflies' || W.kind === 'dust' ? this.map.terrain(cam.x, cam.z) : cam.y - by * 0.4;
    for (let i = 0; i < W.n; i++) {
      const ph = W.ph[i]; let x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
      if (W.kind === 'fireflies') { x += Math.sin(t * 0.7 + ph) * c.drift * dt; z += Math.cos(t * 0.6 + ph * 1.3) * c.drift * dt; y += Math.sin(t * 1.1 + ph * 2) * 0.4 * dt; }
      else if (W.kind === 'dust') { x += c.drift * dt * (0.7 + (ph % 1) * 0.6); z += Math.sin(t + ph) * dt; y += Math.sin(t * 2 + ph) * 0.3 * dt; }
      else { y -= c.fall * dt; x += (Math.sin(t * 0.8 + ph) * c.drift + (W.kind === 'rain' ? 3 : 0)) * dt; z += Math.cos(t * 0.7 + ph) * c.drift * 0.6 * dt; }
      x = wrap(x, cam.x, bx); z = wrap(z, cam.z, bx); y = wrap(y, gy + by / 2, by);
      P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
      if (W.kind === 'rain') { B[i * 6] = x; B[i * 6 + 1] = y; B[i * 6 + 2] = z; B[i * 6 + 3] = x - 0.1; B[i * 6 + 4] = y + 0.9; B[i * 6 + 5] = z; }
      else { B[i * 3] = x; B[i * 3 + 1] = W.kind === 'fireflies' ? y + Math.sin(t * 3 + ph) * 0.05 : y; B[i * 3 + 2] = z; }
    }
    W.obj.geometry.attributes.position.needsUpdate = true;
    if (W.kind === 'fireflies') W.obj.material.opacity = 0.65 + Math.sin(t * 2.3) * 0.25;
  }

  buildBridges() {
    const map = this.map, M = this.M;
    for (const b of map.bridges) {
      const g = new THREE.Group(); g.position.set(b.x, 0, b.z);
      const deck = new THREE.Mesh(UNIT, M.stone); deck.scale.set(b.len, 0.7, b.w); deck.position.y = DECK_Y - 0.7; g.add(deck);
      for (const sd of [-1, 1]) { const r = new THREE.Mesh(UNIT, M.sand); r.scale.set(b.len, 1, 0.5); r.position.set(0, DECK_Y, sd * (b.w / 2 - 0.25)); g.add(r); }
      const piers = Math.max(1, Math.floor(b.len / 14));
      for (let i = 1; i <= piers; i++) { const pr = new THREE.Mesh(UNIT, M.stone); pr.scale.set(2, 5, b.w * 0.8); pr.position.set(-b.len / 2 + i * b.len / (piers + 1), -4, 0); g.add(pr); }
      g.traverse((o) => { if (o.isMesh) { o.castShadow = this.q.shadows > 0; o.receiveShadow = true; } });
      g.rotation.y = -b.rot;
      this.group.add(g);
    }
    for (const f of map.fords) {
      const n = Math.max(3, Math.round(f.len / 2.6));
      const im = new THREE.InstancedMesh(CYL6, M.stone, n); const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
      for (let i = 0; i < n; i++) { const t = (i / (n - 1) - 0.5) * f.len; const x = f.x - Math.sin(f.rot) * t, z = f.z + Math.cos(f.rot) * t; im.setMatrixAt(i, m4.compose(p.set(x, -0.6, z), q.identity(), s.set(1.8, 0.75, 1.8))); }
      this.group.add(im);
    }
  }

  // The Maya barrier: the safe zone wall (shrinks over the match).
  buildBarrier() {
    const geo = new THREE.CylinderGeometry(1, 1, 1, 96, 1, true).translate(0, 0.5, 0);
    const mt = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
      uniforms: { uT: { value: 0 }, uC: { value: new THREE.Color(0x63b8ff) } },
      vertexShader: 'varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vW = (modelMatrix*vec4(position,1.0)).xyz; gl_Position = projectionMatrix*viewMatrix*vec4(vW,1.0); }',
      fragmentShader: 'uniform float uT; uniform vec3 uC; varying vec2 vUv; varying vec3 vW; void main(){ float a = 0.18 + 0.12*sin(vUv.x*600.0 + uT*2.0) * sin(vUv.y*20.0 - uT*3.0); a *= 1.0 - vUv.y*0.7; float band = smoothstep(0.0, 0.04, abs(fract(vUv.y*6.0 - uT*0.3) - 0.5)); a += (1.0 - band) * 0.12; gl_FragColor = vec4(uC * 1.6, a); }',
    });
    this.extraMats.push(mt);
    this.barrier = new THREE.Mesh(geo, mt); this.barrier.renderOrder = 5; this.barrier.frustumCulled = false; this.group.add(this.barrier);
  }
  setBarrier(x, z, r) { this.barrier.position.set(x, -5, z); this.barrier.scale.set(Math.max(0.1, r), 160, Math.max(0.1, r)); }

  update(dt, fx, camPos) {
    this.t += dt;
    if (this.waterT) this.waterT.value = this.t;
    this.barrier.material.uniforms.uT.value = this.t;
    this.sky.material.uniforms.uT.value = this.t;
    this.stepCycle(); this.stepStorm(dt, camPos);
    if ((this.cullT = (this.cullT || 0) - dt) <= 0) { this.cullT = 0.2; this.cullTiles(camPos); }
    if (this.grassT) this.grassT.value = this.t;
    if (this.grass && camPos) { const cx = Math.round(camPos.x / 6) * 6, cz = Math.round(camPos.z / 6) * 6; if (!this.grassAt || this.grassAt[0] !== cx || this.grassAt[1] !== cz) { this.grassAt = [cx, cz]; this.placeGrass(cx, cz); } const hide = camPos.y - this.map.terrain(camPos.x, camPos.z) > 70; this.grass.visible = this.flowers.visible = !hide; }
    if (this.weather && camPos) this.stepWeather(Math.min(dt, 0.05), camPos);
    // flame particles and forge smoke near the camera only
    if (fx) {
      for (const f of this.flames) {
        const dx = f.x - camPos.x, dz = f.z - camPos.z; if (dx * dx + dz * dz > 3600) continue;
        if (Math.random() < (f.big ? 0.5 : 0.15)) fx.fire(this.tv.set(f.x, f.y, f.z), f.big ? 1.1 : 0.45);
      }
      for (const s of this.smokes || []) { const dx = s.x - camPos.x, dz = s.z - camPos.z; if (dx * dx + dz * dz > 14400 || Math.random() > 0.2) continue; fx.smoke.emit(s.x, s.y, s.z, 0.3, 1.2, 0.1, 1.2, 0.2, 0.18, 0.17, 0.5, 3, 0, 0.3, 1.2); }
    }
  }
}

// The painted battlefield ground on its own (for the world-map overlay and previews).
export function paintField(map, size = 1024) {
  const theme = THEMES[map.theme] || THEMES.itihasa, look = { ...LOOK, ...(theme.look || {}) };
  return BRWorld.prototype.paintGround.call({ map, theme, look, sunDir: new THREE.Vector3(...look.sunDir).normalize() }, size);
}
