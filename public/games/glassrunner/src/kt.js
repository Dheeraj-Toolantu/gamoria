// Small helpers that stand in for the Kotlin standard library in the web port.
// Kotlin Ints are 32-bit and wrap on overflow: use imul / |0 / >>> where the
// original relies on that (hashes), and toInt() for Float -> Int.

export const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x); // coerceIn
export const atLeast = (x, lo) => (x < lo ? lo : x); // coerceAtLeast
export const atMost = (x, hi) => (x > hi ? hi : x); // coerceAtMost
export const toInt = (x) => (Number.isFinite(x) ? Math.trunc(x) | 0 : x > 0 ? 2147483647 : x < 0 ? -2147483648 : 0);
export const roundToInt = (x) => Math.round(x);
/** Kotlin's Int.mod / Float.mod: the result has the sign of the divisor. */
export const mod = (a, n) => { const r = a % n; return r !== 0 && (r < 0) !== (n < 0) ? r + n : r; };
/** Kotlin's integer division (a / b on Ints). */
export const idiv = (a, b) => Math.trunc(a / b) | 0;
export const imul = Math.imul;
export const sign = (x) => (x > 0 ? 1 : x < 0 ? -1 : 0);
export const hypot = Math.hypot;
export const PI = Math.PI;

/** java.lang.String.hashCode. */
export function hashCode(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return h;
}

/** map.getOrPut(key) { make() } for a JS Map. */
export function getOrPut(map, key, make) {
  if (map.has(key)) return map.get(key);
  const v = make(); map.set(key, v); return v;
}

export const minBy = (arr, f) => { let best = null, bv = Infinity; for (const x of arr) { const v = f(x); if (v < bv) { bv = v; best = x; } } return best; }; // minByOrNull
export const maxBy = (arr, f) => { let best = null, bv = -Infinity; for (const x of arr) { const v = f(x); if (v > bv) { bv = v; best = x; } } return best; }; // maxByOrNull
export const sumOf = (arr, f) => arr.reduce((s, x) => s + f(x), 0);
export const last = (arr) => (arr.length ? arr[arr.length - 1] : null); // lastOrNull
export const removeIf = (arr, f) => { let j = 0; for (let i = 0; i < arr.length; i++) if (!f(arr[i])) arr[j++] = arr[i]; const n = arr.length - j; arr.length = j; return n > 0; }; // removeAll { }
export const listOf = (n, f) => Array.from({ length: n }, (_, i) => f(i)); // List(n) { i -> }

/**
 * A subset of String.format: %d, %,d, %s, %.Nf, %0Nd, %%, with an optional + flag.
 * "%,d".format(n) -> kfmt('%,d', n)
 */
export function kfmt(fmt, ...args) {
  let i = 0;
  return fmt.replace(/%([+,0]*)(\d*)(?:\.(\d+))?([dfs%])/g, (m, flags, width, prec, type) => {
    if (type === '%') return '%';
    const v = args[i++];
    let s;
    if (type === 'd') {
      const n = Math.trunc(v);
      s = flags.includes(',') ? Math.abs(n).toLocaleString('en-US') : String(Math.abs(n));
      if (flags.includes('0') && width) s = s.padStart(+width - (n < 0 ? 1 : 0), '0');
      s = (n < 0 ? '-' : flags.includes('+') ? '+' : '') + s;
    } else if (type === 'f') {
      s = Number(v).toFixed(prec === undefined ? 6 : +prec);
      if (flags.includes('+') && v >= 0) s = '+' + s;
    } else s = String(v);
    if (width && !flags.includes('0')) s = s.padStart(+width);
    return s;
  });
}

/**
 * Kotlin enum classes. Declare a JS class whose constructor takes the enum's
 * arguments, then: defineEnum(GlassType, { STANDARD: [1, 25], REINFORCED: [3, 60] })
 * Each entry becomes GlassType.STANDARD with .name and .ordinal, and
 * GlassType.values() / GlassType.valueOf(name) / GlassType.entries work.
 */
export function defineEnum(Cls, entries) {
  const list = [];
  for (const [name, args] of Object.entries(entries)) {
    const v = new Cls(...(args || []));
    Object.defineProperty(v, 'name', { value: name, enumerable: true });
    Object.defineProperty(v, 'ordinal', { value: list.length, enumerable: true });
    v.toString = () => name;
    Cls[name] = v; list.push(v);
  }
  Object.freeze(list);
  Cls.values = () => list.slice();
  Cls.entries = list;
  Cls.valueOf = (n) => { const v = list.find((e) => e.name === n); if (!v) throw new Error(`No enum ${Cls.name}.${n}`); return v; };
  return Cls;
}

/**
 * kotlin.random.Random. new KRandom(seed) for Random(seed); Random (below) for
 * Random.Default. Sequences differ from Kotlin's, which nothing relies on.
 */
export class KRandom {
  constructor(seed) {
    if (seed === undefined) seed = (Math.random() * 4294967296) >>> 0;
    // Mix the seed (it may be a negative or large Int) into a 32-bit state.
    let s = (Number(seed) | 0) ^ 0x9e3779b9;
    s = Math.imul(s ^ (s >>> 16), 0x85ebca6b); s = Math.imul(s ^ (s >>> 13), 0xc2b2ae35); s ^= s >>> 16;
    this.s = s >>> 0 || 1;
  }
  /** 32 random bits as an unsigned number (mulberry32). */
  next32() {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }
  nextFloat() { return this.next32() / 4294967296; }
  nextDouble(a, b) { const r = this.nextFloat(); if (a === undefined) return r; if (b === undefined) return r * a; return a + r * (b - a); }
  /** nextInt() / nextInt(until) / nextInt(from, until) */
  nextInt(a, b) {
    if (a === undefined) return this.next32() | 0;
    if (b === undefined) { b = a; a = 0; }
    if (b <= a) throw new Error('nextInt: empty range');
    return a + Math.floor(this.nextFloat() * (b - a));
  }
  nextBoolean() { return this.nextFloat() < 0.5; }
  nextLong(a, b) { return this.nextInt(a, b); }
}
/** Random.Default: Random.nextFloat(), Random.nextInt(3) ... */
export const Random = new KRandom();

/** list.random(rnd?) */
export const randomOf = (arr, rnd = Random) => arr[rnd.nextInt(arr.length)];
/** list.shuffled(rnd?) */
export function shuffled(arr, rnd = Random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = rnd.nextInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
