const http = require('node:http');
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const { Server } = require('socket.io');
const store = require('./db');
const GAMES = require('./games');

const PORT = +process.env.PORT || 3000;
const GAME_IDS = new Set(GAMES.map((g) => g.id));
const AVATARS = ['🦁', '🐯', '🦊', '🐺', '🦅', '🐉', '🦂', '🐼', '🦄', '🐙', '👾', '🤖', '🥷', '🧙', '🦸', '💀', '👑', '⚡', '🔥', '🌙'];
const COLORS = ['#ff8a1f', '#4fd8ff', '#7a3cff', '#ff3d7f', '#2fe37b', '#ffd23f', '#ff5a36', '#3d7bff'];

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));

// ------------------------------------------------------------------ helpers
const now = () => Date.now();
const pick = (a) => a[crypto.randomInt(a.length)];
const err = (res, code, message) => res.status(code).json({ error: message });

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
function checkPassword(pw, stored) {
  if (!stored) return false;
  const [salt, hash] = stored.split(':');
  const a = Buffer.from(hash, 'hex');
  const b = crypto.scryptSync(pw, salt, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function newSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  store.run('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)', token, userId, now());
  return token;
}
function userByToken(token) {
  if (!token || typeof token !== 'string') return null;
  return store.get('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?', token) || null;
}
const USERNAME_RE = /^[a-zA-Z0-9_]{3,20}$/;
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);

// Start of today / this month in the server's time zone (set TZ, e.g. TZ=Asia/Kolkata).
function periodStart(period) {
  const d = new Date();
  if (period === 'day') { d.setHours(0, 0, 0, 0); return d.getTime(); }
  if (period === 'week') { d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); }
  if (period === 'month') { d.setHours(0, 0, 0, 0); d.setDate(1); return d.getTime(); }
  return 0;
}

// Public view of a user; never includes the password hash.
function pub(u) {
  if (!u) return null;
  const p = presence.get(u.id);
  return {
    id: u.id, username: u.username, displayName: u.display_name, avatar: u.avatar, color: u.color,
    bio: u.bio, isGuest: !!u.is_guest, createdAt: u.created_at,
    online: !!p, status: p ? (p.game ? 'playing' : 'online') : 'offline', game: p?.game || null,
  };
}

function auth(required = true) {
  return (req, res, next) => {
    const h = req.get('authorization') || '';
    req.user = userByToken(h.startsWith('Bearer ') ? h.slice(7) : null);
    if (required && !req.user) return err(res, 401, 'Please sign in first.');
    next();
  };
}

// Very small in-memory rate limiter: `n` hits per `ms` per key.
const hits = new Map();
function limited(key, n, ms) {
  const t = now(); const arr = (hits.get(key) || []).filter((x) => t - x < ms);
  arr.push(t); hits.set(key, arr);
  return arr.length > n;
}
setInterval(() => { const t = now(); for (const [k, a] of hits) if (!a.some((x) => t - x < 3600e3)) hits.delete(k); }, 600e3).unref();

function createUser({ username, displayName, password, guest }) {
  const t = now();
  const r = store.run(
    'INSERT INTO users (username, display_name, pass_hash, avatar, color, is_guest, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    username, displayName || username, password ? hashPassword(password) : null, pick(AVATARS), pick(COLORS), guest ? 1 : 0, t, t,
  );
  return store.get('SELECT * FROM users WHERE id = ?', Number(r.lastInsertRowid));
}

// ------------------------------------------------------------------ auth routes
app.post('/api/auth/register', (req, res) => {
  if (limited('reg:' + req.ip, 10, 3600e3)) return err(res, 429, 'Too many sign-ups from this network. Try again later.');
  const username = clean(req.body.username, 20), password = String(req.body.password || '');
  if (!USERNAME_RE.test(username)) return err(res, 400, 'Username must be 3–20 letters, numbers or _.');
  if (password.length < 6) return err(res, 400, 'Password must be at least 6 characters.');
  if (store.get('SELECT 1 FROM users WHERE username = ?', username)) return err(res, 409, 'That username is taken.');
  const u = createUser({ username, displayName: clean(req.body.displayName, 24) || username, password });
  res.json({ token: newSession(u.id), user: pub(u) });
});

app.post('/api/auth/login', (req, res) => {
  if (limited('login:' + req.ip, 20, 600e3)) return err(res, 429, 'Too many attempts. Wait a few minutes.');
  const u = store.get('SELECT * FROM users WHERE username = ?', clean(req.body.username, 20));
  if (!u || !checkPassword(String(req.body.password || ''), u.pass_hash)) return err(res, 401, 'Wrong username or password.');
  res.json({ token: newSession(u.id), user: pub(u) });
});

app.post('/api/auth/guest', (req, res) => {
  if (limited('guest:' + req.ip, 20, 3600e3)) return err(res, 429, 'Too many guest accounts from this network.');
  let username;
  do username = 'Guest' + crypto.randomInt(10000, 99999); while (store.get('SELECT 1 FROM users WHERE username = ?', username));
  const u = createUser({ username, guest: true });
  res.json({ token: newSession(u.id), user: pub(u) });
});

// A guest keeps their scores and follows when they pick a real name and password.
app.post('/api/auth/upgrade', auth(), (req, res) => {
  if (!req.user.is_guest) return err(res, 400, 'Your account already has a password.');
  const username = clean(req.body.username, 20), password = String(req.body.password || '');
  if (!USERNAME_RE.test(username)) return err(res, 400, 'Username must be 3–20 letters, numbers or _.');
  if (password.length < 6) return err(res, 400, 'Password must be at least 6 characters.');
  const taken = store.get('SELECT id FROM users WHERE username = ?', username);
  if (taken && taken.id !== req.user.id) return err(res, 409, 'That username is taken.');
  const dn = req.user.display_name.startsWith('Guest') ? username : req.user.display_name;
  store.run('UPDATE users SET username = ?, display_name = ?, pass_hash = ?, is_guest = 0 WHERE id = ?', username, dn, hashPassword(password), req.user.id);
  const u = store.get('SELECT * FROM users WHERE id = ?', req.user.id);
  refreshPresence(u);
  res.json({ user: pub(u) });
});

app.post('/api/auth/logout', auth(), (req, res) => {
  store.run('DELETE FROM sessions WHERE token = ?', req.get('authorization').slice(7));
  res.json({ ok: true });
});

app.get('/api/me', auth(), (req, res) => res.json({ user: { ...pub(req.user), ...userStats(req.user.id) }, avatars: AVATARS, colors: COLORS }));

app.patch('/api/me', auth(), (req, res) => {
  const u = req.user;
  const displayName = req.body.displayName !== undefined ? clean(req.body.displayName, 24) || u.display_name : u.display_name;
  const avatar = AVATARS.includes(req.body.avatar) ? req.body.avatar : u.avatar;
  const color = COLORS.includes(req.body.color) ? req.body.color : u.color;
  const bio = req.body.bio !== undefined ? clean(req.body.bio, 160) : u.bio;
  store.run('UPDATE users SET display_name = ?, avatar = ?, color = ?, bio = ? WHERE id = ?', displayName, avatar, color, bio, u.id);
  const nu = store.get('SELECT * FROM users WHERE id = ?', u.id);
  refreshPresence(nu);
  res.json({ user: pub(nu) });
});

// ------------------------------------------------------------------ games & stats
app.get('/api/games', (req, res) => {
  const day = periodStart('day');
  res.json({
    games: GAMES.map(({ maxScore, ...g }) => {
      const s = store.get('SELECT COUNT(*) AS plays, COUNT(DISTINCT user_id) AS players, COALESCE(MAX(score),0) AS best FROM scores WHERE game = ?', g.id);
      const today = store.get('SELECT COUNT(*) AS n FROM scores WHERE game = ? AND created_at >= ?', g.id, day).n;
      let playing = 0; for (const p of presence.values()) if (p.game === g.id) playing++;
      return { ...g, plays: s.plays, players: s.players, best: s.best, playsToday: today, playingNow: playing };
    }),
  });
});

function siteStats() {
  const s = store.get('SELECT COUNT(*) AS plays, COALESCE(SUM(score),0) AS total FROM scores');
  return {
    online: onlineCount(),
    onlinePlayers: presence.size,
    players: store.get('SELECT COUNT(*) AS n FROM users').n,
    plays: s.plays,
    totalScore: s.total,
    playsToday: store.get('SELECT COUNT(*) AS n FROM scores WHERE created_at >= ?', periodStart('day')).n,
  };
}
app.get('/api/stats', (req, res) => res.json(siteStats()));

function topPlayer(since) {
  const r = store.get(
    `SELECT user_id, SUM(score) AS total, COUNT(*) AS plays, MAX(score) AS best FROM scores WHERE created_at >= ?
     GROUP BY user_id ORDER BY total DESC, best DESC LIMIT 1`, since);
  if (!r) return null;
  const fav = store.get('SELECT game, COUNT(*) AS n FROM scores WHERE user_id = ? AND created_at >= ? GROUP BY game ORDER BY n DESC LIMIT 1', r.user_id, since);
  return { user: pub(store.get('SELECT * FROM users WHERE id = ?', r.user_id)), total: r.total, plays: r.plays, best: r.best, game: fav?.game };
}
app.get('/api/highlights', (req, res) => {
  const champions = {};
  for (const g of GAMES) {
    const r = store.get('SELECT user_id, score, created_at FROM scores WHERE game = ? ORDER BY score DESC, created_at ASC LIMIT 1', g.id);
    champions[g.id] = r ? { user: pub(store.get('SELECT * FROM users WHERE id = ?', r.user_id)), score: r.score, at: r.created_at } : null;
  }
  res.json({ playerOfDay: topPlayer(periodStart('day')), playerOfMonth: topPlayer(periodStart('month')), champions });
});

function leaderboard(game, period, limit) {
  const since = periodStart(period);
  const rows = game === 'all'
    ? store.all(`SELECT user_id, SUM(score) AS score, COUNT(*) AS plays, SUM(won = 1) AS wins FROM scores WHERE created_at >= ?
                 GROUP BY user_id ORDER BY score DESC LIMIT ?`, since, limit)
    : store.all(`SELECT user_id, MAX(score) AS score, COUNT(*) AS plays, SUM(won = 1) AS wins FROM scores WHERE game = ? AND created_at >= ?
                 GROUP BY user_id ORDER BY score DESC LIMIT ?`, game, since, limit);
  return rows.map((r, i) => ({ rank: i + 1, user: pub(store.get('SELECT * FROM users WHERE id = ?', r.user_id)), score: r.score, plays: r.plays, wins: r.wins || 0 }));
}
app.get('/api/leaderboard', (req, res) => {
  const game = GAME_IDS.has(req.query.game) ? req.query.game : 'all';
  const period = ['day', 'week', 'month', 'all'].includes(req.query.period) ? req.query.period : 'all';
  const limit = Math.min(Math.max(+req.query.limit || 25, 1), 100);
  res.json({ game, period, rows: leaderboard(game, period, limit) });
});

app.get('/api/activity', (req, res) => {
  const rows = store.all('SELECT * FROM scores ORDER BY id DESC LIMIT 20');
  res.json({ items: rows.map((r) => ({ id: r.id, game: r.game, score: r.score, mode: r.mode, won: r.won, at: r.created_at, user: pub(store.get('SELECT * FROM users WHERE id = ?', r.user_id)) })) });
});

app.post('/api/scores', auth(), (req, res) => {
  const game = req.body.game;
  const def = GAMES.find((g) => g.id === game);
  if (!def) return err(res, 400, 'Unknown game.');
  const score = Math.floor(+req.body.score);
  if (!Number.isFinite(score) || score < 0 || score > def.maxScore) return err(res, 400, 'That score is not valid.');
  if (limited(`score:${req.user.id}:${game}`, 1, 4000)) return err(res, 429, 'Scores are coming in too fast.');
  const mode = ['solo', 'versus', 'online', 'story', 'practice'].includes(req.body.mode) ? req.body.mode : 'solo';
  const won = req.body.won === true ? 1 : req.body.won === false ? 0 : null;
  const prevBest = store.get('SELECT MAX(score) AS b FROM scores WHERE user_id = ? AND game = ?', req.user.id, game).b;
  store.run('INSERT INTO scores (user_id, game, score, mode, won, created_at) VALUES (?, ?, ?, ?, ?, ?)', req.user.id, game, score, mode, won, now());
  const rank = store.get('SELECT COUNT(*) + 1 AS r FROM (SELECT user_id, MAX(score) AS b FROM scores WHERE game = ? GROUP BY user_id) WHERE b > ?', game, score).r;
  const personalBest = prevBest == null || score > prevBest;
  io.emit('activity', { game, score, mode, won, at: now(), user: pub(req.user) });
  scheduleStats();
  res.json({ ok: true, personalBest, rank, ...userStats(req.user.id) });
});

// ------------------------------------------------------------------ users & follows
function userStats(id) {
  const s = store.get('SELECT COUNT(*) AS plays, COALESCE(SUM(score),0) AS total, SUM(won = 1) AS wins FROM scores WHERE user_id = ?', id);
  const best = {};
  for (const r of store.all('SELECT game, MAX(score) AS b, COUNT(*) AS n FROM scores WHERE user_id = ? GROUP BY game', id)) best[r.game] = { best: r.b, plays: r.n };
  return {
    plays: s.plays, totalScore: s.total, wins: s.wins || 0, best,
    followers: store.get('SELECT COUNT(*) AS n FROM follows WHERE followee_id = ?', id).n,
    following: store.get('SELECT COUNT(*) AS n FROM follows WHERE follower_id = ?', id).n,
  };
}
const followSet = (id) => new Set(store.all('SELECT followee_id FROM follows WHERE follower_id = ?', id).map((r) => r.followee_id));

app.get('/api/users', auth(false), (req, res) => {
  const term = clean(req.query.q, 20).replace(/[%_\\]/g, '');
  const rows = term
    ? store.all("SELECT * FROM users WHERE username LIKE ? OR display_name LIKE ? ORDER BY last_seen DESC LIMIT 30", `%${term}%`, `%${term}%`)
    : store.all('SELECT * FROM users WHERE is_guest = 0 ORDER BY last_seen DESC LIMIT 30');
  const mine = req.user ? followSet(req.user.id) : new Set();
  res.json({ users: rows.map((u) => ({ ...pub(u), isFollowing: mine.has(u.id), totalScore: store.get('SELECT COALESCE(SUM(score),0) AS t FROM scores WHERE user_id = ?', u.id).t })) });
});

app.get('/api/online', auth(false), (req, res) => {
  const mine = req.user ? followSet(req.user.id) : new Set();
  const users = [...presence.values()].map((p) => ({ ...pub(p.user), isFollowing: mine.has(p.user.id) }));
  users.sort((a, b) => b.isFollowing - a.isFollowing || a.displayName.localeCompare(b.displayName));
  res.json({ users, visitors: onlineCount() - presence.size });
});

app.get('/api/users/:username', auth(false), (req, res) => {
  const u = store.get('SELECT * FROM users WHERE username = ?', req.params.username);
  if (!u) return err(res, 404, 'No player with that name.');
  const recent = store.all('SELECT game, score, mode, won, created_at AS at FROM scores WHERE user_id = ? ORDER BY id DESC LIMIT 15', u.id);
  const isFollowing = req.user ? !!store.get('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?', req.user.id, u.id) : false;
  const followsYou = req.user ? !!store.get('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?', u.id, req.user.id) : false;
  res.json({ user: { ...pub(u), ...userStats(u.id), isFollowing, followsYou }, recent });
});

app.get('/api/users/:username/:list(followers|following)', auth(false), (req, res) => {
  const u = store.get('SELECT * FROM users WHERE username = ?', req.params.username);
  if (!u) return err(res, 404, 'No player with that name.');
  const rows = req.params.list === 'followers'
    ? store.all('SELECT u.* FROM follows f JOIN users u ON u.id = f.follower_id WHERE f.followee_id = ? ORDER BY f.created_at DESC LIMIT 200', u.id)
    : store.all('SELECT u.* FROM follows f JOIN users u ON u.id = f.followee_id WHERE f.follower_id = ? ORDER BY f.created_at DESC LIMIT 200', u.id);
  const mine = req.user ? followSet(req.user.id) : new Set();
  res.json({ users: rows.map((x) => ({ ...pub(x), isFollowing: mine.has(x.id) })) });
});

app.post('/api/users/:username/follow', auth(), (req, res) => {
  const u = store.get('SELECT * FROM users WHERE username = ?', req.params.username);
  if (!u) return err(res, 404, 'No player with that name.');
  if (u.id === req.user.id) return err(res, 400, "You can't follow yourself.");
  const r = store.run('INSERT OR IGNORE INTO follows (follower_id, followee_id, created_at) VALUES (?, ?, ?)', req.user.id, u.id, now());
  if (r.changes) toUser(u.id, 'notify', { kind: 'follow', user: pub(req.user), text: `${req.user.display_name} started following you` });
  res.json({ ok: true, followers: userStats(u.id).followers });
});
app.delete('/api/users/:username/follow', auth(), (req, res) => {
  const u = store.get('SELECT * FROM users WHERE username = ?', req.params.username);
  if (!u) return err(res, 404, 'No player with that name.');
  store.run('DELETE FROM follows WHERE follower_id = ? AND followee_id = ?', req.user.id, u.id);
  res.json({ ok: true, followers: userStats(u.id).followers });
});

// ------------------------------------------------------------------ chat history
function msgOut(m) {
  return { id: m.id, body: m.body, at: m.created_at, toId: m.to_id, from: pub(store.get('SELECT * FROM users WHERE id = ?', m.from_id)) };
}
app.get('/api/chat/lobby', (req, res) => {
  const rows = store.all('SELECT * FROM messages WHERE to_id IS NULL ORDER BY id DESC LIMIT 60').reverse();
  res.json({ messages: rows.map(msgOut) });
});
app.get('/api/chat/conversations', auth(), (req, res) => {
  const me = req.user.id;
  const rows = store.all(
    `SELECT CASE WHEN from_id = ? THEN to_id ELSE from_id END AS other, MAX(id) AS last,
            SUM(CASE WHEN to_id = ? AND read = 0 THEN 1 ELSE 0 END) AS unread
     FROM messages WHERE to_id IS NOT NULL AND (from_id = ? OR to_id = ?) GROUP BY other ORDER BY last DESC LIMIT 50`, me, me, me, me);
  res.json({
    conversations: rows.map((r) => {
      const m = store.get('SELECT * FROM messages WHERE id = ?', r.last);
      return { user: pub(store.get('SELECT * FROM users WHERE id = ?', r.other)), last: { body: m.body, at: m.created_at, mine: m.from_id === me }, unread: r.unread };
    }),
  });
});
app.get('/api/chat/dm/:username', auth(), (req, res) => {
  const o = store.get('SELECT * FROM users WHERE username = ?', req.params.username);
  if (!o) return err(res, 404, 'No player with that name.');
  const rows = store.all(
    'SELECT * FROM messages WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?) ORDER BY id DESC LIMIT 100',
    req.user.id, o.id, o.id, req.user.id).reverse();
  store.run('UPDATE messages SET read = 1 WHERE from_id = ? AND to_id = ? AND read = 0', o.id, req.user.id);
  res.json({ user: pub(o), messages: rows.map(msgOut) });
});
app.post('/api/chat/dm/:username/read', auth(), (req, res) => {
  const o = store.get('SELECT id FROM users WHERE username = ?', req.params.username);
  if (o) store.run('UPDATE messages SET read = 1 WHERE from_id = ? AND to_id = ? AND read = 0', o.id, req.user.id);
  res.json({ ok: true });
});
app.get('/api/chat/unread', auth(), (req, res) => {
  res.json({ unread: store.get('SELECT COUNT(*) AS n FROM messages WHERE to_id = ? AND read = 0', req.user.id).n });
});

app.use('/api', (req, res) => err(res, 404, 'Not found.'));

// ------------------------------------------------------------------ static site
const pub_dir = path.join(__dirname, '..', 'public');
app.use(express.static(pub_dir, {
  setHeaders(res, p) { if (/\.(html|js|css)$/.test(p)) res.setHeader('Cache-Control', 'no-cache'); },
}));
app.get(/^\/(?!games\/|img\/|css\/|js\/).*/, (req, res) => res.sendFile(path.join(pub_dir, 'index.html')));

// ------------------------------------------------------------------ realtime
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 64e3 });

const presence = new Map(); // userId -> { user, sockets: Set<socketId>, game }
const invites = new Map(); // inviteId -> { id, from, to, game, at }
const matches = new Map(); // matchId -> { id, game, players: [hostId, guestId], seed, at }

const onlineCount = () => presence.size + [...io.of('/').sockets.values()].filter((s) => !s.data.user).length;
const toUser = (id, ev, data) => io.to('u:' + id).emit(ev, data);

let statsTimer = null;
function scheduleStats() {
  if (statsTimer) return;
  statsTimer = setTimeout(() => {
    statsTimer = null;
    io.emit('stats', siteStats());
    io.emit('presence', presenceOut());
  }, 400);
}
function presenceOut() { return { users: [...presence.values()].map((p) => pub(p.user)), visitors: onlineCount() - presence.size }; }
function refreshPresence(u) { const p = presence.get(u.id); if (p) { p.user = u; scheduleStats(); } }

io.use((socket, next) => {
  socket.data.user = userByToken(socket.handshake.auth?.token);
  next();
});

io.on('connection', (socket) => {
  const u = socket.data.user;
  if (u) {
    socket.join('u:' + u.id);
    let p = presence.get(u.id);
    if (!p) { p = { user: u, sockets: new Set(), game: null }; presence.set(u.id, p); }
    p.sockets.add(socket.id);
    store.run('UPDATE users SET last_seen = ? WHERE id = ?', now(), u.id);
    // Tell this player about invites still waiting for them.
    for (const inv of invites.values()) if (inv.to === u.id) socket.emit('invite', inviteOut(inv));
  }
  // The newcomer gets the current picture at once; everyone else gets it batched.
  socket.emit('stats', siteStats());
  socket.emit('presence', presenceOut());
  scheduleStats();

  const me = () => socket.data.user;
  const spam = (k, n, ms) => limited(`${k}:${me()?.id || socket.id}`, n, ms);

  socket.on('status', ({ game } = {}) => {
    const p = me() && presence.get(me().id); if (!p) return;
    p.game = GAME_IDS.has(game) ? game : null;
    scheduleStats();
  });

  socket.on('chat:lobby', (body, ack) => {
    if (!me()) return ack?.({ error: 'Sign in to chat.' });
    body = clean(body, 500); if (!body) return;
    if (spam('chat', 8, 10e3)) return ack?.({ error: 'Slow down a little.' });
    const r = store.run('INSERT INTO messages (from_id, to_id, body, created_at) VALUES (?, NULL, ?, ?)', me().id, body, now());
    io.emit('chat:lobby', msgOut(store.get('SELECT * FROM messages WHERE id = ?', Number(r.lastInsertRowid))));
    ack?.({ ok: true });
  });

  socket.on('chat:dm', ({ to, body } = {}, ack) => {
    if (!me()) return ack?.({ error: 'Sign in to chat.' });
    const o = store.get('SELECT * FROM users WHERE username = ?', String(to || ''));
    if (!o) return ack?.({ error: 'No player with that name.' });
    body = clean(body, 1000); if (!body) return;
    if (spam('dm', 12, 10e3)) return ack?.({ error: 'Slow down a little.' });
    const r = store.run('INSERT INTO messages (from_id, to_id, body, created_at) VALUES (?, ?, ?, ?)', me().id, o.id, body, now());
    const m = msgOut(store.get('SELECT * FROM messages WHERE id = ?', Number(r.lastInsertRowid)));
    m.to = pub(o);
    toUser(o.id, 'chat:dm', m); if (o.id !== me().id) toUser(me().id, 'chat:dm', m);
    ack?.({ ok: true, message: m });
  });

  // Invites: A invites B to a game; if B accepts, both get match:start.
  socket.on('invite:send', ({ to, game } = {}, ack) => {
    if (!me()) return ack?.({ error: 'Sign in to invite players.' });
    if (!GAME_IDS.has(game)) return ack?.({ error: 'Unknown game.' });
    const o = store.get('SELECT * FROM users WHERE username = ?', String(to || ''));
    if (!o || o.id === me().id) return ack?.({ error: 'Pick another player.' });
    if (!presence.has(o.id)) return ack?.({ error: `${o.display_name} is offline right now.` });
    if (spam('invite', 6, 30e3)) return ack?.({ error: 'Too many invites. Wait a moment.' });
    for (const [id, i] of invites) if (i.from === me().id && i.to === o.id) invites.delete(id);
    const inv = { id: crypto.randomUUID(), from: me().id, to: o.id, game, at: now() };
    invites.set(inv.id, inv);
    toUser(o.id, 'invite', inviteOut(inv));
    setTimeout(() => {
      if (invites.get(inv.id) === inv) { invites.delete(inv.id); toUser(inv.from, 'invite:update', { id: inv.id, state: 'expired', by: pub(o) }); toUser(inv.to, 'invite:update', { id: inv.id, state: 'expired' }); }
    }, 60e3);
    ack?.({ ok: true, id: inv.id });
  });

  socket.on('invite:cancel', ({ id } = {}) => {
    const inv = invites.get(id); if (!inv || inv.from !== me()?.id) return;
    invites.delete(id); toUser(inv.to, 'invite:update', { id, state: 'cancelled' });
  });

  socket.on('invite:respond', ({ id, accept } = {}, ack) => {
    const inv = invites.get(id);
    if (!inv || inv.to !== me()?.id) return ack?.({ error: 'This invite has expired.' });
    invites.delete(id);
    const from = store.get('SELECT * FROM users WHERE id = ?', inv.from);
    if (!accept) { toUser(inv.from, 'invite:update', { id, state: 'declined', by: pub(me()) }); return ack?.({ ok: true }); }
    if (!presence.has(inv.from)) return ack?.({ error: `${from.display_name} went offline.` });
    const m = { id: crypto.randomUUID(), game: inv.game, players: [inv.from, inv.to], seed: crypto.randomInt(1, 2 ** 31), at: now() };
    matches.set(m.id, m);
    toUser(inv.from, 'invite:update', { id, state: 'accepted', by: pub(me()) });
    toUser(inv.from, 'match:start', { id: m.id, game: m.game, seed: m.seed, role: 'host', opponent: pub(me()) });
    toUser(inv.to, 'match:start', { id: m.id, game: m.game, seed: m.seed, role: 'guest', opponent: pub(from) });
    ack?.({ ok: true });
  });

  // Relays game data between the two players of a match (room codes, live scores).
  socket.on('match:relay', ({ id, data } = {}) => {
    const m = matches.get(id); if (!m || !me() || !m.players.includes(me().id)) return;
    if (spam('relay', 40, 5e3)) return;
    const other = m.players.find((x) => x !== me().id);
    toUser(other, 'match:relay', { id, data });
  });
  socket.on('match:leave', ({ id } = {}) => {
    const m = matches.get(id); if (!m || !me() || !m.players.includes(me().id)) return;
    matches.delete(id);
    toUser(m.players.find((x) => x !== me().id), 'match:end', { id, reason: 'left', by: pub(me()) });
  });

  socket.on('disconnect', () => {
    const user = me();
    if (user) {
      const p = presence.get(user.id);
      if (p) {
        p.sockets.delete(socket.id);
        if (!p.sockets.size) {
          presence.delete(user.id);
          store.run('UPDATE users SET last_seen = ? WHERE id = ?', now(), user.id);
          for (const [id, m] of matches) if (m.players.includes(user.id)) { matches.delete(id); toUser(m.players.find((x) => x !== user.id), 'match:end', { id, reason: 'offline', by: pub(user) }); }
        }
      }
    }
    scheduleStats();
  });
});

function inviteOut(inv) {
  return { id: inv.id, game: inv.game, at: inv.at, expiresAt: inv.at + 60e3, from: pub(store.get('SELECT * FROM users WHERE id = ?', inv.from)) };
}
setInterval(() => { const t = now(); for (const [id, m] of matches) if (t - m.at > 3 * 3600e3) matches.delete(id); }, 600e3).unref();

server.listen(PORT, () => console.log(`Gamoria running on http://localhost:${PORT}`));
