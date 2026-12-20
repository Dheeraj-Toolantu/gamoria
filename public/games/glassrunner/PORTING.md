# Glass Breaker web port: conventions

The Android game in `/home/user/dheeraj-toolantu/shadowplay` (Kotlin, `app/src/main/java/com/glassbreaker/`)
is ported file by file to plain JavaScript ES modules in `public/games/glassrunner/src/`.
Each Kotlin file `<pkg>/<File>.kt` becomes `src/<pkg>/<File>.js` (same folder names: `core`, `render`, `ui`,
`screens`, `game`, `audio`, `data`, `engine`). The port should behave and look the same as the original:
translate faithfully, keep names, structure, numbers and comments. Do not redesign or simplify gameplay.

No build step and no libraries: the browser loads the modules directly. Imports use relative paths with
the `.js` extension, e.g. `import { Theme } from '../ui/Theme.js';`.

## Already written (read these before translating)

- `src/gfx.js` – stand-in for `android.graphics` and `MotionEvent`: `Canvas`, `Paint`, `Path`, `RectF`, `Rect`,
  `LinearGradient`, `RadialGradient`, `Shader`, `Bitmap`, `Matrix` (setPolyToPoly only), `Typeface`,
  `PorterDuff`, `PorterDuffColorFilter`, `Color`, `MotionEvent`. Same method names and argument orders as Android
  (overloads such as `drawRect(rect, paint)` / `drawRect(l, t, r, b, paint)` are handled). `new Canvas(bitmap)` draws
  into a bitmap. Paint fields are plain properties (`p.color`, `p.alpha`, `p.style`, `p.strokeWidth`, `p.shader`,
  `p.textSize`, `p.textAlign`, `p.typeface`, `p.textSkewX`, `p.colorFilter`, `p.strokeCap`, `p.strokeJoin`).
- `src/kt.js` – Kotlin stdlib helpers: `clamp` (coerceIn), `atLeast` (coerceAtLeast), `atMost` (coerceAtMost),
  `toInt`, `roundToInt`, `mod` (Kotlin `.mod`), `idiv` (Int / Int), `imul`, `sign`, `hashCode` (String.hashCode),
  `getOrPut(map, key, make)`, `minBy`, `maxBy` (minByOrNull/maxByOrNull), `sumOf`, `last`, `removeIf` (removeAll{}),
  `listOf(n, i => …)` (List(n){}), `kfmt(fmt, …args)` (String.format: `"%,d".format(n)` → `kfmt('%,d', n)`),
  `defineEnum`, `KRandom` (`Random(seed)` → `new KRandom(seed)`), `Random` (Random.Default: `Random.nextFloat()`),
  `randomOf(list, rnd)` (`list.random(rnd)`), `shuffled(list, rnd)`.
- `src/engine/Engine.js` – `Game` (W, H, top, bottom, time, audio, saves, profile, save(), go(), applySettings()),
  `Overlay`, `Screen`, `GameView`, `easeOutBack`, `easeOutCubic`, `easeInOut`, `lerp`. Read it: it shows the style.

## Translation rules (all files must follow these so they fit together)

1. **Exports.** Export every non-private top-level declaration with its Kotlin name. Private top-level
   declarations stay unexported in the module.
2. **`object X`** → `export const X = { … }` (an object literal with properties, getters and methods). Inside its
   methods refer to members as `X.member` (not `this`) so they work when passed around. Nested types of an object
   (e.g. `Theme.Font`, `Catalog.worlds`) become properties of it.
3. **Classes** → JS classes. Constructor `val/var` params become fields. `lateinit`/nullable → plain fields
   (null when unset). `private` members stay as normal fields/methods (no `#`). `companion object` members → `static`.
   `data class` → class; add `copy(changes = {})` only if `.copy(` is used; `==` on data classes → compare fields.
   Kotlin `open val x = 1` that a subclass overrides with `override val x = 2` → a getter in both (`get x() { return 2; }`).
   Computed properties (`val y get() = …`) → getters.
4. **Default and named parameters (important).** For any function, method or constructor that has parameters
   with default values, the JS signature is: the parameters *without* defaults, positionally, in order; then ONE
   options object holding all the parameters *with* defaults, by their Kotlin names, with the same defaults:
   `fun drawText(c, s, x, y, size, color = TEXT, font = Font.HEAD, alpha = 1f)` →
   `drawText(c, s, x, y, size, { color = Theme.TEXT, font = Theme.Font.HEAD, alpha = 1 } = {})`.
   Callers pass required arguments positionally and any defaulted ones, whether Kotlin passed them by name or by
   position, in the object by name: `Theme.drawText(c, "GO", 10f, 20f, 30f, Theme.GOLD, alpha = a)` →
   `Theme.drawText(c, 'GO', 10, 20, 30, { color: Theme.GOLD, alpha: a })`. A trailing lambda that fills a defaulted
   parameter also goes in the object: `Button("PLAY", Icon.NEXT) { go() }` → `new Button({ label: 'PLAY', icon: Icon.NEXT, onClick: () => go() })`.
   When you call something defined in another file, open that Kotlin file to see which parameters have defaults.
   Overrides keep the same shape (e.g. `draw(c, { alpha = 1 } = {})`).
5. **Enums** → `export class GlassType { constructor(hits, points) { this.hits = hits; this.points = points; } }`
   then `defineEnum(GlassType, { STANDARD: [1, 25], REINFORCED: [3, 60] });`. Entries have `.name` and `.ordinal`;
   `GlassType.values()`, `GlassType.entries`, `GlassType.valueOf('STANDARD')`. Enum bodies with methods → class methods.
   `when (x) { A -> … }` on enums → `switch`/`if` comparing with `===`.
6. **Numbers.** Floats and Ints are JS numbers. Drop `f` suffixes. Where Kotlin divides two Ints, use `idiv(a, b)`.
   `x.toInt()` → `toInt(x)` (truncates). `toFloat()`/`toDouble()` disappear. Where Ints overflow on purpose (hashing:
   `*`, `shl`, `ushr`, `xor`), use `Math.imul(a, b)`, `<<`, `>>>`, `^` and `| 0` so results match 32-bit Ints;
   `x ushr n` → `x >>> n` (then `| 0` if the result is used as an Int that could be negative… `ushr` results are
   non-negative, so `% n` on them is fine). `Long` values used in hashes: treat as `| 0` Ints.
   Colour literals: `0xFF29E6FF.toInt()` → `(0xFF29E6FF | 0)`. `Color.argb(...)` → `Color.argb(...)` from gfx.js.
7. **Collections.** `ArrayList`/`mutableListOf`/`listOf(a,b)` → arrays; `HashMap`/`mutableMapOf` → `Map` (or plain
   objects only for JSON data); `HashSet`/`setOf` → `Set`. `forEach`, `map`, `filter`, `any` (`some`), `all` (`every`),
   `count {}` (`filter().length`), `sumOf`, `first {}` (`find`), `firstOrNull` (`find(...) ?? null`), `indexOfFirst`
   (`findIndex`), `removeAll {}` (`removeIf(arr, f)` from kt.js, mutating), `x in list` (`list.includes(x)`),
   `list.size` (`.length`), `getOrNull(i)` (`list[i] ?? null`), `until`/`..` loops → `for` loops. `repeat(n)` → for.
   `FloatArray(n)` → `new Float32Array(n)` or `new Array(n).fill(0)`.
8. **Strings.** Templates → template literals. `"%,d".format(n)` → `kfmt('%,d', n)`. `.uppercase()` → `.toUpperCase()`.
9. **Null safety.** `?.` stays `?.`; `!!` disappears; `?:` → `??`; `let`/`also`/`apply`/`run` → plain code.
10. **Platform code** (Context, files, SoundPool, MediaPlayer, Vibrator, Activity) is replaced by the web
    equivalent; this only appears in `audio/Audio.kt`, `data/Save.kt` and `MainActivity.kt` (see the group notes).
11. Keep each file's header comment (adapted) and its doc comments. Write clean code, no TODO stubs: everything the
    Kotlin file does must be ported.

## Symbol index (Kotlin file → JS module, exported names)

```
audio/Audio.js        Sfx (enum), Track (enum), AudioManager, Synth
core/AutoPilot.js     AutoPilot
core/Defs.js          Tuning, Response (enum), ObstacleKind (enum), GlassType (enum), PowerUp (enum), Upgrade (enum),
                      Effects, CharacterDef, BallDef, Scenery (enum), WorldDef, Catalog, Stat (enum), MissionDef, Missions
core/Director.js      Difficulty, RunDifficultyDirector, Hazard, PlanStep, Plan, Fairness
core/Gesture.js       GestureType (enum), GestureRecognizer
core/Patterns.js      Row, Pattern, PatternLibrary
core/RunSim.js        RunConfig, RunnerState (enum), Obstacle, Coin, Pickup, Ball, EvType (enum), Ev, RunStats,
                      TutReq (enum), TutorialStep, RunSim
data/Save.js          RunRecord, Profile, SaveManager, today
engine/Engine.js      Game, Overlay, Screen, GameView, easeOutBack, easeOutCubic, easeInOut, lerp   (done)
engine/Particles.js   Particles
game/Overlays.js      PauseOverlay, GameOverOverlay, ConfirmOverlay, InfoOverlay
game/RunScreen.js     RunScreen
render/Camera3D.js    Camera3D, Draw3D
render/GlassFx.js     GlassFx
render/RunnerArt.js   Pose (enum), RunnerArt
render/Textures.js    Textures
render/WorldRenderer.js WorldRenderer
screens/Common.js     MenuBackdrop, PageScreen
screens/Home.js       Logo, SplashScreen, HomeScreen
screens/Pages.js      ResultsScreen, HowToScreen, WorldScreen, CharactersScreen, BallsScreen, UpgradesScreen,
                      MissionsScreen, ShopScreen, SettingsScreen
ui/Icons.js           Icon (enum), Icons
ui/Theme.js           Theme (incl. Theme.Font enum)
ui/Widgets.js         TouchEvent, Widget, ButtonStyle (enum), Button, Toggle
main.js               (written by the lead) entry point, replaces MainActivity
gamoria.js            (written by the lead) reportRun(record) for the Gamoria site
```

Kotlin files may also declare top-level extension functions or helpers; if one is used from another file,
export it as a plain function taking the receiver first (`fun Float.foo()` → `export function foo(self)`), and
mention it in your report.

## Checking your work

Each file must parse: `node --input-type=module --check < src/core/Defs.js`. Also check that every name you import
exists in the module you import it from (per the index above or that module's source if it is already written).
Don't wait for other modules; the lead tests the whole game in a browser afterwards.
