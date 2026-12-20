// CPU opponent. Produces the same input object a human would, with human-like
// reaction delays and imperfect decisions scaled by difficulty.
const LEVELS = {
  easy: { react: 26, block: 0.18, parry: 0, dodge: 0.05, chain: 0.35, aggro: 0.012, special: 0.004, ult: 0.01, punish: 0.2 },
  normal: { react: 17, block: 0.45, parry: 0.03, dodge: 0.12, chain: 0.65, aggro: 0.03, special: 0.01, ult: 0.03, punish: 0.5 },
  hard: { react: 11, block: 0.68, parry: 0.12, dodge: 0.2, chain: 0.85, aggro: 0.05, special: 0.016, ult: 0.06, punish: 0.75 },
  legend: { react: 7, block: 0.82, parry: 0.28, dodge: 0.26, chain: 1, aggro: 0.07, special: 0.022, ult: 0.1, punish: 0.95 },
};

export class AI {
  constructor(level = 'normal') { this.level = level; this.p = LEVELS[level] || LEVELS.normal; this.plan = null; this.t = 0; this.threat = -1; this.holdBlock = 0; this.side = Math.random() < 0.5 ? 1 : -1; this.sideT = 0; }

  think(me, opp, match) {
    const I = { mx: 0, mz: 0, light: false, heavy: false, block: false, dodge: false, jump: false, special: false, ult: false };
    const p = this.p; this.t++;
    if (['held', 'ko', 'victory', 'intro'].includes(me.state)) return I;
    const dx = opp.pos.x - me.pos.x, dz = opp.pos.z - me.pos.z, d = Math.hypot(dx, dz) || 0.001;
    const nx = dx / d, nz = dz / d;
    const zoner = me.def.id === 'dhanurdhar';
    const ideal = zoner ? 4.5 : me.def.id === 'suryaveer' ? 1.7 : 1.2;

    // Get up quickly on higher levels
    if (me.state === 'down') { if (Math.random() < p.chain * 0.1) I.light = true; return I; }

    // --- Defence: react to the opponent's attacks after a reaction delay
    const om = opp.move;
    const oppThreat = opp.state === 'attack' && om && opp.mf < om.startup + om.active && (om.shoot ? d < 14 : d < (om.range || 1.2) + 1.4 + (om.lunge || 0) * 0.15 + (om.teleport ? 9 : 0));
    const projThreat = match.projectiles.find((pr) => pr.owner === opp && Math.hypot(pr.pos.x - me.pos.x, pr.pos.z - me.pos.z) < 9 && (pr.vel.x * (me.pos.x - pr.pos.x) + pr.vel.z * (me.pos.z - pr.pos.z)) > 0);
    if ((oppThreat || projThreat) && this.threat < 0) {
      this.threat = this.t; const r = Math.random();
      this.defence = r < p.parry ? 'parry' : r < p.parry + p.dodge ? 'dodge' : r < p.parry + p.dodge + p.block ? 'block' : 'none';
      if (opp.move?.ult && this.defence !== 'none') this.defence = Math.random() < 0.6 ? 'dodge' : 'block';
    }
    if (!oppThreat && !projThreat && this.threat >= 0 && this.t - this.threat > p.react + 12) this.threat = -1;
    const reacting = this.threat >= 0 && this.t - this.threat >= p.react;
    const free = ['idle', 'walk', 'block', 'land'].includes(me.state);
    if (reacting && free && this.defence !== 'none') {
      if (this.defence === 'block' || this.defence === 'parry') {
        if (this.defence === 'parry') { I.block = this.t % 4 < 2; } else I.block = true;
        this.holdBlock = 10; return I;
      }
      if (this.defence === 'dodge') { I.dodge = true; I.mx = -nz * this.side; I.mz = nx * this.side; this.defence = 'none'; return I; }
    }
    if (this.holdBlock > 0) { this.holdBlock--; I.block = me.state === 'blockstun' || this.holdBlock > 3; if (me.state === 'blockstun') return I; }

    // --- Offence
    if (me.state === 'attack') {
      // Continue combos when the hit connects
      if (me.hitDone && Math.random() < p.chain) {
        if (me.ult >= 100 && Math.random() < 0.3) I.ult = true;
        else if (me.move.chain?.light && Math.random() < 0.75) I.light = this.t % 2 === 0;
        else if (me.move.chain?.heavy) I.heavy = this.t % 2 === 0;
        else if (me.energy >= 33 && Math.random() < 0.3) I.special = true;
      }
      return I;
    }
    if (me.state === 'jump') {
      if (d < 1.8 && Math.random() < 0.25) I[Math.random() < 0.5 ? 'light' : 'heavy'] = true;
      else if (zoner && d > 2 && Math.random() < 0.05) I.heavy = true;
      return I;
    }
    if (!free) return I;

    // Punish whiffed / recovering attacks
    const recovering = (opp.state === 'attack' && opp.move && opp.mf > opp.move.startup + opp.move.active) || opp.state === 'stagger' || opp.state === 'land';
    if (recovering && d < 1.9 && Math.random() < p.punish * 0.3) { I.light = true; return I; }

    // Ultimate
    if (me.ult >= 100 && Math.random() < p.ult && d < (zoner ? 9 : me.def.id === 'suryaveer' ? 12 : 5) && opp.state !== 'down') { I.ult = true; return I; }

    // Movement towards the ideal range with occasional sidesteps
    if (--this.sideT <= 0) { this.sideT = 40 + Math.random() * 80; this.side = Math.random() < 0.5 ? 1 : -1; this.strafe = Math.random() < 0.35; }
    let mx = 0, mz = 0;
    if (d > ideal + 0.4) { mx = nx; mz = nz; } else if (d < ideal - 0.6 && zoner) { mx = -nx; mz = -nz; }
    if (this.strafe) { mx += -nz * this.side * 0.7; mz += nx * this.side * 0.7; }
    I.mx = mx; I.mz = mz;
    if (zoner && d < 1.6 && Math.random() < 0.04) { I.dodge = true; I.mx = -nx; I.mz = -nz; return I; }
    if (zoner && d < 2.2 && Math.random() < 0.03) { I.jump = true; I.mx = -nx; I.mz = -nz; return I; }

    // Attacks
    const inRange = d < (me.moves.L1.range * (me.def.scale || 1) + opp.radius + 0.25);
    if (opp.state === 'down' || opp.state === 'getup') { if (d < ideal + 0.6) { I.mx = I.mz = 0; } return I; }
    if (inRange && Math.random() < p.aggro * 4) { if (Math.random() < 0.72) I.light = true; else I.heavy = true; return I; }
    if (me.energy >= 33 && Math.random() < p.special * (zoner || me.def.id === 'suryaveer' || me.def.id === 'vayurakshak' ? 2 : d < 3 ? 1.5 : 0.5)) { I.special = true; return I; }
    if (zoner && d > 3 && Math.random() < p.aggro * 0.8) { I.heavy = true; return I; }
    if (!zoner && d > 2.5 && d < 4 && Math.random() < p.aggro * 0.25) { I.jump = true; I.mx = nx; I.mz = nz; return I; }
    return I;
  }
}

// Practice dummy behaviours
export function dummyInput(mode, me, opp, t) {
  const I = { mx: 0, mz: 0, light: false, heavy: false, block: false, dodge: false, jump: false, special: false, ult: false };
  if (mode === 'block') I.block = true;
  else if (mode === 'attack') { if (t % 90 < 2) I.light = true; const d = Math.hypot(opp.pos.x - me.pos.x, opp.pos.z - me.pos.z); if (d > 1.6) { I.mx = (opp.pos.x - me.pos.x) / d * 0.6; I.mz = (opp.pos.z - me.pos.z) / d * 0.6; } }
  else if (mode === 'jump') { if (t % 70 === 0) I.jump = true; }
  return I;
}
