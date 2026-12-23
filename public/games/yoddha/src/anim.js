// Pose library. Angles are degrees, Euler XYZ, per joint.
// Conventions (character faces +Z, left side is +X):
//   shoulder/elbow/thigh X < 0 swings forward; knee X > 0 bends back;
//   spine/chest/head X > 0 leans forward; left shoulder +Z abducts, right shoulder -Z abducts.
export const JOINTS = ['hips', 'spine', 'chest', 'neck', 'head', 'shL', 'elL', 'haL', 'shR', 'elR', 'haR', 'thL', 'knL', 'ftL', 'thR', 'knR', 'ftR'];
const D = Math.PI / 180;

const GUARD = {
  y: -0.07, z: 0, pitch: 0, roll: 0,
  j: {
    hips: [0, -22, 0], spine: [4, 8, 0], chest: [4, 12, 0], neck: [0, 0, 0], head: [-4, 0, 0],
    shL: [-55, 0, 22], elL: [-100, 0, 0], haL: [0, 0, 0],
    shR: [-35, 0, -20], elR: [-110, 0, 0], haR: [0, 0, 0],
    thL: [-28, 8, 8], knL: [32, 0, 0], thR: [22, -6, -8], knR: [28, 0, 0],
  },
};

// Partial poses, overlaid on a fighter's own guard stance.
const P = {
  idle: {},
  jabR: { j: { shR: [-92, 0, -4], elR: [-8, 0, 0], chest: [6, -28, 0], spine: [6, -12, 0], shL: [-50, 0, 30], elL: [-110, 0, 0] }, z: 0.12 },
  jabR_w: { j: { shR: [-40, 0, -25], elR: [-130, 0, 0], chest: [4, 25, 0] } },
  slashR: { j: { shR: [-88, 0, 35], elR: [-12, 0, 0], chest: [8, -42, 0], spine: [6, -18, 0], haR: [0, 0, -20] }, z: 0.1 },
  slashR_w: { j: { shR: [-80, 0, -85], elR: [-40, 0, 0], chest: [0, 45, 0], spine: [0, 15, 0] } },
  overhead: { y: -0.2, j: { shR: [-62, 0, -8], shL: [-62, 0, 8], elR: [-8, 0, 0], elL: [-8, 0, 0], chest: [34, 0, 0], spine: [18, 0, 0], thL: [-60, 0, 8], knL: [80, 0, 0], thR: [35, 0, -8], knR: [40, 0, 0] }, z: 0.18 },
  overhead_w: { y: 0.02, j: { shR: [-175, 0, -12], shL: [-175, 0, 12], elR: [-35, 0, 0], elL: [-35, 0, 0], chest: [-18, 0, 0], spine: [-8, 0, 0] } },
  uppercut: { y: 0.06, j: { shR: [-170, 0, -12], elR: [-15, 0, 0], shL: [-170, 0, 12], elL: [-15, 0, 0], chest: [-16, -15, 0], spine: [-8, 0, 0], head: [-15, 0, 0], thR: [10, 0, 0], knR: [5, 0, 0], thL: [-20, 0, 0], knL: [10, 0, 0] } },
  uppercut_w: { y: -0.22, j: { shR: [-15, 0, -10], elR: [-95, 0, 0], shL: [-15, 0, 10], elL: [-95, 0, 0], chest: [28, 20, 0], thL: [-55, 0, 8], knL: [85, 0, 0], thR: [20, 0, -8], knR: [70, 0, 0] } },
  frontKick: { j: { thR: [-98, 0, -4], knR: [4, 0, 0], ftR: [-20, 0, 0], chest: [-16, 0, 0], spine: [-8, 0, 0], thL: [0, 0, 0], knL: [10, 0, 0], shR: [-20, 0, -40], shL: [-40, 0, 40] } },
  frontKick_w: { j: { thR: [-80, 0, -4], knR: [115, 0, 0], chest: [-4, 0, 0] } },
  roundhouse: { j: { hips: [0, -75, -8], thR: [-90, 0, -60], knR: [8, 0, 0], chest: [-10, 50, 18], spine: [0, 20, 0], thL: [0, 0, 0], knL: [10, 0, 0], shR: [-10, 0, -70], shL: [-60, 0, 50] } },
  roundhouse_w: { j: { hips: [0, 20, 0], thR: [-60, 0, -45], knR: [110, 0, 0], chest: [0, -10, 0] } },
  sweep: { y: -0.5, j: { hips: [0, -60, 0], thR: [-70, 0, -55], knR: [10, 0, 0], thL: [-80, 0, 10], knL: [150, 0, 0], chest: [35, 40, 0], spine: [15, 0, 0], shL: [-20, 0, 70], shR: [-50, 0, -40] } },
  sweep_w: { y: -0.45, j: { thL: [-80, 0, 10], knL: [150, 0, 0], thR: [-40, 0, -20], knR: [90, 0, 0], chest: [30, -10, 0] } },
  thrust: { z: 0.3, y: -0.12, j: { shR: [-92, 0, 2], elR: [-4, 0, 0], chest: [10, -32, 0], spine: [8, -10, 0], thL: [-62, 0, 8], knL: [70, 0, 0], thR: [32, 0, -8], knR: [15, 0, 0], shL: [-60, 0, 25], elL: [-60, 0, 0] } },
  thrust_w: { j: { shR: [-55, 0, -25], elR: [-120, 0, 0], chest: [0, 38, 0] } },
  bowShot: { j: { chest: [0, 62, 0], spine: [0, 18, 0], shL: [-90, 0, -8], elL: [-2, 0, 0], shR: [-80, 0, -75], elR: [-30, 0, 0], head: [0, -55, 0] } },
  bowShot_w: { j: { chest: [0, 62, 0], spine: [0, 18, 0], shL: [-90, 0, -8], elL: [-2, 0, 0], shR: [-92, 0, -25], elR: [-150, 0, 0], head: [0, -55, 0] } },
  skyShot: { y: -0.04, j: { chest: [-35, 50, 0], spine: [-10, 10, 0], shL: [-160, 0, -10], elL: [-2, 0, 0], shR: [-120, 0, -60], elR: [-50, 0, 0], head: [-35, -40, 0] } },
  skyShot_w: { j: { chest: [-35, 50, 0], spine: [-10, 10, 0], shL: [-160, 0, -10], elL: [-2, 0, 0], shR: [-150, 0, -10], elR: [-150, 0, 0], head: [-35, -40, 0] } },
  cast: { z: 0.1, j: { shR: [-88, 0, 12], elR: [-6, 0, 0], shL: [-88, 0, -12], elL: [-6, 0, 0], haR: [-60, 0, 0], haL: [-60, 0, 0], chest: [10, -5, 0], thL: [-50, 0, 8], knL: [55, 0, 0], thR: [30, 0, -8] } },
  cast_w: { y: -0.12, j: { shR: [15, 0, -25], elR: [-105, 0, 0], shL: [15, 0, 25], elL: [-105, 0, 0], chest: [0, 35, 0] } },
  slam: { y: -0.55, z: 0.15, j: { shR: [-40, 0, -6], shL: [-40, 0, 6], elR: [-5, 0, 0], elL: [-5, 0, 0], chest: [55, 0, 0], spine: [20, 0, 0], thL: [-90, 0, 10], knL: [100, 0, 0], thR: [10, 0, -10], knR: [110, 0, 0] } },
  slam_w: { y: 0.1, j: { shR: [-178, 0, -10], shL: [-178, 0, 10], elR: [-30, 0, 0], elL: [-30, 0, 0], chest: [-22, 0, 0], spine: [-10, 0, 0], thR: [-30, 0, 0], knR: [40, 0, 0] } },
  spinSlash: { j: { shR: [-90, 0, -80], elR: [-5, 0, 0], shL: [-90, 0, 80], elL: [-5, 0, 0], chest: [5, 0, 0] } },
  spinSlash_w: { j: { shR: [-60, 0, 40], elR: [-60, 0, 0], shL: [-60, 0, -40], elL: [-60, 0, 0], chest: [0, 40, 0] } },
  dashSlash: { y: -0.2, z: 0.2, j: { shR: [-40, 0, -70], elR: [-5, 0, 0], shL: [-30, 0, 70], elL: [-5, 0, 0], chest: [40, 0, 0], spine: [15, 0, 0], thL: [-70, 0, 8], knL: [80, 0, 0], thR: [40, 0, -8], knR: [20, 0, 0] } },
  dashSlash_w: { y: -0.25, j: { shR: [-80, 0, 40], elR: [-80, 0, 0], shL: [-80, 0, -40], elL: [-80, 0, 0], chest: [30, 0, 0] } },
  airKick: { j: { thR: [-95, 0, 0], knR: [0, 0, 0], thL: [-40, 0, 0], knL: [110, 0, 0], chest: [-22, 0, 0], shR: [-30, 0, -60], shL: [-30, 0, 60] } },
  airKick_w: { j: { thR: [-90, 0, 0], knR: [120, 0, 0], thL: [-60, 0, 0], knL: [110, 0, 0] } },
  airSmash: { j: { shR: [-40, 0, -6], shL: [-40, 0, 6], elR: [-5, 0, 0], elL: [-5, 0, 0], chest: [45, 0, 0], thR: [-60, 0, 0], knR: [60, 0, 0], thL: [-70, 0, 0], knL: [90, 0, 0] } },
  airSmash_w: { j: { shR: [-175, 0, -12], shL: [-175, 0, 12], elR: [-30, 0, 0], elL: [-30, 0, 0], chest: [-25, 0, 0], thR: [-40, 0, 0], knR: [90, 0, 0], thL: [-40, 0, 0], knL: [90, 0, 0] } },
  ultCharge: { y: -0.08, j: { shR: [-20, 0, -80], shL: [-20, 0, 80], elR: [-30, 0, 0], elL: [-30, 0, 0], chest: [-18, 0, 0], head: [-25, 0, 0], hips: [0, 0, 0], thL: [-10, 0, 18], knL: [20, 0, 0], thR: [-10, 0, -18], knR: [20, 0, 0] } },
  ultCharge_w: { y: -0.2, j: { shR: [-60, 0, -10], shL: [-60, 0, 10], elR: [-130, 0, 0], elL: [-130, 0, 0], chest: [30, 0, 0], head: [20, 0, 0], hips: [0, 0, 0], thL: [-30, 0, 18], knL: [60, 0, 0], thR: [-30, 0, -18], knR: [60, 0, 0] } },
  block: { y: -0.12, j: { shR: [-112, 0, 28], elR: [-125, 0, 0], shL: [-112, 0, -28], elL: [-125, 0, 0], chest: [12, 0, 0], head: [12, 0, 0], hips: [0, -10, 0] } },
  hitH: { j: { head: [-35, 10, 0], chest: [-28, 10, 0], spine: [-12, 0, 0], shR: [-30, 0, -45], shL: [-30, 0, 45], elR: [-40, 0, 0], elL: [-40, 0, 0] }, z: -0.08 },
  hitB: { y: -0.12, j: { head: [25, 0, 0], chest: [38, 0, 0], spine: [18, 0, 0], shR: [-50, 0, -25], shL: [-50, 0, 25], elR: [-60, 0, 0], elL: [-60, 0, 0] } },
  stagger: { j: { head: [-30, 20, 10], chest: [-30, 15, 10], spine: [-12, 0, 0], shR: [-20, 0, -80], shL: [-20, 0, 80], elR: [-20, 0, 0], elL: [-20, 0, 0] } },
  air: { j: { head: [-30, 0, 0], chest: [-25, 0, 0], shR: [-120, 0, -50], shL: [-120, 0, 50], elR: [-30, 0, 0], elL: [-30, 0, 0], thR: [-40, 0, 0], knR: [70, 0, 0], thL: [-10, 0, 0], knL: [40, 0, 0] } },
  down: { y: 0.02, pitch: -84, j: { hips: [0, 0, 0], spine: [0, 0, 0], chest: [0, 0, 0], head: [10, 0, 0], shR: [-150, 0, -40], shL: [-150, 0, 40], elR: [-30, 0, 0], elL: [-30, 0, 0], thR: [-10, 0, -10], knR: [30, 0, 0], thL: [-25, 0, 10], knL: [50, 0, 0] } },
  getup: { y: -0.45, j: { hips: [0, 0, 0], chest: [30, 0, 0], thL: [-90, 0, 10], knL: [120, 0, 0], thR: [-40, 0, -10], knR: [130, 0, 0], shR: [-30, 0, -40], shL: [-30, 0, 40] } },
  jump: { j: { thR: [-80, 0, 0], knR: [110, 0, 0], thL: [-40, 0, 0], knL: [90, 0, 0], shR: [-80, 0, -50], shL: [-80, 0, 50], elR: [-60, 0, 0], elL: [-60, 0, 0], chest: [10, 0, 0] } },
  land: { y: -0.22, j: { thR: [-50, 0, -8], knR: [80, 0, 0], thL: [-50, 0, 8], knL: [80, 0, 0], chest: [20, 0, 0] } },
  dodge: { y: -0.32, j: { chest: [28, 0, 22], spine: [10, 0, 10], head: [10, 0, 0], thL: [-70, 0, 15], knL: [100, 0, 0], thR: [-10, 0, -15], knR: [60, 0, 0], shR: [-60, 0, -30], shL: [-60, 0, 30] } },
  salute: { y: 0, j: { hips: [0, 0, 0], spine: [0, 0, 0], chest: [8, 0, 0], head: [12, 0, 0], shR: [-35, 0, 30], elR: [-115, 0, 0], shL: [-35, 0, -30], elL: [-115, 0, 0], haR: [0, 0, 0], thL: [0, 0, 4], knL: [0, 0, 0], thR: [0, 0, -4], knR: [0, 0, 0] } },
  victory: { y: 0, j: { hips: [0, 0, 0], spine: [0, 0, 0], chest: [-10, -10, 0], head: [-15, 0, 0], shR: [-170, 0, -25], elR: [-15, 0, 0], shL: [-20, 0, 25], elL: [-90, 0, 0], thL: [-10, 0, 12], knL: [10, 0, 0], thR: [5, 0, -12], knR: [5, 0, 0] } },
  victory2: { y: -0.05, j: { hips: [0, 0, 0], chest: [-8, 0, 0], head: [-10, 0, 0], shR: [-30, 0, -70], elR: [-110, 0, 0], shL: [-30, 0, 70], elL: [-110, 0, 0], thL: [-5, 0, 16], thR: [-5, 0, -16], knL: [10, 0, 0], knR: [10, 0, 0] } },
  // Signature victory poses (held after each warrior's victory flourish).
  vic_dhanurdhar: { y: -0.44, j: { hips: [0, 0, 0], spine: [4, 0, 0], chest: [-6, 0, 0], head: [-22, 0, 0], shL: [-162, 0, 14], elL: [-8, 0, 0], haL: [80, 0, 0], shR: [-48, 0, -14], elR: [-128, 0, 0], haR: [0, 0, 0], thL: [-88, 0, 6], knL: [90, 0, 0], thR: [6, 0, -6], knR: [96, 0, 0] } },
  vic_vajra: { y: -0.1, j: { hips: [0, 0, 0], spine: [-6, 0, 0], chest: [-18, 0, 0], head: [-30, 0, 0], shR: [-150, 0, -38], elR: [-140, 0, 0], shL: [-38, 0, -12], elL: [-132, 0, 0], thL: [-12, 0, 22], knL: [26, 0, 0], thR: [-12, 0, -22], knR: [26, 0, 0] } },
  vic_twinblade: { y: -0.1, j: { hips: [0, -10, 0], spine: [0, 0, 0], chest: [2, 10, 0], head: [6, 0, 0], shR: [-96, 0, 26], elR: [-52, 0, 0], shL: [-96, 0, -26], elL: [-52, 0, 0], haR: [0, 0, 25], haL: [0, 0, -25], thL: [-22, 0, 10], knL: [28, 0, 0], thR: [16, 0, -8], knR: [22, 0, 0] } },
  vic_suryaveer: { y: -0.02, j: { hips: [0, 0, 0], spine: [-4, 0, 0], chest: [-12, -10, 0], head: [-28, -10, 0], shL: [-168, 0, 8], elL: [-12, 0, 0], shR: [-18, 0, -18], elR: [-78, 0, 0], thL: [-6, 0, 10], knL: [8, 0, 0], thR: [4, 0, -10], knR: [6, 0, 0] } },
  vic_vayurakshak: { y: 0, j: { hips: [0, 0, 0], spine: [-6, 0, 0], chest: [-14, 0, 0], head: [-16, 0, 0], shL: [-12, 0, 86], elL: [-12, 0, 0], shR: [-12, 0, -86], elR: [-12, 0, 0], thL: [-18, 0, 4], knL: [34, 0, 0], thR: [-4, 0, -4], knR: [52, 0, 0] } },
  vic_chhayaketu: { y: -0.04, j: { hips: [0, 14, 0], spine: [0, 0, 0], chest: [-6, 8, 0], head: [14, 18, 6], shL: [-22, -62, 6], elL: [-104, 0, 0], shR: [-26, 62, -6], elR: [-98, 0, 0], thL: [-6, 0, 8], knL: [8, 0, 0], thR: [8, 0, -6], knR: [4, 0, 0] } },
  // Rann Bhoomi locomotion: an upright, forward-leaning run with pumping arms (the procedural
  // cycle in Fighter.animate swings the limbs over it), the javelin throw, and riding poses.
  run: { y: -0.03, pitch: 7, j: { hips: [0, 0, 0], spine: [5, 0, 0], chest: [5, 0, 0], neck: [0, 0, 0], head: [-10, 0, 0], shL: [-8, 0, 9], elL: [-82, 0, 0], haL: [0, 0, 0], shR: [-8, 0, -9], elR: [-82, 0, 0], haR: [0, 0, 0], thL: [0, 0, 3], knL: [10, 0, 0], thR: [0, 0, -3], knR: [10, 0, 0] } },
  throwR_w: { y: -0.06, z: -0.12, j: { chest: [-14, 48, 0], spine: [-6, 16, 0], head: [0, -40, 0], shR: [-150, 0, -40], elR: [-35, 0, 0], shL: [-80, 0, 15], elL: [-15, 0, 0], thL: [-30, 0, 6], knL: [20, 0, 0], thR: [25, 0, -6], knR: [30, 0, 0] } },
  throwR: { y: -0.12, z: 0.22, j: { chest: [24, -30, 0], spine: [10, -10, 0], head: [-6, 10, 0], shR: [-70, 0, 6], elR: [-4, 0, 0], shL: [-10, 0, 30], elL: [-70, 0, 0], thL: [-55, 0, 8], knL: [55, 0, 0], thR: [30, 0, -8], knR: [12, 0, 0] } },
  rideCycle: { y: 0, pitch: 18, j: { hips: [0, 0, 0], spine: [10, 0, 0], chest: [12, 0, 0], head: [-26, 0, 0], shL: [-62, 0, 14], elL: [-22, 0, 0], shR: [-62, 0, -14], elR: [-22, 0, 0], thL: [-62, 0, 4], knL: [72, 0, 0], thR: [-62, 0, -4], knR: [72, 0, 0] } },
  rideMoped: { y: 0, pitch: 4, j: { hips: [0, 0, 0], spine: [2, 0, 0], chest: [4, 0, 0], head: [-6, 0, 0], shL: [-55, 0, 14], elL: [-28, 0, 0], shR: [-55, 0, -14], elR: [-28, 0, 0], thL: [-78, 0, 8], knL: [84, 0, 0], thR: [-78, 0, -8], knR: [84, 0, 0] } },
  rideCar: { y: 0, pitch: -8, j: { hips: [0, 0, 0], spine: [-2, 0, 0], chest: [0, 0, 0], head: [6, 0, 0], shL: [-62, 0, 10], elL: [-30, 0, 0], shR: [-62, 0, -10], elR: [-30, 0, 0], thL: [-84, 0, 5], knL: [80, 0, 0], thR: [-84, 0, -5], knR: [80, 0, 0] } },
};

const MIRROR = { shL: 'shR', shR: 'shL', elL: 'elR', elR: 'elL', haL: 'haR', haR: 'haL', thL: 'thR', thR: 'thL', knL: 'knR', knR: 'knL', ftL: 'ftR', ftR: 'ftL' };
function mirror(p) {
  const o = { ...p, j: {} };
  for (const [k, v] of Object.entries(p.j || {})) o.j[MIRROR[k] || k] = [v[0], -v[1], -v[2]];
  return o;
}
P.jabL = mirror(P.jabR); P.jabL_w = mirror(P.jabR_w);
P.slashL = mirror(P.slashR); P.slashL_w = mirror(P.slashR_w);

// Compile a pose into flat radians: Float32Array(JOINTS.length*3 + 4) [joints..., y, z, pitch, roll]
export const POSE_SIZE = JOINTS.length * 3 + 4;
function compile(partial, base) {
  const out = new Float32Array(POSE_SIZE);
  JOINTS.forEach((n, i) => {
    const v = (partial.j && partial.j[n]) || (base.j && base.j[n]) || [0, 0, 0];
    out[i * 3] = v[0] * D; out[i * 3 + 1] = v[1] * D; out[i * 3 + 2] = v[2] * D;
  });
  const o = JOINTS.length * 3;
  out[o] = partial.y ?? base.y ?? 0;
  out[o + 1] = partial.z ?? 0;
  out[o + 2] = (partial.pitch ?? 0) * D;
  out[o + 3] = (partial.roll ?? 0) * D;
  return out;
}

// Build the pose set for one fighter: their guard stance becomes the base for every pose.
export function buildPoseSet(def) {
  const st = def.stance || {};
  const guard = { y: st.y ?? GUARD.y, j: { ...GUARD.j } };
  for (const [k, v] of Object.entries(st)) if (k !== 'y') guard.j[k] = v;
  const set = { guard: compile({}, guard) };
  for (const [name, p] of Object.entries(P)) {
    // Reaction, ground and celebration poses start from neutral guard rather than custom stance arms.
    set[name] = compile(p, guard);
  }
  return set;
}

export function blend(cur, target, a) {
  for (let i = 0; i < POSE_SIZE; i++) cur[i] += (target[i] - cur[i]) * a;
}
