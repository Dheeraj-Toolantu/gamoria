// Gamoria AI rivals: computer players with Indian names that anyone can play at
// any time, so there is always someone to fight, even when no other person is on.
//
// They are always shown as AI (a badge on every row and card), never counted as
// players online, and never put on the real leaderboards. Their own daily board
// is computed from the date, so it changes every day and is the same for
// everyone, with no server or database writes. Who is ready to play rotates
// every 15 minutes the same way.
//
// Playing one opens the game against the computer, named after the rival:
//   KiteVerse: a kite duel (?rival=&rskill=&rav=&rstyle=)
//   YODDHA: a Quick fight at their difficulty, or Rann Bhoomi with them among the bots (?ai=quick|br&rival=&diff=)
// Your result is scored like any game against the computer.

const FIRST = [
  'Aarav', 'Vivaan', 'Aditya', 'Arjun', 'Reyansh', 'Ishaan', 'Kabir', 'Shaurya', 'Vihaan', 'Rudra',
  'Ayaan', 'Dhruv', 'Krishna', 'Arnav', 'Yash', 'Rohan', 'Kunal', 'Siddharth', 'Rahul', 'Tejas',
  'Harsh', 'Nikhil', 'Pranav', 'Om', 'Veer', 'Ananya', 'Diya', 'Saanvi', 'Aadhya', 'Ishita',
  'Myra', 'Kiara', 'Anika', 'Riya', 'Meera', 'Tara', 'Priya', 'Kavya', 'Nisha', 'Pooja',
  'Sneha', 'Aditi', 'Neha', 'Shreya', 'Avni', 'Zara', 'Lakshmi', 'Gauri', 'Devika', 'Isha',
];
const CITIES = ['Mumbai', 'Delhi', 'Pune', 'Jaipur', 'Lucknow', 'Kolkata', 'Chennai', 'Bengaluru', 'Hyderabad', 'Ahmedabad', 'Surat', 'Indore', 'Bhopal', 'Patna', 'Nagpur', 'Kochi', 'Chandigarh', 'Varanasi', 'Amritsar', 'Guwahati'];
const AVATARS = ['🦁', '🐯', '🦊', '🐺', '🦅', '🐉', '🦂', '🐼', '🦄', '🐙', '🥷', '🧙', '🦸', '👑', '⚡', '🔥', '🌙'];
const COLORS = ['#ff8a1f', '#4fd8ff', '#7a3cff', '#ff3d7f', '#2fe37b', '#ffd23f', '#ff5a36', '#3d7bff'];
const STYLES = ['aggressive', 'tactical', 'defensive'];
const TIERS = [
  { id: 'easy', name: 'Shishya', min: 0 },
  { id: 'normal', name: 'Yoddha', min: 0.42 },
  { id: 'hard', name: 'Maharathi', min: 0.62 },
  { id: 'legend', name: 'Atirathi', min: 0.8 },
];

/** What a rival can be played at. */
export const RIVAL_MODES = {
  kite: { game: 'kiteverse', label: 'Kite battle', icon: '🪁' },
  quick: { game: 'yoddha', label: 'Quick fight', icon: '⚔️' },
  br: { game: 'yoddha', label: 'Rann Bhoomi', icon: '🏹' },
};
/** The games that have an AI rivals board. */
export const RIVAL_GAMES = ['kiteverse', 'yoddha'];

// Small deterministic hash and random numbers, so every visitor sees the same rivals.
function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rand(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** The full roster: 50 rivals, fixed. */
export const RIVALS = FIRST.map((name, i) => {
  const R = rand(hash('rival:' + name));
  const skill = Math.round((0.25 + R() * 0.68) * 100) / 100;
  const modes = Object.keys(RIVAL_MODES);
  return {
    id: 'ai-' + name.toLowerCase(),
    username: 'ai-' + name.toLowerCase(),
    displayName: name,
    city: CITIES[Math.floor(R() * CITIES.length)],
    avatar: AVATARS[Math.floor(R() * AVATARS.length)],
    color: COLORS[i % COLORS.length],
    skill,
    tier: [...TIERS].reverse().find((t) => skill >= t.min),
    style: STYLES[Math.floor(R() * STYLES.length)],
    fav: modes[Math.floor(R() * modes.length)],
    ai: true,
  };
});
export const rivalById = (id) => RIVALS.find((r) => r.id === id) || null;

// India time, the same zone as Gamoria's own "today".
function dayKey(t) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
}
/** Milliseconds until the ready list next changes (every 15 minutes). */
export const SLOT_MS = 15 * 60e3;
export const msToNextSlot = (t = Date.now()) => SLOT_MS - (t % SLOT_MS);

/**
 * The rivals ready to play in this 15-minute slot, each with what they are up
 * for. About a quarter of the roster, a different mix every slot.
 */
export function rivalsReady(t = Date.now(), game = null) {
  const slot = Math.floor(t / SLOT_MS);
  const R = rand(hash('slot:' + slot));
  const n = 10 + Math.floor(R() * 5);
  const order = RIVALS.map((r) => ({ r, k: R() })).sort((a, b) => a.k - b.k).slice(0, n).map((x) => x.r);
  const modes = Object.keys(RIVAL_MODES);
  return order
    .map((r) => ({ ...r, mode: R() < 0.55 ? r.fav : modes[Math.floor(R() * modes.length)] }))
    .filter((r) => !game || RIVAL_MODES[r.mode].game === game);
}

/**
 * Today's AI rivals board for a game: each rival's best score today, set by the
 * date and their skill. A new board every day (India time).
 */
export function rivalBoard(game, t = Date.now(), limit = 10) {
  const day = dayKey(t);
  const cap = game === 'kiteverse' ? 9500 : 7000;
  const rows = RIVALS.map((r) => {
    const R = rand(hash(`board:${game}:${day}:${r.id}`));
    const played = R() < 0.35 + r.skill * 0.5;
    if (!played) return null;
    const plays = 1 + Math.floor(R() * (3 + r.skill * 9));
    const wins = Math.min(plays, Math.round(plays * (0.25 + r.skill * 0.6) * (0.7 + R() * 0.5)));
    const score = Math.round(cap * Math.min(1, (0.2 + r.skill * 0.7) * (0.65 + R() * 0.45)) / 10) * 10;
    return { user: r, score, plays, wins };
  }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, limit);
  return rows.map((x, i) => ({ ...x, rank: i + 1 }));
}

/** Where to play a rival: the game page, with what the game needs to open the fight. */
export function rivalLink(r, mode = r.mode || r.fav) {
  const m = RIVAL_MODES[mode] || RIVAL_MODES.kite;
  const q = new URLSearchParams({ rival: r.id, rm: mode });
  return `/play/${m.game}?${q}`;
}

/** The game's own parameters for a fight against this rival. */
export function rivalGameParams(r, mode) {
  if (mode === 'kite') return { rival: r.displayName, rskill: String(Math.min(0.85, r.skill)), rav: r.avatar, rstyle: r.style };
  if (mode === 'quick' || mode === 'br') return { ai: mode, rival: r.displayName, diff: r.tier.id };
  return {};
}

/**
 * Rivals' scores for a leaderboard period, worked out the same way as the daily
 * board: for one game, each rival's best day in the period; for all games, every
 * day's points added up (like Gamoria's overall ranks). "all" time looks back
 * 30 days. Rivals with no score are left out.
 */
export function rivalScores(game, period, t = Date.now()) {
  const DAY = 86400e3;
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', day: '2-digit', weekday: 'short' }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  const days = period === 'day' ? 1 : period === 'week' ? 1 + ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(parts.weekday) : period === 'month' ? Number(parts.day) : 30;
  const games = game === 'all' ? RIVAL_GAMES : RIVAL_GAMES.includes(game) ? [game] : [];
  const acc = new Map();
  for (let d = 0; d < days; d++) {
    for (const g of games) {
      for (const row of rivalBoard(g, t - d * DAY, RIVALS.length)) {
        const a = acc.get(row.user.id) || { user: row.user, score: 0, plays: 0, wins: 0 };
        a.score = game === 'all' ? a.score + row.score : Math.max(a.score, row.score);
        a.plays += row.plays;
        a.wins += row.wins;
        acc.set(row.user.id, a);
      }
    }
  }
  return [...acc.values()];
}
