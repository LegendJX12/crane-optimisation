// optimise.js - find good crane and pickup-bay positions.
//
// Same method as GA v2 in crane_opt/optimizers.py: eight small populations that
// evolve apart, keep their two best, swap a member now and then, use graded
// penalties, and finish with a local polish. A quick estimate of the job time
// guides the search; the best few layouts are then played through in full and
// the fastest one wins.

import { clamp, depth, dist, rng, toSegment } from './geom.js';
import { activeModules, mainAngle } from './blocks.js';
import { getModel, makeCrane } from './catalogue.js';
import { cycle, speeds } from './motion.js';
import { BAY, Ground, gatePoint, quickDrive } from './routes.js';
import { MAST_GAP, check, compile, heaviest, solids, way, workRadius } from './project.js';
import { bbox } from './geom.js';
import { simulate } from './schedule.js';

const pause = () => new Promise((r) => setTimeout(r));

function prepare(project) {
  const { ops, site } = project;
  const blocks = project.blocks.map((b) => ({ ...b, mods: activeModules(b), feet: [], H: b.floorH })).filter((b) => b.mods.length);
  const cranes = project.cranes.map((c, i) => ({ ...makeCrane(getModel(c.model, project.custom), c.jib), i, fixed: c.locked ? [c.x, c.y] : null }));
  const heavy = heaviest(project), hard = solids(project);
  const ground = new Ground(site, hard);
  const gates = site.gates.map((g) => { const { p, n } = gatePoint(site, g); return { kind: g.kind, f: ground.field([p[0] + n[0] * 3, p[1] + n[1] * 3]) }; });
  const merge = (list) => {
    if (list.length === 1) return list[0].f;
    const D = Float64Array.from(list[0].f.D); for (const g of list.slice(1)) g.f.D.forEach((v, i) => { if (v < D[i]) D[i] = v; });
    return { D };
  };
  const ins = gates.filter((g) => g.kind !== 'out'), outs = gates.filter((g) => g.kind !== 'in');
  const angles = [];
  const add = (a) => { if (!angles.some((b) => Math.abs(Math.sin(a - b)) < 0.05)) angles.push(a); };
  for (const b of blocks) { const a = b.custom ? 0 : mainAngle(b.poly); add(a); add(a + Math.PI / 2); }
  site.boundary.forEach((p, i) => { const q = site.boundary[(i + 1) % site.boundary.length]; add(Math.atan2(q[1] - p[1], q[0] - p[0])); });
  const mods = blocks.flatMap((b, bi) => b.mods.map((m) => ({ D: [m.x, m.y], load: m.weight + ops.rigging, bi, len: m.len, Z: (b.floors / 2) * b.H, H: b.H, floors: b.floors })));
  const radius = cranes.map((c) => { const memo = new Map(); return (w) => { const k = Math.round(w * 10); if (!memo.has(k)) memo.set(k, workRadius(c, k / 10 + 0.05)); return memo.get(k); }; });
  return { project, ops, site, blocks, cranes, heavy, hard, ground, fin: ins.length ? merge(ins) : null, fout: outs.length ? merge(outs) : null,
    angles: angles.slice(0, 8), mods, radius, never: project.zones.filter((z) => z.kind === 'nofly'),
    bays: project.bays.map((b) => ({ fixed: b.locked ? [b.x, b.y, b.angle] : null })), box: bbox(site.boundary),
    speed: cranes.map((c) => speeds(c, heavy, ops.speedFactor)) };
}

const unpack = (q, x) => {
  let k = 0;
  const C = q.cranes.map((c) => c.fixed || [x[k++], x[k++]]);
  const P = q.bays.map((b) => (b.fixed ? { P: [b.fixed[0], b.fixed[1]], angle: b.fixed[2] }
    : { P: [x[k++], x[k++]], angle: q.angles[clamp(Math.floor(x[k++] * q.angles.length), 0, q.angles.length - 1)] }));
  return { C, P };
};

/** Estimated job time in seconds, plus 20,000 s for every metre a rule is broken by. */
function score(q, x) {
  const { C, P } = unpack(q, x), { ops, cranes, mods } = q;
  let bad = 0;
  const inside = (p, m) => { bad += Math.max(0, m - depth(p, q.site.boundary)); for (const s of q.hard) bad += Math.max(0, m + depth(p, s)); };
  C.forEach((c, i) => {
    inside(c, 3.7);
    for (let j = i + 1; j < C.length; j++) bad += Math.max(0, cranes[j].reach + MAST_GAP + 0.5 - dist(c, C[j]));
  });
  let drive = 0;
  const ends = P.map((b) => { const u = [Math.cos(b.angle) * BAY.len / 2, Math.sin(b.angle) * BAY.len / 2]; return [[b.P[0] - u[0], b.P[1] - u[1]], [b.P[0] + u[0], b.P[1] + u[1]]]; });
  P.forEach((b, i) => {
    for (let t = 0; t <= 1; t += 0.25) inside([ends[i][0][0] + (ends[i][1][0] - ends[i][0][0]) * t, ends[i][0][1] + (ends[i][1][1] - ends[i][0][1]) * t], 3.6);
    for (const c of C) bad += Math.max(0, 6.6 - toSegment(c, ends[i][0], ends[i][1]).d);
    for (let j = i + 1; j < P.length; j++) for (const e of [...ends[j], P[j].P]) bad += Math.max(0, 6 - toSegment(e, ends[i][0], ends[i][1]).d);
    const m = q.fin ? quickDrive(q.ground, q.fin, q.fout || q.fin, { x: b.P[0], y: b.P[1], angle: b.angle }) : null;
    if (m === null) bad += 15; else drive += m;
    // some crane must be able to pick the heaviest module from here
    bad += Math.min(...C.map((c, k) => Math.max(0, dist(c, b.P) - q.radius[k](q.heavy), cranes[k].minRadius - dist(c, b.P))));
  });
  const load = cranes.map(() => 0), perBlock = q.blocks.map(() => cranes.map(() => 0));
  const list = [];
  const bayObj = P.map((b) => ({ P: b.P }));
  // Checking paths over no-lifting areas is slow, so only do it for layouts that keep the other rules,
  // and only for areas this crane can reach at all.
  const zones = C.map((c, k) => (bad > 0 ? [] : q.never.filter((z) => depth(c, z.poly) > -(cranes[k].reach + 4))));
  for (const m of mods) {
    let miss = Infinity, any = false;
    const cost = cranes.map((c, k) => {
      const rd = dist(m.D, C[k]);
      miss = Math.min(miss, Math.max(0, rd - q.radius[k](m.load), c.minRadius - rd));
      if (rd > q.radius[k](m.load) || rd < c.minRadius) return Infinity;
      let best = Infinity;
      for (const b of bayObj) {
        const rp = dist(b.P, C[k]);
        if (rp > q.radius[k](m.load) || rp < c.minRadius) continue;
        let out;
        if (zones[k].length) { const w = way({ capacity: c.capacity, C: C[k] }, b, m.D, m.load, zones[k], [], m.bi, m.len / 2); if (!w) continue; out = w.out; }
        const s = q.speed[k];
        const y = cycle(s, { alpha: ops.alpha, beta: ops.beta, clearance: ops.clearance }, C[k], b.P, m.D, b.P, m.Z, m.H, out, out === undefined ? undefined : -out);
        best = Math.min(best, y.deliver + y.ret);
      }
      if (best < Infinity) any = true;
      return best + (ops.hookMin + ops.alignMin) * 60;
    });
    if (!any) { bad += Math.max(miss, 1); continue; }
    const two = cost.filter(Number.isFinite).sort((a, b) => a - b);
    list.push({ m, cost, regret: two.length > 1 ? two[1] - two[0] : 1e9 });
  }
  list.sort((a, b) => b.regret - a.regret);
  for (const { m, cost } of list) {
    let k = 0, v = Infinity;
    cost.forEach((c, i) => { const t = load[i] + c * m.floors; if (t < v) { v = t; k = i; } });
    load[k] = v; perBlock[m.bi][k] += cost[k];
  }
  const floors = q.blocks.reduce((s, b, i) => s + b.floors * Math.max(...perBlock[i]), 0);
  const total = Math.max(...load) + 0.15 * floors + 0.1 * load.reduce((a, b) => a + b, 0) + (0.3 * drive / P.length / 2.8) * mods.reduce((s, m) => s + m.floors, 0);
  return { f: total + bad * 20000 * 10, bad };
}

function limits(q) {
  const [x0, y0, x1, y1] = q.box, lo = [], hi = [];
  for (const c of q.cranes) if (!c.fixed) { lo.push(x0, y0); hi.push(x1, y1); }
  for (const b of q.bays) if (!b.fixed) { lo.push(x0, y0, 0); hi.push(x1, y1, 0.9999); }
  return { lo, hi };
}

/** Small Nelder-Mead polish. */
function polish(f, x0, step, iters) {
  const n = x0.length;
  let S = [x0, ...x0.map((_, i) => x0.map((v, j) => (i === j ? v + step[i] : v)))].map((x) => ({ x, f: f(x) }));
  for (let it = 0; it < iters; it++) {
    S.sort((a, b) => a.f - b.f);
    if (S[n].f - S[0].f < 0.5) break;
    const c = x0.map((_, j) => S.slice(0, n).reduce((s, p) => s + p.x[j], 0) / n), w = S[n];
    const go = (t) => { const x = c.map((v, j) => v + t * (w.x[j] - v)); return { x, f: f(x) }; };
    const r = go(-1);
    if (r.f < S[0].f) { const e = go(-2); S[n] = e.f < r.f ? e : r; }
    else if (r.f < S[n - 1].f) S[n] = r;
    else { const k = go(r.f < w.f ? -0.5 : 0.5); if (k.f < Math.min(r.f, w.f)) S[n] = k; else S = S.map((p, i) => (i ? (() => { const x = p.x.map((v, j) => (v + S[0].x[j]) / 2); return { x, f: f(x) }; })() : p)); }
  }
  return S.sort((a, b) => a.f - b.f)[0];
}

const withLayout = (project, q, x, step = 0.5) => {
  const { C, P } = unpack(q, x), r = (v) => Math.round(v / step) * step;
  return { ...project,
    cranes: project.cranes.map((c, i) => (c.locked ? c : { ...c, x: r(C[i][0]), y: r(C[i][1]) })),
    bays: project.bays.map((b, i) => (b.locked ? b : { ...b, x: r(P[i].P[0]), y: r(P[i].P[1]), angle: P[i].angle })) };
};

const stops = (project, cp) => check(project, cp).filter((n) => n.level === 'stop');
export const fits = (project) => stops(project, compile(project)).length === 0;

/**
 * @returns {Promise<{ok, project, result, message, tried}>}
 */
export async function optimise(project, { effort = 1, seed = 1, onProgress = () => {}, cancelled = () => false } = {}) {
  if (!project.cranes.length || !project.bays.length) return { ok: false, project, message: 'Add at least one crane and one pickup bay first.' };
  if (!project.site.gates.length) return { ok: false, project, message: 'Add a truck gate first.' };
  const q = prepare(project);
  if (!q.mods.length) return { ok: false, project, message: 'Draw a building first.' };
  for (const c of q.cranes) if (!q.radius[c.i](q.heavy) && q.cranes.every((k) => !q.radius[k.i](q.heavy)))
    return { ok: false, project, message: `No chosen crane can lift your heaviest module (${q.heavy.toFixed(0)} t with its lifting frame). Pick a stronger model.` };
  const { lo, hi } = limits(q), n = lo.length, R = rng(seed);
  let tried = 0;
  const f = (x) => { tried++; return score(q, x.map((v, i) => clamp(v, lo[i], hi[i]))).f; };
  const pool = [];
  if (n) {
    const isl = 8, size = 25, gens = Math.round((60 + n * 8) * effort), sig = lo.map((v, i) => (hi[i] - v) * 0.05);
    const fresh = () => lo.map((v, i) => v + R() * (hi[i] - v));
    const pops = [];
    for (let k = 0; k < isl; k++) {
      pops.push(Array.from({ length: size }, () => { const x = fresh(); return { x, f: f(x) }; }).sort((a, b) => a.f - b.f));
      await pause();
    }
    let last = performance.now();
    for (let g = 0; g < gens; g++) {
      for (let k = 0; k < isl; k++) {
        const p = pops[k], pick = () => { const a = p[(R() * size) | 0], b = p[(R() * size) | 0]; return a.f < b.f ? a : b; };
        const next = p.slice(0, 2);
        while (next.length < size) {
          const a = pick(), b = pick();
          const x = R() < 0.7 ? a.x.map((v, i) => { const u = 2 * R() - 0.5; return (1 - u) * v + u * b.x[i]; }) : a.x.slice();
          for (let i = 0; i < n; i++) { if (R() < 0.3) x[i] += R.normal() * sig[i]; x[i] = clamp(x[i], lo[i], hi[i]); }
          next.push({ x, f: f(x) });
        }
        pops[k] = next.sort((a, b) => a.f - b.f);
      }
      if (g % 40 === 39) { const top = pops.map((p) => p[0]); pops.forEach((p, k) => { p[size - 1] = top[(k + isl - 1) % isl]; p.sort((a, b) => a.f - b.f); }); }
      if (performance.now() - last > 60) {
        onProgress({ part: (0.75 * g) / gens, tried }); await pause(); last = performance.now();
        if (cancelled()) return { ok: false, cancelled: true, project, message: 'Stopped. Nothing was changed.' };
      }
    }
    for (const p of pops) {
      pool.push(polish(f, p[0].x, sig.map((s) => s * 0.6), 60 + 20 * n), p[0]);
      onProgress({ part: 0.78, tried }); await pause();
    }
    pool.sort((a, b) => a.f - b.f);
  }
  // play the best different layouts through in full
  const picked = [];
  for (const c of pool) if (!picked.some((d) => d.x.every((v, i) => Math.abs(v - c.x[i]) < (hi[i] - lo[i]) * 0.03))) picked.push(c);
  const tryout = [...picked.slice(0, effort < 1 ? 6 : 10).map((c) => withLayout(project, q, c.x)), project];
  let best = null, near = null;
  for (let i = 0; i < tryout.length; i++) {
    onProgress({ part: 0.8 + (0.2 * i) / tryout.length, tried });
    await pause();
    if (cancelled()) return { ok: false, cancelled: true, project, message: 'Stopped. Nothing was changed.' };
    const cp = compile(tryout[i]), s = stops(tryout[i], cp);
    if (s.length) { if (!near || s.length < near.s.length) near = { project: tryout[i], s }; continue; }
    try {
      const r = simulate(cp);
      const cost = r.end + r.lifts.reduce((a, l) => a + l.k.end, 0) * 0.02;      // among equal finish times, prefer less crane time
      if (!best || cost < best.cost) best = { cost, project: tryout[i], result: r };
    } catch { /* this layout cannot be scheduled: skip it */ }
  }
  onProgress({ part: 1, tried });
  if (best) return { ok: true, project: best.project, result: best.result, tried };
  return { ok: false, project, tried, near: near?.project, message: `No working layout found with these cranes. The closest one still had this problem: ${near ? near.s[0].text + ' ' + near.s[0].fix : 'the schedule never fits the working hours.'}` };
}
