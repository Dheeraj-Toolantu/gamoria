// YODDHA Battle Royale ("Rann Bhoomi"): configurable rules.
// Everything that decides how a real map becomes a battlefield lives here as data, so mappings
// can be reviewed and changed per world theme without touching the generator:
//   FEATURES      – the geographic feature catalogue (section 9): real feature -> gameplay function
//   THEMES        – what each feature is called and how it looks in a given world theme
//   VALIDATION    – thresholds for the automated map checks (section 10.3)
//   FAMILIES, TIERS, ITEMS, LOOT_TABLES – weapons, rarity and loot (section 11)

export const RULES_VERSION = 'br-rules-1.0.0';

// ------------------------------------------------------------------ 9. geographic feature conversion
// kind: road | zone | poi | water. `fn` is the gameplay function; `notes` the design notes the
// generator follows (each one is implemented; see br_mapgen.js and br_game.js).
export const FEATURES = [
  { key: 'arterial', kind: 'road', real: 'Primary / arterial roads', fn: 'Main traversal routes and rotation corridors', notes: 'Readable width; gates, milestones and cover along the route.', width: 9 },
  { key: 'local', kind: 'road', real: 'Local roads / lanes', fn: 'Shortcuts, ambush routes and exploration', notes: 'Dead ends are joined to the network so lanes never trap players.', width: 5 },
  { key: 'highway', kind: 'road', real: 'Highways', fn: 'Fast rotations, with chariots along the way', notes: 'Long sightlines are broken with ruins, rocks and arches.', width: 13 },
  { key: 'railway', kind: 'poi', real: 'Railway stations', fn: 'Weapon and armour loot hub', notes: 'Fictional armoury hall; no rail operations are reproduced.', risk: 3 },
  { key: 'metro', kind: 'poi', real: 'Metro stations', fn: 'High-value loot and underground route', notes: 'Fictional vault; tunnels link vaults to each other, not to real lines.', risk: 4 },
  { key: 'hospital', kind: 'poi', real: 'Hospitals / clinics', fn: 'Health recovery and support items', notes: 'Entirely fictional healing cave. Never a combat target; no medical advice.', risk: 1 },
  { key: 'school', kind: 'poi', real: 'Schools / colleges', fn: 'Training, ability scrolls and skill challenges', notes: 'Fictional open-air gurukul; no real school is depicted or targeted.', risk: 2 },
  { key: 'fuel', kind: 'poi', real: 'Fuel stations', fn: 'Fire resources and risk/reward encounters', notes: 'Magical fire braziers only; nothing resembles fuel.', risk: 3 },
  { key: 'park', kind: 'zone', real: 'Parks / gardens', fn: 'Stealth, herbs, hidden paths and nature encounters', notes: 'Foliage keeps trunks thin and canopies high so visibility stays fair.', risk: 1 },
  { key: 'commercial', kind: 'zone', real: 'Shopping / commercial areas', fn: 'Currency, crafting materials and trade quests', notes: 'Bazaars hold coins and materials, never weapons.', risk: 2 },
  { key: 'industrial', kind: 'zone', real: 'Industrial areas', fn: 'Weapon crafting and upgrade challenges', notes: 'Stylised anvils and forges.', risk: 3 },
  { key: 'bridge', kind: 'road', real: 'Bridges', fn: 'Chokepoints and tactical crossings', notes: 'Every crossing gets an alternative (another bridge, a ford or a swim).', risk: 3 },
  { key: 'water', kind: 'water', real: 'Lakes / rivers', fn: 'Water abilities and traversal constraints', notes: 'Swimming is slow, drains stamina and blocks weapons.', risk: 1 },
  { key: 'stadium', kind: 'poi', real: 'Stadiums / arenas', fn: 'High-visibility objective or boss arena', notes: 'Optional high-risk hotspot with a guardian.', risk: 5 },
  { key: 'hill', kind: 'poi', real: 'Hills / elevated terrain', fn: 'High-ground advantage and lookout quests', notes: 'Gentle slopes on every side and walls with several gates.', risk: 3 },
  { key: 'worship', kind: 'poi', real: 'Places of worship / heritage sites', fn: 'Story discovery / non-combat interaction', notes: 'Neutral sanctuary: no damage inside, no loot. Can be excluded from play.', risk: 0 },
];
export const FEATURE = Object.fromEntries(FEATURES.map((f) => [f.key, f]));

// Fantasy names and colours per world theme. Add a theme here to reskin every map.
export const THEMES = {
  itihasa: {
    name: 'Itihasa (epic India)', blurb: 'Golden afternoon over temples, banyans and marigold fields.',
    names: {
      arterial: 'Royal ancient highway', local: 'Stone alley', highway: "Grand King's Road", railway: 'Warrior Armoury', metro: 'Underground Weapon Vault',
      hospital: 'Healing Cave', school: 'Gurukul', fuel: 'Agni Shrine', park: 'Enchanted Forest', commercial: 'Royal Bazaar', industrial: 'Ancient Forge',
      bridge: 'Guarded Stone Bridge', water: 'Sacred Waters', stadium: 'Colosseum', hill: 'Hill Fortress', worship: 'Sanctuary of Lore', ruins: 'Forgotten Ruins',
    },
    prefixes: ['Surya', 'Chandra', 'Vayu', 'Indra', 'Megha', 'Hiranya', 'Kesari', 'Neela', 'Agni', 'Prithvi', 'Tara', 'Kanaka', 'Shila', 'Vana', 'Ratna', 'Dhruva', 'Simha', 'Garuda', 'Padma', 'Kaveri'],
    colors: { field: '#7f8a4a', field2: '#9a8f58', forest: '#3d5a2a', bazaar: '#b8875a', forge: '#5a4a44', village: '#8f7a5a', colosseum: '#a88a64', sanctuary: '#8fa070', road: '#b5a58a', roadEdge: '#7d6c55', highway: '#c9b89a', water: '#2d6f8a', excluded: '#3a4a3a' },
    sky: { top: 0x3f6fae, horizon: 0xf2c79a, fog: 0xd8b893 },
    look: { hemi: [0xcfe2ff, 0x6a5a40, 1.15], sun: [0xfff0d8, 2.6], sunDir: [0.5, 0.42, -0.6], fog: [190, 1.2], trees: 'broad', leaf: [0x3f6a2c, 0x58782f, 0x2f5a2a], plaster: 0xe8d9bc, roof: 0x9a4a2e, stone: 0xb9a48a, bank: [196, 176, 132], water: 0x2a6f8c, weather: 'petals', grass: 0x7a8a3a, flowers: [0xff9a2a, 0xffd84a, 0xff5a7a, 0xffffff], grade: { exposure: 1.15, contrast: 1.1, sat: 1.1, high: 0xffe2b8, shadow: 0x1c2a3a, tint: 0.12 } },
  },
  mistvale: {
    name: 'Mistvale (high fantasy)', blurb: 'Cool misty vale of stone keeps, pine woods and drifting light motes.',
    names: {
      arterial: 'Old Imperial Road', local: 'Cobbled Lane', highway: 'Great Caravan Way', railway: 'Knight Armoury', metro: 'Deep Vault',
      hospital: 'Mending Grotto', school: 'Warrior Academy', fuel: 'Ember Temple', park: 'Faewood', commercial: 'Market Square', industrial: 'Dwarven Forge',
      bridge: 'Warden Bridge', water: 'Spirit Pools', stadium: 'Combat Pit', hill: 'Watchtower Keep', worship: 'Quiet Sanctuary', ruins: 'Old Ruins',
    },
    prefixes: ['Ash', 'Briar', 'Cinder', 'Dawn', 'Elder', 'Frost', 'Gale', 'Haven', 'Iron', 'Moss', 'Raven', 'Silver', 'Stone', 'Thorn', 'Willow', 'Amber', 'Mist', 'Oak', 'Storm', 'Wolf'],
    colors: { field: '#6f8a5a', field2: '#86906a', forest: '#2f5236', bazaar: '#a8906a', forge: '#4d4a50', village: '#857a66', colosseum: '#9a8a74', sanctuary: '#7f9a80', road: '#a8a090', roadEdge: '#6d675c', highway: '#bdb5a2', water: '#2a5f7a', excluded: '#34443a' },
    sky: { top: 0x4a6d96, horizon: 0xdcd6c8, fog: 0xc8c6b8 },
    look: { hemi: [0xd8e4f0, 0x5a6a50, 1.2], sun: [0xfff4e4, 2.2], sunDir: [0.5, 0.45, -0.6], fog: [150, 1.0], trees: 'pine', leaf: [0x2f5236, 0x3e6a40, 0x2a4a34], plaster: 0xe0dccc, roof: 0x4e5a6a, stone: 0xa8a49a, bank: [170, 170, 140], water: 0x2a5f7a, weather: 'motes', grass: 0x6a8a52, flowers: [0xc8b0ff, 0xffffff], clouds: 1, grade: { exposure: 1.12, contrast: 1.08, sat: 1.0, high: 0xf0f0ff, shadow: 0x1a2a3a, tint: 0.1 } },
  },
  marubhumi: {
    name: 'Marubhumi (desert kingdom)', blurb: 'Golden dunes, sandstone forts, date palms and dust storms.',
    names: {
      arterial: 'Caravan Road', local: 'Sand Lane', highway: 'Great Silk Road', railway: 'Camel Armoury', metro: 'Sunken Step-well Vault',
      hospital: 'Oasis Cave', school: 'Desert Gurukul', fuel: 'Sun Fire Shrine', park: 'Palm Oasis', commercial: 'Spice Bazaar', industrial: 'Brass Forge',
      bridge: 'Sandstone Bridge', water: 'Oasis Waters', stadium: 'Dune Colosseum', hill: 'Dune Fortress', worship: 'Sand Sanctuary', ruins: 'Buried Ruins',
    },
    prefixes: ['Thar', 'Swarna', 'Ret', 'Kesar', 'Ushna', 'Marut', 'Jaisal', 'Pushkar', 'Sona', 'Bhanu', 'Tapti', 'Rohi', 'Dhora', 'Mrig', 'Sambhar', 'Kanak', 'Lavan', 'Agni', 'Pila', 'Shushk'],
    colors: { field: '#d2a868', field2: '#e2bc7c', forest: '#7a8a3e', bazaar: '#c98a4e', forge: '#6a4a3a', village: '#c4935e', colosseum: '#b98652', sanctuary: '#a8a466', road: '#e6c999', roadEdge: '#a2774a', highway: '#f0d6a8', water: '#2a8a96', excluded: '#8a6a4a' },
    sky: { top: 0x3c7ec4, horizon: 0xffd7a0, fog: 0xe8c28c },
    look: { hemi: [0xffe6c0, 0x9a6a3a, 1.2], sun: [0xffe0b0, 3.0], sunDir: [0.6, 0.55, -0.45], fog: [220, 1.25], trees: 'palm', leaf: [0x6f8a2c, 0x8a9a3a, 0x5a7a2a], plaster: 0xe8c08a, roof: 0xb86a3a, stone: 0xd0a070, bank: [230, 200, 150], water: 0x2a8a96, weather: 'dust', grass: 0xc8a050, flowers: [0xe0603a, 0xf0c040], dunes: 1, grade: { exposure: 1.12, contrast: 1.12, sat: 1.12, high: 0xffd8a0, shadow: 0x3a2a40, tint: 0.14 } },
  },
  himagiri: {
    name: 'Himagiri (snow peaks)', blurb: 'Snowfields, deodar pines, frozen lakes and slate-roofed monasteries.',
    names: {
      arterial: 'Pilgrim Pass', local: 'Ice Track', highway: 'High Mountain Road', railway: 'Frost Armoury', metro: 'Glacier Vault',
      hospital: 'Warm Spring Cave', school: 'Mountain Gurukul', fuel: 'Eternal Flame Shrine', park: 'Deodar Forest', commercial: 'Yak Market', industrial: 'Rune Forge',
      bridge: 'Rope-and-Stone Bridge', water: 'Frozen Lake', stadium: 'Ice Colosseum', hill: 'Peak Citadel', worship: 'Snow Monastery', ruins: 'Frozen Ruins',
    },
    prefixes: ['Hima', 'Kailash', 'Shveta', 'Tusar', 'Nanda', 'Gauri', 'Shiva', 'Megha', 'Dhavala', 'Annapurna', 'Gangotri', 'Kedara', 'Sheeta', 'Parvat', 'Rohtang', 'Ladakh', 'Neel', 'Chandra', 'Hemant', 'Vayu'],
    colors: { field: '#e4ebf0', field2: '#cfdbe4', forest: '#3e5a4a', bazaar: '#a8968a', forge: '#4a4650', village: '#b0a8a0', colosseum: '#a8b4bc', sanctuary: '#c4d4d8', road: '#9a948c', roadEdge: '#6a6a70', highway: '#b4aea4', water: '#6aa8c8', excluded: '#7a8a90' },
    sky: { top: 0x2f6cc0, horizon: 0xd8e8f4, fog: 0xd4e2ec },
    look: { hemi: [0xdfeeff, 0x8a9aa8, 1.3], sun: [0xfff6ea, 2.5], sunDir: [0.4, 0.5, -0.7], fog: [170, 1.1], trees: 'pine', leaf: [0x2a4a3a, 0x335a42, 0x24403a], snowCap: 1, plaster: 0xe4dccc, roof: 0x4a5058, stone: 0x9a9aa0, bank: [210, 220, 228], water: 0x6aa8c8, ice: 1, weather: 'snow', grass: 0xd8e4ec, flowers: [], grade: { exposure: 1.05, contrast: 1.08, sat: 0.95, high: 0xf4f8ff, shadow: 0x1c2c48, tint: 0.1 } },
  },
  varsha: {
    name: 'Varsha (monsoon jungle)', blurb: 'Lush rain-soaked jungle, banana groves, swollen rivers and drifting rain.',
    names: {
      arterial: 'Mud Trail', local: 'Jungle Path', highway: 'Elephant Road', railway: 'Tiger Armoury', metro: 'Root Vault',
      hospital: 'Herb Grotto', school: 'Forest Gurukul', fuel: 'Thunder Shrine', park: 'Deep Jungle', commercial: 'Rain Market', industrial: 'Bamboo Forge',
      bridge: 'Vine Bridge', water: 'Monsoon River', stadium: 'Jungle Arena', hill: 'Cloud Fortress', worship: 'Lotus Sanctuary', ruins: 'Overgrown Ruins',
    },
    prefixes: ['Megha', 'Varuna', 'Indra', 'Shravan', 'Harit', 'Kadamba', 'Malabar', 'Sahya', 'Neela', 'Mayura', 'Kamal', 'Ashok', 'Champa', 'Vana', 'Jala', 'Bhadra', 'Kesari', 'Nila', 'Sindhu', 'Tamra'],
    colors: { field: '#43763a', field2: '#5a7e3c', forest: '#1f4a24', bazaar: '#8a6a4a', forge: '#3e3a36', village: '#6a6a48', colosseum: '#7a7458', sanctuary: '#5a9a6a', road: '#7a5e44', roadEdge: '#4a3a2a', highway: '#8e7256', water: '#3a6a5a', excluded: '#2a3a2a' },
    sky: { top: 0x4a5a6a, horizon: 0xa8b4b0, fog: 0x8e9c98 },
    look: { hemi: [0xbcd0c8, 0x3a4a2a, 1.35], sun: [0xe8f0e8, 1.7], sunDir: [0.3, 0.7, -0.5], fog: [120, 0.9], trees: 'jungle', leaf: [0x2a6a2a, 0x3a7a2a, 0x1e5a2e], plaster: 0xd8d0b8, roof: 0x6a4a2e, stone: 0x8a9080, bank: [120, 100, 70], water: 0x3a6a5a, wet: 1, weather: 'rain', grass: 0x3a6e2c, flowers: [0xff5a8a, 0xffe04a, 0xffffff], clouds: 1, grade: { exposure: 1.08, contrast: 1.1, sat: 0.98, high: 0xe0f4e8, shadow: 0x10281e, tint: 0.14 } },
  },
  chandraratri: {
    name: 'Chandraratri (moonlit night)', blurb: 'A blue moonlit battlefield lit by lamps, braziers and fireflies.',
    names: {
      arterial: 'Moon Road', local: 'Lantern Lane', highway: 'Starlit Highway', railway: 'Night Armoury', metro: 'Shadow Vault',
      hospital: 'Moonwell Cave', school: 'Night Gurukul', fuel: 'Lamp Shrine', park: 'Firefly Grove', commercial: 'Night Bazaar', industrial: 'Ember Forge',
      bridge: 'Lantern Bridge', water: 'Moon Lake', stadium: 'Star Colosseum', hill: 'Moon Fortress', worship: 'Silent Sanctuary', ruins: 'Haunted Ruins',
    },
    prefixes: ['Chandra', 'Soma', 'Tara', 'Nisha', 'Rajani', 'Shashi', 'Indu', 'Jyotsna', 'Rohini', 'Kaumudi', 'Nakshatra', 'Dhruva', 'Swati', 'Chitra', 'Revati', 'Neel', 'Shyama', 'Ratri', 'Deepa', 'Khadyot'],
    colors: { field: '#3c5a52', field2: '#4a6658', forest: '#1e3a36', bazaar: '#6a5a6a', forge: '#2e2a36', village: '#56566a', colosseum: '#5e5e70', sanctuary: '#4a7070', road: '#6e7484', roadEdge: '#3a3e4c', highway: '#8088a0', water: '#1e3e62', excluded: '#20302e' },
    sky: { top: 0x070c24, horizon: 0x2a3e6a, fog: 0x1c2a48 },
    look: { hemi: [0x6a86c8, 0x1a2030, 0.95], sun: [0xa8c4ff, 1.5], sunDir: [-0.4, 0.6, -0.6], fog: [130, 1.0], trees: 'broad', leaf: [0x1e4a3a, 0x2a5a44, 0x1a3e3a], plaster: 0xb0b4c8, roof: 0x4a3a5a, stone: 0x80849a, bank: [90, 100, 110], water: 0x1e3e62, night: 1, stars: 1, moon: 1, weather: 'fireflies', grass: 0x2e5a48, flowers: [0x9ad8ff, 0xd0a0ff], glow: 1.8, grade: { exposure: 1.3, contrast: 1.12, sat: 1.05, high: 0xc8d8ff, shadow: 0x0a1030, tint: 0.16, vignette: 0.34 } },
  },
  kurukshetra: {
    name: 'Kurukshetra (war at dusk)', blurb: 'A scorched plain under a blood-red sunset, drifting embers and war banners.',
    names: {
      arterial: 'Chariot Road', local: 'Ash Track', highway: 'Road of Kings', railway: 'War Armoury', metro: 'War Vault',
      hospital: 'Field Healers’ Cave', school: 'Drona’s Gurukul', fuel: 'Yajna Fire', park: 'Burnt Grove', commercial: 'War Camp Bazaar', industrial: 'Astra Forge',
      bridge: 'Siege Bridge', water: 'Red River', stadium: 'Chakravyuha Arena', hill: 'Command Hill', worship: 'Truce Sanctuary', ruins: 'Fallen Chariots',
    },
    prefixes: ['Kuru', 'Pandu', 'Bhishma', 'Drona', 'Karna', 'Arjuna', 'Bhima', 'Abhimanyu', 'Shikhandi', 'Satyaki', 'Ghatotkacha', 'Dhrishta', 'Virata', 'Drupada', 'Kripa', 'Ashwattha', 'Shalya', 'Jaya', 'Vijaya', 'Rudra'],
    colors: { field: '#8a7040', field2: '#9a6a3a', forest: '#4a4a2a', bazaar: '#9a5a3a', forge: '#3e2e2a', village: '#7a5a42', colosseum: '#8a5a3e', sanctuary: '#7a8a5a', road: '#a08060', roadEdge: '#5e4430', highway: '#b8946a', water: '#6a3a3a', excluded: '#3a2e26' },
    sky: { top: 0x3a2a5a, horizon: 0xff7a3a, fog: 0xc8704a },
    look: { hemi: [0xffb88a, 0x4a2a20, 1.05], sun: [0xff9a5a, 3.0], sunDir: [0.75, 0.22, -0.55], fog: [160, 1.05], trees: 'dry', leaf: [0x6a6a2a, 0x7a5a2a, 0x5a4a22], plaster: 0xd8b48a, roof: 0x8a2e1e, stone: 0xa07a5a, bank: [150, 110, 80], water: 0x6a3a3a, weather: 'embers', grass: 0x8a7a3a, flowers: [0xff4a2a], grade: { exposure: 1.1, contrast: 1.16, sat: 1.12, high: 0xffb070, shadow: 0x2a1030, tint: 0.2, vignette: 0.32 } },
  },
};

export const DEFAULT_BR_OPTIONS = {
  theme: 'itihasa',
  sanctuary: 'neutral', // neutral (non-combat, story) | exclude (removed from the play area)
  areaKm: 5,
  bots: 99, // CPU warriors filling the match (with you: 100)
  scale: 0.4, // game units per real metre: 5 km becomes a 2 km battlefield
  enabled: Object.fromEntries(FEATURES.map((f) => [f.key, true])),
};

// ------------------------------------------------------------------ 10.3 validation thresholds
export const VALIDATION = {
  escapeRoutes: 2, // every spawn needs at least this many separate ways out
  escapeRadius: 46, // game units checked around a spawn
  minLandShare: 0.3, // reject areas that are mostly water
  mainComponentShare: 0.7, // walkable land must mostly be one connected region
  zoneMinPlayable: 0.55, // each safe zone circle must be at least this playable
  zoneMinConnected: 0.8, // ...and its playable part mostly connected
  maxSightline: 230, // longest open straight road run before cover is added
  budget: { high: { structures: 2600, trees: 5200, props: 2400 }, medium: { structures: 1500, trees: 2800, props: 1400 }, low: { structures: 900, trees: 1500, props: 800 } },
  maxRegenerations: 2,
};

// ------------------------------------------------------------------ 11.1 weapon families
// Stats: dmg per hit, range (units), rate (attacks per second), stam (stamina per attack),
// cd (cooldown in seconds, ranged/ability), proj (projectile speed), dur (hits before it breaks; 0 = never).
// model: which hand weapons the warrior holds. pose: attack animation from anim.js.
export const FAMILIES = {
  fists: { name: 'Bare hands', role: 'Last resort', kind: 'melee', dmg: 6, range: 1.6, rate: 2.4, stam: 6, model: {}, pose: 'jabR', heavyPose: 'roundhouse', counter: 'Anything outranges you.' },
  sword: { name: 'Sword', role: 'Fast melee damage and combos', kind: 'melee', dmg: 12, range: 2.2, rate: 2.2, stam: 9, combo: 3, model: { R: 'talwar' }, pose: 'slashR', heavyPose: 'spinSlash', counter: 'Short range; keep your distance and punish missed swings.' },
  gada: { name: 'Gada', role: 'High impact, guard break and area impact', kind: 'melee', dmg: 24, range: 2.5, rate: 0.85, stam: 18, guardBreak: true, area: 2.2, model: { R: 'gada' }, pose: 'overhead', heavyPose: 'slam', counter: 'Slow wind-up; dodge it and strike while it recovers.' },
  dhal: { name: 'Dhal', role: 'Block, parry and counter', kind: 'shield', block: 0.75, parry: 0.25, model: { L: 'shield' }, counter: 'Only covers the front, and blocking drains stamina; flank or break it with a gada.' },
  bhala: { name: 'Bhala', role: 'Reach, thrust and spacing control', kind: 'melee', dmg: 15, range: 3.4, rate: 1.4, stam: 11, cramped: 0.7, model: { R: 'spear' }, pose: 'thrust', heavyPose: 'thrust', counter: 'Weaker in tight spaces; fight it between walls.' },
  bow: { name: 'Bow', role: 'Precision ranged attacks', kind: 'ranged', dmg: 18, range: 70, rate: 1.0, stam: 5, draw: 0.45, proj: 55, ammo: true, model: { L: 'bow', back: 'quiver' }, pose: 'bowShot', heavyPose: 'bowShot', counter: 'Limited arrows, draw time and travel time; close in behind cover.' },
  chakra: { name: 'Chakra', role: 'Skill-shot that returns', kind: 'ranged', dmg: 16, range: 34, rate: 0.9, stam: 8, cd: 1.6, proj: 30, returns: true, model: { R: 'chakram' }, pose: 'cast', heavyPose: 'cast', counter: 'Flies straight with no tracking and has a cooldown; sidestep it.' },
  staff: { name: 'Staff', role: 'Balanced reach and combo utility', kind: 'melee', dmg: 11, range: 2.8, rate: 1.7, stam: 8, combo: 3, model: { R: 'staff' }, pose: 'slashR', heavyPose: 'spinSlash', counter: 'Good at everything, best at nothing.' },
  relic: { name: 'Elemental relic', role: 'Ability modifier or power source', kind: 'relic', model: {}, counter: 'Every relic power is telegraphed, has a cooldown and can be resisted with wards.' },
};

// Light combos chain three different swings (the third is a knockdown finisher); light then heavy is a
// launcher, as in Quick fight. Poses come from the fighting game's pose library.
export const CHAINS = {
  fists: ['jabR', 'frontKick', 'roundhouse'], sword: ['slashR', 'overhead', 'spinSlash'], gada: ['overhead', 'sweep', 'slam'],
  bhala: ['thrust', 'sweep', 'thrust'], staff: ['slashR', 'sweep', 'spinSlash'], bow: ['bowShot'], chakra: ['cast'],
};
// Players last longer than CPU warriors: the share of each blow that a player takes, by who struck it.
// The barrier and deep water always do full damage. `gang` is how many CPU warriors may go for one
// player at a time; `stunGap` and `downGap` are the seconds before they can stagger or floor them again.
export const PLAYER_GUARD = { bot: 0.22, boss: 0.5, human: 0.5, gang: 2, stunGap: 0.8, downGap: 4 };
export const COMBO_MULT = [1, 1.12, 1.5];

// Each warrior keeps their Quick fight Special (U, cooldown) and Astra (I, needs a full meter, filled by
// dealing and taking damage) in Rann Bhoomi, whatever weapon they picked up.
export const SIGNATURES = {
  dhanurdhar: { special: { name: 'Agni Baan', kind: 'fireArrow', pose: 'bowShot', wind: 0.32, dur: 0.7, cd: 8, dmg: 22, range: 60 }, astra: { name: 'Gandiva Varsha', kind: 'arrowRain', pose: 'skyShot', wind: 0.4, dur: 1.4, dmg: 14, r: 3.2, n: 9, spread: 7 } },
  vajra: { special: { name: 'Gada Prahar', kind: 'slamWave', pose: 'slam', wind: 0.42, dur: 0.95, cd: 9, dmg: 18, range: 10 }, astra: { name: 'Prithvi Kampan', kind: 'quake', pose: 'ultCharge', wind: 0.7, dur: 1.5, dmg: 38, r: 9.5 } },
  twinblade: { special: { name: 'Vidyut Kadam', kind: 'dashCut', pose: 'dashSlash', wind: 0.1, dur: 0.55, cd: 7, dmg: 17, range: 12 }, astra: { name: 'Sahasra Dhaar', kind: 'thousandCuts', pose: 'dashSlash', wind: 0.25, dur: 1.4, dmg: 11, r: 12, n: 3 } },
  suryaveer: { special: { name: 'Surya Chakra', kind: 'sunDisc', pose: 'cast', wind: 0.3, dur: 0.75, cd: 8, dmg: 18, range: 30 }, astra: { name: 'Surya Kiran', kind: 'sunBeam', pose: 'cast', wind: 0.6, dur: 1.5, dmg: 42, r: 34 } },
  vayurakshak: { special: { name: 'Vayu Chakra', kind: 'cyclone', pose: 'cast', wind: 0.3, dur: 0.7, cd: 9, dmg: 12, range: 26 }, astra: { name: 'Pralay Bavandar', kind: 'tornado', pose: 'ultCharge', wind: 0.45, dur: 2.6, dmg: 7, r: 9 } },
  chhayaketu: { special: { name: 'Chhaya Gaman', kind: 'shadowStep', pose: 'thrust', wind: 0.28, dur: 0.7, cd: 8, dmg: 20, range: 14 }, astra: { name: 'Maya Pratibimb', kind: 'clones', pose: 'ultCharge', wind: 0.35, dur: 1.5, dmg: 22, r: 14, n: 4 } },
};
export const ASTRA_MAX = 100;

// Elemental relic powers: clear telegraph, cooldown and a matching resistance (wards).
export const ELEMENTS = {
  fire: { name: 'Fire', color: 0xff6a1a, power: 'Flame Ring', desc: 'After a short glow, a ring of fire burns everyone close by.', tele: 0.6, cd: 14, dmg: 26, radius: 6 },
  water: { name: 'Water', color: 0x3ac8ff, power: 'Healing Tide', desc: 'Restores health over 4 seconds and lets you swim fast.', tele: 0.2, cd: 22, heal: 40 },
  wind: { name: 'Wind', color: 0xb8f5e8, power: 'Gale Step', desc: 'A long dash that pushes enemies aside.', tele: 0.15, cd: 9, dash: 16 },
  thunder: { name: 'Thunder', color: 0xc9a6ff, power: 'Vajra Strike', desc: 'Marks a spot where you aim; lightning hits it a second later.', tele: 1.0, cd: 16, dmg: 34, radius: 4, range: 30 },
};

// ------------------------------------------------------------------ 11.2 loot rarity
export const TIERS = [
  { id: 'common', name: 'Common', color: '#c9c3b5', mult: 1.0, durMul: 1 },
  { id: 'rare', name: 'Rare', color: '#4ea8ff', mult: 1.18, durMul: 1.4 },
  { id: 'epic', name: 'Epic', color: '#b46bff', mult: 1.36, durMul: 1.8 },
  { id: 'legendary', name: 'Legendary', color: '#ffb22e', mult: 1.55, durMul: 0 },
  { id: 'mythic', name: 'Mythic', color: '#ff4a6a', mult: 1.8, durMul: 0 },
];
export const TIER = Object.fromEntries(TIERS.map((t, i) => [t.id, { ...t, rank: i }]));

// Item catalogue. Weapons carry a family and tier; stats derive from the family, times the tier
// multiplier, plus any overrides. Legendary items have one signature effect; mythic relics have
// strict charges. Duplicates convert to crafting fragments (see LOOT_RULES).
export const ITEMS = [
  // swords
  { id: 'sword_c', fam: 'sword', tier: 'common', name: 'Basic sword', dur: 60 },
  { id: 'sword_r', fam: 'sword', tier: 'rare', name: 'Curved talwar', dur: 60 },
  { id: 'sword_e', fam: 'sword', tier: 'epic', name: 'Khanda of the Vanguard', dur: 60 },
  { id: 'sword_l', fam: 'sword', tier: 'legendary', name: 'Dawnbreaker', sig: 'Every third hit releases a crescent of light (ranged).', unique: true },
  // gada
  { id: 'gada_r', fam: 'gada', tier: 'rare', name: 'Iron gada', dur: 40 },
  { id: 'gada_e', fam: 'gada', tier: 'epic', name: 'Heavy gada', dur: 40 },
  { id: 'gada_l', fam: 'gada', tier: 'legendary', name: 'Thunderfall', sig: 'Heavy slams send out a shockwave that knocks foes down.', unique: true },
  // dhal (shields)
  { id: 'dhal_c', fam: 'dhal', tier: 'common', name: 'Wooden shield', dur: 30 },
  { id: 'dhal_r', fam: 'dhal', tier: 'rare', name: 'Reinforced shield', dur: 45 },
  { id: 'dhal_e', fam: 'dhal', tier: 'epic', name: 'Sun-boss dhal', dur: 60 },
  { id: 'dhal_l', fam: 'dhal', tier: 'legendary', name: 'Mirror of Surya', sig: 'Perfect parries reflect arrows and chakras.', unique: true },
  // bhala
  { id: 'bhala_c', fam: 'bhala', tier: 'common', name: 'Ash spear', dur: 50 },
  { id: 'bhala_r', fam: 'bhala', tier: 'rare', name: 'Iron spear', dur: 50 },
  { id: 'bhala_e', fam: 'bhala', tier: 'epic', name: 'Bhala of the Plains', dur: 50 },
  { id: 'bhala_l', fam: 'bhala', tier: 'legendary', name: 'Skyreach', sig: 'Heavy thrusts lunge forward a long way.', unique: true },
  // bows
  { id: 'bow_c', fam: 'bow', tier: 'common', name: 'Hunting bow' },
  { id: 'bow_r', fam: 'bow', tier: 'rare', name: 'Improved bow' },
  { id: 'bow_e', fam: 'bow', tier: 'epic', name: 'Recurve of the Hills' },
  { id: 'bow_l', fam: 'bow', tier: 'legendary', name: 'Windwhisper', sig: 'Arrows pierce through the first target.', unique: true },
  // chakra
  { id: 'chakra_r', fam: 'chakra', tier: 'rare', name: 'Steel chakra' },
  { id: 'chakra_e', fam: 'chakra', tier: 'epic', name: 'Singing chakra' },
  { id: 'chakra_l', fam: 'chakra', tier: 'legendary', name: 'Ember Wheel', sig: 'Sets targets alight on the way out and back.', unique: true },
  // staff
  { id: 'staff_c', fam: 'staff', tier: 'common', name: 'Bamboo staff', dur: 70 },
  { id: 'staff_r', fam: 'staff', tier: 'rare', name: 'Bound staff', dur: 70 },
  { id: 'staff_e', fam: 'staff', tier: 'epic', name: 'Enhanced staff', dur: 70 },
  // relics
  { id: 'relic_fire', fam: 'relic', tier: 'epic', el: 'fire', name: 'Agni relic' },
  { id: 'relic_water', fam: 'relic', tier: 'epic', el: 'water', name: 'Varuna relic' },
  { id: 'relic_wind', fam: 'relic', tier: 'epic', el: 'wind', name: 'Vayu relic' },
  { id: 'relic_thunder', fam: 'relic', tier: 'epic', el: 'thunder', name: 'Indra relic' },
  { id: 'relic_mythic', fam: 'relic', tier: 'mythic', el: 'thunder', name: 'Relic of the Seven Storms', sig: 'Thunder strikes three times. Only 3 charges.', charges: 3, unique: true },
  // ammunition, armour, consumables, scrolls, currency and materials
  { id: 'arrows', kind: 'ammo', tier: 'common', name: 'Standard arrows', qty: 15 },
  { id: 'arrows_el', kind: 'ammo', tier: 'epic', name: 'Elemental arrow set', qty: 8, el: 'fire' },
  { id: 'kavach_c', kind: 'armour', tier: 'common', name: 'Leather kavach', armour: 0.12 },
  { id: 'kavach_r', kind: 'armour', tier: 'rare', name: 'Scale kavach', armour: 0.22 },
  { id: 'kavach_e', kind: 'armour', tier: 'epic', name: 'Gilded kavach', armour: 0.32 },
  { id: 'herb', kind: 'heal', tier: 'common', name: 'Healing herbs', heal: 20, time: 1.6 },
  { id: 'vial', kind: 'heal', tier: 'rare', name: 'Restorative vial', heal: 50, time: 3 },
  { id: 'tonic', kind: 'stam', tier: 'common', name: 'Prana tonic', time: 1 },
  { id: 'ward_fire', kind: 'ward', tier: 'rare', el: 'fire', name: 'Fire ward' },
  { id: 'ward_storm', kind: 'ward', tier: 'rare', el: 'thunder', name: 'Storm ward' },
  { id: 'scroll_swift', kind: 'scroll', tier: 'rare', name: 'Scroll of Swift Feet', desc: '+10% run speed', perk: 'speed' },
  { id: 'scroll_iron', kind: 'scroll', tier: 'rare', name: 'Scroll of Iron Skin', desc: '+8% damage reduction', perk: 'armour' },
  { id: 'scroll_breath', kind: 'scroll', tier: 'rare', name: 'Scroll of Deep Breath', desc: '+25% stamina', perk: 'stamina' },
  { id: 'scroll_eye', kind: 'scroll', tier: 'epic', name: 'Scroll of the Keen Eye', desc: 'Enemies within 40 m show on your map', perk: 'sense' },
  { id: 'mudra', kind: 'coin', tier: 'common', name: 'Gold mudras', qty: 12 },
  { id: 'ore', kind: 'mat', tier: 'common', name: 'Star iron ore', qty: 2 },
  { id: 'cloth', kind: 'mat', tier: 'common', name: 'Silk bundle', qty: 2 },
];
export const ITEM = Object.fromEntries(ITEMS.map((i) => [i.id, i]));

// Stats of a weapon item, for the HUD, tooltips and combat.
export function weaponStats(item) {
  const f = FAMILIES[item?.fam || 'fists'], t = TIER[item?.tier || 'common'];
  const s = { ...f, tierMul: t.mult };
  if (f.dmg) s.dmg = Math.round(f.dmg * t.mult * 10) / 10;
  if (f.block) s.block = Math.min(0.92, f.block + (t.rank * 0.04));
  s.durability = item?.dur ? Math.round(item.dur * (t.durMul || 1)) : 0;
  return s;
}

// ------------------------------------------------------------------ 11.3 loot rules + tables
// Server-authoritative and versioned: only the match authority (the host, or this device in an
// offline match) rolls these tables, and every match records LOOT_TABLES.version.
// High tiers are placed by risk and objective difficulty (POI risk from FEATURES, boss and
// contested objectives), never by how wealthy the real-world area is.
export const LOOT_RULES = {
  duplicates: 'fragments', // fragments | exclude: duplicate non-unique items become crafting fragments
  fragmentsPerDuplicate: { common: 1, rare: 2, epic: 3, legendary: 5, mythic: 5 },
  upgradeCost: { fragments: 4, ore: 2 }, // forge: one tier up (common->rare->epic)
  uniquePerMatch: true, // legendary and mythic items appear at most once per match
};
export const LOOT_TABLES = {
  version: 'lt-2026.12-1',
  // tierWeights by risk level 0..5, then which item kinds each place may hold.
  tierWeights: [
    { common: 100 },
    { common: 78, rare: 20, epic: 2 },
    { common: 60, rare: 32, epic: 8 },
    { common: 40, rare: 40, epic: 18, legendary: 2 },
    { common: 22, rare: 42, epic: 30, legendary: 6 },
    { common: 10, rare: 35, epic: 40, legendary: 15 },
  ],
  pools: {
    field: { weapons: 3, armour: 1, heal: 2, ammo: 2, mat: 1 },
    ruins: { weapons: 4, armour: 2, heal: 1, ammo: 2, scroll: 0.3 },
    village: { weapons: 2, heal: 2, ammo: 1, mat: 1, coin: 1 },
    house: { weapons: 4, armour: 1.2, heal: 2, ammo: 1.2, relic: 0.5, coin: 0.5 },
    railway: { weapons: 6, armour: 4, ammo: 3 },
    metro: { weapons: 6, armour: 3, relic: 1.5, ammo: 2 },
    hospital: { heal: 6, stam: 2, ward: 1 },
    school: { scroll: 5, stam: 1 },
    fuel: { relicFire: 3, ammoFire: 2, wardFire: 1 },
    park: { heal: 4, stam: 1, mat: 1 },
    commercial: { coin: 5, mat: 4 },
    industrial: { mat: 4, weapons: 1 },
    water: { relicWater: 2, heal: 1 },
    stadium: { weapons: 4, armour: 2, relic: 1 },
    hill: { weapons: 3, ammo: 3, armour: 1, wardStorm: 1 },
  },
  boss: ['relic_mythic', 'gada_l', 'sword_l'], // colosseum guardian reward
};

// Bazaar trades (coins -> goods) and the forge.
export const TRADES = [
  { give: { mudra: 10 }, get: 'herb', label: 'Healing herbs' },
  { give: { mudra: 18 }, get: 'arrows', label: '15 arrows' },
  { give: { mudra: 25 }, get: 'vial', label: 'Restorative vial' },
  { give: { mudra: 30, cloth: 2 }, get: 'kavach_r', label: 'Scale kavach' },
];

// Names for the CPU warriors: 100, so a full battlefield has no two alike.
export const BOTS = 'Arjun Meera Kabir Devika Rohan Ishani Vikram Tara Aditya Nila Karan Lakshmi Dev Asha Bhim Gauri Yash Priya Arnav Saanvi Omkar Zoya Hari Rani Ishaan Kavya Reyansh Anika Vihaan Diya Advait Myra Atharv Kiara Shaurya Navya Rudra Pari Ayaan Sara Veer Riya Krish Anaya Neel Avni Parth Trisha Dhruv Shreya Aarush Pooja Manav Sneha Nikhil Jaya Rahul Swati Sameer Uma Tarun Vidya Ganesh Radha Imran Fatima Harsh Leela Varun Kamala Jai Padma Mohan Indira Suraj Charu Ravi Deepa Ashok Hema Gopal Bhavna Naveen Sarita Raghav Nandini Farhan Aisha Kunal Malini Siddharth Rekha Tejas Vani Ajay Mira Lokesh Chitra Pranav Usha'.split(' ');
