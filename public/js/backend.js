// Gamoria's data layer on Firebase: Authentication for accounts, Firestore for
// profiles, scores, leaderboards and follows, Realtime Database for presence,
// chat, invites and live matches.
//
// It offers the same two things the site used with the old Node server:
//   api(path, opts)  – the REST-style calls (GET /games, POST /scores, ...)
//   socket           – the realtime events (on / emit), like a Socket.IO client
// so the page code stays the same. The security rules (firestore.rules,
// database.rules.json) enforce what the old server checked.
import * as F from '/vendor/firebase.js';
import { GAMES } from './games.js';

export const AVATARS = ['🦁', '🐯', '🦊', '🐺', '🦅', '🐉', '🦂', '🐼', '🦄', '🐙', '👾', '🤖', '🥷', '🧙', '🦸', '💀', '👑', '⚡', '🔥', '🌙'];
export const COLORS = ['#ff8a1f', '#4fd8ff', '#7a3cff', '#ff3d7f', '#2fe37b', '#ffd23f', '#ff5a36', '#3d7bff'];
const TIME_ZONE = 'Asia/Kolkata'; // "today" and "this month" follow this zone; keep it in step with firestore.rules
const EMAIL_DOMAIN = 'players.gamoria.invalid'; // logins are username-based; this never receives mail
const INVITE_MS = 60e3;
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;
const emailFor = (username) => `${username.toLowerCase()}@${EMAIL_DOMAIN}`;

let app, auth, db, rt;
let me = null; // { uid, ...profile }
let serverOffset = 0;
const now = () => Date.now() + serverOffset;

// ------------------------------------------------------------------ setup
async function loadConfig() {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  try {
    const r = await fetch('/__/firebase/init.json');
    if (r.ok) { const c = await r.json(); return { c, local }; }
  } catch (e) {}
  if (local) return { c: { projectId: 'demo-gamoria', apiKey: 'demo-key', authDomain: 'localhost' }, local };
  throw new Error('Firebase is not configured for this site.');
}

let readyPromise = null;
export function ready() {
  if (readyPromise) return readyPromise;
  readyPromise = (async () => {
    const { c, local } = await loadConfig();
    if (local) c.databaseURL = `https://${c.projectId}-default-rtdb.firebaseio.com`; // the emulator's default instance
    if (!c.databaseURL) c.databaseURL = `https://${c.projectId}-default-rtdb.firebaseio.com`;
    app = F.initializeApp(c);
    auth = F.getAuth(app);
    db = F.getFirestore(app);
    rt = F.getDatabase(app);
    if (local) {
      F.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
      F.connectFirestoreEmulator(db, '127.0.0.1', 8080);
      F.connectDatabaseEmulator(rt, '127.0.0.1', 9000);
    }
    F.onValue(F.ref(rt, '.info/serverTimeOffset'), (s) => { serverOffset = s.val() || 0; });
    await new Promise((res) => { const off = F.onAuthStateChanged(auth, async (u) => { off(); await loadMe(u); res(); }); });
    startGlobal();
  })();
  return readyPromise;
}

async function loadMe(u) {
  if (!u) { me = null; return; }
  const s = await F.getDoc(F.doc(db, 'users', u.uid));
  me = s.exists() ? { uid: u.uid, ...s.data() } : null;
  if (!me && u.isAnonymous) { await F.signOut(auth); }
}
const refreshMe = async () => { if (me) { const s = await F.getDoc(F.doc(db, 'users', me.uid)); me = { uid: me.uid, ...s.data() }; } return me; };

// ------------------------------------------------------------------ shapes the page uses
const snap = (p) => ({ username: p.username, displayName: p.displayName, avatar: p.avatar, color: p.color });
let onlineMap = {}; // uid -> { game, u }
let visitorCount = 0;
function pub(uid, p) {
  if (!p) return null;
  const o = onlineMap[uid];
  return {
    id: uid, username: p.username, displayName: p.displayName, avatar: p.avatar, color: p.color, bio: p.bio || '',
    isGuest: !!p.isGuest, createdAt: p.createdAt?.toMillis?.() || 0,
    online: !!o, status: o ? (o.game ? 'playing' : 'online') : 'offline', game: o?.game || null,
  };
}
const statsOf = (p) => ({ plays: p.plays || 0, totalScore: p.totalScore || 0, wins: p.wins || 0, best: p.best || {}, followers: p.followers || 0, following: p.following || 0 });
const ms = (t) => t?.toMillis?.() ?? (typeof t === 'number' ? t : Date.now());

function timeKeys(t = now()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' })
    .formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  const day = `${parts.year}-${parts.month}-${parts.day}`;
  const dow = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(parts.weekday);
  const monday = new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day - dow));
  return { day, week: monday.toISOString().slice(0, 10), month: `${parts.year}-${parts.month}`, all: 'all' };
}
const scope = (game, period) => `${game}__${period}__${timeKeys()[period]}`;

async function uidOf(username) {
  const s = await F.getDoc(F.doc(db, 'usernames', String(username).toLowerCase()));
  return s.exists() ? s.data().uid : null;
}
async function profileOf(username) {
  const uid = await uidOf(username); if (!uid) fail('No player with that name.', 404);
  const s = await F.getDoc(F.doc(db, 'users', uid));
  return { uid, p: s.data() };
}
let followingSet = null;
async function myFollowing() {
  if (!me) return new Set();
  if (!followingSet) followingSet = new Set((await F.getDocs(F.collection(db, 'users', me.uid, 'following'))).docs.map((d) => d.id));
  return followingSet;
}

// ------------------------------------------------------------------ auth
const AUTH_ERRORS = {
  'auth/invalid-credential': 'Wrong username or password.', 'auth/wrong-password': 'Wrong username or password.', 'auth/user-not-found': 'Wrong username or password.',
  'auth/invalid-login-credentials': 'Wrong username or password.', 'auth/email-already-in-use': 'That username is taken.', 'auth/credential-already-in-use': 'That username is taken.',
  'auth/weak-password': 'Password must be at least 6 characters.', 'auth/too-many-requests': 'Too many attempts. Wait a few minutes.',
  'auth/operation-not-allowed': 'This sign-in method is not turned on yet.', 'auth/admin-restricted-operation': 'Guest play is not turned on yet. Create an account instead.', 'auth/network-request-failed': 'Network problem. Check your connection.',
};
const authErr = (e) => fail(AUTH_ERRORS[e.code] || e.message || 'Something went wrong.', e.code === 'auth/invalid-credential' ? 401 : 400);

async function createProfile(user, username, displayName, guest) {
  const lower = username.toLowerCase();
  const p = {
    username, usernameLower: lower, displayName, displayLower: displayName.toLowerCase(), avatar: pick(AVATARS), color: pick(COLORS), bio: '',
    isGuest: guest, createdAt: F.serverTimestamp(), lastSeen: F.serverTimestamp(), plays: 0, totalScore: 0, wins: 0, best: {}, followers: 0, following: 0,
  };
  const b = F.writeBatch(db);
  b.set(F.doc(db, 'usernames', lower), { uid: user.uid });
  b.set(F.doc(db, 'users', user.uid), p);
  b.set(F.doc(db, 'meta', 'stats'), { players: F.increment(1), lastUser: user.uid }, { merge: true });
  await b.commit();
}

async function register({ username, password, displayName }) {
  username = clean(username, 20); password = String(password || '');
  if (!USERNAME_RE.test(username)) fail('Username must be 3–20 letters, numbers or _.');
  if (password.length < 6) fail('Password must be at least 6 characters.');
  if (await uidOf(username)) fail('That username is taken.', 409);
  let cred;
  try { cred = await F.createUserWithEmailAndPassword(auth, emailFor(username), password); } catch (e) { authErr(e); }
  try { await createProfile(cred.user, username, clean(displayName, 24) || username, false); }
  catch (e) { console.warn('create profile', e); await cred.user.delete().catch(() => {}); fail(e.code === 'permission-denied' && !(await uidOf(username)) ? 'Could not create your profile. Try again.' : 'That username is taken.', 409); }
  await loadMe(cred.user); restart();
  return { token: 'firebase', user: pub(me.uid, me) };
}
async function login({ username, password }) {
  username = clean(username, 20);
  if (!USERNAME_RE.test(username)) fail('Wrong username or password.', 401);
  let cred;
  try { cred = await F.signInWithEmailAndPassword(auth, emailFor(username), String(password || '')); } catch (e) { authErr(e); }
  await loadMe(cred.user);
  if (!me) { await F.signOut(auth); fail('This account has no profile. Create it again.', 404); }
  restart();
  return { token: 'firebase', user: pub(me.uid, me) };
}
async function guest() {
  let cred;
  try { cred = await F.signInAnonymously(auth); } catch (e) { authErr(e); }
  for (let i = 0; i < 5; i++) {
    const name = 'Guest' + Math.floor(10000 + Math.random() * 90000);
    if (await uidOf(name)) continue;
    try { await createProfile(cred.user, name, name, true); break; } catch (e) { if (i === 4) throw e; }
  }
  await loadMe(cred.user); restart();
  return { token: 'firebase', user: pub(me.uid, me) };
}
async function upgrade({ username, password }) {
  if (!me?.isGuest) fail('Your account already has a password.');
  username = clean(username, 20); password = String(password || '');
  if (!USERNAME_RE.test(username)) fail('Username must be 3–20 letters, numbers or _.');
  if (password.length < 6) fail('Password must be at least 6 characters.');
  const taken = await uidOf(username);
  if (taken && taken !== me.uid) fail('That username is taken.', 409);
  try { await F.linkWithCredential(auth.currentUser, F.EmailAuthProvider.credential(emailFor(username), password)); } catch (e) { authErr(e); }
  await auth.currentUser.getIdToken(true); // the rules check the new email in the token
  const dn = me.displayName.startsWith('Guest') ? username : me.displayName;
  const b = F.writeBatch(db);
  b.update(F.doc(db, 'users', me.uid), { username, usernameLower: username.toLowerCase(), isGuest: false, displayName: dn, displayLower: dn.toLowerCase() });
  b.set(F.doc(db, 'usernames', username.toLowerCase()), { uid: me.uid });
  if (me.usernameLower !== username.toLowerCase()) b.delete(F.doc(db, 'usernames', me.usernameLower));
  await b.commit();
  await refreshMe(); restart(); refreshBoards();
  return { user: pub(me.uid, me) };
}
async function logout() {
  stopUser();
  if (connRef) { await F.remove(connRef).catch(() => {}); connRef = null; }
  await F.signOut(auth); me = null; followingSet = null; restart(); return { ok: true }; }

async function updateMe(body) {
  if (!me) fail('Please sign in first.', 401);
  const displayName = body.displayName !== undefined ? clean(body.displayName, 24) || me.displayName : me.displayName;
  const upd = {
    displayName, displayLower: displayName.toLowerCase(),
    avatar: AVATARS.includes(body.avatar) ? body.avatar : me.avatar,
    color: COLORS.includes(body.color) ? body.color : me.color,
    bio: body.bio !== undefined ? clean(body.bio, 160) : me.bio, lastSeen: F.serverTimestamp(),
  };
  await F.updateDoc(F.doc(db, 'users', me.uid), upd);
  await refreshMe(); setPresence(); refreshBoards();
  return { user: pub(me.uid, me) };
}

// ------------------------------------------------------------------ games, stats, leaderboards
async function getGames() {
  const [st, dy] = await Promise.all([F.getDoc(F.doc(db, 'meta', 'stats')), F.getDoc(F.doc(db, 'meta', 'day_' + timeKeys().day))]);
  const per = st.data()?.perGame || {}, perDay = dy.data()?.perGame || {};
  const games = await Promise.all(GAMES.map(async ({ maxScore, ...g }) => {
    const col = F.collection(db, 'lb', `${g.id}__all__all`, 'players');
    const [cnt, top] = await Promise.all([F.getCountFromServer(col), F.getDocs(F.query(col, F.orderBy('best', 'desc'), F.limit(1)))]);
    let playing = 0; for (const o of Object.values(onlineMap)) if (o.game === g.id) playing++;
    return { ...g, plays: per[g.id] || 0, players: cnt.data().count, best: top.docs[0]?.data().best || 0, playsToday: perDay[g.id] || 0, playingNow: playing };
  }));
  return { games };
}
let statsCache = { players: 0, plays: 0, totalScore: 0 }, dayCache = { plays: 0 };
function siteStats() {
  const online = Object.keys(onlineMap).length;
  return { online: online + visitorCount, onlinePlayers: online, players: statsCache.players || 0, plays: statsCache.plays || 0, totalScore: statsCache.totalScore || 0, playsToday: dayCache.plays || 0 };
}
async function getStats() {
  const [st, dy] = await Promise.all([F.getDoc(F.doc(db, 'meta', 'stats')), F.getDoc(F.doc(db, 'meta', 'day_' + timeKeys().day))]);
  statsCache = st.data() || {}; dayCache = dy.data() || {};
  return siteStats();
}

async function topPlayer(period) {
  const s = await F.getDocs(F.query(F.collection(db, 'lb', scope('all', period), 'players'), F.orderBy('total', 'desc'), F.limit(1)));
  const d = s.docs[0]; if (!d) return null;
  const e = d.data();
  // favourite game: the one they played most in the period
  let game = null, most = -1;
  for (const g of GAMES) {
    const x = await F.getDoc(F.doc(db, 'lb', scope(g.id, period), 'players', d.id));
    if (x.exists() && x.data().plays > most) { most = x.data().plays; game = g.id; }
  }
  return { user: pub(d.id, e.user), total: e.total, plays: e.plays, best: e.best, game };
}
async function getHighlights() {
  const champions = {};
  await Promise.all(GAMES.map(async (g) => {
    const s = await F.getDocs(F.query(F.collection(db, 'lb', `${g.id}__all__all`, 'players'), F.orderBy('best', 'desc'), F.limit(1)));
    const d = s.docs[0];
    champions[g.id] = d ? { user: pub(d.id, d.data().user), score: d.data().best, at: ms(d.data().at) } : null;
  }));
  const [playerOfDay, playerOfMonth] = await Promise.all([topPlayer('day'), topPlayer('month')]);
  return { playerOfDay, playerOfMonth, champions };
}
async function getLeaderboard(q) {
  const game = GAMES.some((g) => g.id === q.get('game')) ? q.get('game') : 'all';
  const period = ['day', 'week', 'month', 'all'].includes(q.get('period')) ? q.get('period') : 'all';
  const lim = Math.min(Math.max(+q.get('limit') || 25, 1), 100);
  const s = await F.getDocs(F.query(F.collection(db, 'lb', scope(game, period), 'players'), F.orderBy(game === 'all' ? 'total' : 'best', 'desc'), F.limit(lim)));
  return { game, period, rows: s.docs.map((d, i) => { const e = d.data(); return { rank: i + 1, user: pub(d.id, e.user), score: game === 'all' ? e.total : e.best, plays: e.plays, wins: e.wins }; }) };
}
const activityItem = (d) => { const r = d.data(); return { id: d.id, game: r.game, score: r.score, mode: r.mode, won: r.won === true ? 1 : r.won === false ? 0 : null, at: ms(r.at), user: pub(r.uid, r.user) }; };
async function getActivity() {
  const s = await F.getDocs(F.query(F.collection(db, 'scores'), F.orderBy('at', 'desc'), F.limit(20)));
  return { items: s.docs.map(activityItem) };
}

async function submitScore(body) {
  if (!me) fail('Please sign in first.', 401);
  const def = GAMES.find((g) => g.id === body.game); if (!def) fail('Unknown game.');
  const score = Math.floor(+body.score);
  if (!Number.isFinite(score) || score < 0 || score > def.maxScore) fail('That score is not valid.');
  const mode = ['solo', 'versus', 'online', 'story', 'practice'].includes(body.mode) ? body.mode : 'solo';
  const won = body.won === true ? true : body.won === false ? false : null;
  const game = def.id, uid = me.uid;
  const sid = F.doc(F.collection(db, 'scores')).id;
  const keys = timeKeys();
  const scopes = [];
  for (const g of ['all', game]) for (const p of ['day', 'week', 'month', 'all']) scopes.push(`${g}__${p}__${keys[p]}`);
  const uref = F.doc(db, 'users', uid);
  const lbRefs = scopes.map((s) => F.doc(db, 'lb', s, 'players', uid));
  const stRef = F.doc(db, 'meta', 'stats'), dyRef = F.doc(db, 'meta', 'day_' + keys.day);
  let prevBest = null;
  try {
    await F.runTransaction(db, async (tx) => {
      const u = await tx.get(uref);
      const lbs = await Promise.all(lbRefs.map((r) => tx.get(r)));
      const st = await tx.get(stRef), dy = await tx.get(dyRef);
      const p = u.data();
      const last = p.lastScoreAt?.toMillis?.() || 0;
      if (now() - last < 4500) fail('Scores are coming in too fast.', 429);
      const ob = p.best?.[game] || { best: 0, plays: 0 };
      prevBest = p.best?.[game] ? ob.best : null;
      const user = snap(p);
      const rec = { uid, game, score, mode, won, at: F.serverTimestamp(), user };
      tx.set(F.doc(db, 'scores', sid), rec);
      tx.set(F.doc(db, 'users', uid, 'scores', sid), rec);
      tx.update(uref, {
        plays: p.plays + 1, totalScore: p.totalScore + score, wins: p.wins + (won === true ? 1 : 0),
        [`best.${game}`]: { best: Math.max(score, ob.best), plays: ob.plays + 1 }, lastScoreAt: F.serverTimestamp(), lastScore: sid,
      });
      lbs.forEach((e, i) => {
        const o = e.exists() ? e.data() : { total: 0, best: 0, plays: 0, wins: 0 };
        tx.set(lbRefs[i], { total: o.total + score, best: Math.max(o.best, score), plays: o.plays + 1, wins: o.wins + (won === true ? 1 : 0), user, lastScore: sid, at: F.serverTimestamp() });
      });
      for (const [ref, cur] of [[stRef, st], [dyRef, dy]]) {
        const o = cur.exists() ? cur.data() : {};
        tx.set(ref, { plays: (o.plays || 0) + 1, totalScore: (o.totalScore || 0) + score, perGame: { ...(o.perGame || {}), [game]: ((o.perGame || {})[game] || 0) + 1 }, lastScore: sid }, { merge: true });
      }
    });
  } catch (e) { if (e.status) throw e; console.warn(e); fail('Could not save your score. Try again.'); }
  await refreshMe();
  const mine = Math.max(score, prevBest ?? 0); // rank on the board, which uses each player's best
  const above = await F.getCountFromServer(F.query(F.collection(db, 'lb', `${game}__all__all`, 'players'), F.where('best', '>', mine)));
  return { ok: true, personalBest: prevBest == null || score > prevBest, rank: above.data().count + 1, ...statsOf(me) };
}

// Leaderboard entries carry a copy of the player's name and avatar; refresh the
// current ones after a rename or profile edit.
async function refreshBoards() {
  if (!me) return;
  const user = snap(me), keys = timeKeys();
  const refs = [];
  for (const g of ['all', ...GAMES.map((x) => x.id)]) for (const p of ['day', 'week', 'month', 'all']) refs.push(F.doc(db, 'lb', `${g}__${p}__${keys[p]}`, 'players', me.uid));
  const docs = await Promise.all(refs.map((r) => F.getDoc(r).catch(() => null)));
  const b = F.writeBatch(db); let n = 0;
  docs.forEach((d, i) => { if (d?.exists()) { b.update(refs[i], { user }); n++; } });
  if (n) await b.commit().catch((e) => console.warn('refresh boards', e));
}

// ------------------------------------------------------------------ users & follows
async function listUsers(q) {
  const term = clean(q.get('q'), 20).toLowerCase();
  let docs;
  if (term) {
    const range = (f) => F.getDocs(F.query(F.collection(db, 'users'), F.orderBy(f), F.startAt(term), F.endAt(term + '\uf8ff'), F.limit(30)));
    const [a, b] = await Promise.all([range('usernameLower'), range('displayLower')]);
    const seen = new Map(); for (const d of [...a.docs, ...b.docs]) seen.set(d.id, d); docs = [...seen.values()];
  } else {
    docs = (await F.getDocs(F.query(F.collection(db, 'users'), F.orderBy('createdAt', 'desc'), F.limit(80)))).docs.filter((d) => !d.data().isGuest).slice(0, 30);
  }
  const mine = await myFollowing();
  return { users: docs.map((d) => ({ ...pub(d.id, d.data()), isFollowing: mine.has(d.id), totalScore: d.data().totalScore || 0 })) };
}
async function listOnline() {
  const mine = await myFollowing();
  const users = Object.entries(onlineMap).map(([uid, o]) => ({ ...pub(uid, o.u), isFollowing: mine.has(uid) }));
  users.sort((a, b) => b.isFollowing - a.isFollowing || a.displayName.localeCompare(b.displayName));
  return { users, visitors: visitorCount };
}
async function getUser(username) {
  const { uid, p } = await profileOf(username);
  const rs = await F.getDocs(F.query(F.collection(db, 'users', uid, 'scores'), F.orderBy('at', 'desc'), F.limit(15)));
  const recent = rs.docs.map((d) => { const r = d.data(); return { game: r.game, score: r.score, mode: r.mode, won: r.won === true ? 1 : r.won === false ? 0 : null, at: ms(r.at) }; });
  let isFollowing = false, followsYou = false;
  if (me && me.uid !== uid) {
    const [a, b] = await Promise.all([F.getDoc(F.doc(db, 'users', me.uid, 'following', uid)), F.getDoc(F.doc(db, 'users', uid, 'following', me.uid))]);
    isFollowing = a.exists(); followsYou = b.exists();
  }
  return { user: { ...pub(uid, p), ...statsOf(p), isFollowing, followsYou }, recent };
}
async function followList(username, list) {
  const { uid } = await profileOf(username);
  const s = await F.getDocs(F.query(F.collection(db, 'users', uid, list), F.orderBy('at', 'desc'), F.limit(200)));
  const mine = await myFollowing();
  return { users: s.docs.map((d) => ({ ...pub(d.id, d.data().user), isFollowing: mine.has(d.id) })) };
}
async function follow(username, on) {
  if (!me) fail('Please sign in first.', 401);
  const { uid, p } = await profileOf(username);
  if (uid === me.uid) fail("You can't follow yourself.");
  const mine = await myFollowing();
  if (mine.has(uid) === on) return { ok: true, followers: p.followers };
  await F.runTransaction(db, async (tx) => {
    const a = await tx.get(F.doc(db, 'users', me.uid)), b = await tx.get(F.doc(db, 'users', uid));
    const fwing = F.doc(db, 'users', me.uid, 'following', uid), fwer = F.doc(db, 'users', uid, 'followers', me.uid);
    if (on) { tx.set(fwing, { at: F.serverTimestamp(), user: snap(b.data()) }); tx.set(fwer, { at: F.serverTimestamp(), user: snap(a.data()) }); }
    else { tx.delete(fwing); tx.delete(fwer); }
    tx.update(F.doc(db, 'users', me.uid), { following: a.data().following + (on ? 1 : -1), lastFollow: uid });
    tx.update(F.doc(db, 'users', uid), { followers: b.data().followers + (on ? 1 : -1) });
  });
  if (on) { mine.add(uid); F.set(F.push(F.ref(rt, `notify/${uid}`)), { kind: 'follow', from: me.uid, at: F.rtdbTimestamp(), u: snap(me), text: `${me.displayName} started following you` }).catch(() => {}); }
  else mine.delete(uid);
  const after = await F.getDoc(F.doc(db, 'users', uid));
  return { ok: true, followers: after.data().followers };
}

// ------------------------------------------------------------------ chat
let lobby = null; // history, then kept up to date
const lobbyMsg = (key, v) => ({ id: key, body: v.body, at: v.at, toId: null, from: pub(v.uid, v.u) });
const convId = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
async function lobbyHistory() {
  await lobbyReady;
  return { messages: lobby.slice(-60) };
}
let inbox = {};
async function conversations() {
  if (!me) fail('Please sign in first.', 401);
  await inboxReady;
  const rows = Object.entries(inbox).map(([uid, c]) => ({ user: pub(uid, c.u), last: { body: c.last, at: c.at, mine: !!c.mine }, unread: c.unread || 0 }));
  rows.sort((a, b) => b.last.at - a.last.at);
  return { conversations: rows };
}
async function dmHistory(username) {
  if (!me) fail('Please sign in first.', 401);
  const { uid, p } = await profileOf(username);
  const s = await F.rtdbGet(F.rtdbQuery(F.ref(rt, `dm/${convId(me.uid, uid)}`), F.limitToLast(100)));
  const msgs = []; s.forEach((c) => { const v = c.val(); msgs.push({ id: c.key, body: v.body, at: v.at, from: v.uid === me.uid ? pub(me.uid, me) : pub(uid, p) }); });
  if (inbox[uid]?.unread) F.update(F.ref(rt, `inbox/${me.uid}/${uid}`), { unread: 0 }).catch(() => {});
  return { user: pub(uid, p), messages: msgs };
}
async function markRead(username) {
  const uid = await uidOf(username);
  if (me && uid && inbox[uid]?.unread) await F.update(F.ref(rt, `inbox/${me.uid}/${uid}`), { unread: 0 });
  return { ok: true };
}
async function unread() { await inboxReady; return { unread: Object.values(inbox).reduce((n, c) => n + (c.unread || 0), 0) }; }

// Watching one private conversation (the chat page). Calls back with each new message.
export function watchDM(username, cb) {
  let off = () => {}, stopped = false;
  (async () => {
    const { uid, p } = await profileOf(username);
    const q = F.rtdbQuery(F.ref(rt, `dm/${convId(me.uid, uid)}`), F.limitToLast(1));
    let first = true;
    const h = F.onChildAdded(q, (c) => {
      const v = c.val();
      if (first && now() - v.at > 3000) { first = false; return; } // history was loaded separately
      first = false;
      cb({ id: c.key, body: v.body, at: v.at, from: v.uid === me.uid ? pub(me.uid, me) : pub(uid, p) });
      if (v.uid !== me.uid) F.update(F.ref(rt, `inbox/${me.uid}/${uid}`), { unread: 0 }).catch(() => {});
    });
    off = () => h(); if (stopped) off();
  })();
  return () => { stopped = true; off(); };
}

async function sendLobby(body) {
  if (!me) return { error: 'Sign in to chat.' };
  body = clean(body, 500); if (!body) return { ok: true };
  const key = F.push(F.ref(rt, 'lobby')).key;
  try { await F.update(F.ref(rt), { [`lobby/${key}`]: { uid: me.uid, body, at: F.rtdbTimestamp(), u: snap(me) }, [`rate/${me.uid}`]: F.rtdbTimestamp() }); }
  catch (e) { return { error: 'Slow down a little.' }; }
  return { ok: true };
}
async function sendDM({ to, body }) {
  if (!me) return { error: 'Sign in to chat.' };
  const uid = await uidOf(to); if (!uid) return { error: 'No player with that name.' };
  body = clean(body, 1000); if (!body) return { ok: true };
  const o = (await F.getDoc(F.doc(db, 'users', uid))).data();
  const key = F.push(F.ref(rt, 'dm')).key;
  const theirs = inbox[uid] ? null : 0;
  try {
    await F.update(F.ref(rt), {
      [`dm/${convId(me.uid, uid)}/${key}`]: { uid: me.uid, body, at: F.rtdbTimestamp() },
      [`rate/${me.uid}`]: F.rtdbTimestamp(),
      [`inbox/${me.uid}/${uid}`]: { last: body, at: F.rtdbTimestamp(), mine: true, unread: inbox[uid]?.unread || 0, u: snap(o) },
      [`inbox/${uid}/${me.uid}/last`]: body, [`inbox/${uid}/${me.uid}/at`]: F.rtdbTimestamp(), [`inbox/${uid}/${me.uid}/mine`]: false,
      [`inbox/${uid}/${me.uid}/u`]: snap(me), [`inbox/${uid}/${me.uid}/unread`]: F.rtdbIncrement(1),
    });
  } catch (e) { return { error: 'Slow down a little.' }; }
  void theirs;
  return { ok: true };
}

// ------------------------------------------------------------------ realtime "socket"
const listeners = new Map();
const emitLocal = (ev, data) => { for (const fn of listeners.get(ev) || []) try { fn(data); } catch (e) { console.error(e); } };
let userOffs = [], globalStarted = false, connRef = null, visitorRef = null, myGame = null;
let lobbyReady, resolveLobby, inboxReady = Promise.resolve(), resolveInbox;
let statsT = null;
const announce = () => { clearTimeout(statsT); statsT = setTimeout(() => { emitLocal('stats', siteStats()); emitLocal('presence', { users: Object.entries(onlineMap).map(([uid, o]) => pub(uid, o.u)), visitors: visitorCount }); }, 150); };

function startGlobal() {
  if (globalStarted) return; globalStarted = true;
  lobbyReady = new Promise((r) => { resolveLobby = r; });
  F.onValue(F.ref(rt, 'online'), (s) => {
    const m = {};
    s.forEach((u) => { let game = null, info = null; u.forEach((c) => { const v = c.val(); info = v.u; if (v.game) game = v.game; }); if (info) m[u.key] = { game, u: info }; });
    onlineMap = m; announce();
  });
  F.onValue(F.ref(rt, 'visitors'), (s) => { visitorCount = s.size; announce(); });
  F.onSnapshot(F.doc(db, 'meta', 'stats'), (s) => { statsCache = s.data() || {}; announce(); });
  let dayKey = null, dayOff = null;
  const watchDay = () => { const k = timeKeys().day; if (k === dayKey) return; dayKey = k; dayOff?.(); dayOff = F.onSnapshot(F.doc(db, 'meta', 'day_' + k), (s) => { dayCache = s.data() || {}; announce(); }); };
  watchDay(); setInterval(watchDay, 60e3);
  // Live activity: new scores after the page opened.
  let firstScores = true;
  F.onSnapshot(F.query(F.collection(db, 'scores'), F.orderBy('at', 'desc'), F.limit(5)), (s) => {
    if (firstScores) { firstScores = false; return; }
    for (const ch of s.docChanges()) if (ch.type === 'added' && !ch.doc.metadata.hasPendingWrites) emitLocal('activity', activityItem(ch.doc));
  });
  // Lobby chat.
  const lq = F.rtdbQuery(F.ref(rt, 'lobby'), F.limitToLast(60));
  F.rtdbGet(lq).then((s) => {
    lobby = []; let lastKey = null;
    s.forEach((c) => { lobby.push(lobbyMsg(c.key, c.val())); lastKey = c.key; });
    resolveLobby();
    const live = lastKey ? F.rtdbQuery(F.ref(rt, 'lobby'), F.orderByKey(), F.rtdbStartAfter(lastKey)) : F.rtdbQuery(F.ref(rt, 'lobby'), F.limitToLast(1));
    let skipFirst = !lastKey;
    F.onChildAdded(live, (c) => {
      const v = c.val();
      if (skipFirst) { skipFirst = false; if (now() - v.at > 5000) return; }
      const m = lobbyMsg(c.key, v); lobby.push(m); emitLocal('chat:lobby', m);
    });
  }).catch(() => { lobby = []; resolveLobby(); });
  // Presence for this tab.
  F.onValue(F.ref(rt, '.info/connected'), (s) => { if (s.val()) { setPresence(); emitLocal('connect'); } });
  addEventListener('beforeunload', () => { connRef && F.remove(connRef); visitorRef && F.remove(visitorRef); });
  startUser();
}

function setPresence() {
  if (me) {
    if (visitorRef) { F.remove(visitorRef); visitorRef = null; }
    if (!connRef || !connRef.toString().includes(`/online/${me.uid}/`)) { connRef && F.remove(connRef); connRef = F.push(F.ref(rt, `online/${me.uid}`)); }
    F.onDisconnect(connRef).remove();
    F.set(connRef, { at: F.rtdbTimestamp(), game: myGame, u: snap(me) });
  } else {
    if (connRef) { F.remove(connRef); connRef = null; }
    if (!visitorRef) visitorRef = F.ref(rt, 'visitors/' + Math.random().toString(36).slice(2) + Date.now().toString(36));
    F.onDisconnect(visitorRef).remove();
    F.set(visitorRef, true);
  }
}

// Listeners that belong to the signed-in player.
const incoming = new Map(); // inviteId -> { from, ... }
const outgoing = new Map(); // inviteId -> { to, timer, u }
function startUser() {
  stopUser();
  if (!me) { inboxReady = Promise.resolve(); inbox = {}; return; }
  const uid = me.uid, opened = now();
  inboxReady = new Promise((r) => { resolveInbox = r; });
  let prevInbox = null;
  userOffs.push(F.onValue(F.ref(rt, `inbox/${uid}`), (s) => {
    const next = s.val() || {};
    if (prevInbox) for (const [other, c] of Object.entries(next)) {
      const old = prevInbox[other];
      if (!c.mine && (!old || c.at > old.at)) emitLocal('chat:dm', { id: 'i' + c.at, body: c.last, at: c.at, from: pub(other, c.u), to: pub(uid, me) });
    }
    inbox = next; prevInbox = next; resolveInbox();
  }));
  userOffs.push(F.onChildAdded(F.ref(rt, `notify/${uid}`), (c) => {
    const v = c.val(); F.remove(c.ref).catch(() => {});
    if (v.at > opened - 60e3) emitLocal('notify', { kind: v.kind, user: pub(v.from, v.u), text: v.text });
  }));
  userOffs.push(F.onChildAdded(F.ref(rt, `invites/${uid}`), (c) => {
    const v = c.val();
    if (now() - v.at > INVITE_MS) { F.remove(c.ref).catch(() => {}); return; }
    incoming.set(c.key, v);
    emitLocal('invite', { id: c.key, game: v.game, at: v.at, expiresAt: v.at + INVITE_MS - serverOffset, from: pub(v.from, v.u) });
  }));
  userOffs.push(F.onChildRemoved(F.ref(rt, `invites/${uid}`), (c) => { if (incoming.delete(c.key)) emitLocal('invite:update', { id: c.key, state: 'cancelled' }); }));
  userOffs.push(F.onChildAdded(F.ref(rt, `replies/${uid}`), (c) => {
    const v = c.val(); F.remove(c.ref).catch(() => {});
    const out = outgoing.get(c.key); if (!out) return;
    clearTimeout(out.timer); outgoing.delete(c.key);
    const by = pub(v.by.id, v.by);
    emitLocal('invite:update', { id: c.key, state: v.state, by });
    if (v.state === 'accepted') startMatch({ id: v.match, game: v.game, seed: v.seed, role: 'host', opponent: by, oppId: v.by.id });
  }));
}
function stopUser() {
  userOffs.forEach((f) => f()); userOffs = [];
  incoming.clear(); for (const o of outgoing.values()) clearTimeout(o.timer); outgoing.clear();
  endMatchWatch();
}
function restart() { setPresence(); startUser(); announce(); }

// Matches
let match = null, matchOffs = [];
function startMatch(m) {
  endMatchWatch();
  match = m;
  const base = `matches/${m.id}`;
  F.onDisconnect(F.ref(rt, `${base}/left/${me.uid}`)).set(true);
  const sent = {};
  matchOffs.push(F.onValue(F.ref(rt, `${base}/relay/${m.oppId}`), (s) => {
    const v = s.val() || {}; const diff = {};
    for (const [k, x] of Object.entries(v)) { const j = JSON.stringify(x); if (sent[k] !== j) { sent[k] = j; diff[k] = x; } }
    if (Object.keys(diff).length) emitLocal('match:relay', { id: m.id, data: diff });
  }));
  const ended = (reason) => { if (match?.id !== m.id) return; emitLocal('match:end', { id: m.id, reason, by: m.opponent }); endMatchWatch(); };
  matchOffs.push(F.onValue(F.ref(rt, `${base}/left/${m.oppId}`), (s) => { if (s.val()) ended('left'); }));
  let seen = false;
  matchOffs.push(F.onValue(F.ref(rt, `online/${m.oppId}`), (s) => { if (s.exists()) seen = true; else if (seen) ended('offline'); }));
  const { oppId, ...out } = m;
  emitLocal('match:start', out);
}
function endMatchWatch() { matchOffs.forEach((f) => f()); matchOffs = []; if (match && me) F.onDisconnect(F.ref(rt, `matches/${match.id}/left/${me.uid}`)).cancel(); match = null; }

async function handleEmit(ev, data = {}, ack = () => {}) {
  try {
    if (ev === 'status') { myGame = data.game || null; if (connRef && me) F.update(connRef, { game: myGame }); return; }
    if (ev === 'chat:lobby') return ack(await sendLobby(data));
    if (ev === 'chat:dm') return ack(await sendDM(data));
    if (ev === 'invite:send') {
      if (!me) return ack({ error: 'Sign in to invite players.' });
      if (!GAMES.some((g) => g.id === data.game)) return ack({ error: 'Unknown game.' });
      const uid = await uidOf(data.to);
      if (!uid || uid === me.uid) return ack({ error: 'Pick another player.' });
      if (!onlineMap[uid]) return ack({ error: 'That player is offline right now.' });
      const r = F.push(F.ref(rt, `invites/${uid}`));
      await F.set(r, { from: me.uid, game: data.game, at: F.rtdbTimestamp(), u: snap(me) });
      const u = onlineMap[uid].u;
      const timer = setTimeout(() => { if (outgoing.delete(r.key)) { F.remove(r).catch(() => {}); emitLocal('invite:update', { id: r.key, state: 'expired', by: pub(uid, u) }); } }, INVITE_MS);
      outgoing.set(r.key, { to: uid, timer });
      return ack({ ok: true, id: r.key });
    }
    if (ev === 'invite:cancel') { const o = outgoing.get(data.id); if (o) { clearTimeout(o.timer); outgoing.delete(data.id); await F.remove(F.ref(rt, `invites/${o.to}/${data.id}`)); } return; }
    if (ev === 'invite:respond') {
      const inv = incoming.get(data.id);
      if (!inv || now() - inv.at > INVITE_MS) return ack({ error: 'This invite has expired.' });
      incoming.delete(data.id);
      const by = { id: me.uid, ...snap(me) };
      if (!data.accept) {
        await F.set(F.ref(rt, `replies/${inv.from}/${data.id}`), { state: 'declined', by });
        await F.remove(F.ref(rt, `invites/${me.uid}/${data.id}`));
        return ack({ ok: true });
      }
      if (!onlineMap[inv.from]) { F.remove(F.ref(rt, `invites/${me.uid}/${data.id}`)); return ack({ error: `${inv.u.displayName} went offline.` }); }
      const mref = F.push(F.ref(rt, 'matches'));
      const seed = 1 + Math.floor(Math.random() * 2147483646);
      await F.set(mref, { game: inv.game, seed, host: inv.from, guest: me.uid, at: F.rtdbTimestamp() });
      await F.set(F.ref(rt, `replies/${inv.from}/${data.id}`), { state: 'accepted', by, match: mref.key, game: inv.game, seed });
      await F.remove(F.ref(rt, `invites/${me.uid}/${data.id}`));
      ack({ ok: true });
      startMatch({ id: mref.key, game: inv.game, seed, role: 'guest', opponent: pub(inv.from, inv.u), oppId: inv.from });
      return;
    }
    if (ev === 'match:relay') { if (match?.id === data.id && me) await F.update(F.ref(rt, `matches/${data.id}/relay/${me.uid}`), JSON.parse(JSON.stringify(data.data))); return; }
    if (ev === 'match:leave') { if (match?.id === data.id && me) { await F.set(F.ref(rt, `matches/${data.id}/left/${me.uid}`), true); endMatchWatch(); } return; }
  } catch (e) { console.warn(ev, e); ack({ error: e.message || 'Something went wrong.' }); }
}

export const socket = {
  on(ev, fn) { if (!listeners.has(ev)) listeners.set(ev, new Set()); listeners.get(ev).add(fn); return this; },
  removeAllListeners() { listeners.clear(); },
  emit(ev, data, ack) { ready().then(() => handleEmit(ev, data, ack)); },
  // Replays the current picture to a freshly attached page.
  sync() { announce(); },
};

// ------------------------------------------------------------------ REST-style routing
export async function api(path, opts = {}) {
  await ready();
  const method = opts.method || 'GET', body = opts.body || {};
  const url = new URL(path, 'http://x'); const p = url.pathname, q = url.searchParams;
  let m;
  if (p === '/auth/register') return register(body);
  if (p === '/auth/login') return login(body);
  if (p === '/auth/guest') return guest();
  if (p === '/auth/upgrade') return upgrade(body);
  if (p === '/auth/logout') return logout();
  if (p === '/me') {
    if (!me) fail('Please sign in first.', 401);
    if (method === 'PATCH') return updateMe(body);
    await refreshMe();
    return { user: { ...pub(me.uid, me), ...statsOf(me) }, avatars: AVATARS, colors: COLORS };
  }
  if (p === '/games') return getGames();
  if (p === '/stats') return getStats();
  if (p === '/highlights') return getHighlights();
  if (p === '/leaderboard') return getLeaderboard(q);
  if (p === '/activity') return getActivity();
  if (p === '/scores') return submitScore(body);
  if (p === '/users') return listUsers(q);
  if (p === '/online') return listOnline();
  if ((m = p.match(/^\/users\/([^/]+)\/(followers|following)$/))) return followList(decodeURIComponent(m[1]), m[2]);
  if ((m = p.match(/^\/users\/([^/]+)\/follow$/))) return follow(decodeURIComponent(m[1]), method !== 'DELETE');
  if ((m = p.match(/^\/users\/([^/]+)$/))) return getUser(decodeURIComponent(m[1]));
  if (p === '/chat/lobby') return lobbyHistory();
  if (p === '/chat/conversations') return conversations();
  if (p === '/chat/unread') return unread();
  if ((m = p.match(/^\/chat\/dm\/([^/]+)\/read$/))) return markRead(decodeURIComponent(m[1]));
  if ((m = p.match(/^\/chat\/dm\/([^/]+)$/))) return dmHistory(decodeURIComponent(m[1]));
  fail('Not found.', 404);
}
export const signedIn = () => !!me;
export const currentUser = () => (me ? { ...pub(me.uid, me), ...statsOf(me) } : null);
