// Port of core/Patterns.kt.

/**
 * Obstacle patterns are data: rows of three lane cells placed at times (seconds of running) after
 * the pattern start. Timing in seconds (not metres) keeps reaction budgets constant as speed rises.
 *
 * Cell codes:  .  empty        b  low wall (jump)     k  barricade (jump/lane)   d  damaged road (jump)
 *              g  road gap      v  parked car          V  oncoming car            o  overhead beam (slide)
 *              T  truck (lane change only)
 *              S/R/C/N/A/M  standard / reinforced / crystal / neon / armoured / mystery glass
 *              W  linked glass wall panel     B  boss glass (linked)    m  moving glass panel (oscillates across lanes)
 *              p  power-up
 * Coins: a lane marked 'c' gets a coin trail from that row to the next row (or ~1 s).
 */
export class Row {
  constructor(t, cells, { coins = '...' } = {}) { this.t = t; this.cells = cells; this.coins = coins; }
}

export class Pattern {
  constructor(name, tier, intensity, rows) { this.name = name; this.tier = tier; this.intensity = intensity; this.rows = rows; }
  get duration() { return Math.max(...this.rows.map((it) => it.t)); }
  get hasGlass() { return this.rows.some((r) => [...r.cells].some((it) => 'SRCNAMWmB'.includes(it))); }
}

/** Spec format: "time cells [coins]; ..." */
function p(name, tier, intensity, spec) {
  return new Pattern(name, tier, intensity,
    spec.split(';').map((it) => it.trim()).filter((it) => it.length > 0).map((r) => {
      const parts = r.split(/\s+/);
      return new Row(parseFloat(parts[0]), parts[1], { coins: parts[2] ?? '...' });
    }));
}

const all = [
  // ---- recovery / coin runs (any tier)
  p('coin_lane', 0, 0, '0 ... .c.; 1.4 ... c..'),
  p('coin_weave', 0, 0, '0 ... c..; 1.0 ... .c.; 2.0 ... ..c'),
  p('powerup_lane', 0, 0, '0 ... .c.; 1.2 .p. ...'),
  p('coin_wide', 0, 0, '0 ... c.c; 1.3 ... .c.'),

  // ---- tier 0: warm-up, one obstacle type, simple glass
  p('w_glass_center', 0, 1, '0 .S. ...'),
  p('w_glass_left', 0, 1, '0 S.. .c.'),
  p('w_glass_right', 0, 1, '0 ..S .c.'),
  p('w_barrier_center', 0, 1, '0 .b. .c.'),
  p('w_barrier_all', 0, 1, '0 bbb ...'),
  p('w_trucks', 0, 1, '0 T.T .c.'),
  p('w_overhead_all', 0, 1, '0 ooo ...'),
  p('w_glass_row', 0, 1, '0 SSS ...'),

  // ---- tier 1: coins plus one hazard; occasional glass
  p('t1_trucks_side', 1, 1, '0 TT. ..c'),
  p('t1_trucks_side2', 1, 1, '0 .TT c..'),
  p('t1_barrier_glass', 1, 1, '0 b.S .c.'),
  p('t1_gap', 1, 1, '0 ggg .c.'),
  p('t1_damaged', 1, 1, '0 d.d .c.'),
  p('t1_cars', 1, 1, '0 v.v ...'),
  p('t1_overhead_pair', 1, 1, '0 o.o .c.'),
  p('t1_glass_pair', 1, 1, '0 .S. ...; 1.3 S.. ...'),
  p('t1_barricade', 1, 1, '0 .k. c.c'),

  // ---- tier 2: two-step patterns, mixed jump / slide / glass
  p('t2_jump_slide', 2, 2, '0 bbb ...; 1.1 ooo ...'),
  p('t2_slide_jump', 2, 2, '0 ooo ...; 1.1 kkk ...'),
  p('t2_truck_shift', 2, 2, '0 TT. ..c; 1.4 .TT c..'),
  p('t2_glass_jump', 2, 2, '0 .S. ...; 1.2 bbb ...'),
  p('t2_slalom', 2, 2, '0 T.. .c.; 1.2 ..T .c.; 2.4 T.. ...'),
  p('t2_combo_glass', 2, 2, '0 S.. ...; 0.6 .S. ...; 1.2 ..S ...'),
  p('t2_cars_overhead', 2, 2, '0 v.v ...; 1.2 .o. ...'),
  p('t2_glass_wall', 2, 2, '0 WWW ...'),
  p('t2_gap_glass', 2, 2, '0 ggg ...; 1.2 .S. ...'),

  // ---- tier 3: moving vehicles and panels, tighter lane choices
  p('t3_oncoming', 3, 2, '0 .V. c.c'),
  p('t3_oncoming_pair', 3, 2, '0 V.V ...; 1.4 .b. ...'),
  p('t3_moving_glass', 3, 2, '0 .m. ...'),
  p('t3_reinforced', 3, 2, '0 .R. ...'),
  p('t3_gap_slide', 3, 2, '0 ggg ...; 1.2 ooo ...'),
  p('t3_crystal', 3, 2, '0 C.C ...; 1.1 .T. ...'),
  p('t3_mystery', 3, 1, '0 .M. ...'),
  p('t3_neon_row', 3, 2, '0 NNN ...; 1.0 .T. ...'),
  p('t3_truck_gap', 3, 3, '0 T.T ...; 1.1 .g. ...; 2.2 .o. ...'),

  // ---- tier 4: reinforced glass, multi-lane patterns, combo opportunities
  p('t4_reinforced_trio', 4, 2, '0 RTR ...'),
  p('t4_armoured', 4, 3, '0 TAT ...'),
  p('t4_mixed', 4, 3, '0 bT. ...; 1.1 ToT ...; 2.2 .bb c..'),
  p('t4_gauntlet', 4, 3, '0 SSS ...; 0.9 NNN ...; 1.8 RRR ...'),
  p('t4_oncoming_glass', 4, 3, '0 V.S ...'),
  p('t4_moving_combo', 4, 2, '0 .m. ...; 1.2 S.S ...'),
  p('t4_wall_jump', 4, 3, '0 WWW ...; 1.0 bbb ...'),

  // ---- tier 5: endurance, dense combinations with recovery windows
  p('t5_dense', 5, 3, '0 bTo ...; 1.0 .S. ...; 2.0 oTb ...'),
  p('t5_zigzag', 5, 3, '0 TT. ...; 1.0 .TT ...; 2.0 TT. ...'),
  p('t5_triple', 5, 3, '0 ggg ...; 1.0 ooo ...; 2.0 kkk ...'),
  p('t5_chaos_glass', 5, 3, '0 SRS ...; 0.8 .m. ...; 1.6 NAN ...'),
  p('t5_oncoming_slalom', 5, 3, '0 V.T ...; 1.2 T.V ...'),

  // ---- boss glass: a linked armoured wall across all lanes, forced every 1000 m (never picked randomly)
  p('boss_wall', 99, 3, '0 BBB ...; 1.4 ... ccc'),
];

export const PatternLibrary = {
  all,

  boss: all.find((it) => it.name === 'boss_wall'),

  recovery: all.filter((it) => it.intensity === 0),

  /** First-run tutorial (see RunSim.TutorialStep). */
  tutorial: p('tutorial', 0, 0,
    '3.0 .S. ...; 6.0 ... c..; 7.0 .TT c..; 10.5 kkk ...; 13.5 ooo ...; 16.5 TT. ...; 19.5 ggg ...; 22.5 SSS ...; 24.0 SSS ...; 25.5 SSS ...'),
};
