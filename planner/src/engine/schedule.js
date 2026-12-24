// schedule.js - plays the whole job forward in time and records every move.
//
// The result is a list of lifts and truck trips with exact times. The 3D view
// only replays this list, so what you see is what was calculated.
//
// For each lift the scheduler picks the crane that can start soonest, then waits for
//   1. the floor below to be finished and connected,
//   2. a truck carrying the module to be standing in the bay,
//   3. any clash with a lower crane's jib to clear,
//   4. an unbroken piece of working time with no lightning or strong wind.

import { TAU, dist, toSegment } from './geom.js';
import { cycle, speeds } from './motion.js';
import { joints, mainAngle } from './blocks.js';
import { Calendar, DAY } from './weather.js';
import { SITE_SPEED } from './routes.js';

const SAFE = 7;           // a load keeps this far from another crane's jib, m
const TAIL = 14;          // counter-jib length used in clash checks, m
const LIFT_OFF = 60;      // s after hooking on until the truck can drive away
export const PHASES = ['move', 'hook', 'up', 'swing', 'down', 'set', 'emptyUp', 'back', 'emptyDown'];

/** Where a crane's hook is, `t` seconds into a lift. */
export function pose(op, t) {
  const k = op.k, c = op.c;
  const f = (a, b) => (b <= a ? (t >= b ? 1 : 0) : Math.min(1, Math.max(0, (t - a) / (b - a))));
  if (t < k.hook) { const u = f(0, k.hook); return { a: op.a0 + op.turn0 * u, r: op.r0 + (c.rp - op.r0) * u, h: op.h0 * (1 - u), phase: 'move', load: false }; }
  if (t < k.up) return { a: c.ap, r: c.rp, h: 0, phase: 'hook', load: false };
  if (t < k.down) {
    const s = f(k.swing, k.down);
    return { a: c.ap + c.out * s, r: c.rp + (c.rd - c.rp) * s, h: c.top * f(k.up, k.top), phase: t < k.top && s === 0 ? 'up' : 'swing', load: true };
  }
  if (t < k.set) return { a: c.ap + c.out, r: c.rd, h: c.top - (c.top - op.Z) * f(k.down, k.set), phase: 'down', load: true };
  if (t < k.free) return { a: c.ap + c.out, r: c.rd, h: op.Z, phase: 'set', load: true };
  const e = f(k.free, k.clear), s = f(k.clear, k.backEnd), d = f(k.lower, k.end);
  return { a: c.ap + c.out - c.out * s, r: c.rd + (c.rp - c.rd) * s, h: op.Z + (c.top - op.Z) * e - c.top * d, phase: e < 1 ? 'emptyUp' : s < 1 ? 'back' : 'emptyDown', load: false };
}

/** Times inside one lift, counted from its start. */
function timeline(c, ops, move) {
  const hook = move, up = hook + ops.hookMin * 60;
  const lift = Math.max(c.swing, c.up) + ops.beta * Math.min(c.swing, c.up);
  const down = up + lift, set = down + c.down, free = set + ops.alignMin * 60, clear = free + c.emptyUp;
  const back = Math.max(c.swingBack, c.emptyDown) + ops.beta * Math.min(c.swingBack, c.emptyDown);
  return { hook, up, top: up + c.up, swing: down - c.swing, down, set, free, clear, backEnd: clear + c.swingBack, lower: clear + back - c.emptyDown, end: clear + back };
}

/** Would the taller crane's load touch the lower crane's jib while both are working? */
function clash(tall, tOp, tStart, low, lOp, lStart) {
  const from = Math.max(tStart, lStart), to = Math.min(tStart + tOp.k.end, lStart + lOp.k.end);
  let step = 1;
  for (let t = from; t <= to; t += step) {
    const p = pose(tOp, t - tStart), q = pose(lOp, t - lStart);
    // a jib tip covers 2 to 3 m every second, so look closely while anything swings
    const still = (o) => o.phase === 'hook' || o.phase === 'set' || o.phase === 'up' || o.phase === 'down';
    step = still(p) && still(q) ? 5 : 1;
    const load = [tall.C[0] + Math.cos(p.a) * p.r, tall.C[1] + Math.sin(p.a) * p.r];
    const u = [Math.cos(q.a), Math.sin(q.a)];
    const tip = low.model.type === 'luffing' ? Math.max(q.r, low.minRadius) + 3 : low.reach;
    const s = toSegment(load, [low.C[0] - u[0] * TAIL, low.C[1] - u[1] * TAIL], [low.C[0] + u[0] * tip, low.C[1] + u[1] * tip]);
    if (s.d < SAFE) return true;
  }
  return false;
}

/** Order in which positions on a floor are filled. */
function ranks(block, how, bays) {
  const m = block.mods;
  let key;
  if (how === 'far') key = m.map((q) => -Math.min(...bays.map((p) => dist(p.P, [q.x, q.y]))));
  else if (how === 'core') {
    const cx = m.reduce((s, q) => s + q.x, 0) / m.length, cy = m.reduce((s, q) => s + q.y, 0) / m.length;
    key = m.map((q) => Math.hypot(q.x - cx, q.y - cy));
  } else {
    const a = block.poly ? mainAngle(block.poly) : 0, c = Math.cos(a), s = Math.sin(a);
    key = m.map((q) => Math.round((q.x * c + q.y * s) * 2) * 1000 - (q.y * c - q.x * s));
  }
  const order = key.map((_, i) => i).sort((p, q) => key[p] - key[q]);
  const rank = []; order.forEach((i, r) => { rank[i] = r; });
  return rank;
}

export function simulate(cp, { calendar, limitDays = 3650 } = {}) {
  const { ops, blocks, cranes, bays, plan } = cp;
  const cal = calendar || new Calendar(ops);
  const crews = Array.from({ length: Math.max(1, ops.crews) }, () => 0);
  const begin = cal.slot('open', 0, 60);
  const trucks = Array.from({ length: Math.max(1, ops.trucks) }, (_, i) => ({ i, ready: begin - 1500 + i * 60 }));
  const bay = bays.map((b) => ({ free: begin - 600, ...b, driveIn: (b.route?.inLen || 60) / SITE_SPEED + 20, driveOut: (b.route?.outLen || 60) / SITE_SPEED * (b.route?.reverse ? 1.6 : 1) + 20 }));
  const at = cranes.map(() => ({ free: begin, a: null, r: null, h: 0 }));
  const mine = cranes.map(() => []);
  const lifts = [], trips = [], jobs = [];
  const why = cranes.map(() => ({ lift: 0, floor: 0, truck: 0, clash: 0, weather: 0 }));

  const B = blocks.map((b, bi) => {
    const list = plan.filter((p) => p.bi === bi), J = joints(b.mods);
    const rank = ranks(b, ops.order, bays.length ? bays : [{ P: [0, 0] }]);
    return { b, bi, list, J, rank, floor: 0, left: new Set(list.map((_, i) => i)), done: [], open: begin, below: list.map(() => 0), here: list.map(() => 0), placed: new Set() };
  });
  const total = B.reduce((s, x) => s + x.list.length * x.b.floors, 0);

  // one crane-time estimate per position, used to share work between cranes
  const est = B.map((x) => x.list.map((p) => cranes.map((c) => {
    const w = p.ways.filter((y) => y.c === c.i);
    return w.length ? Math.min(...w.map((y) => Math.abs(y.out) * 60 + Math.abs(dist(p.D, c.C) - dist(bays[y.b].P, c.C)) * 2)) : Infinity;
  })));

  const plans = (c, x, i) => {
    const p = x.list[i], Z = x.floor * x.b.H;
    let best = null;
    for (const w of p.ways) {
      if (w.c !== c.i) continue;
      const q = bay[w.b], s = speeds(c, p.load, ops.speedFactor), st = at[c.i];
      let roof = w.clear;
      for (const o of w.cross) roof = Math.max(roof, (B[o].floor + (B[o].placed.size ? 1 : 0)) * B[o].b.H);
      const liftTo = Math.max(Z + x.b.H, roof) + ops.clearance;
      const cy = cycle(s, { alpha: ops.alpha, beta: ops.beta, clearance: ops.clearance, liftTo }, c.C, q.P, p.D, q.P, Z, x.b.H, w.out, -w.out);
      const a0 = st.a ?? cy.ap, r0 = st.r ?? cy.rp;
      let turn0 = (cy.ap - a0) % TAU; if (turn0 > Math.PI) turn0 -= TAU; if (turn0 < -Math.PI) turn0 += TAU;
      const move = Math.max(Math.abs(turn0) / s.slew, Math.abs(cy.rp - r0) / s.radialEmpty);
      const op = { crane: c.i, bay: w.b, block: x.bi, pos: i, floor: x.floor, Z, H: x.b.H, c: cy, a0, r0, h0: 0, turn0, k: timeline(cy, ops, move) };
      const t1 = st.free, t2 = Math.max(t1, Math.max(x.open, x.below[i]) - move);
      const tr = trucks.reduce((m, y) => (y.ready < m.ready ? y : m));
      const enter = cal.slot('open', Math.max(tr.ready, q.free), 60);
      const truckAt = enter + q.driveIn;
      const t3 = Math.max(t2, truckAt - move);
      if (!best || t3 + op.k.end < best.t3 + best.op.k.end) best = { op, t1, t2, t3, truck: tr, enter, truckAt, q };
    }
    return best;
  };

  const settle = (c, pl) => {
    let t = pl.t3, wait = 0;
    for (let g = 0; g < 400; g++) {
      const s = cal.slot('lift', t, pl.op.k.end);
      if (!Number.isFinite(s)) return null;
      let hit = null;
      for (const o of cranes) {
        if (o.i === c.i) continue;
        if (dist(o.C, c.C) > o.reach + c.reach + SAFE) continue;
        const list = mine[o.i];
        for (let k = list.length - 1; k >= 0 && !hit; k--) {
          const z = list[k];
          if (z.s + z.k.end <= s) break;
          if (z.s >= s + pl.op.k.end) continue;
          const tall = c.i < o.i;       // earlier in the list = taller
          if (tall ? clash(c, pl.op, s, o, z, z.s) : clash(o, z, z.s, c, pl.op, s)) hit = z;
        }
        if (hit) break;
      }
      if (!hit) return { s, wait };
      const jump = Math.min(120, Math.max(30, hit.s + hit.k.end - s));
      wait += jump; t = s + jump;
    }
    return null;
  };

  while (lifts.length < total) {
    let pick = null;
    for (const c of cranes) {
      for (const x of B) {
        if (!x.left.size) continue;
        // best few positions for this crane: ones it is better placed for, then in order
        let first = null, fs = Infinity;
        for (const i of x.left) {
          const e = est[x.bi][i];
          if (!Number.isFinite(e[c.i])) continue;
          let other = Infinity;
          for (const o of cranes) if (o.i !== c.i) other = Math.min(other, e[o.i]);
          const score = (Number.isFinite(other) ? (e[c.i] - other) * 0.5 : -1e4) + x.rank[i] + (x.below[i] > at[c.i].free ? 1e5 : 0);
          if (score < fs) { fs = score; first = i; }
        }
        if (first === null) continue;
        const pl = plans(c, x, first);
        if (pl && (!pick || pl.t3 < pick.pl.t3)) pick = { c, x, i: first, pl };
      }
    }
    if (!pick) throw new Error('Some modules cannot be lifted by any crane. Check the red notes in the Cranes step.');
    const { c, x, i, pl } = pick, ok = settle(c, pl);
    if (!ok || ok.s > limitDays * DAY) throw new Error('The work never fits into the working hours. Allow longer days or a shorter placing time.');
    const s = ok.s, op = pl.op, k = op.k, p = x.list[i];
    op.s = s; op.n = lifts.length; op.weight = p.m.weight; op.D = p.D; op.ang = p.m.ang; op.len = p.m.len; op.wid = p.m.wid;
    op.setAt = s + k.free;
    lifts.push(op); mine[c.i].push(op);

    const w = why[c.i], open = (a, b) => (b > a ? cal.between('open', a, b) : 0);
    w.lift += k.end; w.floor += open(pl.t1, pl.t2); w.truck += open(pl.t2, pl.t3);
    w.clash += Math.min(ok.wait, open(pl.t3, s)); w.weather += Math.max(0, open(pl.t3, s) - ok.wait);

    // truck: in, unloaded, out, back to the factory for the next module
    const leave = s + k.up + LIFT_OFF, tr = pl.truck, q = pl.q;
    trips.push({ truck: tr.i, bay: op.bay, lift: op.n, ready: tr.ready, enter: pl.enter, at: pl.truckAt, leave, out: leave + q.driveOut });
    q.free = leave + 45;
    tr.ready = leave + q.driveOut + (2 * ops.travelMin + ops.loadMin) * 60;

    const st = at[c.i];
    st.free = s + k.end; st.a = op.c.ap; st.r = op.c.rp;

    // workers connect it to its neighbours already in place, and to the floor below
    const n = x.J[i].filter((j) => x.placed.has(j)).length + (x.floor ? 1 : 0);
    let cw = 0; for (let j = 1; j < crews.length; j++) if (crews[j] < crews[cw]) cw = j;
    const js = cal.finish('crew', Math.max(crews[cw], op.setAt), 1) - 1;
    const je = cal.finish('crew', js, (ops.connectMin + n * ops.jointMin) * 60);
    crews[cw] = je; op.joined = je; op.joints = n;
    jobs.push({ crew: cw, lift: op.n, s: js, e: je });

    x.placed.add(i); x.left.delete(i); x.here[i] = je; x.done.push(op.setAt);
    if (!x.left.size) {
      x.floor++;
      if (x.floor < x.b.floors) {
        x.open = Math.max(...x.done) + ops.floorHold * 3600;
        x.below = x.here; x.here = x.list.map(() => 0); x.done = [];
        x.left = new Set(x.list.map((_, j) => j)); x.placed = new Set();
      }
    }
  }
  return summarise({ cp, cal, lifts, trips, jobs, mine, why, begin, bay });
}

function summarise(r) {
  const { lifts, jobs, cal, why, begin } = r;
  const end = Math.max(...jobs.map((j) => j.e), ...lifts.map((l) => l.s + l.k.end));
  const lastDay = Math.floor(end / DAY);
  let workDays = 0, stormHours = 0;
  const perDay = new Map();
  for (const l of lifts) { const d = Math.floor(l.setAt / DAY); perDay.set(d, (perDay.get(d) || 0) + 1); }
  for (let d = Math.floor(begin / DAY); d <= lastDay; d++) {
    const q = cal.day(d); if (!q.on) continue;
    workDays++;
    const o = q.open.reduce((s, [a, b]) => s + b - a, 0), l = q.lift.reduce((s, [a, b]) => s + b - a, 0);
    stormHours += (o - l) / 3600;
  }
  const lastLift = Math.max(...lifts.map((l) => l.s + l.k.end));
  const span = cal.between('open', begin, lastLift);
  const use = why.map((w) => {
    const known = w.lift + w.floor + w.truck + w.clash + w.weather;
    return { ...w, idle: Math.max(0, span - known), span };
  });
  const cyc = lifts.reduce((s, l) => s + l.k.end, 0) / lifts.length;
  return { ...r, end, days: lastDay + 1 - Math.floor(begin / DAY), workDays, stormHours, perDay, busiest: Math.max(...perDay.values()),
    rate: lifts.length / Math.max(1, workDays), use, cycleMin: cyc / 60, floors: floorDates(lifts) };
}

function floorDates(lifts) {
  const m = new Map();
  for (const l of lifts) { const k = `${l.block}:${l.floor}`; m.set(k, Math.max(m.get(k) || 0, l.setAt)); }
  return m;
}
