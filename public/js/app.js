// Gamoria front end: a small single-page app with no build step. Data and
// realtime events come from Firebase through ./backend.js.
import { api as backendApi, socket as backendSocket, ready as backendReady, currentUser, watchDM } from './backend.js';
import { RIVAL_MODES, RIVAL_GAMES, rivalsReady, rivalBoard, rivalScores, rivalLink, rivalById, rivalGameParams, msToNextSlot } from './rivals.js';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n) => (+n || 0).toLocaleString('en-US');
const compact = (n) => { n = +n || 0; if (n < 10000) return fmt(n); return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n); };
function ago(t) {
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.round(s / 86400)}d ago`;
  return new Date(t).toLocaleDateString();
}
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// ------------------------------------------------------------------ icons
const P = {
  home: '<path d="M3 11 12 3l9 8"/><path d="M5 9.5V21h5v-6h4v6h5V9.5"/>',
  games: '<rect x="2" y="7" width="20" height="12" rx="6"/><path d="M7 11v4M5 13h4"/><circle cx="16" cy="12" r="1" fill="currentColor"/><circle cx="18" cy="14.5" r="1" fill="currentColor"/>',
  trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0Z"/><path d="M17 5h3v2a4 4 0 0 1-4 4M7 5H4v2a4 4 0 0 0 4 4"/>',
  users: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0"/><path d="M16 4a4 4 0 0 1 0 8M22 21a7 7 0 0 0-4-6.3"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-6.4A8 8 0 1 1 21 12Z"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  play: '<path d="M7 4v16l13-8Z" fill="currentColor" stroke="none"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7Z"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9Z"/>',
  fire: '<path d="M12 22a7 7 0 0 0 7-7c0-4-3-6-4-10-2 2-3 4-3 6-1-1-2-2-2-4-2 2-5 5-5 8a7 7 0 0 0 7 7Z"/>',
  sword: '<path d="M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  send: '<path d="M22 2 11 13M22 2l-7 20-4-9-9-4Z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  back: '<path d="M15 18 9 12l6-6"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
  crown: '<path d="m3 7 4.5 4L12 4l4.5 7L21 7l-2 12H5Z"/>',
  reload: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
};
const ic = (n, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n]}</svg>`;

// ------------------------------------------------------------------ state & api
const S = {
  token: null,
  me: null, games: [], gmap: {}, stats: null, online: [], visitors: 0,
  unread: 0, notes: [], seenNotes: 0, invites: new Map(), outgoing: new Map(), match: null, pending: null,
  cleanup: null, avatars: [], colors: [],
};

async function api(path, opts = {}) {
  try { return await backendApi(path, opts); }
  catch (e) {
    if (e.status) throw e;
    console.error(path, e);
    throw Object.assign(new Error(e.code === 'permission-denied' ? 'That action was refused.' : 'Something went wrong. Check your connection and try again.'), { status: 500 });
  }
}

function setSession(token, user) {
  S.token = token; S.me = user || null;
  connectSocket();
  renderChrome();
  refreshUnread();
}

// ------------------------------------------------------------------ avatars & bits
function av(u, size = '', status = true) {
  if (!u) return `<span class="av ${size}">?</span>`;
  const st = status && u.online ? `<i class="st ${u.status === 'playing' ? 'playing' : ''}"></i>` : '';
  return `<span class="av ${size}" style="--c:${esc(u.color)}">${esc(u.avatar)}${st}</span>`;
}
const ulink = (u) => `/u/${encodeURIComponent(u.username)}`;
function statusLine(u) {
  if (!u.online) return '<i class="dot offline"></i> Offline';
  if (u.status === 'playing') return `<i class="dot playing"></i> Playing ${esc(S.gmap[u.game]?.name || '')}`;
  return '<i class="dot"></i> Online';
}
const gameName = (id) => S.gmap[id]?.name || id;

// ---- AI rivals (computer players; always badged as AI, see rivals.js)
const aiBadge = '<span class="ai-badge" title="Computer player">AI</span>';
const rivalSub = (r) => `${esc(r.tier.name)} · ${esc(r.city)}`;
function rivalRow(r, { mode = r.mode, score = null, rank = null, badge = true } = {}) {
  const m = RIVAL_MODES[mode];
  return `<div class="urow ai">${rank ? `<span class="rk r${rank}">${rank}</span>` : ''}${av(r, 'sm', false)}<div class="nm"><b>${esc(r.displayName)}${badge ? ` ${aiBadge}` : ''}</b><span>${score != null ? rivalSub(r) : `${m.icon} Ready for ${esc(m.label)} · ${esc(r.tier.name)}`}</span></div>${score != null ? `<span class="sc">${compact(score)}<small>pts</small></span>` : `<a class="btn sm primary" href="${rivalLink(r, mode)}" aria-label="Play ${esc(r.displayName)} (AI) at ${esc(m.label)}">${ic('play')} Play</a>`}</div>`;
}
function rivalCard(r) {
  const modes = Object.entries(RIVAL_MODES).filter(([, m]) => S.gmap[m.game]);
  return `<div class="pcard ai">${av(r, 'lg', false)}<b>${esc(r.displayName)} ${aiBadge}</b><span class="handle">${rivalSub(r)}</span><span class="st-line">${RIVAL_MODES[r.mode].icon} Ready for ${esc(RIVAL_MODES[r.mode].label)}</span>
    <div class="acts" style="flex-wrap:wrap;justify-content:center">${modes.map(([k, m]) => `<a class="btn sm ${k === r.mode ? 'primary' : ''}" href="${rivalLink(r, k)}">${m.icon} ${esc(m.label)}</a>`).join('')}</div></div>`;
}
const RIVAL_NOTE = 'AI rivals are computer players. Play one any time: your score counts like any game against the computer. They never appear on the real leaderboards.';

function toast(text, kind = '', emoji = '', ms = 3800) {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = `${emoji ? `<span class="em">${emoji}</span>` : ''}<div>${text}</div>`;
  $('#toasts').append(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 260); }, ms);
  return el;
}

function modal(html, cls = '') {
  closeModal();
  const back = document.createElement('div');
  back.className = 'modal-back'; back.id = 'modalBack';
  back.innerHTML = `<div class="modal ${cls}" role="dialog" aria-modal="true"><button class="icon-btn x" data-act="close-modal" aria-label="Close">${ic('x')}</button>${html}</div>`;
  back.addEventListener('mousedown', (e) => { if (e.target === back) closeModal(); });
  $('#modalRoot').append(back);
  setTimeout(() => $('input', back)?.focus(), 30);
  return back;
}
function closeModal() { $('#modalBack')?.remove(); }
addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; if ($('#modalBack')) closeModal(); else if (FS.on && !FS.native()) FS.exit(); closeMenus(); });

function needLogin(why) {
  if (S.me) return false;
  openAuth('login', why);
  return true;
}

// ------------------------------------------------------------------ socket
let sock = null;
function connectSocket() {
  sock = backendSocket;
  sock.removeAllListeners();
  sock.on('stats', (s) => { S.stats = s; $('#onlineCount').textContent = fmt(s.online); updateStatTiles(); });
  sock.on('presence', ({ users, visitors }) => { S.online = users; S.visitors = visitors; renderSide(); onPresence?.(); });
  sock.on('activity', (a) => onActivity?.(a));
  sock.on('chat:dm', (m) => {
    const mine = m.from.id === S.me?.id;
    if (onDM?.(m)) return;
    if (!mine) {
      S.unread++; renderBadges();
      const t = toast(`<b>${esc(m.from.displayName)}</b>: ${esc(m.body.slice(0, 80))}`, '', '💬');
      t.style.cursor = 'pointer'; t.onclick = () => go('/chat/' + encodeURIComponent(m.from.username));
    }
  });
  sock.on('notify', (n) => { addNote(n); toast(esc(n.text), 'ok', n.kind === 'follow' ? '⭐' : '🔔'); });
  sock.on('invite', showInvite);
  sock.on('invite:update', onInviteUpdate);
  sock.on('match:start', (m) => {
    S.match = m; closeModal();
    if (S.pending?.game === m.game) { S.outgoing.delete(S.pending.id); S.pending = null; }
    toast(`Match on! You vs <b>${esc(m.opponent.displayName)}</b> in ${esc(gameName(m.game))}`, 'ok', '⚔️');
    if (onMatchHere?.(m)) return;
    go(`/play/${m.game}?match=${m.id}`);
  });
  sock.on('match:relay', ({ id, data }) => { if (S.match?.id === id) onRelay?.(data); });
  sock.on('match:end', ({ id, reason, by }) => {
    if (S.match?.id !== id) return;
    toast(`${esc(by?.displayName || 'Your opponent')} ${reason === 'offline' ? 'went offline' : 'left the match'}.`, 'bad', '🚪');
    onMatchEnd?.();
  });
  sock.on('connect', () => { if (curGame) sock.emit('status', { game: curGame }); });
  sock.sync();
}
let onPresence, onActivity, onDM, onRelay, onMatchEnd, onMatchHere, onPending, curGame = null;
function setPlaying(g) { curGame = g; sock?.emit('status', { game: g }); }

function addNote(n) { S.notes.unshift({ ...n, at: Date.now() }); S.notes = S.notes.slice(0, 30); renderBadges(); }

// ------------------------------------------------------------------ invites
function showInvite(inv) {
  if (S.invites.has(inv.id)) return;
  const el = document.createElement('div');
  el.className = 'toast invite';
  const g = S.gmap[inv.game];
  el.innerHTML = `<div class="top">${av(inv.from, '', false)}<div><b>${esc(inv.from.displayName)}</b>challenges you to <b style="display:inline;color:${esc(g?.accent)}">${esc(g?.name || inv.game)}</b></div></div>
    <div class="bar"><i></i></div>
    <div class="acts"><button class="btn sm ghost" data-r="0">${ic('x')} Decline</button><button class="btn sm primary" data-r="1">${ic('sword')} Accept</button></div>`;
  const bar = $('.bar i', el);
  const tick = () => { const left = (inv.expiresAt - Date.now()) / 60e3; bar.style.transform = `scaleX(${Math.max(0, left)})`; if (left <= 0) done(); };
  const iv = setInterval(tick, 250); tick();
  const done = () => { clearInterval(iv); S.invites.delete(inv.id); el.classList.add('out'); setTimeout(() => el.remove(), 260); };
  $$('[data-r]', el).forEach((b) => b.onclick = () => {
    const accept = b.dataset.r === '1', wasFull = FS.on;
    // Accepting opens the game in full screen; it has to start from this tap.
    if (accept) FS.enter(g?.orientation);
    sock.emit('invite:respond', { id: inv.id, accept }, (r) => { if (r?.error) { toast(esc(r.error), 'bad'); if (accept && !wasFull && !location.pathname.startsWith('/play/')) FS.exit(); } });
    done();
  });
  warmGame(g);
  S.invites.set(inv.id, { inv, done });
  $('#toasts').append(el);
  addNote({ kind: 'invite', user: inv.from, text: `${inv.from.displayName} invited you to ${g?.name || inv.game}` });
  try { navigator.vibrate?.(120); } catch (e) {}
}
function onInviteUpdate({ id, state, by }) {
  const inc = S.invites.get(id); if (inc && (state === 'expired' || state === 'cancelled')) inc.done();
  const out = S.outgoing.get(id);
  if (!out) return;
  S.outgoing.delete(id); out.el?.remove();
  if (S.pending?.id === id && state !== 'accepted') { S.pending = null; onPending?.(); }
  if (state === 'declined') toast(`${esc(by.displayName)} declined your challenge.`, 'bad', '🙅');
  if (state === 'expired') toast(`${esc(by?.displayName || 'The player')} didn't answer in time.`, '', '⌛');
}
// Sending a challenge opens the game straight away, in full screen (this
// runs from the tap on "Send"), and waits there, so the match starts the
// moment the rival accepts, however long they take.
function sendInvite(username, game) {
  if (needLogin('Sign in to challenge other players.')) return;
  const g = S.gmap[game];
  const u = S.online.find((x) => x.username === username) || { username, displayName: username };
  cancelPending();
  closeModal();
  const p = S.pending = { game, user: u, id: null, at: Date.now() };
  warmGame(g);
  FS.enter(g?.orientation);
  go(`/play/${game}`);
  sock.emit('invite:send', { to: username, game }, (r) => {
    if (r?.error) {
      toast(esc(r.error), 'bad');
      if (S.pending === p) { S.pending = null; onPending?.(); }
      return;
    }
    if (p.cancelled) { sock.emit('invite:cancel', { id: r.id }); return; }
    p.id = r.id; S.outgoing.set(r.id, {});
    p.onSent?.();
  });
}
function cancelPending() {
  const p = S.pending; if (!p) return;
  S.pending = null; p.cancelled = true;
  if (p.id) { sock.emit('invite:cancel', { id: p.id }); S.outgoing.delete(p.id); }
}
function openInvite({ game, username } = {}) {
  if (needLogin('Sign in to challenge other players.')) return;
  const mpGames = S.games.filter((g) => g.multiplayer);
  let selGame = mpGames.some((g) => g.id === game) ? game : mpGames[0]?.id;
  const draw = (filter = '') => {
    const others = S.online.filter((u) => u.id !== S.me.id && (!username || u.username === username))
      .filter((u) => !filter || (u.displayName + u.username).toLowerCase().includes(filter.toLowerCase()));
    const people = others.map((u) => `<div class="urow">${av(u, 'sm')}<div class="nm"><b>${esc(u.displayName)}</b><span>${statusLine(u)}</span></div><button class="btn sm primary" data-invite="${esc(u.username)}">${ic('sword')} Invite</button></div>`).join('');
    // AI rivals for this game, so there is always someone to play.
    const rivals = username ? [] : rivalsReady(Date.now(), selGame).filter((r) => !filter || r.displayName.toLowerCase().includes(filter.toLowerCase())).slice(0, 6);
    const ai = rivals.length ? `<h4 class="pick-h">🤖 AI rivals ready for ${esc(gameName(selGame))}</h4>${rivals.map((r) => rivalRow(r)).join('')}<p class="ai-note">${RIVAL_NOTE}</p>` : '';
    if (others.length) return people + ai;
    return `<div class="empty-state" style="padding:14px"><div class="big">🌙</div>${username ? 'This player is offline right now.' : 'No other players are online right now. Share Gamoria with a friend, or play an AI rival.'}</div>${ai}`;
  };
  const m = modal(`<h2>Challenge a player</h2><p class="sub">Pick a game, then invite someone who is online. They get 60 seconds to accept.</p>
    <div class="game-pick">${mpGames.map((g) => `<button data-g="${g.id}" class="${g.id === selGame ? 'on' : ''}"><img src="${g.cover}" alt=""><span>${esc(g.name)}</span></button>`).join('')}</div>
    ${username ? '' : `<div class="search" style="max-width:none;margin-bottom:10px">${ic('search')}<input id="invQ" placeholder="Search online players"></div>`}
    <div class="pick-list" id="invList">${draw()}</div>`, 'wide');
  $$('[data-g]', m).forEach((b) => b.onclick = () => { selGame = b.dataset.g; $$('[data-g]', m).forEach((x) => x.classList.toggle('on', x === b)); $('#invList', m).innerHTML = draw($('#invQ', m)?.value || ''); });
  $('#invQ', m)?.addEventListener('input', (e) => { $('#invList', m).innerHTML = draw(e.target.value); });
  const prevPresence = onPresence;
  onPresence = () => { prevPresence?.(); if (m.isConnected) $('#invList', m).innerHTML = draw($('#invQ', m)?.value || ''); else onPresence = prevPresence; };
  m.addEventListener('click', (e) => { const b = e.target.closest('[data-invite]'); if (b) sendInvite(b.dataset.invite, selGame); if (e.target.closest('.urow.ai a')) closeModal(); });
}

// ------------------------------------------------------------------ auth
function openAuth(tab = 'login', why = '') {
  const m = modal(`<h2>Join the arena</h2><p class="sub">${esc(why || 'Save your scores, follow players, chat and challenge friends.')}</p>
    <div class="seg"><button data-tab="login">Sign in</button><button data-tab="register">Create account</button></div>
    <form id="authForm" autocomplete="on">
      <div class="form-err" id="authErr" hidden></div>
      <div class="field"><label for="aUser">Username</label><input id="aUser" name="username" autocomplete="username" required minlength="3" maxlength="20" pattern="[A-Za-z0-9_]+" placeholder="e.g. shadow_ninja"></div>
      <div class="field" id="dnField"><label for="aName">Display name <span style="color:var(--mute)">(optional)</span></label><input id="aName" name="displayName" maxlength="24" placeholder="How others see you"></div>
      <div class="field"><label for="aPass">Password</label><input id="aPass" name="password" type="password" required minlength="6" autocomplete="current-password"></div>
      <button class="btn primary block lg" id="authGo" type="submit"></button>
    </form>
    <div class="or">or</div>
    <button class="btn block" id="guestGo">${ic('bolt')} Play as guest</button>
    <p class="sub" style="font-size:13px;margin:10px 0 0;text-align:center">Guests can pick a name and password later and keep everything.</p>`);
  const setTab = (t) => {
    tab = t; $$('[data-tab]', m).forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
    $('#dnField', m).hidden = t !== 'register'; $('#authGo', m).textContent = t === 'register' ? 'Create account' : 'Sign in';
    $('#aPass', m).autocomplete = t === 'register' ? 'new-password' : 'current-password'; $('#authErr', m).hidden = true;
  };
  $$('[data-tab]', m).forEach((b) => b.onclick = () => setTab(b.dataset.tab));
  setTab(tab);
  const fail = (e) => { const el = $('#authErr', m); el.textContent = e.message; el.hidden = false; };
  $('#authForm', m).onsubmit = async (e) => {
    e.preventDefault();
    const body = { username: $('#aUser', m).value.trim(), password: $('#aPass', m).value, displayName: $('#aName', m).value.trim() };
    try { const r = await api('/auth/' + tab, { method: 'POST', body }); closeModal(); setSession(r.token, r.user); toast(`Welcome${tab === 'register' ? '' : ' back'}, <b>${esc(r.user.displayName)}</b>!`, 'ok', '🎮'); rerender(); }
    catch (err) { fail(err); }
  };
  $('#guestGo', m).onclick = async () => {
    try { const r = await api('/auth/guest', { method: 'POST' }); closeModal(); setSession(r.token, r.user); toast(`You're playing as <b>${esc(r.user.displayName)}</b>`, 'ok', '⚡'); rerender(); }
    catch (err) { fail(err); }
  };
}

function openUpgrade() {
  const m = modal(`<h2>Keep your progress</h2><p class="sub">Choose a username and password. Your scores, followers and chats stay with you.</p>
    <form id="upForm"><div class="form-err" id="upErr" hidden></div>
    <div class="field"><label for="uUser">Username</label><input id="uUser" required minlength="3" maxlength="20" pattern="[A-Za-z0-9_]+" autocomplete="username"></div>
    <div class="field"><label for="uPass">Password</label><input id="uPass" type="password" required minlength="6" autocomplete="new-password"></div>
    <button class="btn primary block lg">Save account</button></form>`);
  $('#upForm', m).onsubmit = async (e) => {
    e.preventDefault();
    try { const r = await api('/auth/upgrade', { method: 'POST', body: { username: $('#uUser', m).value.trim(), password: $('#uPass', m).value } }); S.me = { ...S.me, ...r.user }; closeModal(); renderChrome(); toast('Account saved!', 'ok', '✅'); rerender(); }
    catch (err) { const el = $('#upErr', m); el.textContent = err.message; el.hidden = false; }
  };
}

async function openEditProfile() {
  if (!S.avatars.length) { const r = await api('/me'); S.avatars = r.avatars; S.colors = r.colors; }
  let a = S.me.avatar, c = S.me.color;
  const m = modal(`<h2>Edit profile</h2><p class="sub">Pick how other players see you.</p>
    <div style="display:flex;justify-content:center;margin-bottom:16px" id="epPrev">${av({ ...S.me, avatar: a, color: c }, 'xl', false)}</div>
    <div class="field"><label>Avatar</label><div class="av-pick">${S.avatars.map((x) => `<button type="button" data-a="${x}" class="${x === a ? 'on' : ''}">${x}</button>`).join('')}</div></div>
    <div class="field"><label>Colour</label><div class="col-pick">${S.colors.map((x) => `<button type="button" data-c="${x}" class="${x === c ? 'on' : ''}" style="background:${x}" aria-label="Colour ${x}"></button>`).join('')}</div></div>
    <div class="field"><label for="epName">Display name</label><input id="epName" maxlength="24" value="${esc(S.me.displayName)}"></div>
    <div class="field"><label for="epBio">Bio</label><textarea id="epBio" rows="2" maxlength="160" placeholder="Main: Yoddha. ORBIX record holder.">${esc(S.me.bio)}</textarea></div>
    <button class="btn primary block lg" id="epSave">Save</button>`);
  const prev = () => { $('#epPrev', m).innerHTML = av({ ...S.me, avatar: a, color: c }, 'xl', false); };
  $$('[data-a]', m).forEach((b) => b.onclick = () => { a = b.dataset.a; $$('[data-a]', m).forEach((x) => x.classList.toggle('on', x === b)); prev(); });
  $$('[data-c]', m).forEach((b) => b.onclick = () => { c = b.dataset.c; $$('[data-c]', m).forEach((x) => x.classList.toggle('on', x === b)); prev(); });
  $('#epSave', m).onclick = async () => {
    try { const r = await api('/me', { method: 'PATCH', body: { avatar: a, color: c, displayName: $('#epName', m).value, bio: $('#epBio', m).value } }); S.me = { ...S.me, ...r.user }; closeModal(); renderChrome(); rerender(); toast('Profile updated', 'ok', '✨'); }
    catch (err) { toast(esc(err.message), 'bad'); }
  };
}

async function toggleFollow(username, btn) {
  if (needLogin('Sign in to follow players.')) return;
  const following = btn?.dataset.following === '1';
  try {
    await api(`/users/${encodeURIComponent(username)}/follow`, { method: following ? 'DELETE' : 'POST' });
    $$(`[data-follow="${CSS.escape(username)}"]`).forEach((b) => setFollowBtn(b, !following));
    if (!following) toast(`You're now following <b>${esc(username)}</b>`, 'ok', '⭐');
    if (location.pathname.startsWith('/u/')) rerender();
  } catch (err) { toast(esc(err.message), 'bad'); }
}
function followBtn(u, cls = 'sm') {
  if (S.me && u.id === S.me.id) return '';
  return `<button class="btn ${cls} ${u.isFollowing ? 'on' : ''}" data-follow="${esc(u.username)}" data-following="${u.isFollowing ? 1 : 0}">${u.isFollowing ? ic('check') + ' Following' : ic('plus') + ' Follow'}</button>`;
}
function setFollowBtn(b, on) { b.dataset.following = on ? 1 : 0; b.classList.toggle('on', on); b.innerHTML = on ? ic('check') + ' Following' : ic('plus') + ' Follow'; }

// ------------------------------------------------------------------ chrome (header, tabbar, side)
const NAV = [['/', 'home', 'Home'], ['/games', 'games', 'Games'], ['/leaderboard', 'trophy', 'Leaderboard'], ['/players', 'users', 'Players'], ['/chat', 'chat', 'Chat']];
function renderChrome() {
  const path = location.pathname;
  const on = (p) => (p === '/' ? path === '/' : path.startsWith(p) || (p === '/games' && path.startsWith('/play')));
  $('#nav').innerHTML = NAV.map(([p, i, l]) => `<a href="${p}" class="${on(p) ? 'on' : ''}">${ic(i)}<span>${l}</span>${p === '/chat' ? '<b class="badge" data-unread hidden></b>' : ''}</a>`).join('');
  $('#tabbar').innerHTML = NAV.map(([p, i, l]) => `<a href="${p}" class="${on(p) ? 'on' : ''}">${ic(i)}${p === '/leaderboard' ? 'Ranks' : l}${p === '/chat' ? '<b class="badge" data-unread hidden></b>' : ''}</a>`).join('');
  $('#bellBtn').innerHTML = ic('bell') + '<b class="badge" id="bellBadge" hidden></b>';
  $('#meSlot').innerHTML = S.me
    ? `<button class="me-btn" id="meBtn" aria-label="Your account">${av(S.me, 'sm', false)}<span>${esc(S.me.displayName)}</span></button>`
    : `<button class="btn primary sm" data-act="login">Sign in</button>`;
  renderBadges();
  // The home page shows no online count (header pill or side panel).
  // Home and Players show no online count (header pill or side panel).
  // No page shows an online count (header pill or side panel).
  document.body.classList.toggle('at-home', true);
  renderSide();
}
function renderBadges() {
  $$('[data-unread]').forEach((b) => { b.hidden = !S.unread; b.textContent = S.unread > 99 ? '99+' : S.unread; });
  const n = S.notes.length - S.seenNotes; const bb = $('#bellBadge'); if (bb) { bb.hidden = n <= 0; bb.textContent = n; }
}
async function refreshUnread() {
  if (!S.me) { S.unread = 0; return renderBadges(); }
  try { S.unread = (await api('/chat/unread')).unread; renderBadges(); } catch (e) {}
}
function closeMenus() { $$('.menu').forEach((m) => m.remove()); }
function openMeMenu() {
  closeMenus();
  const m = document.createElement('div'); m.className = 'menu';
  m.innerHTML = `<div class="hd">${av(S.me, '', false)}<div><b>${esc(S.me.displayName)}</b><span>@${esc(S.me.username)}</span></div></div><hr>
    <a href="${ulink(S.me)}">${ic('user')} My profile</a>
    <button data-act="edit-profile">${ic('edit')} Edit profile</button>
    ${S.me.isGuest ? `<button data-act="upgrade">${ic('star')} Save my account</button>` : ''}
    <a href="/chat">${ic('chat')} Messages</a><hr>
    <button data-act="logout">${ic('logout')} Sign out</button>`;
  $('#meSlot').append(m);
}
function openNotes() {
  closeMenus();
  S.seenNotes = S.notes.length; renderBadges();
  const m = document.createElement('div'); m.className = 'menu notes';
  m.innerHTML = `<div class="hd"><b>Notifications</b></div><hr>` + (S.notes.length
    ? S.notes.map((n) => `<a class="note-it" href="${n.user ? ulink(n.user) : '#'}">${n.user ? av(n.user, 'sm', false) : ''}<div class="nm">${esc(n.text)}<span>${ago(n.at)}</span></div></a>`).join('')
    : '<div class="empty-state"><div class="big">🔔</div>Follows and challenges show up here.</div>');
  $('#bellBtn').parentElement.append(m);
}

function renderSide() {
  const side = $('#side'); if (!side) return;
  const others = S.online.filter((u) => u.id !== S.me?.id).slice(0, 40);
  return renderHomeRivals(side, others);
  if (side.dataset.mode === 'home') { side.innerHTML = ''; }
  side.dataset.mode = 'full';
  const list = others.length ? others.map((u) => `<div class="urow"><a href="${ulink(u)}">${av(u, 'sm')}</a><a class="nm" href="${ulink(u)}"><b>${esc(u.displayName)}</b><span>${statusLine(u)}</span></a><button class="icon-btn" style="width:32px;height:32px" data-act="invite" data-user="${esc(u.username)}" title="Challenge ${esc(u.displayName)}" aria-label="Challenge ${esc(u.displayName)}">${ic('sword')}</button></div>`).join('')
    : `<div class="empty-state" style="padding:14px">${S.me ? 'You are the only player online.' : 'Sign in to appear online.'}</div>`;
  const existing = $('#sideOnline', side);
  if (existing) { existing.innerHTML = list; $('#sideOnlineN', side).textContent = S.online.length; renderSideRivals(); return; }
  side.innerHTML = `<section class="panel"><div class="panel-h"><h3><i class="dot pulse"></i> Online now · <span id="sideOnlineN">${S.online.length}</span></h3><a class="link" href="/players">All</a></div><div class="online-list" id="sideOnline">${list}</div></section>
    <section class="panel" style="margin-top:14px"><div class="panel-h"><h3>🤖 AI rivals · ready to play</h3><a class="link" href="/players?tab=ai">All</a></div><div class="online-list" id="sideRivals"></div><p class="ai-note">Computer players. A new line-up every 15 minutes.</p></section>`;
  renderSideRivals();
}
// Home: one Rivals panel and no count. People online come first, with a
// Challenge button; computer rivals follow, each marked 🤖.
const botMark = '<span class="bot-mark" title="Computer rival" aria-label="Computer rival">🤖</span>';
function renderHomeRivals(side, others) {
  side.dataset.mode = 'home';
  const people = others.map((u) => `<div class="urow"><a href="${ulink(u)}">${av(u, 'sm')}</a><a class="nm" href="${ulink(u)}"><b>${esc(u.displayName)}</b><span>${statusLine(u)}</span></a><button class="btn sm primary" data-act="invite" data-user="${esc(u.username)}" aria-label="Challenge ${esc(u.displayName)}">${ic('sword')} Invite</button></div>`).join('');
  const bots = rivalsReady().filter((r) => S.gmap[RIVAL_MODES[r.mode].game]).slice(0, Math.max(3, 7 - others.length)).map((r) => {
    const m = RIVAL_MODES[r.mode];
    return `<div class="urow ai">${av(r, 'sm', false)}<div class="nm"><b>${esc(r.displayName)} ${botMark}</b><span>${m.icon} Ready for ${esc(m.label)} · ${esc(r.tier.name)}</span></div><a class="btn sm primary" href="${rivalLink(r)}" aria-label="Play ${esc(r.displayName)}, a computer rival, at ${esc(m.label)}">${ic('play')} Play</a></div>`;
  }).join('');
  side.innerHTML = `<section class="panel"><div class="panel-h"><h3>⚔️ Rivals · ready to play</h3><a class="link" href="/players">All</a></div><div class="online-list">${people}${bots}</div><p class="ai-note">${botMark} computer rival · new line-up every 15 minutes</p></section>`;
  clearTimeout(rivalSlotT);
  rivalSlotT = setTimeout(() => renderSide(), msToNextSlot() + 500);
}
let rivalSlotT = 0;
function renderSideRivals() {
  const el = $('#sideRivals'); if (!el) return;
  el.innerHTML = rivalsReady().filter((r) => S.gmap[RIVAL_MODES[r.mode].game]).slice(0, 6).map((r) => rivalRow(r)).join('');
  // The line-up changes every 15 minutes: redraw then.
  clearTimeout(rivalSlotT);
  rivalSlotT = setTimeout(() => { renderSideRivals(); if (location.pathname === '/players') onRivalSlot?.(); }, msToNextSlot() + 500);
}
let onRivalSlot = null;
function msgHtml(m, prev) {
  const mine = m.from.id === S.me?.id;
  const cont = prev && prev.from.id === m.from.id && m.at - prev.at < 120e3;
  return `<div class="msg ${mine ? 'mine' : ''} ${cont ? 'cont' : ''}">${av(m.from, 'sm', false)}<div class="bub">${!mine && !cont ? `<a class="by" href="${ulink(m.from)}" style="--c:${esc(m.from.color)}">${esc(m.from.displayName)}</a>` : ''}${esc(m.body)}<time>${clock(m.at)}</time></div></div>`;
}
const msgsHtml = (arr) => arr.length ? arr.map((m, i) => msgHtml(m, arr[i - 1])).join('') : '<div class="empty-state">No messages yet. Start the conversation!</div>';
const scrollEnd = (el) => { if (el) el.scrollTop = el.scrollHeight; };

// ------------------------------------------------------------------ router
const routes = [
  [/^\/$/, pageHome], [/^\/games\/?$/, pageGames], [/^\/play\/([\w-]+)\/?$/, pagePlay], [/^\/leaderboard\/?$/, pageLeaderboard],
  [/^\/players\/?$/, pagePlayers], [/^\/u\/([^/]+)\/?$/, pageProfile], [/^\/chat\/?$/, pageChat], [/^\/chat\/([^/]+)\/?$/, pageChat],
];
function go(url, replace) { if (replace) history.replaceState({}, '', url); else history.pushState({}, '', url); route(); }
function rerender() { route(true); }
let routeSeq = 0;
async function route(soft) {
  const seq = ++routeSeq;
  closeMenus(); if (!soft) closeModal();
  S.cleanup?.(); S.cleanup = null; onPresence = onActivity = onDM = onRelay = onMatchEnd = onMatchHere = onPending = null;
  const path = location.pathname;
  syncPage(path);
  if (!path.startsWith('/play/')) FS.exit();
  const main = $('#main');
  $('#shell').classList.remove('wide');
  renderChrome();
  for (const [re, fn] of routes) {
    const m = path.match(re);
    if (m) {
      try { await fn(main, () => seq !== routeSeq, ...m.slice(1).map(decodeURIComponent)); }
      catch (e) { if (seq === routeSeq) main.innerHTML = `<div class="empty-state"><div class="big">💥</div>${esc(e.message)}</div>`; }
      if (!soft) { scrollTo(0, 0); }
      return;
    }
  }
  main.innerHTML = `<div class="empty-state" style="padding:80px 20px"><div class="big">🕹️</div><h2 class="display">404 – Level not found</h2><p><a class="btn primary" href="/">Back home</a></p></div>`;
}
addEventListener('popstate', () => route());

// Each public page is its own HTML file (tools/build-pages.mjs). When the app moves to another
// page, take the title, search tags and the text under the game from that page's file.
const PAGE_TAGS = ['meta[name="description"]', 'link[rel="canonical"]', 'meta[name="robots"]', 'meta[property="og:title"]', 'meta[property="og:description"]', 'meta[property="og:url"]', 'meta[property="og:image"]'];
let pageDocPath = location.pathname;
const pageDocs = {};
async function syncPage(path) {
  if (path === pageDocPath) return;
  pageDocPath = path;
  const old = $('#pageInfo'); if (old) old.hidden = true;
  try {
    const html = await (pageDocs[path] ||= fetch(path).then((r) => { if (!r.ok) throw new Error(r.status); return r.text(); }));
    if (pageDocPath !== path) return;
    const doc = new DOMParser().parseFromString(html, 'text/html');
    document.title = doc.title;
    for (const q of PAGE_TAGS) { $(q)?.remove(); const t = doc.querySelector(q); if (t) document.head.append(t); }
    $('#pageInfo')?.remove();
    const now = doc.querySelector('#pageInfo'); if (now) $('.foot').before(now);
  } catch (e) { delete pageDocs[path]; }
}

document.addEventListener('click', (e) => {
  const t = e.target;
  if (!t.closest('.menu') && !t.closest('#meBtn') && !t.closest('#bellBtn')) closeMenus();
  if (t.closest('#meBtn')) { $('.menu', $('#meSlot')) ? closeMenus() : openMeMenu(); return; }
  if (t.closest('#bellBtn')) { $('.notes') ? closeMenus() : openNotes(); return; }
  const f = t.closest('[data-follow]'); if (f) { e.preventDefault(); toggleFollow(f.dataset.follow, f); return; }
  const actEl = t.closest('[data-act]');
  if (actEl) {
    const a = actEl.dataset.act;
    if (a === 'close-modal') closeModal();
    else if (a === 'login') openAuth('login');
    else if (a === 'register') openAuth('register');
    else if (a === 'logout') { api('/auth/logout', { method: 'POST' }).catch(() => {}); setSession(null); toast('Signed out', '', '👋'); rerender(); }
    else if (a === 'edit-profile') { closeMenus(); openEditProfile(); }
    else if (a === 'upgrade') { closeMenus(); openUpgrade(); }
    else if (a === 'invite') openInvite({ username: actEl.dataset.user, game: actEl.dataset.game });
    else if (a === 'dm') { if (!needLogin('Sign in to send messages.')) go('/chat/' + encodeURIComponent(actEl.dataset.user)); }
    return;
  }
  const link = t.closest('a[href]');
  if (link && !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !link.target) {
    const href = link.getAttribute('href');
    if (href === '#') { e.preventDefault(); return; }
    if (href.startsWith('/') && !href.startsWith('/games/') && !href.startsWith('/api/')) { e.preventDefault(); if (href !== location.pathname + location.search) go(href); else closeMenus(); }
  }
});

// ------------------------------------------------------------------ pages
function gameCard(g, live = true) {
  return `<article class="gcard" style="--ac:${g.accent}">
    <a class="cover" href="/play/${g.id}" aria-label="Play ${esc(g.name)}"><img src="${g.cover}" alt="${esc(g.name)} – ${esc(g.genre)} game" loading="lazy">
      ${g.multiplayer ? '<span class="mp">MULTIPLAYER</span>' : ''}
      <span class="play-ov"><span>${ic('play')}</span></span></a>
    <div class="body"><h3>${esc(g.name)}<small>${esc(g.genre)}</small></h3><p>${esc(g.tagline)}</p>
      <div class="chips">${g.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>
      <div class="acts"><a class="btn play" href="/play/${g.id}">${ic('play')} Play now</a>${g.multiplayer ? `<button class="btn" data-act="invite" data-game="${g.id}">${ic('sword')} Challenge</button>` : ''}</div>
    </div></article>`;
}

async function loadGames() { const r = await api('/games'); S.games = r.games; S.gmap = Object.fromEntries(r.games.map((g) => [g.id, g])); return r.games; }

function countUp(el, to) {
  const from = +el.dataset.v || 0; el.dataset.v = to;
  if (from === to || matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = compact(to); return; }
  const t0 = performance.now(), d = 900;
  const step = (t) => { const k = Math.min(1, (t - t0) / d), e = 1 - Math.pow(1 - k, 3); el.textContent = compact(Math.round(from + (to - from) * e)); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
function updateStatTiles() { if (!S.stats) return; $$('[data-stat]').forEach((el) => countUp(el, S.stats[el.dataset.stat])); }

function spotCard(p, kind) {
  const label = kind === 'day' ? 'PLAYER OF THE DAY' : 'PLAYER OF THE MONTH';
  if (!p) return `<div class="spot empty ${kind}"><span class="crown">${label}</span><span class="av xl">🏆</span><div class="who"><h3>Title up for grabs</h3><p>Play any game ${kind === 'day' ? 'today' : 'this month'} to claim it.</p><a class="btn sm primary" style="margin-top:12px" href="/games">Play now</a></div><span class="trophy">🏆</span></div>`;
  return `<a class="spot ${kind}" href="${ulink(p.user)}"><span class="crown">${label}</span>${av(p.user, 'xl')}<div class="who"><span class="handle">@${esc(p.user.username)}</span><h3>${esc(p.user.displayName)}</h3>
    <div class="nums"><div><b>${compact(p.total)}</b><span>points</span></div><div><b>${fmt(p.plays)}</b><span>games</span></div><div><b>${compact(p.best)}</b><span>best · ${esc(gameName(p.game))}</span></div></div></div><span class="trophy">${kind === 'day' ? '⚡' : '👑'}</span></a>`;
}
function lbRows(rows, empty = 'No scores yet. Be the first!') {
  if (!rows.length) return `<div class="empty-state"><div class="big">🏁</div>${empty}</div>`;
  return rows.map((r) => `<a class="urow" href="${ulink(r.user)}"><span class="rk r${r.rank}">${r.rank}</span>${av(r.user, 'sm')}<span class="nm"><b>${esc(r.user.displayName)}</b><span>${fmt(r.plays)} games${r.wins ? ` · ${fmt(r.wins)} wins` : ''}</span></span><span class="sc">${compact(r.score)}<small>pts</small></span></a>`).join('');
}
function feedItem(a) {
  const g = S.gmap[a.game];
  return `<a class="feed-item" href="${ulink(a.user)}" style="--ac:${g?.accent}">${av(a.user, 'sm', false)}<span class="nm"><b>${esc(a.user.displayName)}</b> scored <b>${fmt(a.score)}</b> in <span class="g">${esc(g?.name || a.game)}</span>${a.won === 1 ? ' 🏆' : ''}</span><time>${ago(a.at)}</time></a>`;
}

// The Leaderboard's ranking: players and the top 10 computer rivals together
// (so real players are never pushed off it). The home page shows its top 3.
function mergedBoard(real, game, period) {
  const bots = RIVAL_GAMES.includes(game) || game === 'all' ? rivalScores(game, period).sort((a, b) => b.score - a.score).slice(0, 10) : [];
  return [...real, ...bots].sort((a, b) => b.score - a.score).slice(0, 50).map((x, i) => ({ ...x, rank: i + 1 }));
}
async function pageHome(main, stale) {
  main.innerHTML = `<div class="skel" style="height:380px;border-radius:24px"></div>`;
  // The home page shows no player counts, top-player list or live activity feed.
  const [games, stats, hl, lb] = await Promise.all([loadGames(), api('/stats'), api('/highlights'), api('/leaderboard?game=all&period=all&limit=50')]);
  const top3 = mergedBoard(lb.rows, 'all', 'all').slice(0, 3);
  const podLink = (u) => u.ai ? rivalLink(u) : ulink(u);
  const hpod = (x, p) => x ? `<a class="pod p${p}" href="${podLink(x.user)}"><span class="place">${p}</span>${av(x.user, p === 1 ? 'xl' : 'lg', !x.user.ai)}<b>${esc(x.user.displayName)}${x.user.ai ? ` ${botMark}` : ''}</b><span class="score">${compact(x.score)}</span><span class="tag">${fmt(x.plays)} games</span></a>` : `<div class="pod p${p}"><span class="place">${p}</span><span class="av lg">?</span><b style="color:var(--mute)">Open spot</b></div>`;
  if (stale()) return;
  S.stats = stats;
  main.innerHTML = `
    <section class="hero" id="hero">
      ${games.map((g, i) => `<div class="hero-slide ${i ? '' : 'on'}"><img src="${g.cover}" alt="${esc(g.name)} – ${esc(g.genre)} game"></div>`).join('')}
      <div class="hero-body" id="heroBody"></div>
      <div class="hero-dots">${games.map((g, i) => `<button class="${i ? '' : 'on'}" data-slide="${i}" aria-label="Show ${esc(g.name)}"></button>`).join('')}</div>
    </section>
    ${!S.me ? `<div class="banner-cta" style="margin-top:20px"><span style="font-size:30px">🎮</span><div><b>Join Gamoria – it's free</b><span>Save your scores, get on the leaderboards, follow friends and challenge them live.</span></div><button class="btn primary" data-act="register">Create account</button><button class="btn" data-act="login">Sign in</button></div>` : ''}
    <section class="sec"><div class="sec-h"><div><h2>Hall of fame</h2><p>Most points scored across all games.</p></div></div>
      ${top3.length ? `<div class="podium">${hpod(top3[1], 2)}${hpod(top3[0], 1)}${hpod(top3[2], 3)}</div><p class="ai-note" style="text-align:center;margin-bottom:16px">Top 3 on the <a class="link" href="/leaderboard">leaderboard</a>${top3.some((x) => x.user.ai) ? ` · ${botMark} computer rival` : ''}</p>` : ''}
      <div class="spots">${spotCard(hl.playerOfDay, 'day')}${spotCard(hl.playerOfMonth, 'month')}</div></section>
    <section class="sec"><div class="sec-h"><div><h2>Games</h2><p>Play instantly in your browser, on desktop or mobile.</p></div><a class="link" href="/games">See all</a></div>
      <div class="games">${games.map((g) => gameCard(g, false)).join('')}</div></section>`;
  // hero carousel
  let idx = 0;
  const show = (i) => {
    idx = (i + games.length) % games.length; const g = games[idx];
    $$('.hero-slide', main).forEach((s, k) => s.classList.toggle('on', k === idx));
    $$('[data-slide]', main).forEach((s, k) => s.classList.toggle('on', k === idx));
    const champ = hl.champions[g.id];
    $('#heroBody').style.setProperty('--hero-c', g.accent);
    $('#heroBody').innerHTML = `<span class="eyebrow">${ic('fire')} ${esc(g.genre)}</span><h2>${esc(g.name)}<small>${esc(g.subtitle.toUpperCase())}</small></h2><p>${esc(g.tagline)}${champ ? ` Record: <b>${fmt(champ.score)}</b> by ${esc(champ.user.displayName)}.` : ''}</p>
      <div class="row"><a class="btn primary lg" href="/play/${g.id}">${ic('play')} Play now</a>${g.multiplayer ? `<button class="btn lg" data-act="invite" data-game="${g.id}">${ic('sword')} Challenge a friend</button>` : ''}</div>`;
  };
  show(0);
  $$('[data-slide]', main).forEach((b) => b.onclick = () => { show(+b.dataset.slide); restart(); });
  let iv; const restart = () => { clearInterval(iv); iv = setInterval(() => show(idx + 1), 7000); }; restart();
  onActivity = (a) => { const f = $('#feed'); if (!f) return; if (!f.querySelector('.feed-item')) f.innerHTML = ''; f.insertAdjacentHTML('afterbegin', feedItem(a)); while (f.children.length > 8) f.lastChild.remove(); };
  S.cleanup = () => clearInterval(iv);
}

async function pageGames(main, stale) {
  const games = await loadGames(); if (stale()) return;
  main.innerHTML = `<div class="page-h"><h1>Game library</h1><p>${games.length} games · free to play · no download needed</p></div><div class="games">${games.map((g) => gameCard(g)).join('')}</div>`;
}

async function pageLeaderboard(main, stale) {
  if (!S.games.length) await loadGames();
  const q = new URLSearchParams(location.search);
  let game = q.get('game') || 'all', period = q.get('period') || 'all';
  main.innerHTML = `<div class="page-h"><h1>Leaderboard</h1><p>Overall ranks add up every point; game ranks use each player's best score.</p></div>
    <div class="lb-filters"><div class="chips" id="lbGame">${[['all', 'All games'], ...S.games.map((g) => [g.id, g.name])].map(([k, l]) => `<button class="chip" data-g="${k}">${esc(l)}</button>`).join('')}</div>
    <div class="chips" id="lbPeriod">${[['day', 'Today'], ['week', 'This week'], ['month', 'This month'], ['all', 'All time']].map(([k, l]) => `<button class="chip" data-p="${k}">${l}</button>`).join('')}</div></div>
    <div id="lbBody"><div class="skel" style="height:300px"></div></div>`;
  const load = async () => {
    $$('#lbGame .chip').forEach((b) => b.classList.toggle('on', b.dataset.g === game));
    $$('#lbPeriod .chip').forEach((b) => b.classList.toggle('on', b.dataset.p === period));
    history.replaceState({}, '', `/leaderboard?game=${game}&period=${period}`);
    const r = await api(`/leaderboard?game=${game}&period=${period}&limit=50`); if (stale()) return;
    // One board: players and the top 10 computer rivals together (so real
    // players are never pushed off it). Rivals carry the AI badge
    // and link to a game against them, not to a profile.
    const rows = mergedBoard(r.rows, game, period);
    const top = rows.slice(0, 3);
    const link = (u) => u.ai ? rivalLink(u) : ulink(u);
    const nm = (u) => `${esc(u.displayName)}${u.ai ? ` ${aiBadge}` : ''}`;
    const pod = (r, p) => r ? `<a class="pod p${p}" href="${link(r.user)}"><span class="place">${p}</span>${av(r.user, p === 1 ? 'xl' : 'lg', !r.user.ai)}<b>${nm(r.user)}</b><span class="score">${compact(r.score)}</span><span class="tag">${fmt(r.plays)} games</span></a>` : `<div class="pod p${p}"><span class="place">${p}</span><span class="av lg">?</span><b style="color:var(--mute)">Open spot</b></div>`;
    $('#lbBody').innerHTML = `<section class="sec"><div class="sec-h"><div><h2>Rivals · today's scores to beat</h2><p>Players with an ${aiBadge} badge are computer rivals: tap one to play them.</p></div></div>` + (!rows.length ? `<div class="panel"><div class="empty-state" style="padding:50px"><div class="big">🏁</div>No scores for this period yet. <a class="link" href="/games">Go set one!</a></div></div>` : `
      <div class="podium">${pod(top[1], 2)}${pod(top[0], 1)}${pod(top[2], 3)}</div>
      <div class="panel" style="overflow-x:auto"><table class="table"><thead><tr><th>#</th><th>Player</th><th class="num hide-m">Games</th><th class="num hide-m">Wins</th><th class="num">${game === 'all' ? 'Total' : 'Best'}</th></tr></thead><tbody>
      ${rows.map((x) => `<tr class="${x.user.id === S.me?.id ? 'me' : ''}"><td><span class="rk r${x.rank}">${x.rank}</span></td><td><a class="who" href="${link(x.user)}">${av(x.user, 'sm', !x.user.ai)}<b>${nm(x.user)}</b></a></td><td class="num hide-m">${fmt(x.plays)}</td><td class="num hide-m">${fmt(x.wins)}</td><td class="num">${fmt(x.score)}</td></tr>`).join('')}
      </tbody></table></div>`) + `</section>`;
  };
  $('#lbGame').onclick = (e) => { const b = e.target.closest('[data-g]'); if (b) { game = b.dataset.g; load(); } };
  $('#lbPeriod').onclick = (e) => { const b = e.target.closest('[data-p]'); if (b) { period = b.dataset.p; load(); } };
  await load();
}

function playerCard(u) {
  return `<div class="pcard"><a href="${ulink(u)}">${av(u, 'lg')}</a><a href="${ulink(u)}"><b>${esc(u.displayName)}</b></a><span class="handle">@${esc(u.username)}</span><span class="st-line">${statusLine(u)}</span>
    ${u.totalScore != null ? `<span class="tag">${compact(u.totalScore)} pts</span>` : ''}
    ${S.me?.id === u.id ? '<span class="tag">You</span>' : `<div class="acts">${followBtn(u)}${u.online ? `<button class="btn sm primary" data-act="invite" data-user="${esc(u.username)}" aria-label="Challenge">${ic('sword')}</button>` : ''}<button class="btn sm" data-act="dm" data-user="${esc(u.username)}" aria-label="Message">${ic('chat')}</button></div>`}</div>`;
}
async function pagePlayers(main, stale) {
  if (!S.games.length) await loadGames();
  // No "Online now" tab here: people online are listed in the Rivals panel.
  let tab = new URLSearchParams(location.search).get('tab') || 'ai';
  if (tab === 'online') tab = 'ai';
  main.innerHTML = `<div class="page-h"><h1>Players</h1><p>Find friends, follow rivals and challenge whoever is online.</p></div>
    <div class="lb-filters"><div class="chips" id="plTabs">${[['ai', '🤖 AI rivals'], ['following', 'Following'], ['followers', 'Followers'], ['all', 'Everyone']].map(([k, l]) => `<button class="chip" data-t="${k}">${l}</button>`).join('')}</div>
    <label class="search">${ic('search')}<input id="plQ" placeholder="Search players" aria-label="Search players"></label></div><div id="plBody"></div>`;
  const load = async () => {
    $$('#plTabs .chip').forEach((b) => b.classList.toggle('on', b.dataset.t === tab));
    const q = $('#plQ').value.trim();
    const body = $('#plBody');
    if (!q && tab === 'ai') {
      const ready = rivalsReady().filter((r) => S.gmap[RIVAL_MODES[r.mode].game]);
      body.innerHTML = `<p class="ai-note" style="margin:0 0 12px">${RIVAL_NOTE} The line-up changes every 15 minutes.</p><div class="pcards">${ready.map(rivalCard).join('')}</div>`;
      return;
    }
    if (!q && (tab === 'following' || tab === 'followers') && !S.me) { body.innerHTML = `<div class="panel"><div class="empty-state" style="padding:40px"><div class="big">⭐</div>Sign in to follow players.<p><button class="btn primary" data-act="login">Sign in</button></p></div></div>`; return; }
    let users;
    if (q) users = (await api('/users?q=' + encodeURIComponent(q))).users;
    else if (tab === 'all') users = (await api('/users')).users;
    else users = (await api(`/users/${encodeURIComponent(S.me.username)}/${tab}`)).users;
    if (stale()) return;
    const extra = '';
    body.innerHTML = users.length ? `${extra}<div class="pcards">${users.map(playerCard).join('')}</div>`
      : `${extra}<div class="panel"><div class="empty-state" style="padding:40px"><div class="big">${tab === 'online' ? '🌙' : '🔍'}</div>${q ? 'No players match that search.' : tab === 'online' ? 'Nobody else is online right now. <a class="link" href="/players?tab=ai">Play an AI rival</a>' : tab === 'following' ? "You aren't following anyone yet." : tab === 'followers' ? 'No followers yet. Play more and climb the ranks!' : 'No players yet.'}</div></div>`;
  };
  $('#plTabs').onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) { tab = b.dataset.t; $('#plQ').value = ''; history.replaceState({}, '', '/players?tab=' + tab); load(); } };
  let deb; $('#plQ').oninput = () => { clearTimeout(deb); deb = setTimeout(load, 250); };
  onRivalSlot = () => { if (tab === 'ai') load(); };
  await load();
}

async function pageProfile(main, stale, username) {
  if (!S.games.length) await loadGames();
  const { user: u, recent } = await api('/users/' + encodeURIComponent(username)); if (stale()) return;
  const self = S.me?.id === u.id;
  main.innerHTML = `<section class="prof" style="--c:${esc(u.color)}"><div class="banner"></div>
    <div class="info">${av(u, 'xl')}<div class="nm"><h1>${esc(u.displayName)}</h1><div class="handle">@${esc(u.username)} <span class="st-line" style="display:inline-flex;align-items:center;gap:6px">${statusLine(u)}</span>${u.followsYou ? '<span class="tag">Follows you</span>' : ''}${u.isGuest ? '<span class="tag">Guest</span>' : ''}</div>${u.bio ? `<p class="bio">${esc(u.bio)}</p>` : ''}</div>
    <div class="acts">${self ? `<button class="btn" data-act="edit-profile">${ic('edit')} Edit profile</button>${u.isGuest ? `<button class="btn gold" data-act="upgrade">${ic('star')} Save account</button>` : ''}`
      : `${followBtn(u, '')}<button class="btn" data-act="dm" data-user="${esc(u.username)}">${ic('chat')} Message</button>${u.online ? `<button class="btn primary" data-act="invite" data-user="${esc(u.username)}">${ic('sword')} Challenge</button>` : ''}`}</div></div>
    <div class="prof-stats"><div><b>${compact(u.totalScore)}</b><span>Total points</span></div><div><b>${fmt(u.plays)}</b><span>Games played</span></div><div><b>${fmt(u.wins)}</b><span>Wins</span></div><button data-list="followers"><b>${fmt(u.followers)}</b><span>Followers</span></button><button data-list="following"><b>${fmt(u.following)}</b><span>Following</span></button></div></section>
    <section class="sec"><div class="sec-h"><h2>Best scores</h2></div><div class="pgames">${S.games.map((g) => `<a class="pgame" href="/play/${g.id}"><img src="${g.cover}" alt=""><div><b>${esc(g.name)}</b><span>${u.best[g.id] ? `Best ${fmt(u.best[g.id].best)} · ${fmt(u.best[g.id].plays)} games` : 'Not played yet'}</span></div></a>`).join('')}</div></section>
    <section class="sec"><div class="sec-h"><h2>Recent games</h2></div><div class="panel"><div class="panel-b rows" style="padding-top:12px">${recent.length ? recent.map((r) => feedItem({ ...r, user: u })).join('') : '<div class="empty-state"><div class="big">🎮</div>No games played yet.</div>'}</div></div></section>`;
  $$('[data-list]', main).forEach((b) => b.onclick = async () => {
    const r = await api(`/users/${encodeURIComponent(u.username)}/${b.dataset.list}`);
    const m = modal(`<h2>${b.dataset.list === 'followers' ? 'Followers' : 'Following'}</h2><p class="sub">${esc(u.displayName)}</p><div class="pick-list">${r.users.length ? r.users.map((x) => `<div class="urow"><a href="${ulink(x)}">${av(x, 'sm')}</a><a class="nm" href="${ulink(x)}"><b>${esc(x.displayName)}</b><span>@${esc(x.username)}</span></a>${followBtn(x)}</div>`).join('') : '<div class="empty-state">Nobody here yet.</div>'}</div>`);
    m.addEventListener('click', (e) => { if (e.target.closest('a[href]')) closeModal(); });
  });
}

// One-to-one chat with players you follow or who follow you.
async function pageChat(main, stale, username) {
  $('#shell').classList.add('wide');
  if (!S.me) { main.innerHTML = `<div class="panel"><div class="empty-state" style="padding:60px 20px"><div class="big">💬</div><h2 class="display" style="margin-bottom:8px">Chat with friends</h2><p>Send private messages to players you follow or who follow you.</p><button class="btn primary" data-act="login">Sign in to chat</button></div></div>`; return; }
  const me = encodeURIComponent(S.me.username);
  const [{ conversations }, dm, fwing, fwers] = await Promise.all([
    api('/chat/conversations'),
    username ? api('/chat/dm/' + encodeURIComponent(username)) : null,
    api(`/users/${me}/following`).catch(() => ({ users: [] })),
    api(`/users/${me}/followers`).catch(() => ({ users: [] })),
  ]);
  if (stale()) return;
  if (dm) refreshUnread();
  const convs = conversations.slice();
  if (dm && !convs.some((c) => c.user.id === dm.user.id)) convs.unshift({ user: dm.user, last: null, unread: 0 });
  if (dm) for (const c of convs) if (c.user.id === dm.user.id) c.unread = 0; // opening the thread reads it
  // Friends: everyone you follow or who follows you, for starting a new chat.
  const friends = new Map();
  for (const u of [...fwing.users, ...fwers.users]) if (u.id !== S.me.id && !friends.has(u.id)) friends.set(u.id, u);
  const thread = dm ? { user: dm.user, msgs: dm.messages, can: dm.canMessage } : null;
  const convHtml = () => {
    const rows = convs.map((c) => `<a class="conv ${thread?.user.id === c.user.id ? 'on' : ''}" href="/chat/${encodeURIComponent(c.user.username)}">${av(c.user)}<span class="nm"><b>${esc(c.user.displayName)}</b><span>${c.last ? (c.last.mine ? 'You: ' : '') + esc(c.last.body) : 'Say hello 👋'}</span></span>${c.unread ? `<span class="unread">${c.unread}</span>` : ''}</a>`).join('');
    const fresh = [...friends.values()].filter((u) => !convs.some((c) => c.user.id === u.id));
    const start = fresh.map((u) => `<a class="conv" href="/chat/${encodeURIComponent(u.username)}">${av(u)}<span class="nm"><b>${esc(u.displayName)}</b><span>@${esc(u.username)}</span></span></a>`).join('');
    return `<div class="conv-h">Messages</div>${rows || '<div class="empty-state" style="padding:14px">No conversations yet.</div>'}`
      + (start ? `<div class="conv-h">Start a chat</div>${start}` : '')
      + (friends.size ? '' : `<div class="empty-state" style="padding:14px">Follow players to chat with them. Players who follow you can chat too.<br><a class="btn sm" href="/players" style="margin-top:10px">Find players</a></div>`);
  };
  const compose = () => !thread ? ''
    : thread.can ? `<form class="compose" id="compose"><input id="msgIn" maxlength="1000" autocomplete="off" placeholder="Message ${esc(thread.user.displayName)}" aria-label="Message"><button class="btn primary">${ic('send')}<span class="hide-m">Send</span></button></form>`
    : `<div class="compose locked"><span>You can message players you follow or who follow you.</span>${followBtn(thread.user)}</div>`;
  main.innerHTML = `<div class="chat panel ${thread ? 'in-thread' : ''}" id="chatBox"><div class="convs" id="convs">${convHtml()}</div>
    <div class="thread">${thread ? `<div class="thread-h"><a class="icon-btn" href="/chat" aria-label="Back">${ic('back')}</a>
      <a href="${ulink(thread.user)}">${av(thread.user)}</a><div class="nm"><b>${esc(thread.user.displayName)}</b><span>${statusLine(thread.user)}</span></div>${thread.user.online ? `<button class="btn sm primary" data-act="invite" data-user="${esc(thread.user.username)}">${ic('sword')} Challenge</button>` : ''}</div>
    <div class="msgs" id="msgs">${msgsHtml(thread.msgs)}</div>${compose()}`
    : `<div class="empty-state" style="margin:auto;padding:40px 20px"><div class="big">💬</div><h3 class="display" style="margin-bottom:6px">Your messages</h3><p>Pick a friend to chat one to one.</p></div>`}</div></div>`;
  const box = $('#msgs'); if (box) scrollEnd(box);
  const push = (m) => { const prev = thread.msgs[thread.msgs.length - 1]; if (!box.querySelector('.msg')) box.innerHTML = ''; box.insertAdjacentHTML('beforeend', msgHtml(m, prev)); thread.msgs.push(m); scrollEnd(box); };
  const bump = (other, body, mine, unreadInc) => {
    const c = convs.find((x) => x.user.id === other.id);
    if (c) { c.last = { body, mine }; c.unread += unreadInc; convs.splice(convs.indexOf(c), 1); convs.unshift(c); }
    else convs.unshift({ user: other, last: { body, mine }, unread: unreadInc });
    $('#convs').innerHTML = convHtml();
  };
  const form = $('#compose');
  if (form) form.onsubmit = (e) => {
    e.preventDefault();
    const inp = $('#msgIn'); const body = inp.value.trim(); if (!body) return;
    const to = thread.user;
    sock.emit('chat:dm', { to: to.username, body }, (r) => { if (r?.error) toast(esc(r.error), 'bad'); else bump(to, body, true, 0); });
    inp.value = '';
  };
  // Following from the locked thread opens the chat right away.
  const lockBtn = $('.compose.locked [data-follow]');
  if (lockBtn) new MutationObserver(() => { if (lockBtn.dataset.following === '1') go('/chat/' + encodeURIComponent(thread.user.username), true); }).observe(lockBtn, { attributes: true, attributeFilter: ['data-following'] });
  if (thread) { const stop = watchDM(thread.user.username, push); S.cleanup = stop; }
  onDM = (m) => {
    const open = thread?.user.id === m.from.id;
    bump(m.from, m.body, false, open ? 0 : 1);
    if (!open) { S.unread++; renderBadges(); }
    return true;
  };
  if (form && matchMedia('(hover: hover)').matches) $('#msgIn').focus();
}

// ------------------------------------------------------------------ full screen
// The whole page goes full screen and the game stage fills it, so invites,
// dialogs and toasts stay visible on top of a game. Full screen stays on when
// one game page replaces another (accepting a challenge mid-game). iPhone
// Safari has no Fullscreen API, so there the stage is just pinned over the window.
const FS = {
  on: false, stage: null, listeners: new Set(), wasNative: false,
  native: () => document.fullscreenElement || document.webkitFullscreenElement,
  apply() {
    const on = this.on && !!this.stage;
    document.documentElement.classList.toggle('pfs-lock', on);
    this.stage?.classList.toggle('pseudo-fs', on);
    if (on) scrollTo(0, 0);
    this.listeners.forEach((f) => f(this.on));
  },
  // Call straight from a tap or click: browsers only allow full screen then.
  enter(orientation) {
    if (this.on) return Promise.resolve();
    this.on = true; this.apply();
    const el = document.documentElement, req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!req || this.native()) return Promise.resolve();
    let p; try { p = req.call(el, { navigationUI: 'hide' }); } catch (e) { return Promise.resolve(); }
    const lock = () => (orientation === 'landscape' ? screen.orientation?.lock?.('landscape').catch(() => {}) : null);
    // Some browsers leave the request hanging; don't wait forever.
    return Promise.race([Promise.resolve(p).then(lock, () => {}), new Promise((r) => setTimeout(r, 1200))]);
  },
  exit() {
    if (!this.on) return;
    this.on = false;
    if (this.native()) { try { (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch?.(() => {}); } catch (e) {} }
    try { screen.orientation?.unlock?.(); } catch (e) {}
    this.apply();
  },
  attach(stage) { this.stage = stage; this.apply(); },
  // Leaves the page in full screen for the next game page; route() ends it
  // when the next page isn't a game.
  detach(stage) { if (this.stage === stage) this.stage = null; },
};
const onFsChange = () => { const n = !!FS.native(); if (FS.wasNative && !n) FS.exit(); FS.wasNative = n; };
document.addEventListener('fullscreenchange', onFsChange); document.addEventListener('webkitfullscreenchange', onFsChange);

// Start downloading a game's files as soon as a challenge for it shows up,
// so the match opens without waiting for the network.
const warmed = new Set();
function warmGame(g) {
  if (!g || warmed.has(g.id)) return; warmed.add(g.id);
  for (const u of [g.url, ...(g.preload || [])]) {
    const l = document.createElement('link'); l.rel = 'prefetch'; l.href = u;
    if (/^https?:/.test(u) && !u.startsWith(location.origin)) l.crossOrigin = 'anonymous';
    document.head.append(l);
  }
}

// ------------------------------------------------------------------ play page
async function pagePlay(main, stale, id) {
  if (!S.games.length) await loadGames();
  const g = S.gmap[id];
  if (!g) { main.innerHTML = '<div class="empty-state"><div class="big">🕹️</div>No such game.</div>'; return; }
  if (stale()) return;
  $('#shell').classList.add('wide');
  const qs = new URLSearchParams(location.search);
  let match = S.match && S.match.id === qs.get('match') && S.match.game === id ? S.match : null;
  if (qs.get('match') && !match) history.replaceState({}, '', `/play/${id}`);
  // A challenge this player sent for this game and is waiting on.
  let waiting = !match && S.pending?.game === id ? S.pending : null;
  let waitCode = null; // Yoddha: the room the challenger already opened
  let oppScore = 0;
  // Playing one of the AI rivals (a computer player): ?rival=ai-arjun&rm=quick
  const rivalMode = RIVAL_MODES[qs.get('rm')]?.game === id ? qs.get('rm') : Object.keys(RIVAL_MODES).find((k) => RIVAL_MODES[k].game === id);
  const rival = !match && rivalMode ? rivalById(qs.get('rival')) : null;
  const aiPick = RIVAL_GAMES.includes(id) && !match;
  const vsbar = (m) => `<div class="vsbar"><div class="p">${av(S.me, 'sm', false)}<div><b>You</b><span id="vsMe">${m.game === 'glassbreaker' ? '0' : 'ready'}</span></div></div><span class="vs">VS</span><div class="p">${av(m.opponent, 'sm', false)}<div><b>${esc(m.opponent.displayName)}</b><span id="vsOpp">${m.game === 'glassbreaker' ? '0' : 'connecting'}</span></div></div><span class="grow"></span><button class="btn sm danger" id="leaveMatch">${ic('x')} Leave match</button></div>`;
  main.style.setProperty('--ac', g.accent);
  main.innerHTML = `<div class="play-top" style="--ac:${g.accent}"><a class="icon-btn" href="/games" aria-label="Back to games">${ic('back')}</a><h1>${esc(g.name)}<small>${esc(g.subtitle)}</small></h1><span class="grow"></span>
      ${g.multiplayer && !match && !waiting ? `<button class="btn" data-act="invite" data-game="${g.id}" id="chalBtn">${ic('sword')} Challenge a player</button>` : ''}
      ${aiPick && !waiting ? `<button class="btn" id="aiBtn">${ic('play')}<span class="hide-m">Play a rival</span></button>` : ''}
      <button class="btn" id="reloadBtn" title="Restart game">${ic('reload')}<span class="hide-m">Restart</span></button>
      <button class="btn primary" id="fsBtn">${ic('full')}<span class="hide-m">Full screen</span></button></div>
    <div id="vsSlot">${match ? vsbar(match) : rival ? `<div class="vsbar ai"><div class="p">${av(S.me, 'sm', false)}<div><b>You</b><span>ready</span></div></div><span class="vs">VS</span><div class="p">${av(rival, 'sm', false)}<div><b>${esc(rival.displayName)}</b><span>${RIVAL_MODES[rivalMode].icon} ${esc(RIVAL_MODES[rivalMode].label)} · ${esc(rival.tier.name)}</span></div></div><span class="grow"></span><a class="btn sm" href="/play/${id}">${ic('x')} No rival</a></div>` : ''}</div>
    <div class="stage" id="stage" style="--ac:${g.accent}">
      ${match || waiting ? '' : `<div class="cover-launch" id="launch"><img src="${g.cover}" alt=""><div class="inner"><span class="play-ov"><span>${ic('play')}</span></span><b class="display" style="font-size:22px">${rival ? `Tap to play ${esc(rival.displayName)} (AI)` : 'Tap to play'}</b><span style="color:var(--dim)">${esc(g.controls)}</span></div></div>`}
    </div>
    <div class="play-grid">
      <div class="panel about"><div class="panel-h"><h3>${ic('games')} About</h3></div><div class="panel-b"><p>${esc(g.description)}</p><dl class="kv"><dt>Genre</dt><dd>${esc(g.genre)}</dd><dt>Controls</dt><dd>${esc(g.controls)}</dd><dt>Multiplayer</dt><dd>${!g.multiplayer ? esc(g.mpNote || 'Single player') : g.id === 'yoddha' ? 'Online 1v1 fights' : 'Live versus score race'}</dd></dl></div></div>
      <div class="panel"><div class="panel-h"><h3>${ic('target')} Your record</h3></div><div class="panel-b" id="myRec"></div></div>
      ${RIVAL_GAMES.includes(id) ? `<div class="panel"><div class="panel-h"><h3>Rivals today</h3><a class="link" href="/players?tab=ai">All</a></div><div class="panel-b rows">${rivalBoard(id, Date.now(), 6).map((x) => rivalRow(x.user, { score: x.score, rank: x.rank, badge: false })).join('')}<p class="ai-note">Computer players: beat their scores. Not on the real leaderboard.</p></div></div>` : ''}
      <div class="panel"><div class="panel-h"><h3>${ic('trophy')} Top scores</h3><div class="chips" id="gpPeriod">${[['day', 'Today'], ['month', 'Month'], ['all', 'All']].map(([k, l]) => `<button class="chip ${k === 'all' ? 'on' : ''}" style="padding:4px 10px;font-size:12px" data-p="${k}">${l}</button>`).join('')}</div></div><div class="panel-b rows" id="gpLb"></div></div>
    </div>`;

  const loadLb = async (p) => { const r = await api(`/leaderboard?game=${id}&period=${p}&limit=8`); if (!stale()) $('#gpLb').innerHTML = lbRows(r.rows); };
  $('#gpPeriod').onclick = (e) => { const b = e.target.closest('[data-p]'); if (!b) return; $$('#gpPeriod .chip').forEach((x) => x.classList.toggle('on', x === b)); loadLb(b.dataset.p); };
  const loadRec = async () => {
    if (!S.me) { $('#myRec').innerHTML = `<p style="color:var(--dim);margin-top:0">Sign in or play as a guest to save your scores and get ranked.</p><button class="btn primary block" data-act="login">Save my scores</button>`; return; }
    const r = await api('/me'); if (stale()) return;
    const b = r.user.best[id];
    $('#myRec').innerHTML = `<div class="my-best"><div><b>${b ? fmt(b.best) : '–'}</b><span>Best score</span></div><div><b>${b ? fmt(b.plays) : 0}</b><span>Games</span></div></div>${S.me.isGuest ? `<p style="color:var(--dim);font-size:13px">Playing as a guest. <button class="link" data-act="upgrade">Save your account</button> to keep it.</p>` : ''}`;
  };
  loadLb('all'); loadRec();

  const stage = $('#stage');
  let frame = null;
  const params = () => {
    const p = new URLSearchParams({ embed: '1' });
    if (S.me) p.set('name', S.me.displayName);
    if (rival && !match) for (const [k, v] of Object.entries(rivalGameParams(rival, rivalMode))) p.set(k, v);
    if (match) {
      p.set('match', match.id);
      if (g.id === 'glassbreaker') { p.set('mode', 'versus'); p.set('seed', match.seed); p.set('opp', match.opponent.displayName); }
      if (g.id === 'yoddha') { if (match.role === 'host') p.set('gm', 'host'); else { p.set('gm', 'join'); p.set('code', match.code); } }
    } else if (waiting && g.id === 'yoddha') p.set('gm', 'host'); // open the room while the rival decides
    return p.toString();
  };
  const launch = () => {
    $('#launch')?.remove(); if (!waiting) $('#waitBox')?.remove();
    frame?.remove(); stage.classList.remove('fs-managed');
    frame = document.createElement('iframe');
    frame.src = `${g.url}?${params()}`;
    frame.title = g.name;
    frame.allow = 'fullscreen; autoplay; gamepad; clipboard-write; screen-wake-lock' + (g.allow ? '; ' + g.allow : '');
    frame.setAttribute('allowfullscreen', '');
    stage.prepend(frame);
    frame.addEventListener('load', () => { try { frame.contentWindow.focus(); } catch (e) {} tellFrame(); });
    setPlaying(id);
  };
  const waitFor = (html) => { $('#waitBox')?.remove(); stage.insertAdjacentHTML('beforeend', `<div class="wait" id="waitBox"><div>${html}</div></div>`); };
  const spinWait = (text) => waitFor(`<div class="spinner"></div><b>${esc(text)}</b><p style="color:var(--dim)">Hang tight, this only takes a moment.</p>`);

  // Full screen (see FS above).
  const tellFrame = () => frame?.contentWindow?.postMessage({ gamoria: 'fs', on: FS.on }, location.origin);
  const onFs = (on) => {
    if (on && !$('#pfsExit', stage)) {
      stage.insertAdjacentHTML('beforeend', `<button class="pfs-exit" id="pfsExit" aria-label="Exit full screen">${ic('x')}</button>`);
      $('#pfsExit', stage).onclick = (e) => { e.stopPropagation(); FS.exit(); };
    } else if (!on) $('#pfsExit', stage)?.remove();
    tellFrame();
  };
  FS.listeners.add(onFs); FS.attach(stage);
  const goFull = async () => {
    if (!frame) launch();
    await FS.enter(g.orientation);
    frame?.focus();
  };
  $('#launch') && ($('#launch').onclick = () => { if (matchMedia('(max-width: 860px), (pointer: coarse) and (max-height: 600px)').matches) goFull(); else launch(); });
  $('#fsBtn').onclick = () => { if (FS.on) FS.exit(); else goFull(); };
  $('#reloadBtn').onclick = () => { if (frame) launch(); };
  if ($('#aiBtn')) $('#aiBtn').onclick = () => {
    const ready = rivalsReady(Date.now(), id);
    const m = modal(`<h2>Play a rival</h2><p class="sub">${RIVAL_NOTE}</p><div class="pick-list">${ready.length ? ready.map((r) => rivalRow(r, { badge: false })).join('') : '<div class="empty-state">No rivals are up for this game right now. A new line-up comes every 15 minutes.</div>'}</div>`, 'wide');
    m.addEventListener('click', (e) => { if (e.target.closest('.urow.ai a')) closeModal(); });
  };

  const startMatch = () => {
    $('#vsSlot').innerHTML = vsbar(match); $('#chalBtn')?.remove();
    $('#leaveMatch').onclick = () => { sock.emit('match:leave', { id: match.id }); S.match = null; go(`/play/${id}`, true); };
  };
  if (match) {
    startMatch();
    if (g.id === 'yoddha' && match.role === 'guest' && !match.code) spinWait(`Waiting for ${match.opponent.displayName} to open the arena…`);
    else launch();
  }

  // Waiting on a challenge this player sent: the game page is already open
  // (in full screen) so the match can start the moment the rival accepts.
  if (waiting) {
    const u = waiting.user;
    waitFor(`<div class="chal-wait">${av(u, 'lg', false)}<b>Challenge sent to ${esc(u.displayName)}</b><p style="color:var(--dim)">The match starts as soon as they accept.</p><div class="wbar"><i id="wBar"></i></div><button class="btn sm ghost" id="wCancel">${ic('x')} Cancel challenge</button></div>`);
    const since = waiting.at;
    const tick = setInterval(() => { const b = $('#wBar'); if (!b) return clearInterval(tick); b.style.transform = `scaleX(${Math.max(0, 1 - (Date.now() - since) / 60e3)})`; }, 250);
    $('#wCancel').onclick = () => { cancelPending(); rerender(); };
    if (g.id === 'yoddha') { if (waiting.id) launch(); else waiting.onSent = () => { if (waiting && !frame) launch(); }; }
    else setPlaying(id);
  }
  // The rival accepted: start here, without reloading the page.
  onMatchHere = (m) => {
    if (!waiting || m.game !== id) return false;
    match = m; waiting = null;
    history.replaceState({}, '', `/play/${id}?match=${m.id}`);
    startMatch();
    $('#waitBox')?.remove();
    if (g.id === 'yoddha' && m.role === 'host' && frame) { if (waitCode) sock.emit('match:relay', { id: m.id, data: { code: waitCode } }); }
    else launch();
    frame?.focus();
    return true;
  };
  // The rival declined, didn't answer, or the challenge failed.
  onPending = () => { if (waiting) rerender(); };

  onRelay = (data) => {
    if (!match) return;
    if (g.id === 'yoddha' && data.code && match.role === 'guest') { match.code = data.code; launch(); }
    if (data.progress) {
      oppScore = data.progress.score;
      const el = $('#vsOpp'); if (el) el.textContent = g.id === 'glassbreaker' ? fmt(oppScore) + (data.progress.done ? ' · done' : '') : data.progress.text || '';
      frame?.contentWindow.postMessage({ gamoria: 'opponent', ...data.progress }, location.origin);
    }
  };
  onMatchEnd = () => { frame?.contentWindow.postMessage({ gamoria: 'opponent-left' }, location.origin); const el = $('#vsOpp'); if (el) el.textContent = 'left'; S.match = null; };

  const onMsg = async (e) => {
    if (!frame || e.source !== frame.contentWindow || e.origin !== location.origin) return;
    const d = e.data; if (!d || typeof d !== 'object' || !d.gamoria) return;
    if (d.gamoria === 'fs-managed') { stage.classList.add('fs-managed'); return; }
    if (d.gamoria === 'fullscreen') { const want = d.on ?? !FS.on; if (want) goFull(); else FS.exit(); return; }
    if (d.gamoria === 'room') {
      if (match && match.role === 'host') sock.emit('match:relay', { id: match.id, data: { code: d.code } });
      else if (waiting) waitCode = d.code;
    }
    if (d.gamoria === 'progress' && match) {
      sock.emit('match:relay', { id: match.id, data: { progress: { score: d.score, done: !!d.done, text: d.text } } });
      const el = $('#vsMe'); if (el) el.textContent = g.id === 'glassbreaker' ? fmt(d.score) + (d.done ? ' · done' : '') : d.text || '';
    }
    if (d.gamoria === 'score') {
      const score = Math.max(0, Math.floor(+d.score || 0));
      if (!S.me) { const t = toast(`You scored <b>${fmt(score)}</b>! <button class="link">Sign in to save scores</button>`, '', '🎯', 7000); $('button', t).onclick = () => openAuth('login', 'Sign in or play as a guest to save your scores.'); return; }
      try {
        const r = await api('/scores', { method: 'POST', body: { game: id, score, mode: match ? 'online' : d.mode, won: d.won } });
        const pop = document.createElement('div'); pop.className = 'score-pop';
        pop.innerHTML = `<b>+${fmt(score)}</b><span>${r.personalBest ? '🔥 New personal best! · ' : ''}Rank #${fmt(r.rank)} in ${esc(g.name)}</span>`;
        document.body.append(pop); setTimeout(() => pop.remove(), 3200);
        loadLb($('#gpPeriod .chip.on')?.dataset.p || 'all'); loadRec();
      } catch (err) { toast(esc(err.message), 'bad'); }
    }
  };
  addEventListener('message', onMsg);
  S.cleanup = () => {
    removeEventListener('message', onMsg);
    FS.listeners.delete(onFs); FS.detach(stage);
    setPlaying(null);
    // Leaving the page while waiting gives up the challenge.
    if (waiting && S.pending === waiting && location.pathname !== `/play/${id}`) cancelPending();
    if (S.match && match && S.match.id === match.id) { sock.emit('match:leave', { id: match.id }); S.match = null; }
  };
}

// ------------------------------------------------------------------ boot
// The page loader (in index.html) stays up until the fonts, the connection, the
// first page's data and the images on screen have loaded. It gives up after 15 s.
const loader = (() => {
  const el = $('#loader'), bar = $('#ldBar'), msg = $('#ldMsg');
  let pct = 8, closed = false;
  const step = (p, text) => { if (closed || !el) return; pct = Math.max(pct, p); bar.style.width = pct + '%'; if (text) msg.textContent = text; };
  const close = () => {
    if (closed || !el) return; closed = true; clearTimeout(cap);
    bar.style.width = '100%';
    setTimeout(() => { el.classList.add('done'); setTimeout(() => el.remove(), 600); }, 250);
  };
  const cap = setTimeout(close, 15e3);
  return { step, close };
})();
const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);
// Images in the first screenful, including lazy ones that are already in view.
function screenImages() {
  const imgs = [...document.querySelectorAll('#main img, #side img')]
    .filter((i) => !i.complete && (i.loading !== 'lazy' || i.getBoundingClientRect().top < innerHeight));
  return Promise.all(imgs.map((i) => new Promise((r) => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); })));
}

(async function boot() {
  $('#main').innerHTML = '<div class="skel" style="height:380px;border-radius:24px"></div>';
  const fonts = withTimeout(document.fonts?.ready || Promise.resolve(), 6e3).then(() => loader.step(30));
  loader.step(15, 'Connecting');
  try { await backendReady(); }
  catch (e) { console.error(e); loader.close(); $('#main').innerHTML = `<div class="empty-state" style="padding:80px 20px"><div class="big">🔌</div>Could not connect to Gamoria. Check your connection and reload.</div>`; return; }
  loader.step(45, 'Loading games');
  S.me = currentUser(); S.token = S.me ? 'firebase' : null;
  connectSocket();
  refreshUnread();
  try { await loadGames(); } catch (e) {}
  loader.step(65, 'Getting the arena ready');
  try { await route(); } catch (e) {}
  loader.step(80, 'Loading images');
  await withTimeout(Promise.all([fonts, screenImages(), document.readyState === 'complete' ? 0 : new Promise((r) => addEventListener('load', r, { once: true }))]), 8e3);
  loader.close();
})();
