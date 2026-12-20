// YODDHA – Rise of Legends: roster, moves, arenas and story data.
// All fighters are original characters (working codenames from the BRD, section 8.1).

// Move factory: frame data is at 60 fps. Unset fields fall back to these defaults.
const mv = (o) => ({
  startup: 6, active: 3, recovery: 12, damage: 5, range: 1.1, hitstun: 16, blockstun: 10,
  knock: 'light', push: 1.5, lift: 0, guardDmg: 8, lunge: 1.5, chain: {}, limb: 'R',
  sfx: 'swish', power: 1, ...o,
});

// Scale startup/recovery for faster or slower fighters.
function tempo(moves, k) {
  for (const m of Object.values(moves)) {
    m.startup = Math.max(3, Math.round(m.startup * k));
    m.recovery = Math.max(5, Math.round(m.recovery * k));
  }
  return moves;
}

export const ROSTER = [
  {
    id: 'dhanurdhar', name: 'Dhanurdhar', title: 'The Unerring Bow', archetype: 'Ranged / Zoner',
    blurb: 'A wandering archer who never misses twice. Keeps foes at bay with arrows and punishes approaches.',
    hp: 95, walk: 2.6, scale: 1.0, bulk: 1.0, radius: 0.34,
    stats: { power: 3, speed: 3, range: 5, defense: 2, mobility: 3 },
    strengths: 'Long-range pressure, fast arrows', weakness: 'Weak when crowded up close',
    colors: { skin: 0xb47a52, cloth: 0xf2e6c8, cloth2: 0x8a1f24, metal: 0xd9a63a, accent: 0xff7a1a, hair: 0x120c08 },
    skins: [
      { label: 'Saffron Dawn' },
      { label: 'Emerald Forest', cloth: 0x1f4a2c, cloth2: 0xd8c690, accent: 0x5dff9a, bowGlow: 3.4, unlock: 1 },
      { label: 'Storm Archer', cloth: 0x1d2742, cloth2: 0xb8c4e0, metal: 0xc8d2e6, accent: 0x67c8ff, unlock: 3 },
    ],
    look: { head: 'mukut', armor: 'straps', cape: 'scarf', skirt: 'long' },
    weapons: { L: 'bow', R: null, back: 'quiver' },
    stance: { shL: [-75, 0, 10], elL: [-15, 0, 0], shR: [-50, 0, -25], elR: [-120, 0, 0], chest: [0, 35, 0] },
    special: { name: 'Agni Baan', desc: 'A flaming charged arrow that knocks down.' },
    ultimate: { name: 'Gandiva Varsha', desc: 'Calls down a storm of burning arrows on the foe.' },
    quote: 'Distance is my ally. Step closer, if you dare.',
    defeat: 'My aim... wavered.',
    moves: tempo({
      L1: mv({ pose: 'jabL', damage: 4, range: 1.15, limb: 'L', chain: { light: 'L2', heavy: 'LH' } }),
      L2: mv({ pose: 'frontKick', startup: 7, damage: 5, range: 1.25, limb: 'FR', chain: { light: 'L3', heavy: 'LH' } }),
      L3: mv({ pose: 'roundhouse', startup: 9, active: 4, recovery: 18, damage: 7, range: 1.3, limb: 'FR', knock: 'push', push: 6, hitstun: 22, guardDmg: 14, sfx: 'heavy', power: 2 }),
      H: mv({ pose: 'bowShot', startup: 12, active: 2, recovery: 16, damage: 0, lunge: -1, limb: 'L', sfx: 'bow',
        shoot: { frame: 12, type: 'arrow', speed: 26, damage: 7, knock: 'push', push: 3, hitstun: 20 } }),
      LH: mv({ pose: 'uppercut', startup: 10, active: 4, recovery: 20, damage: 8, range: 1.2, limb: 'L', knock: 'launch', lift: 8.5, sfx: 'heavy', power: 2 }),
      AL: mv({ pose: 'airKick', startup: 4, active: 8, recovery: 6, damage: 5, range: 1.25, limb: 'FR', air: true, lunge: 0 }),
      AH: mv({ pose: 'bowShot', startup: 7, active: 2, recovery: 10, damage: 0, air: true, lunge: 0, limb: 'L', sfx: 'bow',
        shoot: { frame: 7, type: 'arrow', speed: 24, damage: 6, knock: 'push', push: 2, hitstun: 18, dive: true } }),
      SP: mv({ pose: 'bowShot', startup: 18, active: 2, recovery: 18, damage: 0, lunge: -2, limb: 'L', sfx: 'charge', special: true,
        shoot: { frame: 18, type: 'fireArrow', speed: 30, damage: 11, knock: 'down', push: 5, lift: 4, hitstun: 30, guardDmg: 25 } }),
      ULT: mv({ pose: 'skyShot', startup: 14, active: 60, recovery: 24, damage: 0, lunge: 0, ult: 'arrowRain', limb: 'L' }),
    }, 1.0),
  },
  {
    id: 'vajra', name: 'Vajra', title: 'The Thunder Mace', archetype: 'Heavy / Grappler',
    blurb: 'A mountain of a warrior. His gada cracks stone, and his armour shrugs off blows mid-swing.',
    hp: 118, walk: 2.1, scale: 1.12, bulk: 1.35, radius: 0.42,
    stats: { power: 5, speed: 1, range: 3, defense: 5, mobility: 1 },
    strengths: 'Huge damage, armoured attacks', weakness: 'Slow recovery, easy to bait',
    colors: { skin: 0x9c6643, cloth: 0x7a1414, cloth2: 0x2a1a12, metal: 0xd4a23a, accent: 0xffb02e, hair: 0x0e0a07 },
    skins: [
      { label: 'Crimson Bastion' },
      { label: 'Obsidian Peak', cloth: 0x1b1b22, cloth2: 0x3b2a5a, metal: 0x9aa0b4, accent: 0xa77bff, unlock: 1 },
      { label: 'Monsoon Bull', cloth: 0x14425a, cloth2: 0xe0d8c0, accent: 0x40e0ff, unlock: 3 },
    ],
    look: { head: 'beard', armor: 'plate', cape: 'none', skirt: 'long' },
    weapons: { R: 'gada', L: null },
    stance: { shR: [-160, 0, -25], elR: [-110, 0, 0], shL: [-50, 0, 30], elL: [-95, 0, 0], y: -0.1 },
    special: { name: 'Gada Prahar', desc: 'An armoured ground slam that sends a shockwave racing forward.' },
    ultimate: { name: 'Prithvi Bhanjan', desc: 'Leaps skyward and splits the earth on landing.' },
    quote: 'Stand firm. Let us see whose bones break first.',
    defeat: 'Even mountains... crumble.',
    moves: tempo({
      L1: mv({ pose: 'jabL', damage: 5, range: 1.1, limb: 'L', chain: { light: 'L2', heavy: 'LH' } }),
      L2: mv({ pose: 'slashR', startup: 8, damage: 7, range: 1.6, limb: 'W', chain: { light: 'L3', heavy: 'LH' }, sfx: 'heavy' }),
      L3: mv({ pose: 'overhead', startup: 11, active: 4, recovery: 20, damage: 11, range: 1.65, limb: 'W', knock: 'down', push: 3, lift: 3, hitstun: 30, guardDmg: 25, sfx: 'heavy', power: 3, quake: true }),
      H: mv({ pose: 'slashR', startup: 15, active: 5, recovery: 22, damage: 14, range: 1.7, limb: 'W', knock: 'push', push: 7, hitstun: 26, guardDmg: 35, armor: [3, 15], sfx: 'heavy', power: 3 }),
      LH: mv({ pose: 'uppercut', startup: 11, active: 4, recovery: 22, damage: 10, range: 1.5, limb: 'W', knock: 'launch', lift: 9, sfx: 'heavy', power: 2 }),
      AL: mv({ pose: 'airKick', startup: 5, active: 7, recovery: 8, damage: 6, range: 1.2, limb: 'FR', air: true, lunge: 0 }),
      AH: mv({ pose: 'airSmash', startup: 8, active: 8, recovery: 12, damage: 10, range: 1.6, limb: 'W', air: true, lunge: 0, knock: 'down', push: 2, lift: 2, hitstun: 30, sfx: 'heavy', power: 3 }),
      SP: mv({ pose: 'slam', startup: 16, active: 3, recovery: 22, damage: 8, range: 1.6, limb: 'W', knock: 'launch', lift: 7, armor: [1, 16], sfx: 'heavy', power: 3, special: true, quake: true,
        shoot: { frame: 16, type: 'shockwave', speed: 12, damage: 9, knock: 'launch', lift: 7, hitstun: 30, low: true, life: 40 } }),
      ULT: mv({ pose: 'ultCharge', startup: 10, active: 70, recovery: 26, damage: 0, lunge: 0, ult: 'quake', limb: 'W' }),
    }, 1.25),
  },
  {
    id: 'twinblade', name: 'Twinblade', title: 'The Lightning Edge', archetype: 'Speed / Rushdown',
    blurb: 'Fastest blades of the eastern rivers. Lives inside the opponent\u2019s guard and never lets go.',
    hp: 88, walk: 3.2, scale: 1.0, bulk: 1.04, radius: 0.33,
    stats: { power: 2, speed: 5, range: 2, defense: 2, mobility: 4 },
    strengths: 'Fast 4-hit strings, evasive dash', weakness: 'Low health, short reach',
    colors: { skin: 0xb27650, cloth: 0x1c2b50, cloth2: 0xeee8da, metal: 0xc9cfd8, trim: 0xe2aa3c, pants: 0x191b26, accent: 0x4aa8ff, hair: 0x0a0806 },
    skins: [
      { label: 'Royal Talwar' },
      { label: 'Ember Fang', cloth: 0x5a1210, cloth2: 0x1a1210, accent: 0xff5030, unlock: 1 },
      { label: 'Ivory Wind', cloth: 0xe8e2d4, cloth2: 0x6a4a2a, metal: 0xe0b860, accent: 0xffe27a, unlock: 3 },
    ],
    look: { head: 'turban', armor: 'harness', cape: 'none', skirt: 'short', beard: true, stern: true, kit: 'warrior' },
    weapons: { R: 'talwar', L: 'talwar' },
    stance: { shR: [-40, 0, -35], elR: [-70, 0, 0], shL: [-60, 0, 35], elL: [-80, 0, 0], y: -0.14, chest: [15, 10, 0] },
    special: { name: 'Vidyut Kadam', desc: 'A lightning dash that slashes straight through the opponent.' },
    ultimate: { name: 'Hazaar Dhaar', desc: 'A thousand cuts from every direction at once.' },
    quote: 'Blink, and it is already over.',
    defeat: 'Too... slow, this time.',
    moves: tempo({
      L1: mv({ pose: 'slashR', startup: 5, damage: 3.5, range: 1.3, limb: 'R', chain: { light: 'L2', heavy: 'LH' } }),
      L2: mv({ pose: 'slashL', startup: 5, damage: 3.5, range: 1.3, limb: 'L', chain: { light: 'L3', heavy: 'LH' } }),
      L3: mv({ pose: 'slashR', startup: 6, damage: 4, range: 1.35, limb: 'R', chain: { light: 'L4', heavy: 'LH' } }),
      L4: mv({ pose: 'spinSlash', startup: 7, active: 6, recovery: 16, damage: 6, range: 1.4, limb: 'R', spin: 1, knock: 'push', push: 6, hitstun: 22, guardDmg: 14, sfx: 'heavy', power: 2 }),
      H: mv({ pose: 'thrust', startup: 11, active: 4, recovery: 18, damage: 9, range: 1.45, limb: 'R', lunge: 5, knock: 'push', push: 5, hitstun: 24, guardDmg: 20, sfx: 'heavy', power: 2 }),
      LH: mv({ pose: 'uppercut', startup: 9, active: 4, recovery: 18, damage: 7, range: 1.3, limb: 'R', knock: 'launch', lift: 9, sfx: 'heavy', power: 2 }),
      AL: mv({ pose: 'spinSlash', startup: 4, active: 8, recovery: 6, damage: 4.5, range: 1.35, limb: 'R', air: true, spin: 1, lunge: 0 }),
      AH: mv({ pose: 'airSmash', startup: 6, active: 6, recovery: 10, damage: 7, range: 1.35, limb: 'W', air: true, lunge: 0, knock: 'down', push: 2, lift: 2, hitstun: 28, sfx: 'heavy', power: 2 }),
      SP: mv({ pose: 'dashSlash', startup: 6, active: 12, recovery: 16, damage: 5, range: 1.4, limb: 'W', lunge: 15, multi: 2, invuln: [2, 16], knock: 'push', push: 4, hitstun: 24, sfx: 'zap', power: 2, special: true, passThrough: true }),
      ULT: mv({ pose: 'dashSlash', startup: 6, active: 64, recovery: 20, damage: 0, lunge: 14, ult: 'thousandCuts', limb: 'W', invuln: [0, 20] }),
    }, 0.82),
  },
  {
    id: 'suryaveer', name: 'Suryaveer', title: 'Shield of the Sun', archetype: 'Balanced / Energy',
    blurb: 'Guardian of the solar gate. Spear, shield and sunfire make him the steadiest warrior to learn.',
    hp: 100, walk: 2.6, scale: 1.03, bulk: 1.1, radius: 0.36,
    stats: { power: 3, speed: 3, range: 4, defense: 4, mobility: 2 },
    strengths: 'Long spear pokes, reliable fireball', weakness: 'No extreme strengths',
    colors: { skin: 0xa8704a, cloth: 0xc8551a, cloth2: 0xf0d9a0, metal: 0xe3b23c, accent: 0xffc23a, hair: 0x140c06 },
    skins: [
      { label: 'Solar Gate' },
      { label: 'Eclipse Guard', cloth: 0x231a30, cloth2: 0xc0a060, accent: 0xff4fd0, unlock: 1 },
      { label: 'White Noon', cloth: 0xf0ece0, cloth2: 0x2a5a8a, metal: 0xe8e8f0, accent: 0x9fe8ff, unlock: 3 },
    ],
    look: { head: 'helm', armor: 'plate', cape: 'cape', skirt: 'long' },
    weapons: { R: 'spear', L: 'shield' },
    stance: { shL: [-70, 0, 15], elL: [-80, 0, 0], shR: [-30, 0, -15], elR: [-80, 0, 0] },
    special: { name: 'Surya Chakra', desc: 'Hurls a spinning disc of sunfire.' },
    ultimate: { name: 'Surya Astra', desc: 'Focuses the noon sun into a devastating beam.' },
    quote: 'The sun rises for everyone. Today it sets for you.',
    defeat: 'Night falls... for now.',
    moves: tempo({
      L1: mv({ pose: 'jabL', damage: 4, range: 1.1, limb: 'L', chain: { light: 'L2', heavy: 'LH' }, sfx: 'thud' }),
      L2: mv({ pose: 'thrust', startup: 7, damage: 5.5, range: 1.9, limb: 'R', lunge: 2.5, chain: { light: 'L3', heavy: 'LH' } }),
      L3: mv({ pose: 'slashR', startup: 9, active: 4, recovery: 18, damage: 7.5, range: 1.9, limb: 'R', knock: 'push', push: 6, hitstun: 22, guardDmg: 14, sfx: 'heavy', power: 2 }),
      H: mv({ pose: 'thrust', startup: 13, active: 4, recovery: 22, damage: 11, range: 2.1, limb: 'R', lunge: 6, knock: 'push', push: 6, hitstun: 26, guardDmg: 25, sfx: 'heavy', power: 2 }),
      LH: mv({ pose: 'uppercut', startup: 10, active: 4, recovery: 20, damage: 9, range: 1.6, limb: 'R', knock: 'launch', lift: 8.5, sfx: 'heavy', power: 2 }),
      AL: mv({ pose: 'airKick', startup: 4, active: 8, recovery: 6, damage: 5, range: 1.2, limb: 'FR', air: true, lunge: 0 }),
      AH: mv({ pose: 'airSmash', startup: 7, active: 6, recovery: 10, damage: 8, range: 1.8, limb: 'R', air: true, lunge: 0, knock: 'down', push: 2, lift: 2, hitstun: 28, sfx: 'heavy', power: 2 }),
      SP: mv({ pose: 'cast', startup: 14, active: 2, recovery: 18, damage: 0, lunge: 0, limb: 'W', sfx: 'charge', special: true,
        shoot: { frame: 14, type: 'sunDisc', speed: 13, damage: 10, knock: 'down', push: 4, lift: 4, hitstun: 30, guardDmg: 22 } }),
      ULT: mv({ pose: 'cast', startup: 24, active: 50, recovery: 26, damage: 0, lunge: 0, ult: 'sunBeam', limb: 'W' }),
    }, 1.0),
  },
  {
    id: 'vayurakshak', name: 'Vayurakshak', title: 'Warden of Winds', archetype: 'Aerial / Mobility',
    blurb: 'Rides the high winds of the northern peaks. Double jumps, air-dashes and rules the sky.',
    hp: 92, walk: 3.0, scale: 0.99, bulk: 0.95, radius: 0.33,
    stats: { power: 2, speed: 4, range: 3, defense: 2, mobility: 5 },
    strengths: 'Double jump, air dash, cyclone launcher', weakness: 'Predictable landings',
    colors: { skin: 0xc4926c, cloth: 0x2a6f78, cloth2: 0xeef2f0, metal: 0xc9d6e0, accent: 0x7affea, hair: 0xd8dde0 },
    skins: [
      { label: 'Glacier Wind' },
      { label: 'Dust Devil', cloth: 0x8a5a2a, cloth2: 0x2a1a10, metal: 0xd4a23a, accent: 0xffd060, unlock: 1 },
      { label: 'Night Gale', cloth: 0x161a2a, cloth2: 0x6a7aa0, accent: 0xb48cff, unlock: 3 },
    ],
    look: { head: 'mohawk', armor: 'straps', cape: 'cape', skirt: 'short' },
    weapons: { R: 'chakram', L: 'chakram' },
    stance: { shR: [-60, 0, -40], elR: [-90, 0, 0], shL: [-60, 0, 40], elL: [-90, 0, 0], y: -0.04 },
    airJumps: 1, airDash: true,
    special: { name: 'Vayu Chakra', desc: 'A cyclone that lifts the opponent off their feet.' },
    ultimate: { name: 'Pralay Pavan', desc: 'Unleashes a homing tornado that devours the foe.' },
    quote: 'You fight on the ground. I fight everywhere else.',
    defeat: 'The wind... has stilled.',
    moves: tempo({
      L1: mv({ pose: 'jabR', damage: 3.5, range: 1.15, limb: 'R', chain: { light: 'L2', heavy: 'LH' } }),
      L2: mv({ pose: 'jabL', damage: 4, range: 1.15, limb: 'L', chain: { light: 'L3', heavy: 'LH' } }),
      L3: mv({ pose: 'roundhouse', startup: 8, active: 4, recovery: 16, damage: 7, range: 1.3, limb: 'FR', knock: 'push', push: 6, hitstun: 22, guardDmg: 14, sfx: 'heavy', power: 2 }),
      H: mv({ pose: 'cast', startup: 12, active: 4, recovery: 20, damage: 9, range: 1.7, limb: 'W', knock: 'push', push: 9, hitstun: 26, guardDmg: 22, sfx: 'wind', power: 2, windBlast: true }),
      LH: mv({ pose: 'uppercut', startup: 9, active: 4, recovery: 18, damage: 8, range: 1.25, limb: 'R', knock: 'launch', lift: 10, sfx: 'heavy', power: 2 }),
      AL: mv({ pose: 'airKick', startup: 3, active: 9, recovery: 5, damage: 5, range: 1.3, limb: 'FR', air: true, lunge: 0, chain: { light: 'AL2' } }),
      AL2: mv({ pose: 'spinSlash', startup: 4, active: 8, recovery: 6, damage: 5, range: 1.35, limb: 'R', air: true, spin: 1, lunge: 0 }),
      AH: mv({ pose: 'airSmash', startup: 6, active: 8, recovery: 10, damage: 8, range: 1.4, limb: 'W', air: true, lunge: 0, knock: 'down', push: 2, lift: 2, hitstun: 28, sfx: 'heavy', power: 2 }),
      SP: mv({ pose: 'cast', startup: 13, active: 2, recovery: 18, damage: 0, lunge: 0, limb: 'W', sfx: 'wind', special: true,
        shoot: { frame: 13, type: 'cyclone', speed: 9, damage: 8, knock: 'launch', lift: 10, hitstun: 34, life: 70, guardDmg: 20 } }),
      ULT: mv({ pose: 'ultCharge', startup: 16, active: 40, recovery: 24, damage: 0, lunge: 0, ult: 'tornado', limb: 'W' }),
    }, 0.9),
  },
  {
    id: 'chhayaketu', name: 'Chhayaketu', title: 'The Shadow Banner', archetype: 'Trickster',
    blurb: 'A masked rogue who walks between shadows. Blinks behind foes and strikes where they are not looking.',
    hp: 92, walk: 2.8, scale: 0.98, bulk: 0.92, radius: 0.33,
    stats: { power: 3, speed: 4, range: 2, defense: 2, mobility: 4 },
    strengths: 'Teleports, mix-ups, low sweeps', weakness: 'Fragile, short range',
    colors: { skin: 0x8f6a58, cloth: 0x2a1438, cloth2: 0x0e0a12, metal: 0x8a7aa8, accent: 0xc05bff, hair: 0x050407 },
    skins: [
      { label: 'Violet Veil' },
      { label: 'Blood Moon', cloth: 0x3a0c10, cloth2: 0x120808, metal: 0xa08070, accent: 0xff2a4a, unlock: 1 },
      { label: 'Ghost Ash', cloth: 0x6a6a72, cloth2: 0x1a1a20, metal: 0xd0d0e0, accent: 0x9affd0, unlock: 3 },
    ],
    look: { head: 'hood', armor: 'straps', cape: 'cape', skirt: 'short', mask: true },
    weapons: { R: 'dagger', L: 'dagger' },
    stance: { y: -0.18, chest: [22, 15, 0], shR: [-30, 0, -40], elR: [-90, 0, 0], shL: [-50, 0, 30], elL: [-100, 0, 0] },
    blink: true,
    special: { name: 'Chhaya Gaman', desc: 'Vanishes and reappears behind the opponent with a stab.' },
    ultimate: { name: 'Maya Jaal', desc: 'Shadow clones surround and strike from every side.' },
    quote: 'Look behind you. No \u2014 the other behind.',
    defeat: 'The shadows... recede.',
    moves: tempo({
      L1: mv({ pose: 'slashR', startup: 5, damage: 4, range: 1.15, limb: 'R', chain: { light: 'L2', heavy: 'LH' } }),
      L2: mv({ pose: 'jabL', startup: 5, damage: 4, range: 1.1, limb: 'L', chain: { light: 'L3', heavy: 'LH' } }),
      L3: mv({ pose: 'sweep', startup: 8, active: 5, recovery: 18, damage: 6.5, range: 1.35, limb: 'FR', knock: 'down', push: 2, lift: 3, hitstun: 30, guardDmg: 14, low: true, sfx: 'heavy', power: 2 }),
      H: mv({ pose: 'thrust', startup: 11, active: 4, recovery: 18, damage: 10, range: 1.3, limb: 'R', lunge: 5, knock: 'push', push: 5, hitstun: 24, guardDmg: 20, sfx: 'heavy', power: 2 }),
      LH: mv({ pose: 'uppercut', startup: 9, active: 4, recovery: 18, damage: 8, range: 1.2, limb: 'R', knock: 'launch', lift: 9, sfx: 'heavy', power: 2 }),
      AL: mv({ pose: 'airKick', startup: 4, active: 8, recovery: 6, damage: 5, range: 1.25, limb: 'FR', air: true, lunge: 0 }),
      AH: mv({ pose: 'airSmash', startup: 6, active: 6, recovery: 10, damage: 8, range: 1.3, limb: 'W', air: true, lunge: 0, knock: 'down', push: 2, lift: 2, hitstun: 28, sfx: 'heavy', power: 2 }),
      SP: mv({ pose: 'thrust', startup: 14, active: 4, recovery: 18, damage: 11, range: 1.4, limb: 'R', lunge: 2, knock: 'down', push: 4, lift: 3, hitstun: 30, guardDmg: 22, sfx: 'zap', power: 2, special: true, teleport: 7, invuln: [2, 10] }),
      ULT: mv({ pose: 'ultCharge', startup: 10, active: 66, recovery: 24, damage: 0, lunge: 0, ult: 'clones', limb: 'W' }),
    }, 0.86),
  },
];

export const byId = (id) => ROSTER.find((f) => f.id === id);

export const ARENAS = [
  { id: 'rann', name: 'Agni Rann', sub: 'Battlefield at dusk', desc: 'Broken chariots and burning banners on a plain of red earth.' },
  { id: 'temple', name: 'Chandrashila', sub: 'Moonlit temple courtyard', desc: 'Lamp-lit stone pillars under a full moon.' },
  { id: 'ghats', name: 'Varsha Ghats', sub: 'River steps in the monsoon', desc: 'Rain-soaked stone steps beside a dark river.' },
];

export const DIFFICULTY = [
  { id: 'easy', name: 'Shishya (Easy)' },
  { id: 'normal', name: 'Yoddha (Normal)' },
  { id: 'hard', name: 'Maharathi (Hard)' },
  { id: 'legend', name: 'Atirathi (Legend)' },
];

// Story: "Rise of Legends", chapter one. Original world; no claim to any real tradition.
export const STORY = {
  title: 'Chapter I \u2014 The Waking Shards',
  intro: [
    'Long ago, a falling star shattered above the Seven Rivers of Saptadhara. Its fragments \u2014 the Astra Shards \u2014 gave a handful of warriors powers beyond mortal reach.',
    'For a thousand years the shards slept. Tonight they are waking, and a shadow is gathering them, one champion at a time.',
    'To stop it, you must prove yourself against the legends of the age \u2014 and win their trust the only way warriors know.',
  ],
  stages: [
    { arena: 'ghats', diff: 'easy', title: 'The Trial of Rain', line: 'The river guardians test every newcomer. Show them your footwork.' },
    { arena: 'temple', diff: 'normal', title: 'The Moonlit Gate', line: 'The temple keeper will not step aside for words alone.' },
    { arena: 'rann', diff: 'normal', title: 'Field of Embers', line: 'On the old battlefield, the shards burn brightest.' },
    { arena: 'ghats', diff: 'hard', title: 'Storm over the Ghats', line: 'The last free legend doubts you. Change their mind.' },
    { arena: 'temple', diff: 'legend', title: 'Eclipse', line: 'The shadow has taken shard and body alike. End this.', boss: true },
  ],
  outro: [
    'The shadow breaks apart like smoke at dawn, and the shard it stole falls cool into your palm.',
    'But this was one shard of many. Somewhere beyond the Seven Rivers, the others are waking still.',
    'Chapter II is yet to be written.',
  ],
};

export const ACHIEVEMENTS = [
  { id: 'first', name: 'First Blood of Dawn', desc: 'Win your first match.' },
  { id: 'combo10', name: 'Sahasra', desc: 'Land a 10-hit combo.' },
  { id: 'perfect', name: 'Untouched', desc: 'Win a round without taking damage.' },
  { id: 'parry5', name: 'Iron Wrist', desc: 'Parry 5 attacks.' },
  { id: 'ult', name: 'Astra Unleashed', desc: 'Land an ultimate.' },
  { id: 'tutorial', name: 'Shishya No More', desc: 'Finish the training.' },
  { id: 'story', name: 'Rise of a Legend', desc: 'Finish Chapter I.' },
  { id: 'legend', name: 'Atirathi', desc: 'Beat the Legend difficulty AI.' },
];
