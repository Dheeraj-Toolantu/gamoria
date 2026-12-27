// Key bindings: the defaults, the player's own choices (saved with the settings) and key names for
// the screen. Three sets: p1 and p2 (fights) and br (extra Rann Bhoomi actions, used with p1's keys).
// Mouse buttons are written Mouse0 (left), Mouse1 (middle), Mouse2 (right) and work in Rann Bhoomi.
export const DEFAULT_KEYS = {
  p1: { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'], light: ['KeyJ'], heavy: ['KeyK'], block: ['KeyL'], dodge: ['ShiftLeft'], jump: ['Space'], special: ['KeyU'], ult: ['KeyI'] },
  p2: { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'], light: ['Numpad1', 'Comma'], heavy: ['Numpad2', 'Period'], block: ['Numpad3', 'Slash'], dodge: ['Numpad0', 'ShiftRight'], jump: ['Numpad5', 'Enter'], special: ['Numpad4', 'Semicolon'], ult: ['Numpad6', 'Quote'] },
  br: { aim: ['Mouse2', 'KeyV'], attack: ['Mouse0'], power: ['Mouse1'], zoom: ['KeyZ'], throw: ['KeyG'], use: ['KeyF', 'KeyE'], swap: ['KeyR', 'KeyX', 'Digit1', 'Digit2'], relic: ['KeyQ'], heal: ['KeyH'], guard: ['KeyC'], map: ['KeyM', 'Tab'] },
};
const FIGHT = { up: 'Move up', down: 'Move down', left: 'Move left', right: 'Move right', light: 'Light attack', heavy: 'Heavy attack', block: 'Block / parry', dodge: 'Dodge', jump: 'Jump', special: 'Special', ult: 'Astra' };
export const KEY_LABELS = {
  p1: FIGHT, p2: FIGHT,
  br: { aim: 'Aim (scope)', attack: 'Attack (mouse)', power: 'Heavy attack (mouse)', zoom: 'Change scope zoom', throw: 'Throw weapon', use: 'Use / pick up / ride', swap: 'Swap weapon', relic: 'Relic power', heal: 'Heal', guard: 'Block (second key)', map: 'Map' },
};
export const RESERVED = ['Escape', 'KeyP']; // pause
// Sets that are in use at the same time, so one key cannot do two things in them.
const SHARES = { p1: ['p1', 'br', 'p2'], p2: ['p2', 'p1'], br: ['br', 'p1'] };

export const KEYS = { p1: {}, p2: {}, br: {} };
const validCode = (c, set) => typeof c === 'string' && /^\w{1,24}$/.test(c) && !RESERVED.includes(c) && (set === 'br' || !c.startsWith('Mouse'));
export function applyKeys(saved) {
  for (const set in DEFAULT_KEYS) for (const a in DEFAULT_KEYS[set]) {
    const own = saved?.[set]?.[a], ok = Array.isArray(own) ? own.filter((c) => validCode(c, set)) : null;
    KEYS[set][a] = ok && (ok.length || !own.length) ? ok : [...DEFAULT_KEYS[set][a]];
  }
}
applyKeys();
// Give `code` to an action. If another action has that key it takes this action's old one, so no
// action is left without a key. Returns that other action's label, or null.
export function bindKey(set, act, code) {
  if (!validCode(code, set)) return null;
  const old = KEYS[set][act].filter((c) => c !== code); let taken = null;
  for (const s of SHARES[set]) for (const a in KEYS[s]) {
    if (s === set && a === act || !KEYS[s][a].includes(code)) continue;
    const rest = KEYS[s][a].filter((c) => c !== code);
    const give = old.find((c) => validCode(c, s) && !rest.includes(c));
    KEYS[s][a] = rest.length || !give ? rest : [give];
    taken = (s === 'p2' ? 'Player 2: ' : s === 'p1' && set === 'p2' ? 'Player 1: ' : '') + KEY_LABELS[s][a];
  }
  KEYS[set][act] = [code];
  return taken;
}
export const packKeys = () => JSON.parse(JSON.stringify(KEYS));
export const isBound = (code) => Object.values(KEYS).some((set) => Object.values(set).some((L) => L.includes(code)));

const NAMES = { ShiftLeft: 'Shift', ShiftRight: 'Right Shift', ControlLeft: 'Ctrl', ControlRight: 'Right Ctrl', AltLeft: 'Alt', AltRight: 'Right Alt', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', Minus: '-', Equal: '=', Backquote: '`', Mouse0: 'Left mouse', Mouse1: 'Middle mouse', Mouse2: 'Right mouse', CapsLock: 'Caps Lock' };
export const codeName = (c) => NAMES[c] || (/^Mouse\d$/.test(c) ? 'Mouse ' + (+c[5] + 1) : c.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num '));
export const keyName = (set, act) => (KEYS[set][act][0] ? codeName(KEYS[set][act][0]) : 'no key');
// Rewrites the default letters in a help text ("J, J, K") as the player's own keys.
const LETTER = { W: 'up', S: 'down', A: 'left', D: 'right', J: 'light', K: 'heavy', L: 'block', Shift: 'dodge', Space: 'jump', U: 'special', I: 'ult' };
export const keyText = (t) => t.replace(/\b(Space|Shift|[WASDJKLUI])\b/g, (m) => keyName('p1', LETTER[m]));
