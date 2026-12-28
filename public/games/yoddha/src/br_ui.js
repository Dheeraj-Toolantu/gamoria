// Rann Bhoomi controller: the area picker (5 km square on a real map), smart battle conversion
// with its validation report, the offline match against CPU warriors, online rooms and results.
import { ROSTER, byId } from './data.js';
import { FEATURES, THEMES, DEFAULT_BR_OPTIONS, BOTS, RULES_VERSION, LOOT_TABLES, FEATURE } from './br_rules.js';
import { loadArea, searchPlace, loadElevation } from './br_geo.js';
import { loadMapLibre, WorldMap, battlefieldOverlay } from './br_worldmap.js';
import { generateMap } from './br_mapgen.js';
import { MAX_RIDE_SPEED, drawVehicleIcon } from './br_vehicles.js';
import { warmVehicles } from './br_vehicle_models.js';
import { BRSim } from './br_sim.js';
import { BRView } from './br_view.js';
import { paintField } from './br_world.js';
import { BRNet, packSnapshot, applySnapshot, interpolate, packInventory, applyInventory, packLoot, applyLoot } from './br_net.js';
import { keyName } from './keys.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const STEP = 1 / 30;
const INV_EVENTS = new Set(['pick', 'forged', 'swap', 'relic', 'healStart', 'msg']);
const PRESETS = [
  ['New Delhi', 28.6129, 77.2295], ['Mumbai', 18.9322, 72.8347], ['Varanasi', 25.3109, 83.0107], ['Jaipur', 26.9239, 75.8267],
  ['Bengaluru', 12.9716, 77.5946], ['Kolkata', 22.5726, 88.3639], ['Hyderabad', 17.385, 78.4867], ['Chennai', 13.0827, 80.2707],
  ['London', 51.5072, -0.1276], ['Paris', 48.8566, 2.3522], ['New York', 40.758, -73.9855], ['Tokyo', 35.6812, 139.7671],
];
const key = (set, a) => `<b>${esc(keyName(set, a))}</b>`;
const HELP = () => `<b>Goal:</b> be the last warrior standing. Jump from the vimana, loot weapons, and stay inside the Maya barrier as it closes.<br>
<b>Fighting (same as Quick fight):</b> ${key('p1', 'up')} ${key('p1', 'left')} ${key('p1', 'down')} ${key('p1', 'right')} move · ${key('p1', 'light')} light (press again to chain a 3-hit combo) · ${key('p1', 'heavy')} heavy (light then heavy launches) · ${key('p1', 'block')} block (tap just before a hit to parry) · ${key('p1', 'dodge')} dodge · ${key('p1', 'jump')} jump / leave the vimana · ${key('p1', 'special')} your warrior's Special · ${key('p1', 'ult')} Astra when the meter is full.<br>
<b>Aiming:</b> hold ${key('br', 'aim')} to aim. The view zooms in, enemies you can see are marked with their distance, and arrows, chakras and thrown weapons go exactly where the crosshair points; it turns red on a target. ${key('br', 'attack')} shoots, or throws a bhala or gada along the dotted path. ${key('br', 'zoom')} or the mouse wheel changes the zoom. You walk slower while aiming.<br>
<b>Battle royale extras:</b> mouse to look (click to lock) · ${key('br', 'attack')} attack · ${key('br', 'power')} heavy attack · ${key('br', 'use')} use / pick up / ride · ${key('br', 'throw')} throw your bhala or gada · ${key('br', 'swap')} swap weapon · ${key('br', 'relic')} relic power · ${key('br', 'heal')} heal · ${key('br', 'map')} map. Change any key in Settings → Change keys.<br>
<b>Touch:</b> the Quick fight buttons in an arc around Light, with Aim, Pick up (Ride / Get off near a chariot), Relic, Heal, Swap and Throw beside them; tap Aim to open and close the scope, drag the right side to look. Move the buttons in Settings → Move touch buttons.<br>
<b>Houses:</b> walk in through the doors; the roof lifts away inside. Rooms hold loot on their rugs, and walls protect: no swing, arrow, throw, relic or Astra passes between inside and outside.<br>
<b>Chariots:</b> horse chariots, two-horse chariots and elephant chariots stand along the roads; the wheel signs on the minimap and big map show where, and the nearest one is always marked at the edge of the minimap. ${key('br', 'use')} to ride, steer with the stick, fastest on roads. The one-horse chariot is quick, but a hit knocks you off; the two-horse one is the fastest and takes half the damage; the elephant is slow, takes a third and tramples warriors in its way.<br>
<b>Weapons:</b> swords are fast, gadas break guards, a dhal shield parries, spears out-reach but feel cramped indoors, a bhala or gada can be thrown (${key('br', 'throw')}) and picked up again where it lands, bows need arrows, chakras return, relics call fire, water, wind or thunder.<br>
<b>Real map:</b> the top strip shows the real area and road you are on; street names float over nearby roads, and the minimap and big map carry the real names.<br><b>Places:</b> armouries and vaults hold weapons, healing caves restore you, gurukuls train you, bazaars trade, forges upgrade, sanctuaries are peaceful, the colosseum guardian guards a mythic reward.`;

export class BattleRoyale {
  constructor(game) {
    this.g = game;
    const S = game.save.settings;
    this.opts = { ...DEFAULT_BR_OPTIONS, enabled: { ...DEFAULT_BR_OPTIONS.enabled }, theme: S.brTheme || 'itihasa', sanctuary: S.brSanct || 'neutral', bots: S.brBots || DEFAULT_BR_OPTIONS.bots };
    this.pick = S.brPick || 'suryaveer'; this.center = S.brCenter || { lat: PRESETS[0][1], lon: PRESETS[0][2] };
    this.bindSetup(); this.bindMatchUi();
  }
  get name() { return (this.g.save.settings.netName || 'Warrior').slice(0, 16); }

  // ================================================================ setup screen
  open() {
    this.g.show('brSetup'); this.renderPicks(); this.renderRules(); this.updateHostNote();
    if (!this.wmap && !this.mapTried) {
      this.mapTried = true;
      loadMapLibre().then((lib) => {
        this.wmap = new WorldMap(lib, $('#brWorldMap'), this.center, this.opts.areaKm);
        this.wmap.onMove = (c) => { if (!this.wmap.locked) this.center = c; this.updateCoords(); };
      }).catch(() => {
        this.mapTried = false;
        $('#brWorldMap').innerHTML = `<div class="brNoMap"><div><h3 style="color:var(--gold)">The world map could not load</h3><p>Check your internet connection, or pick a famous place or search for one; the battlefield is built around it. Without internet a fictional land is generated for the spot.</p></div></div>`;
      });
    }
    setTimeout(() => this.wmap?.resize(), 50); this.updateCoords();
  }
  updateCoords() { $('#brCoords').textContent = `${this.center.lat.toFixed(4)}°, ${this.center.lon.toFixed(4)}° · ${this.opts.areaKm} km × ${this.opts.areaKm} km`; }
  goTo(lat, lon) { this.center = { lat, lon }; this.closeReport(); this.wmap?.setCenter(this.center); this.updateCoords(); }
  // The report docks beside the map (the map stays visible); closing it frees the square again.
  closeReport() { this.abort?.abort(); $('#brScan').classList.remove('on'); this.g.overlay('brGen', false); this.wmap?.unlock(); }
  bindSetup() {
    $('#brPreset').innerHTML = '<option value="">Famous places…</option>' + PRESETS.map((p, i) => `<option value="${i}">${p[0]}</option>`).join('');
    $('#brPreset').onchange = (e) => { const p = PRESETS[+e.target.value]; if (p) this.goTo(p[1], p[2]); e.target.value = ''; };
    const doSearch = async () => {
      const q = $('#brSearch').value.trim(), box = $('#brResults'); if (!q) return;
      box.innerHTML = '<button disabled>Searching…</button>'; box.classList.add('show');
      try {
        const r = await searchPlace(q);
        box.innerHTML = r.length ? r.map((p, i) => `<button data-i="${i}">${esc(p.name)}</button>`).join('') : '<button disabled>No places found</button>';
        box.querySelectorAll('[data-i]').forEach((b) => (b.onclick = () => { const p = r[+b.dataset.i]; this.goTo(p.lat, p.lon); box.classList.remove('show'); }));
      } catch (e) { box.innerHTML = '<button disabled>Search is unavailable right now. Try a famous place, or move the map.</button>'; }
    };
    $('#brSearchBtn').onclick = doSearch;
    $('#brSearch').onkeydown = (e) => { if (e.key === 'Enter') doSearch(); if (e.key === 'Escape') $('#brResults').classList.remove('show'); };
    $('#brLocate').onclick = () => {
      if (!navigator.geolocation) return this.g.toast('Location is not available on this device');
      navigator.geolocation.getCurrentPosition((p) => this.goTo(p.coords.latitude, p.coords.longitude), () => this.g.toast('Could not get your location'), { timeout: 10000 });
    };
    if (!THEMES[this.opts.theme]) this.opts.theme = 'itihasa';
    this.renderThemes();
    $('#brSanct').value = this.opts.sanctuary; $('#brBots').value = String(this.opts.bots);
    const S = this.g.save.settings;
    $('#brSanct').onchange = (e) => { this.opts.sanctuary = S.brSanct = e.target.value; this.g.persist(); };
    $('#brBots').onchange = (e) => { this.opts.bots = S.brBots = +e.target.value; this.g.persist(); };
    $('#brBack').onclick = () => { this.g.audio.play('ui'); if (this.net && this.net.isHost) this.showLobby(); else this.leave(); };
    $('#brGenerate').onclick = () => { this.g.audio.play('uiBig'); this.generate(this.lastSeed = (Math.random() * 1e9) >>> 0); };
    $('#brHost').onclick = () => this.hostRoom();
    $('#brJoin').onclick = () => this.joinRoom($('#brJoinCode').value);
    $('#brJoinCode').onkeydown = (e) => { if (e.key === 'Enter') this.joinRoom(e.target.value); };
    $('#brLobbyLeave').onclick = () => { this.closeNet(); this.g.overlay('brLobby', false); this.open(); };
    $('#brLobbyGo').onclick = () => { this.g.overlay('brLobby', false); this.open(); };
    $('#brCopy').onclick = () => { navigator.clipboard?.writeText(this.net?.code || '').then(() => this.g.toast('Code copied'), () => {}); };
  }
  // Theme cards: sky gradient over a strip of the theme's ground colours.
  themeCards(cur, compact) {
    const hx = (n) => '#' + n.toString(16).padStart(6, '0');
    const WX = { dust: '🌪️', snow: '❄️', rain: '🌧️', fireflies: '✨', petals: '🌸', embers: '🔥', motes: '🍃' };
    return Object.entries(THEMES).map(([k, t]) => {
      const c = t.colors, sky = t.sky;
      const bg = `linear-gradient(180deg, ${hx(sky.top)} 0%, ${hx(sky.horizon)} 52%, ${c.forest} 53%, ${c.forest} 62%, ${c.field} 63%, ${c.field2} 80%, ${c.water} 81%, ${c.water} 88%, ${c.road} 89%)`;
      const [nm, sub] = t.name.split(' (');
      return `<button class="brTheme ${k === cur ? 'on' : ''}" data-theme="${k}" role="radio" aria-checked="${k === cur}" title="${esc(t.blurb || t.name)}" style="background:${bg}"><i>${WX[t.look?.weather] || ''}</i>${esc(nm)}<small>${esc((sub || '').replace(')', ''))}</small></button>`;
    }).join('');
  }
  renderThemes() {
    $('#brThemes').innerHTML = this.themeCards(this.opts.theme);
    $('#brThemes').querySelectorAll('.brTheme').forEach((b) => (b.onclick = () => this.setTheme(b.dataset.theme)));
  }
  setTheme(k) {
    if (!THEMES[k]) return;
    const S = this.g.save.settings; this.opts.theme = S.brTheme = k; this.g.persist(); this.g.audio.play('ui');
    this.renderThemes(); this.renderRules();
  }
  renderPicks() {
    $('#brPicks').innerHTML = ROSTER.map((f) => `<button data-id="${f.id}" class="${f.id === this.pick ? 'on' : ''}" title="${esc(f.title)}">${esc(f.name)}</button>`).join('');
    $('#brPicks').querySelectorAll('button').forEach((b) => (b.onclick = () => { this.pick = this.g.save.settings.brPick = b.dataset.id; this.g.persist(); this.g.audio.play('ui'); this.renderPicks(); }));
  }
  renderRules() {
    const T = THEMES[this.opts.theme];
    $('#brRules').innerHTML = `<p class="note" style="margin:6px 0">Untick a feature to leave it as plain land. Every landmark gets a ${esc(T.name.split(' ')[0])} name; real road and area names stay on the map. Rules ${RULES_VERSION}.</p>` +
      FEATURES.map((f) => `<label class="brRuleRow"><input type="checkbox" data-k="${f.key}" ${this.opts.enabled[f.key] !== false ? 'checked' : ''}><span><b>${esc(f.real)}</b> → <em>${esc(T.names[f.key])}</em><small>${esc(f.fn)}. ${esc(f.notes)}</small></span></label>`).join('');
    $('#brRules').querySelectorAll('input').forEach((c) => (c.onchange = () => { this.opts.enabled[c.dataset.k] = c.checked; }));
  }
  updateHostNote() {
    const n = this.net, note = $('#brSetupNote');
    const base = 'Map data © OpenStreetMap contributors.';
    if (n?.isHost) note.innerHTML = `<b style="color:var(--gold)">Hosting room ${esc(n.code)}</b> · ${n.lobby.length} in the room. Generate a battlefield, then start it for everyone.<br>${base}`;
    else note.textContent = base;
    $('#brHost').hidden = $('#brJoin').closest('label').hidden = !!n;
  }

  // ================================================================ smart battle conversion
  async generate(seed, features) {
    this.abort?.abort(); const ac = this.abort = new AbortController();
    $('#brGen').classList.toggle('docked', !!this.wmap); this.g.overlay('brGen', true);
    $('#brScan').classList.toggle('on', !!this.wmap);
    $('#brGenTitle').textContent = 'Forging the battlefield…'; $('#brGenBody').innerHTML = ''; $('#brGenBtns').innerHTML = '<button class="btn" id="brGenCancel">Cancel</button>';
    $('#brGenCancel').onclick = () => this.closeReport();
    const status = (s, k) => { $('#brGenStatus').textContent = s; if (k != null) $('#brGenBar').style.width = k * 100 + '%'; };
    try {
      if (!features) {
        status('Reading roads, rivers, parks and landmarks of the chosen area…', 0.12);
        status(this.wmap?.vectorSource ? 'Reading roads, rivers, parks and landmarks from the world map…' : 'Downloading the area from OpenStreetMap…', 0.12);
        features = await loadArea({ ...this.center }, this.opts.areaKm * 1000, { signal: ac.signal, onStatus: (s) => status(s, 0.35), fromMap: this.wmap?.vectorSource ? () => this.wmap.features() : null });
      }
      if (ac.signal.aborted) return;
      if (features.elev === undefined) { // real hills and valleys for the square
        status('Reading the real ground height…', 0.5);
        features.elev = await Promise.race([loadElevation({ ...(features.center || this.center) }, features.sizeM || this.opts.areaKm * 1000, { signal: ac.signal }), new Promise((r) => setTimeout(() => r(null), 7000))]).catch(() => null);
      }
      status('Converting real features into a fantasy battlefield and checking it…', 0.6);
      await new Promise((r) => setTimeout(r, 40));
      const opts = { ...this.opts, enabled: { ...this.opts.enabled } };
      this.qUsed = this.qualityUsed();
      const map = generateMap(features, opts, this.qUsed, seed);
      warmVehicles((this.g.q?.detail ?? 1) < 1);
      if (ac.signal.aborted) return;
      this.features = features; this.map = map; this.seed = seed; this.mapOpts = opts;
      status(`Done in ${map.report.ms} ms (attempt ${map.report.attempt + 1}). Data: ${features.source === 'worldmap' ? 'the world map (OpenStreetMap)' : features.source === 'osm' ? 'OpenStreetMap' : 'fictional land (map servers unreachable or area empty)'}.`, 1);
      this.showReport(map);
    } catch (e) {
      if (ac.signal.aborted) return;
      console.error(e);
      $('#brScan').classList.remove('on');
      status('Something went wrong while building the battlefield: ' + e.message, 1);
      $('#brGenBtns').innerHTML = '<button class="btn" id="brGenClose">Back</button>'; $('#brGenClose').onclick = () => this.closeReport();
    }
  }
  qName() { const q = this.g.quality(); return q.detail >= 2 ? 'high' : q.detail === 1 ? 'medium' : 'low'; }
  showReport(map) {
    $('#brScan').classList.remove('on');
    const R = map.report, T = THEMES[map.theme], ok = R.status !== 'rejected';
    $('#brGenTitle').textContent = ok ? (R.status === 'pass' ? 'Battlefield ready' : 'Battlefield ready (repaired)') : 'Battlefield rejected';
    const counts = {}; for (const p of map.pois) counts[p.cat] = (counts[p.cat] || 0) + 1;
    const conv = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<span><b>${n}×</b> ${esc(T.names[k] || k)}<br><small style="color:var(--dim)">${esc(FEATURE[k]?.real || 'Empty quarters')}</small></span>`).join('');
    const extra = [`<span><b>${map.bridges.length}</b> ${esc(T.names.bridge)}s</span>`, `<span><b>${map.tunnels.length}</b> vault tunnels</span>`, `<span><b>${map.loot.length}</b> loot spots · table ${esc(LOOT_TABLES.version)}</span>`, `<span><b>${map.spawns.length}</b> landing spots</span>`].join('');
    const restyle = this.net && !this.net.isHost ? '' : `<div class="brThemeRow" id="brRestyle" aria-label="Restyle the battlefield">${this.themeCards(map.theme, true)}</div>`;
    $('#brGenBody').innerHTML = `<p class="note" style="margin:4px 0 0"><b style="color:var(--gold)">${esc(T.name)}</b> · ${esc(T.blurb || '')}</p>${restyle}${this.wmap ? `<label class="brBlend">Real map <input type="range" id="brBlend" min="0" max="1" step="0.05" value="${this.wmap.defaultOpacity()}"> Battlefield</label>` : '<canvas id="brPreview" width="300" height="300" aria-label="Battlefield preview"></canvas>'}
      <h3 style="font-family:Rajdhani;color:var(--gold);margin:8px 0 2px">Conversion</h3><div class="brConv">${conv}${extra}</div>
      <h3 style="font-family:Rajdhani;color:var(--gold);margin:8px 0 2px">Validation (§10.3)</h3>
      <div class="brChecks">${R.checks.map((c) => `<div class="${c.status}"><b>${c.status}</b><span>${esc(c.label)}<small>${esc(c.detail)}</small></span></div>`).join('')}</div>
      ${ok ? '' : `<p class="note" style="color:#ff8a8a">${esc(R.fatal || 'This area could not be made fair and playable.')} Try another area or regenerate.</p>`}`;
    if (this.wmap) {
      const cv = paintField(map, this.g.quality().detail >= 1 ? 2048 : 1024);
      this.wmap.showBattlefield(battlefieldOverlay(map, this.features, cv, T, FEATURE));
      $('#brBlend').oninput = (e) => this.wmap.setFieldOpacity(+e.target.value);
    } else this.drawPreview($('#brPreview'), map, true);
    $('#brGenBody').querySelectorAll('#brRestyle .brTheme').forEach((b) => (b.onclick = () => { if (b.dataset.theme === map.theme) return; this.setTheme(b.dataset.theme); this.generate(this.seed, this.features); }));
    const host = this.net?.isHost, client = this.net && !this.net.isHost;
    $('#brGenBtns').innerHTML = client ? '' : `<button class="btn" id="brGArea">Change area</button><button class="btn" id="brGRe">Regenerate</button>${ok ? `<button class="btn main" id="brGStart">${host ? `Start for the room (${this.net.lobby.length})` : 'Start battle'}</button>` : ''}`;
    if (client) return;
    $('#brGArea').onclick = () => this.closeReport();
    $('#brGRe').onclick = () => this.generate(this.lastSeed = (this.seed + 1013) >>> 0, this.features);
    if (ok) $('#brGStart').onclick = () => { this.g.audio.play('uiBig'); host ? this.hostStart() : this.startOffline(); };
  }
  drawPreview(cv, map, dots = true) {
    const g = cv.getContext('2d'); g.imageSmoothingEnabled = true; g.drawImage(paintField(map, 1024), 0, 0, cv.width, cv.height);
    const s = cv.width / map.W, X = (x) => (x + map.W / 2) * s;
    if (dots) for (const p of map.pois) { g.fillStyle = p.cat === 'stadium' ? '#ff5050' : p.neutral ? '#a0ffb0' : '#ffd98a'; g.beginPath(); g.arc(X(p.x), X(p.z), 2.5, 0, 7); g.fill(); }
    for (const v of map.vehicles || []) drawVehicleIcon(g, X(v.x), X(v.z), 5, v.kind);
    if (dots) { g.strokeStyle = 'rgba(120,200,255,.8)'; g.lineWidth = 1.5; const z0 = map.zones[0]; g.beginPath(); g.arc(X(z0.x), X(z0.z), z0.r * s, 0, 7); g.stroke(); }
  }

  // ================================================================ matches
  rosterBots(n, R) {
    const out = [], names = [...BOTS].sort(() => R() - 0.5);
    for (let i = 0; i < n; i++) out.push({ id: 'b' + i, name: names[i % names.length], defId: ROSTER[Math.floor(R() * ROSTER.length)].id, skin: Math.floor(R() * 3), kind: 'bot', skill: 0.3 + R() * 0.6 });
    return out;
  }
  startOffline() {
    this.g.overlay('brGen', false);
    const players = [{ id: 'me', name: this.name, defId: this.pick, skin: 0, kind: 'human', local: true }, ...this.rosterBots(this.opts.bots, Math.random)];
    this.begin({ seed: this.seed, players, authority: true }, 'offline');
  }
  begin(cfg, mode) {
    const g = this.g; this.wmap?.unlock();
    this.mode = mode; this.ended = false; this.acc = 0; this.sendT = 0; this.invT = 0; this.evBuf = []; this.invDirty = new Set();
    g.endMatchCleanup?.(); g.clearDisplay();
    if (g.arena) { g.arena.dispose(); g.arena = null; }
    this.sim = new BRSim(this.map, cfg, { event: (e) => { if (this.mode === 'host') { this.evBuf.push(e); if (e.pid && INV_EVENTS.has(e.type)) this.invDirty.add(e.pid); } this.view?.onEvent(e); } });
    this.view = new BRView(g, this.sim, this.map, this.mapOpts);
    this.view.onEnd = (r) => this.showEnd(r);
    this.view.onTrade = (obj, i) => this.use({ obj, i });
    if (this.pendingLoot) { applyLoot(this.sim, this.pendingLoot); this.pendingLoot = null; }
    g.br = this; g.paused = false;
    g.show('brHud'); this.touchVis();
    g.audio.setMusic('fight', 'rann'); g.audio.setAmbience('br'); g.audio.play('gong');
    g.banner('<span style="font-size:.4em;display:block">Rann Bhoomi</span>Jump!', 1800);
    this.view.hint(isTouch ? 'Tap Jump to leave the vimana' : `${keyName('p1', 'jump')}: leave the vimana · hold ${keyName('br', 'aim')} to aim`);
  }
  touchVis() {
    const t = this.g.save.settings.touch, want = !!this.sim && (t === 'on' || (t === 'auto' && isTouch));
    $('#brTouch').classList.toggle('show', want); document.body.classList.toggle('brtouch', !!want);
    if (!want) this.g.input.releaseTouch?.();
  }
  use(t) {
    const P = this.view.local; if (!P) return;
    if (t.unride) { if (this.mode === 'client') { P.unrideT = this.sim.t + 1.2; this.sim.dismount(P); this.net.toHost({ k: 'unride' }); } else this.sim.dismount(P); return; }
    if (t.veh) { if (this.mode === 'client') this.net.toHost({ k: 'ride', vid: t.veh.id }); else this.sim.mount(P, t.veh.id); return; }
    if (this.mode === 'client') { this.net.toHost(t.loot ? { k: 'pick', lid: t.loot.lid } : { k: 'use', obj: t.obj.id ?? t.obj, i: t.i }); return; }
    if (t.loot) this.sim.pickup(P, t.loot.lid);
    else this.sim.interact(P, t.obj.id ?? t.obj, t.i != null ? { i: t.i } : undefined);
  }
  frame(dt) {
    const sim = this.sim, view = this.view; if (!sim) return;
    const paused = this.g.paused && this.mode === 'offline';
    const P = view.local;
    if (!paused) {
      const act = !this.ended && !$('#brTrade').classList.contains('show') ? view.readLocal(dt) : null;
      if (act && P) {
        const I = P.input; I.block = act.block;
        for (const k of ['light', 'heavy', 'dodge', 'jump', 'special', 'astra', 'relic', 'heal', 'swap', 'throw']) if (act[k]) I[k] = true;
        if (P.state === 'plane' && act.use) I.jump = true;
        if (act.use) { const t = view.useTarget(); if (t) this.use(t); }
        if (this.mode === 'client') { const a = {}; let any = false; for (const k of ['light', 'heavy', 'dodge', 'special', 'astra', 'relic', 'heal', 'swap', 'throw']) if (act[k]) { a[k] = 1; any = true; } if (any) this.net.toHost({ k: 'a', ...a }); }
      }
      this.acc += dt; let n = 0;
      while (this.acc >= STEP && n < 4) { for (const p of sim.players) { p.ox = p.x; p.oy = p.y; p.oz = p.z; } sim.step(STEP); this.acc -= STEP; n++; }
      if (n === 4) this.acc = 0;
      if (this.mode !== 'offline') { interpolate(sim, P?.id, dt); this.netTick(dt); if (this.mode === 'client') for (const p of sim.players) if (p !== P) { p.ox = p.x; p.oy = p.y; p.oz = p.z; } }
      view.alpha = Math.min(1, this.acc / STEP); // draw between the last two simulation steps: smooth at any frame rate
    }
    view.update(paused ? 0 : dt);
    this.g.fx.update(paused ? 0 : dt, this.g.camera);
  }

  // ================================================================ online rooms
  async hostRoom() {
    this.closeNet();
    const n = this.net = new BRNet(this.netHooks());
    $('#brSetupNote').textContent = 'Opening a room…';
    try { await n.host({ name: this.name, defId: this.pick, skin: 0 }); this.showLobby(); }
    catch (e) { this.closeNet(); $('#brSetupNote').textContent = e.message; }
  }
  async joinRoom(code) {
    if (!code || code.trim().length < 4) return this.g.toast('Enter the room code');
    this.closeNet();
    const n = this.net = new BRNet(this.netHooks());
    $('#brSetupNote').textContent = 'Joining…';
    try { await n.join(code, { name: this.name, defId: this.pick, skin: 0 }); this.showLobby(); }
    catch (e) { this.closeNet(); $('#brSetupNote').textContent = e.message; }
  }
  closeNet() { this.net?.close(); this.net = null; this.updateHostNote(); }
  showLobby() {
    const n = this.net; if (!n) return;
    this.g.overlay('brLobby', true); $('#brCode').textContent = n.code;
    $('#brLobbyGo').hidden = !n.isHost;
    $('#brLobbyNote').textContent = n.isHost ? 'Share the code. Friends join from Rann Bhoomi → Join with code. When ready, choose the area and start; CPU warriors fill the empty places.' : 'Waiting for the host to choose the battlefield…';
    this.renderLobby(n.lobby);
  }
  renderLobby(list) {
    $('#brLobbyList').innerHTML = list.map((p, i) => `<div class="a on"><b>${esc(p.name)}${i === 0 ? ' (host)' : ''}</b><small>${esc(byId(p.defId)?.name || '')}</small></div>`).join('');
    this.updateHostNote();
  }
  netHooks() {
    return {
      lobby: (l) => this.renderLobby(l),
      error: (m) => { this.g.toast(m); this.closeNet(); this.g.overlay('brLobby', false); },
      closed: () => { if (this.sim && !this.ended) { this.g.toast('The host left the battle'); this.showEnd({ win: false, place: 0, kills: this.view.local?.kills || 0, dmg: 0, time: Math.round(this.sim.t), by: null, total: 0, left: true }); } else { this.g.toast('The room was closed'); this.g.overlay('brLobby', false); this.g.overlay('brGen', false); } this.net = null; this.updateHostNote(); },
      left: (pid) => { const p = this.sim?.players.find((q) => q.id === pid); if (p?.alive) this.sim.kill(p, null, 'left'); this.ready?.delete(pid); },
      fromClient: (pid, m) => this.onClient(pid, m),
      fromHost: (m) => this.onHost(m),
    };
  }
  // host: send the battlefield, wait for everyone to build it, then start
  hostStart() {
    const n = this.net; this.ready = new Set();
    n.started = true;
    n.sendBig(null, 'map', { features: this.features, opts: this.mapOpts, seed: this.seed, q: this.qUsed });
    $('#brGenTitle').textContent = 'Sending the battlefield…'; $('#brGenBtns').innerHTML = '';
    const go = () => {
      clearInterval(this.waitT);
      const humans = n.lobby.map((p) => ({ id: p.id, name: p.name, defId: p.defId, skin: p.skin, kind: 'human', remote: p.id !== 'h', local: p.id === 'h' }))
        .filter((p) => p.local || this.ready.has(p.id));
      const players = [...humans, ...this.rosterBots(Math.max(0, this.opts.bots + 1 - humans.length), Math.random)];
      const pub = players.map(({ local, remote, ...p }) => p);
      n.broadcast({ k: 'start', players: pub, seed: this.seed });
      this.g.overlay('brGen', false);
      this.begin({ seed: this.seed, players, authority: true }, 'host');
      n.sendBig(null, 'loot', packLoot(this.sim));
    };
    const t0 = performance.now();
    this.waitT = setInterval(() => {
      const want = n.lobby.length - 1;
      $('#brGenStatus').textContent = `Players ready: ${this.ready.size} / ${want}`;
      if (this.ready.size >= want || performance.now() - t0 > 25000) go();
    }, 300);
  }
  qualityUsed() { return this.g.save.settings.quality === 'auto' ? this.qName() : this.g.save.settings.quality; }
  onClient(pid, m) {
    const sim = this.sim, p = sim?.players.find((q) => q.id === pid);
    if (m.k === 'ready') { this.ready?.add(pid); return; }
    if (!p || !p.alive) return;
    if (m.k === 'st') {
      const [x, y, z, yaw, vx, vz, state, glide, ay, ap, ad, mx, mz, b, aim] = m.d;
      const order = { plane: 0, fall: 1, ground: 2 };
      if (order[state] != null && order[state] >= (order[p.state] ?? 3)) p.state = state;
      if (p.state !== 'plane') {
        const now = sim.t, gap = Math.max(0.05, now - (p.netT || now)), lim = (p.state === 'fall' ? 40 : p.ride != null ? MAX_RIDE_SPEED + 4 : 16) * gap + 4;
        const d = Math.hypot(x - (p.tx ?? p.x), z - (p.tz ?? p.z));
        if (d <= lim || p.state === 'fall' || !p.seenSnap) { p.tx = x; p.ty = y; p.tz = z; p.seenSnap = true; } // reject impossible jumps (speed clamp)
        p.netT = now;
      }
      p.yaw = yaw; p.vx = vx; p.vz = vz; p.glide = !!glide; p.aimYaw = ay; p.aimPitch = ap; p.input.aimDist = ad; p.input.mx = mx; p.input.mz = mz; p.input.block = !!b; p.input.aim = !!aim;
    } else if (m.k === 'a') { for (const k of ['light', 'heavy', 'dodge', 'special', 'astra', 'relic', 'heal', 'swap', 'throw']) if (m[k]) p.input[k] = true; }
    else if (m.k === 'ride') sim.mount(p, m.vid);
    else if (m.k === 'unride') { if (p.ride != null) sim.dismount(p); }
    else if (m.k === 'pick') sim.pickup(p, m.lid);
    else if (m.k === 'use') sim.interact(p, m.obj, m.i != null ? { i: m.i } : undefined);
  }
  netTick(dt) {
    const n = this.net, sim = this.sim; if (!n) return;
    this.sendT += dt; this.invT += dt;
    if (this.mode === 'host') {
      if (this.sendT >= 1 / 12) { this.sendT = 0; n.broadcast(packSnapshot(sim, this.evBuf)); this.evBuf = []; }
      if (this.invT >= 0.25 || this.invDirty.size) { const all = this.invT >= 0.25; if (all) this.invT = 0; for (const [pid, c] of n.conns) { if (!all && !this.invDirty.has(pid)) continue; const p = sim.players.find((q) => q.id === pid); if (p) n.send(c, { ...packInventory(p), dmg: Math.round(p.dmg) }); } this.invDirty.clear(); }
    } else {
      const P = this.view.local;
      if (P && P.alive && this.sendT >= 1 / 15) { this.sendT = 0; const r = (v) => Math.round(v * 100) / 100; n.toHost({ k: 'st', d: [r(P.x), r(P.y), r(P.z), r(P.yaw), r(P.vx), r(P.vz), P.state, P.glide ? 1 : 0, r(P.aimYaw * 100) / 100, r(P.aimPitch * 100) / 100, r(P.input.aimDist || 18), r(P.input.mx), r(P.input.mz), P.input.block ? 1 : 0, P.input.aim ? 1 : 0] }); }
    }
  }
  onHost(m) {
    if (m.k === 'map') {
      this.mapOpts = m.opts; this.seed = m.seed;
      this.g.overlay('brLobby', false); this.open(); this.center = { ...m.features.center }; this.wmap?.setCenter(this.center, false); $('#brGen').classList.toggle('docked', !!this.wmap); this.g.overlay('brGen', true);
      $('#brGenTitle').textContent = 'Building the battlefield…'; $('#brGenStatus').textContent = 'The host chose an area. Converting it on this device…'; $('#brGenBody').innerHTML = ''; $('#brGenBtns').innerHTML = '';
      setTimeout(() => {
        this.features = m.features; this.map = generateMap(m.features, m.opts, m.q || 'medium', m.seed);
        this.showReport(this.map); $('#brGenStatus').textContent = 'Ready. Waiting for the host to start…';
        this.net.toHost({ k: 'ready' });
      }, 40);
    } else if (m.k === 'start') {
      const me = this.net.myId;
      const players = m.players.map((p) => ({ ...p, local: p.id === me }));
      this.g.overlay('brGen', false);
      this.begin({ seed: m.seed, players, authority: false }, 'client');
    } else if (m.k === 'loot') { if (this.sim) applyLoot(this.sim, m); else this.pendingLoot = m; }
    else if (m.k === 's' && this.sim) {
      const P = this.view.local;
      applySnapshot(this.sim, m, P?.id, (e) => this.view.onEvent(e));
    } else if (m.k === 'me' && this.sim) { const P = this.view.local; if (P) { applyInventory(P, m); P.dmg = m.dmg || 0; } }
  }

  // ================================================================ pause, end, exit
  bindMatchUi() {
    const g = this.g;
    $('#brPauseBtn').onclick = () => this.pause(true);
    $('#brResume').onclick = () => this.pause(false);
    $('#brHelp').onclick = () => { const b = $('#brHelpBox'); b.hidden = !b.hidden; b.innerHTML = HELP(); };
    $('#brPSettings').onclick = () => g.openSettings();
    $('#brQuit').onclick = () => g.confirm('Leave the battle?', this.mode === 'offline' ? 'This match will end.' : 'You will leave the room.', () => { this.pause(false); this.exit(); });
    addEventListener('keydown', (e) => { if (this.sim && !this.ended && (e.code === 'Escape' || e.code === 'KeyP') && !$('#brMapBig').classList.contains('show') && !$('#brTrade').classList.contains('show')) this.pause(!$('#brPause').classList.contains('show')); });
    if (!g.brTouchBound) { g.input.bindTouch($('#brTouch'), $('#brStick'), $('#brKnob')); g.brTouchBound = true; }
  }
  pause(on) {
    if (!this.sim) return;
    this.g.overlay('brPause', on); $('#brHelpBox').hidden = true;
    if (this.mode === 'offline') this.g.paused = on;
    if (on) document.exitPointerLock?.();
  }
  showEnd(r) {
    if (this.ended && !r.win) return; this.ended = true;
    const g = this.g, xp = r.left ? 0 : Math.round(50 + r.kills * 40 + Math.max(0, (r.total - r.place)) * 10 + (r.win ? 200 : 0));
    if (xp) { g.save.xp += xp; g.save.stats.matches = (g.save.stats.matches || 0) + 1; if (r.win) g.save.stats.wins = (g.save.stats.wins || 0) + 1; g.save.brBest = Math.min(g.save.brBest || 99, r.place || 99); g.persist(); g.refreshProfile?.(); }
    if (r.win) g.audio.play('uiBig');
    document.exitPointerLock?.();
    const mm = Math.floor(r.time / 60), ss = String(r.time % 60).padStart(2, '0');
    $('#brEndPanel').innerHTML = `<h2 class="res-h">${r.win ? 'Vijayi! Last warrior standing' : r.left ? 'The battle ended' : `You placed #${r.place}`}</h2>
      ${r.by ? `<p class="note">Defeated by ${esc(r.by)}</p>` : ''}
      <div class="brConv"><span><b>${r.place || '-'}</b> / ${r.total || '-'} place</span><span><b>${r.kills}</b> defeats</span><span><b>${r.dmg}</b> damage dealt</span><span><b>${mm}:${ss}</b> survived</span><span><b>+${xp}</b> XP</span></div>
      <div class="row">${!r.win && !r.left && !this.sim?.over && this.sim?.players.some((p) => p.alive && !p.boss) ? '<button class="btn" id="brSpec">Keep watching</button>' : ''}${this.mode === 'offline' ? '<button class="btn" id="brAgain">Same battlefield again</button>' : ''}<button class="btn main" id="brEndMenu">Leave</button></div>`;
    g.overlay('brEnd', true);
    const sp = $('#brSpec'); if (sp) sp.onclick = () => g.overlay('brEnd', false);
    const ag = $('#brAgain'); if (ag) ag.onclick = () => { g.overlay('brEnd', false); this.teardown(); this.seed = (this.seed + 1) >>> 0; this.startOffline(); };
    $('#brEndMenu').onclick = () => { g.overlay('brEnd', false); this.exit(); };
  }
  teardown() {
    this.view?.dispose(); this.view = null; this.sim = null; this.g.br = null; this.ended = false; clearInterval(this.waitT);
    for (const id of ['brPause', 'brEnd', 'brLore', 'brTrade']) $('#' + id).classList.remove('show');
    $('#brMapBig').classList.remove('show'); $('#brTouch').classList.remove('show'); document.body.classList.remove('brtouch'); this.g.input.releaseTouch?.(); this.g.paused = false;
  }
  exit() { this.teardown(); this.closeNet(); this.g.toMenu(); }
  leave() { this.closeNet(); this.g.toMenu(); }
  back() { // Android back button
    if ($('#brEnd.show')) return true;
    if (this.sim) { this.pause(!$('#brPause').classList.contains('show')); return true; }
    if ($('#brGen.show')) { this.closeReport(); return true; }
    if ($('#brLobby.show')) { this.closeNet(); this.g.overlay('brLobby', false); return true; }
    if (this.g.screen === 'brSetup') { this.leave(); return true; }
    return false;
  }
}
