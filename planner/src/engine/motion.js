// motion.js - how long the crane takes. Same formulas as crane_opt/model.py (Zhang et al., 1999).

import { dist, turn } from './geom.js';
import { lookup } from './catalogue.js';

export const combine = (a, b, k) => Math.max(a, b) + k * Math.min(a, b);

/** Time for one delivery and one empty return, in seconds. */
export function cycle(s, m, C, P, D, Pn, Z, H, turnOut, turnBack) {
  const rp = dist(P, C), rd = dist(D, C), rn = dist(Pn, C);
  const ap = Math.atan2(P[1] - C[1], P[0] - C[0]);
  const ad = Math.atan2(D[1] - C[1], D[0] - C[0]);
  const an = Math.atan2(Pn[1] - C[1], Pn[0] - C[0]);
  const out = turnOut ?? turn(ap, ad), back = turnBack ?? turn(ad, an);
  const top = m.liftTo ?? Z + H + m.clearance;            // height the load's underside clears
  const up = top / s.up, down = (top - Z) / s.up;
  const swing = combine(Math.abs(out) / s.slew, Math.abs(rd - rp) / s.radial, m.alpha);
  const emptyUp = (top - Z) / s.empty, emptyDown = top / s.empty;
  const swingBack = combine(Math.abs(back) / s.slew, Math.abs(rn - rd) / s.radialEmpty, m.alpha);
  return {
    up, swing, down, emptyUp, swingBack, emptyDown, top,
    deliver: combine(swing, up, m.beta) + down,
    ret: emptyUp + combine(swingBack, emptyDown, m.beta),
    ap, ad, an, rp, rd, rn, out, back,
  };
}

/** Speeds (SI units) of a catalogue crane carrying `load` tonnes. */
export function speeds(crane, load, factor = 1) {
  const m = crane.model;
  const span = crane.reach - crane.minRadius;
  const radial = (t) => (m.type === 'luffing' ? span / m.luffSeconds : lookup(m.trolley, t) / 60);
  return {
    slew: ((m.slewRpm * 2 * Math.PI) / 60) * factor,
    up: (lookup(m.hoist, load) / 60) * factor,
    empty: (lookup(m.hoist, 2) / 60) * factor,
    radial: radial(load) * factor,
    radialEmpty: radial(2) * factor,
  };
}
