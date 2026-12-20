import * as THREE from 'three';

function radialTex(stops, size = 64) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  stops.forEach(([o, col]) => gr.addColorStop(o, col));
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function starTex() {
  const s = 128, c = document.createElement('canvas'); c.width = c.height = s;
  const g = c.getContext('2d'); g.translate(s / 2, s / 2);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, s / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.15, 'rgba(255,255,255,.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  for (let i = 0; i < 4; i++) { g.rotate(Math.PI / 4); g.beginPath(); g.ellipse(0, 0, s / 2, s / 22, 0, 0, Math.PI * 2); g.fill(); }
  g.beginPath(); g.arc(0, 0, s / 7, 0, Math.PI * 2); g.fill();
  return new THREE.CanvasTexture(c);
}

const PVERT = `
attribute float aSize; attribute vec4 aColor; varying vec4 vColor;
uniform float uScale;
void main(){ vColor=aColor; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=aSize*uScale/max(0.1,-mv.z); gl_Position=projectionMatrix*mv; }`;
const PFRAG = `
uniform sampler2D uTex; varying vec4 vColor;
void main(){ vec4 t=texture2D(uTex,gl_PointCoord); gl_FragColor=vec4(vColor.rgb*t.rgb, vColor.a*t.a); if(gl_FragColor.a<0.003) discard; }`;

class ParticlePool {
  constructor(scene, max, blending, tex) {
    this.max = max; this.n = 0;
    this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3);
    this.c = new Float32Array(max * 4); this.base = new Float32Array(max * 4);
    this.s = new Float32Array(max); this.s0 = new Float32Array(max);
    this.life = new Float32Array(max); this.ml = new Float32Array(max);
    this.grav = new Float32Array(max); this.drag = new Float32Array(max); this.grow = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.c, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.s, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTex: { value: tex }, uScale: { value: 400 } }, vertexShader: PVERT, fragmentShader: PFRAG,
      transparent: true, depthWrite: false, blending,
    });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 5;
    scene.add(this.points);
  }
  emit(x, y, z, vx, vy, vz, size, r, gg, b, a, life, grav = 0, drag = 0, grow = 0) {
    let i = this.n < this.max ? this.n++ : Math.floor(Math.random() * this.max);
    this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z;
    this.v[i * 3] = vx; this.v[i * 3 + 1] = vy; this.v[i * 3 + 2] = vz;
    this.base[i * 4] = r; this.base[i * 4 + 1] = gg; this.base[i * 4 + 2] = b; this.base[i * 4 + 3] = a;
    this.s0[i] = size; this.life[i] = life; this.ml[i] = life; this.grav[i] = grav; this.drag[i] = drag; this.grow[i] = grow;
  }
  update(dt) {
    let i = 0;
    while (i < this.n) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.copy(this.n - 1, i); this.n--; continue; }
      const k = 1 - Math.min(1, this.drag[i] * dt);
      this.v[i * 3] *= k; this.v[i * 3 + 1] = this.v[i * 3 + 1] * k - this.grav[i] * dt; this.v[i * 3 + 2] *= k;
      this.p[i * 3] += this.v[i * 3] * dt; this.p[i * 3 + 1] += this.v[i * 3 + 1] * dt; this.p[i * 3 + 2] += this.v[i * 3 + 2] * dt;
      if (this.p[i * 3 + 1] < 0.01 && this.grav[i] > 0) { this.p[i * 3 + 1] = 0.01; this.v[i * 3 + 1] *= -0.3; }
      const t = this.life[i] / this.ml[i];
      const fade = Math.min(1, t * 2.2) * Math.min(1, (1 - t) * 12 + 0.2);
      this.c[i * 4] = this.base[i * 4]; this.c[i * 4 + 1] = this.base[i * 4 + 1]; this.c[i * 4 + 2] = this.base[i * 4 + 2];
      this.c[i * 4 + 3] = this.base[i * 4 + 3] * fade;
      this.s[i] = this.s0[i] * (1 + this.grow[i] * (1 - t));
      i++;
    }
    this.geo.setDrawRange(0, this.n);
    for (const a of ['position', 'aColor', 'aSize']) this.geo.attributes[a].needsUpdate = true;
  }
  copy(a, b) {
    for (let k = 0; k < 3; k++) { this.p[b * 3 + k] = this.p[a * 3 + k]; this.v[b * 3 + k] = this.v[a * 3 + k]; }
    for (let k = 0; k < 4; k++) { this.base[b * 4 + k] = this.base[a * 4 + k]; this.c[b * 4 + k] = this.c[a * 4 + k]; }
    this.s[b] = this.s[a]; this.s0[b] = this.s0[a]; this.life[b] = this.life[a]; this.ml[b] = this.ml[a];
    this.grav[b] = this.grav[a]; this.drag[b] = this.drag[a]; this.grow[b] = this.grow[a];
  }
  clear() { this.n = 0; this.geo.setDrawRange(0, 0); }
}

// Ribbon trail that follows two points (weapon base and tip).
export class Trail {
  constructor(scene, color, n = 14) {
    this.n = n; this.pts = []; this.active = 0;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 2 * 3); this.alpha = new Float32Array(n * 2);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aA', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const idx = [];
    for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uI: { value: 0 } },
      vertexShader: 'attribute float aA; varying float vA; void main(){ vA=aA; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader: 'uniform vec3 uColor; uniform float uI; varying float vA; void main(){ gl_FragColor=vec4(uColor*(0.7+vA*1.1)+vec3(0.08)*vA, vA*uI*0.7); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 6;
    scene.add(this.mesh);
    this.a = new THREE.Vector3(); this.b = new THREE.Vector3();
  }
  update(base, tip, on, dt) {
    this.active = on ? 1 : Math.max(0, this.active - dt * 6);
    this.mat.uniforms.uI.value = this.active * 0.9;
    if (this.active <= 0) { this.pts.length = 0; this.mesh.visible = false; return; }
    this.mesh.visible = true;
    base.getWorldPosition(this.a); tip.getWorldPosition(this.b);
    this.pts.unshift([this.a.x, this.a.y, this.a.z, this.b.x, this.b.y, this.b.z]);
    if (this.pts.length > this.n) this.pts.length = this.n;
    for (let i = 0; i < this.n; i++) {
      const p = this.pts[Math.min(i, this.pts.length - 1)];
      this.pos.set(p, i * 6);
      const f = 1 - i / (this.n - 1);
      this.alpha[i * 2] = f * 0.15; this.alpha[i * 2 + 1] = f;
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.aA.needsUpdate = true;
    this.mesh.geometry.computeBoundingSphere();
  }
  dispose(scene) { scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mat.dispose(); }
}

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.glowTex = radialTex([[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,.7)'], [1, 'rgba(255,255,255,0)']]);
    this.smokeTex = radialTex([[0, 'rgba(255,255,255,.55)'], [0.5, 'rgba(255,255,255,.22)'], [1, 'rgba(255,255,255,0)']]);
    this.star = starTex();
    this.add = new ParticlePool(scene, 4000, THREE.AdditiveBlending, this.glowTex);
    this.smoke = new ParticlePool(scene, 1500, THREE.NormalBlending, this.smokeTex);
    this.sprites = []; this.rings = []; this.lights = [];
    for (let i = 0; i < 10; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.star, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      s.visible = false; s.renderOrder = 7; scene.add(s); this.sprites.push({ s, life: 0, ml: 1, size: 1 });
    }
    const ringGeo = new THREE.RingGeometry(0.7, 1, 48);
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      m.visible = false; m.renderOrder = 6; scene.add(m); this.rings.push({ m, life: 0, ml: 1, size: 1 });
    }
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 8, 2); scene.add(l); this.lights.push({ l, life: 0, ml: 1, power: 1 });
    }
    this.tmp = new THREE.Color();
    this.objects = []; // generic timed meshes (beams, rocks, clones)
  }
  rgb(hex) { this.tmp.set(hex); return [this.tmp.r, this.tmp.g, this.tmp.b]; }

  sparks(pos, color, n = 24, speed = 7, size = 0.12) {
    const [r, g, b] = this.rgb(color);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, s = speed * (0.35 + Math.random());
      const q = Math.sqrt(1 - u * u);
      this.add.emit(pos.x, pos.y, pos.z, Math.cos(a) * q * s, u * s + 2, Math.sin(a) * q * s, size * (0.5 + Math.random()), r * 1.15 + 0.12, g * 1.15 + 0.12, b * 1.15 + 0.12, 0.9, 0.25 + Math.random() * 0.35, 14, 3);
    }
  }
  burst(pos, color, size = 1.2, life = 0.18) {
    const sp = this.sprites.find((x) => x.life <= 0) || this.sprites[0];
    sp.s.position.copy(pos); sp.s.material.color.set(color).multiplyScalar(1.3);
    sp.life = sp.ml = life; sp.size = size; sp.s.visible = true; sp.s.material.rotation = Math.random() * 3;
  }
  ring(pos, color, size = 2.5, life = 0.35, flat = true) {
    const r = this.rings.find((x) => x.life <= 0) || this.rings[0];
    r.m.position.copy(pos); r.m.material.color.set(color).multiplyScalar(1.1);
    r.m.rotation.set(flat ? -Math.PI / 2 : 0, 0, 0); r.bill = !flat;
    r.life = r.ml = life; r.size = size; r.m.visible = true;
  }
  flash(pos, color, power = 30, life = 0.15) {
    const L = this.lights.find((x) => x.life <= 0) || this.lights[0];
    L.l.position.copy(pos); L.l.color.set(color); L.life = L.ml = life; L.power = power * 0.45;
  }
  dust(pos, n = 12, color = 0xb89a7a, spread = 1.5) {
    const [r, g, b] = this.rgb(color);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = spread * (0.4 + Math.random());
      this.smoke.emit(pos.x, 0.08 + Math.random() * 0.12, pos.z, Math.cos(a) * s, 0.3 + Math.random() * 0.5, Math.sin(a) * s, 0.35 + Math.random() * 0.4, r, g, b, this.dustAlpha ?? 0.32, 0.5 + Math.random() * 0.5, 0, 2.8, 1.6);
    }
  }
  aura(pos, color, h = 1.8, n = 2) {
    const [r, g, b] = this.rgb(color);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, rad = 0.25 + Math.random() * 0.25;
      this.add.emit(pos.x + Math.cos(a) * rad, pos.y + Math.random() * h, pos.z + Math.sin(a) * rad, 0, 0.8 + Math.random() * 1.6, 0, 0.05 + Math.random() * 0.08, r * 1.3, g * 1.3, b * 1.3, 0.8, 0.5 + Math.random() * 0.4, -0.5, 0.5);
    }
  }
  trailPuff(pos, color, size = 0.25, life = 0.3, jitter = 0.05) {
    const [r, g, b] = this.rgb(color);
    this.add.emit(pos.x + (Math.random() - 0.5) * jitter, pos.y + (Math.random() - 0.5) * jitter, pos.z + (Math.random() - 0.5) * jitter, 0, 0.3, 0, size, r * 1.5, g * 1.5, b * 1.5, 0.9, life, 0, 0, -0.5);
  }
  fire(pos, scale = 1) {
    const s = scale;
    this.add.emit(pos.x + (Math.random() - 0.5) * 0.25 * s, pos.y, pos.z + (Math.random() - 0.5) * 0.25 * s, (Math.random() - 0.5) * 0.3, 1.2 + Math.random() * 1.2 * s, (Math.random() - 0.5) * 0.3, (0.25 + Math.random() * 0.25) * s, 1.6, 0.55 + Math.random() * 0.3, 0.12, 0.85, 0.35 + Math.random() * 0.35, -0.5, 0.5, -0.6);
    if (Math.random() < 0.12) this.add.emit(pos.x, pos.y + 0.3, pos.z, (Math.random() - 0.5) * 0.8, 2 + Math.random() * 2, (Math.random() - 0.5) * 0.8, 0.05, 1.8, 0.8, 0.3, 1, 1 + Math.random(), -0.3, 0.2);
  }
  timed(obj, life, update) { this.scene.add(obj); this.objects.push({ obj, life, ml: life, update }); }

  update(dt, camera) {
    this.add.mat.uniforms.uScale.value = this.smoke.mat.uniforms.uScale.value = window.innerHeight * 0.9;
    this.add.update(dt); this.smoke.update(dt);
    for (const sp of this.sprites) if (sp.life > 0) {
      sp.life -= dt; const t = Math.max(0, sp.life / sp.ml);
      sp.s.scale.setScalar(sp.size * (1.4 - t * 0.6)); sp.s.material.opacity = t;
      if (sp.life <= 0) sp.s.visible = false;
    }
    for (const r of this.rings) if (r.life > 0) {
      r.life -= dt; const t = Math.max(0, r.life / r.ml);
      r.m.scale.setScalar(0.2 + r.size * (1 - t * t)); r.m.material.opacity = t * 0.55;
      if (r.bill && camera) r.m.quaternion.copy(camera.quaternion);
      if (r.life <= 0) r.m.visible = false;
    }
    for (const L of this.lights) if (L.life > 0) {
      L.life -= dt; L.l.intensity = Math.max(0, L.life / L.ml) * L.power;
    } else L.l.intensity = 0;
    for (let i = this.objects.length - 1; i >= 0; i--) {
      const o = this.objects[i]; o.life -= dt;
      if (o.update) o.update(o.obj, 1 - o.life / o.ml, dt, camera);
      if (o.life <= 0) { this.scene.remove(o.obj); this.objects.splice(i, 1); }
    }
  }
  clear() {
    this.add.clear(); this.smoke.clear();
    for (const o of this.objects) this.scene.remove(o.obj);
    this.objects.length = 0;
  }

  // --- Projectile meshes -----------------------------------------------------
  projectileMesh(type, color) {
    const g = new THREE.Group();
    const glow = (c, s, op = 1) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: new THREE.Color(c).multiplyScalar(1.5), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: op }));
      sp.scale.setScalar(s); g.add(sp); return sp;
    };
    if (type === 'arrow' || type === 'fireArrow') {
      // Wooden shaft, steel broadhead with a glowing edge, three feather vanes, energy streak.
      const A = this.arrowParts ||= {
        shaft: new THREE.CylinderGeometry(0.011, 0.011, 0.8, 6).rotateX(Math.PI / 2),
        head: new THREE.ConeGeometry(0.034, 0.13, 4).rotateX(Math.PI / 2).scale(1, 0.35, 1),
        vane: (() => { const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(0.035, 0.03); s.lineTo(0.035, 0.16); s.lineTo(0, 0.13); s.closePath(); return new THREE.ShapeGeometry(s).rotateX(Math.PI / 2); })(),
        streak: new THREE.ConeGeometry(0.03, 1.2, 8, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.75),
        wood: new THREE.MeshStandardMaterial({ color: 0x7a5030, roughness: 0.55 }),
        steel: new THREE.MeshStandardMaterial({ color: 0xd8dde4, metalness: 1, roughness: 0.2 }),
        feather: new THREE.MeshStandardMaterial({ color: 0xf0e8dc, roughness: 0.9, side: THREE.DoubleSide }),
      };
      for (const k of ['wood', 'steel', 'feather']) A[k].userData.shared = true;
      g.add(new THREE.Mesh(A.shaft, A.wood));
      const head = new THREE.Mesh(A.head, A.steel); head.position.z = 0.46; g.add(head);
      const edge = new THREE.Mesh(A.head, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.2), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
      edge.position.z = 0.462; edge.scale.setScalar(1.12); g.add(edge);
      for (let k = 0; k < 3; k++) { const v = new THREE.Mesh(A.vane, A.feather); v.rotation.z = k * 2.094; v.position.z = -0.4; g.add(v); }
      const streak = new THREE.Mesh(A.streak, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.6), transparent: true, opacity: type === 'fireArrow' ? 0.55 : 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      streak.scale.set(type === 'fireArrow' ? 2.2 : 1, type === 'fireArrow' ? 2.2 : 1, 1); g.add(streak);
      glow(color, type === 'fireArrow' ? 1.3 : 0.5).position.z = 0.4;
    } else if (type === 'sunDisc') {
      const disc = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.06, 8, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.6) }));
      g.add(disc); g.userData.spin = disc;
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff2c0).multiplyScalar(1.5) }));
      g.add(core); glow(color, 1.2, 0.7);
    } else if (type === 'cyclone' || type === 'tornado') {
      const s = type === 'tornado' ? 2.2 : 1;
      const geo = new THREE.CylinderGeometry(0.55 * s, 0.12 * s, 1.8 * s, 24, 6, true);
      geo.translate(0, 0.9 * s, 0);
      const mat = new THREE.ShaderMaterial({
        uniforms: { uT: { value: 0 }, uC: { value: new THREE.Color(color) } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
        fragmentShader: 'uniform float uT; uniform vec3 uC; varying vec2 vUv; void main(){ float s=sin((vUv.x*6.2831*3.0)+vUv.y*14.0-uT*18.0)*0.5+0.5; float a=pow(s,3.0)*(1.0-vUv.y*0.3)*smoothstep(0.0,0.2,vUv.y)*smoothstep(1.0,0.75,vUv.y); gl_FragColor=vec4(uC*1.05+0.12*s, a*0.5);}',
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      });
      const m = new THREE.Mesh(geo, mat); g.add(m); g.userData.shader = mat;
      const m2 = m.clone(); m2.scale.set(0.7, 1.05, 0.7); m2.rotation.y = 1; g.add(m2);
    } else if (type === 'shockwave') {
      const geo = new THREE.ConeGeometry(0.5, 0.9, 6, 1, true); geo.translate(0, 0.3, 0);
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.2), transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      g.add(m); glow(color, 1.1, 0.5).position.y = 0.3;
    } else {
      glow(color, 1);
    }
    return g;
  }

  beam(from, dir, color, length = 16, life = 0.9) {
    const g = new THREE.Group();
    const geo = new THREE.CylinderGeometry(0.5, 0.5, length, 24, 1, true); geo.rotateX(Math.PI / 2); geo.translate(0, 0, length / 2);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uC: { value: new THREE.Color(color) }, uA: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader: 'uniform float uT; uniform vec3 uC; uniform float uA; varying vec2 vUv; void main(){ float s=sin(vUv.y*80.0-uT*40.0)*0.5+0.5; float edge=pow(abs(sin(vUv.x*3.14159)),0.6); gl_FragColor=vec4(uC*(0.7+0.5*s)+vec3(0.08), uA*(0.3+0.25*s)*edge);}',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const outer = new THREE.Mesh(geo, mat); g.add(outer);
    const core = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xfff4d0, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
    core.scale.set(0.35, 0.35, 1); g.add(core);
    g.position.copy(from); g.lookAt(from.clone().add(dir));
    this.timed(g, life, (o, t) => {
      mat.uniforms.uT.value += 0.016;
      const k = t < 0.1 ? t / 0.1 : t > 0.8 ? (1 - t) / 0.2 : 1;
      const w = (0.6 + Math.sin(t * 60) * 0.06) * k;
      outer.scale.set(w * 1.6, w * 1.6, 1); core.scale.set(w * 0.5, w * 0.5, 1);
      mat.uniforms.uA.value = k; core.material.opacity = k * 0.3;
    });
    return g;
  }

  rockSpikes(center, color, count = 14, radius = 3.5) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x4a3a30, roughness: 0.9, emissive: color, emissiveIntensity: 0.25 });
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.3, r = radius * (0.4 + Math.random() * 0.6);
      const h = 0.6 + Math.random() * 1.0;
      const m = new THREE.Mesh(new THREE.ConeGeometry(0.18 + Math.random() * 0.12, h, 5), mat);
      m.castShadow = true;
      m.position.set(center.x + Math.cos(a) * r, -h, center.z + Math.sin(a) * r);
      m.rotation.set((Math.random() - 0.5) * 0.6, Math.random() * 3, (Math.random() - 0.5) * 0.6);
      const delay = r / radius * 0.25;
      this.timed(m, 1.6 + delay, (o, t) => {
        const tt = t * (1.6 + delay) - delay;
        o.position.y = tt < 0 ? -h : tt < 0.12 ? -h + (tt / 0.12) * h * 0.95 : tt > 1.3 ? -h * ((tt - 1.3) / 0.3) : h * -0.05;
      });
    }
  }
}
