// project.js - the project a user builds: defaults, starter sites, and checks.

import { BAY, Ground, routeFor } from './routes.js';
import { activeModules, feet } from './blocks.js';
import { CRANES, CUSTOM, TYPE_LABEL, getModel, makeCrane } from './catalogue.js';
import { depth, dist, outsideDepth, polysOverlap, rect, selfCrosses, turn } from './geom.js';
import { FYP_MODULES } from './fyp.js';

export const BASE = 5;               // crane mast base, m square (FYP)
export const MAST_GAP = 2;           // a lower jib must stay this far from a taller mast
export const LIMITS = { cranes: 4, bays: 4, blocks: 6, floors: 60, zones: 20, modules: 4000, fileKB: 2048 };

export const DEFAULT_OPS = {
  startDate: '2027-01-04', workStart: 8, workEnd: 18, lunch: 1, daysPerWeek: 6,
  hookMin: 5, alignMin: 45, connectMin: 30, jointMin: 15, crews: 2, floorHold: 24,
  trucks: 4, travelMin: 45, loadMin: 20,
  weather: true, weatherSeed: 1, rainFactor: 1, windLimit: 11, rainStopsCrews: true,
  speedFactor: 0.8, alpha: 0.5, beta: 1, clearance: 3, rigging: 2, order: 'sweep',
};

export const ZONES = {
  building: { label: 'Existing building', hint: 'Nothing can stand here. Loads must clear its roof.', height: 15 },
  nobuild: { label: 'Keep-out area', hint: 'No crane, pickup bay or truck. Loads may pass over.', height: 0 },
  nofly: { label: 'No lifting over', hint: 'Loads may never pass over, for example a school or a road.', height: 0 },
};

let n = 0;
export const uid = (p) => `${p}${Date.now().toString(36)}${(n++).toString(36)}`;

export const newBlock = (poly, o = {}) => ({
  id: uid('b'), name: 'Block', poly, floors: 12, floorH: 3.15, modW: 3, modL: 8.5, direction: 'across', density: 1, removed: [], ...o,
});
export const newCrane = (o = {}) => ({ id: uid('c'), model: 'mct1005', jib: 45, x: 0, y: 0, locked: false, ...o });
export const newBay = (o = {}) => ({ id: uid('p'), x: 0, y: 0, angle: 0, locked: false, ...o });

const box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

export const PRESETS = {
  slab: {
    name: 'Slab block', about: 'One 12-storey block on a tidy site. The quickest way to start.',
    make: () => ({
      site: { boundary: box(0, 0, 90, 70), gates: [{ id: 'g1', edge: 0, t: 0.15, kind: 'in' }, { id: 'g2', edge: 0, t: 0.85, kind: 'out' }] },
      zones: [],
      blocks: [newBlock(box(21, 34, 48, 17), { id: 'b1', name: 'Block A', floors: 12 })],
      cranes: [newCrane({ id: 'c1', model: 'mct1005', jib: 45, x: 45, y: 28 })],
      bays: [newBay({ id: 'p1', x: 58, y: 18 })],
    }),
  },
  corner: {
    name: 'Tight corner site', about: 'L-shaped block, a school next door and an old building to work around.',
    make: () => ({
      site: { boundary: [[0, 0], [104, 0], [104, 62], [70, 92], [0, 92]], gates: [{ id: 'g1', edge: 0, t: 0.1, kind: 'in' }, { id: 'g2', edge: 1, t: 0.75, kind: 'out' }] },
      zones: [
        { id: 'z1', kind: 'nofly', name: 'School field', poly: box(4, 70, 24, 18), height: 0 },
        { id: 'z2', kind: 'building', name: 'Old substation', poly: box(8, 40, 11, 10), height: 9 },
        { id: 'z3', kind: 'nobuild', name: 'Tree reserve', poly: box(84, 36, 14, 12), height: 0 },
      ],
      blocks: [newBlock([[34, 30], [76, 30], [76, 47], [51, 47], [51, 72], [34, 72]], { id: 'b1', name: 'Block A', floors: 16 })],
      cranes: [newCrane({ id: 'c1', model: 'mct1005', jib: 45, x: 60.5, y: 69.5 })],
      bays: [newBay({ id: 'p1', x: 30.5, y: 51, angle: Math.PI / 2 })],
    }),
  },
  twin: {
    name: 'Twin towers', about: 'Two 40-storey towers, about the size of The Clement Canopy. Two cranes.',
    make: () => ({
      site: { boundary: box(0, 0, 150, 84), gates: [{ id: 'g1', edge: 0, t: 0.08, kind: 'in' }, { id: 'g2', edge: 0, t: 0.92, kind: 'out' }] },
      zones: [],
      blocks: [
        newBlock(box(20, 38, 36, 17), { id: 'b1', name: 'Tower 1', floors: 40, density: 1.1 }),
        newBlock(box(92, 38, 36, 17), { id: 'b2', name: 'Tower 2', floors: 40, density: 1.1 }),
      ],
      cranes: [newCrane({ id: 'c1', model: 'lh1000', jib: 34.5, x: 38, y: 31 }), newCrane({ id: 'c2', model: 'lh1000', jib: 34.5, x: 110, y: 31 })],
      bays: [newBay({ id: 'p1', x: 48, y: 16 }), newBay({ id: 'p2', x: 100, y: 16 })],
      ops: { trucks: 8 },
    }),
  },
  fyp: {
    name: 'FYP case, 43 modules', about: 'The building from the original report, with its real module layout.',
    make: () => ({
      site: { boundary: box(0, 0, 100, 100), gates: [{ id: 'g1', edge: 1, t: 0.12, kind: 'in' }, { id: 'g2', edge: 1, t: 0.9, kind: 'out' }] },
      zones: [],
      blocks: [{ id: 'b1', name: 'FYP block', floors: 12, floorH: 2.8, density: 0.6, removed: [], custom: FYP_MODULES }],
      cranes: [newCrane({ id: 'c1', model: 'mct1005', jib: 45, x: 54.5, y: 34 })],
      bays: [newBay({ id: 'p1', x: 56.5, y: 66.5 })],
    }),
  },
};

export function makeProject(preset = 'slab') {
  const p = PRESETS[preset], d = p.make();
  return { version: 1, name: p.name, preset, ...d, custom: null, ops: { ...DEFAULT_OPS, ...(d.ops || {}) } };
}

/** Allowed range for every number in the Conditions step, so a hand-edited file cannot break the schedule. */
const RANGE = { workStart: [0, 16], workEnd: [8, 24], lunch: [0, 2], daysPerWeek: [1, 7], hookMin: [1, 60], alignMin: [1, 240], connectMin: [0, 600], jointMin: [0, 240], crews: [1, 12], floorHold: [0, 240],
  trucks: [1, 20], travelMin: [1, 600], loadMin: [0, 240], weatherSeed: [1, 999], rainFactor: [0, 2], windLimit: [4, 25], speedFactor: [0.2, 1], alpha: [0, 1], beta: [0, 1], clearance: [1, 15], rigging: [0, 15] };
const WHOLE = ['daysPerWeek', 'crews', 'trucks', 'weatherSeed'];
function cleanOps(raw) {
  const o = { ...DEFAULT_OPS };
  for (const [k, [a, b]] of Object.entries(RANGE)) if (Number.isFinite(raw?.[k])) { const v = Math.min(b, Math.max(a, raw[k])); o[k] = WHOLE.includes(k) ? Math.round(v) : v; }
  for (const k of ['weather', 'rainStopsCrews']) if (typeof raw?.[k] === 'boolean') o[k] = raw[k];
  if (['sweep', 'far', 'core'].includes(raw?.order)) o.order = raw.order;
  if (/^20\d\d-\d\d-\d\d$/.test(raw?.startDate) && Number.isFinite(Date.parse(raw.startDate))) o.startDate = raw.startDate;
  if (o.workEnd < o.workStart + 2) o.workEnd = Math.min(24, o.workStart + 2);
  return o;
}
function cleanCustom(c) {
  if (!c || typeof c !== 'object') return null;
  const n = (v, a, b, d) => (Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d), j = c.jibs?.[0] || {};
  const maxLoad = n(c.maxLoad, 1, 300, 32), len = n(j.len, 15, 100, 50);
  return { ...CUSTOM, model: String(c.model || CUSTOM.model).slice(0, 28), type: TYPE_LABEL[c.type] ? c.type : 'hammerhead', luffSeconds: 125, maxLoad, slewRpm: n(c.slewRpm, 0.1, 2, 0.6),
    hoist: [[maxLoad, n(c.hoist?.[0]?.[1], 2, 200, 20)]], trolley: [[maxLoad, n(c.trolley?.[0]?.[1], 2, 200, 40)]], jibs: [{ len, full: n(j.full, 3, len, Math.min(22, len)), tip: n(j.tip, 0.5, maxLoad, Math.min(12, maxLoad)) }] };
}

/** Read a saved project, refusing anything that is not one. */
export function parseProject(text) {
  let p;
  try { p = JSON.parse(text); } catch { throw new Error('That file is not a saved site. Choose a .json file saved from this app.'); }
  const pt = (q) => Array.isArray(q) && q.length === 2 && q.every((v) => Number.isFinite(v) && Math.abs(v) < 5000);
  const poly = (q) => Array.isArray(q) && q.length >= 3 && q.length <= 60 && q.every(pt);
  const list = (q, max, ok) => Array.isArray(q) && q.length <= max && q.every(ok);
  const xy = (o) => o && Number.isFinite(o.x) && Number.isFinite(o.y);
  const ok = p && p.version === 1 && p.site && poly(p.site.boundary)
    && list(p.site.gates, 6, (g) => g && Number.isInteger(g.edge) && Number.isFinite(g.t))
    && list(p.zones, LIMITS.zones, (z) => z && ZONES[z.kind] && poly(z.poly))
    && list(p.blocks, LIMITS.blocks, (b) => b && Number.isFinite(b.floors) && b.floors >= 1 && b.floors <= LIMITS.floors
      && (poly(b.poly) || list(b.custom, 400, xy)))
    && list(p.cranes, LIMITS.cranes, xy) && list(p.bays, LIMITS.bays, xy);
  if (!ok) throw new Error('This file is missing some of the site. It may be damaged or from another app.');
  for (const c of p.cranes) if (c.model !== 'custom' && !CRANES.some((m) => m.id === c.model)) c.model = 'mct1005';
  const num = (v, a, b, d) => (Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d), label = (v, d) => String(v || d).slice(0, 40), id = (v, k) => (typeof v === 'string' && /^[\w-]{1,40}$/.test(v) ? v : uid(k));
  const B = p.site.boundary.length;
  return {
    version: 1, name: String(p.name || 'My site').slice(0, 60), preset: PRESETS[p.preset] ? p.preset : null,
    site: { boundary: p.site.boundary, gates: p.site.gates.map((g) => ({ id: id(g.id, 'g'), edge: Math.min(B - 1, Math.max(0, g.edge)), t: num(g.t, 0, 1, 0.5), kind: ['in', 'out', 'both'].includes(g.kind) ? g.kind : 'both' })) },
    zones: p.zones.map((z) => ({ id: id(z.id, 'z'), kind: z.kind, name: label(z.name, ZONES[z.kind].label), poly: z.poly, height: num(z.height, 0, 300, ZONES[z.kind].height) })),
    blocks: p.blocks.map((b) => ({ id: id(b.id, 'b'), name: label(b.name, 'Block'), floors: Math.round(b.floors), floorH: num(b.floorH, 2.4, 5, 3.15), density: num(b.density, 0.2, 2, 1),
      removed: Array.isArray(b.removed) ? b.removed.filter((k) => typeof k === 'string').slice(0, 2000) : [],
      ...(b.poly ? { poly: b.poly, modW: num(b.modW, 2, 3.4, 3), modL: num(b.modL, 4, 12, 8.5), direction: b.direction === 'along' ? 'along' : 'across' }
        : { custom: b.custom.map((m) => ({ x: m.x, y: m.y, len: num(m.len, 1, 15, 8), wid: num(m.wid, 1, 6, 3), ang: num(m.ang, -10, 10, 0), ...(Number.isFinite(m.weight) ? { weight: num(m.weight, 0.5, 100, 20) } : {}) })) }) })),
    cranes: p.cranes.map((c) => ({ id: id(c.id, 'c'), model: c.model, jib: num(c.jib, 10, 100, 45), x: c.x, y: c.y, locked: !!c.locked })),
    bays: p.bays.map((b) => ({ id: id(b.id, 'p'), x: b.x, y: b.y, angle: num(b.angle, -20, 20, 0), locked: !!b.locked })),
    custom: cleanCustom(p.custom), ops: cleanOps(p.ops),
  };
}

/** Heaviest thing the crane must lift: module plus lifting frame. */
export const heaviest = (project) =>
  Math.max(0, ...project.blocks.flatMap((b) => activeModules(b).map((m) => m.weight))) + project.ops.rigging;

/** Furthest radius at which this crane can lift `load` tonnes. */
export function workRadius(crane, load) {
  if (crane.capacity(crane.minRadius) < load) return 0;
  let lo = crane.minRadius, hi = crane.reach;
  if (crane.capacity(hi) >= load) return hi;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (crane.capacity(m) >= load) lo = m; else hi = m; }
  return lo;
}

/** Things trucks and cranes must stay out of. */
export const solids = (project) => [
  ...project.blocks.flatMap(feet),
  ...project.zones.filter((z) => z.kind !== 'nofly').map((z) => z.poly),
];

/**
 * Turn a project into numbers the scheduler can use: ready cranes, routes, and
 * for every module which crane can take it from which bay.
 */
export function compile(project, { routes = true } = {}) {
  const { ops } = project;
  const blocks = project.blocks.map((b) => ({ ...b, mods: activeModules(b), feet: feet(b), H: b.floorH }))
    .filter((b) => b.mods.length);
  const topOf = Math.max(0, ...blocks.map((b) => b.floors * b.floorH));
  const roof = Math.max(topOf, ...project.zones.filter((z) => z.kind === 'building').map((z) => z.height || 0));
  const under = roof + ops.clearance + (blocks[0]?.floorH || 3) + 5;     // 5 m of slings and frame
  const cranes = project.cranes.map((c, i) => {
    const k = makeCrane(getModel(c.model, project.custom), c.jib);
    // cranes further down the list are lower, so their jibs pass under
    const hook = Math.ceil(under + (project.cranes.length - 1 - i) * 9);
    return { ...k, id: c.id, i, C: [c.x, c.y], hook, base: rect(c.x, c.y, BASE, BASE) };
  });
  const bays = project.bays.map((b, i) => ({ ...b, i, P: [b.x, b.y], shape: rect(b.x, b.y, BAY.len, BAY.wid, b.angle) }));
  let ground = null;
  if (routes) {
    ground = new Ground(project.site, [...solids(project), ...cranes.map((c) => c.base)]);
    const gates = project.site.gates.map((g) => ({ ...g }));
    for (const b of bays) b.route = routeFor(ground, gates, b);
  }
  const over = project.zones.filter((z) => z.kind !== 'nobuild');
  const plan = [];
  blocks.forEach((b, bi) => b.mods.forEach((m, mi) => {
    const D = [m.x, m.y], load = m.weight + ops.rigging;
    const ways = [];
    for (const c of cranes) for (const p of bays) {
      const w = way(c, p, D, load, over, blocks, bi, m.len / 2);
      if (w) ways.push({ c: c.i, b: p.i, ...w });
    }
    plan.push({ bi, mi, m, D, load, ways });
  }));
  return { project, ops, blocks, cranes, bays, ground, plan, over };
}

/** Can crane c carry `load` from bay p to D, and which way round? */
export function way(c, p, D, load, over, blocks, own, reach = 4) {
  const rp = dist(p.P, c.C), rd = dist(D, c.C);
  if (c.capacity(rp) < load || c.capacity(rd) < load) return null;
  const ap = Math.atan2(p.P[1] - c.C[1], p.P[0] - c.C[0]), ad = Math.atan2(D[1] - c.C[1], D[0] - c.C[0]);
  const short = turn(ap, ad), long = short - Math.sign(short || 1) * 2 * Math.PI;
  const others = blocks.length > 1;
  for (const out of over.length || others ? [short, long] : [short]) {
    let bad = false, clear = 0;
    const cross = new Set();
    if (over.length || others) {
      const n = Math.max(4, Math.ceil((Math.abs(out) * Math.max(rp, rd)) / 3));
      for (let k = 0; k <= n && !bad; k++) {
        const t = k / n, a = ap + out * t, r = rp + (rd - rp) * t;
        const q = [c.C[0] + Math.cos(a) * r, c.C[1] + Math.sin(a) * r];
        for (const z of over) if (depth(q, z.poly) > -Math.min(reach, 4)) {
          if (z.kind === 'nofly') { bad = true; break; }
          clear = Math.max(clear, z.height || 0);
        }
        if (others) blocks.forEach((b, i) => { if (i !== own && b.feet.some((f) => depth(q, f) > -reach)) cross.add(i); });
      }
    }
    if (!bad) return { out, clear, cross: [...cross] };
  }
  return null;
}

/** Everything wrong with the project, in words, with what to do about it. */
export function check(project, compiled) {
  const out = [];
  const stop = (step, text, fix, id) => out.push({ level: 'stop', step, text, fix, id });
  const warn = (step, text, fix, id) => out.push({ level: 'warn', step, text, fix, id });
  const { site, zones, ops } = project;
  if (selfCrosses(site.boundary)) stop('site', 'The site boundary crosses itself.', 'Drag a corner so the lines no longer cross.');
  if (!site.gates.length) stop('site', 'There is no truck gate.', 'Add a gate on the site boundary.');
  const cp = compiled || compile(project);
  if (!cp.blocks.length) stop('building', 'There is no building yet.', 'Draw a footprint, or start from a sample site.');
  for (const b of cp.blocks) {
    if (b.feet.some((f) => outsideDepth(f, site.boundary) > 0.2)) stop('building', `${b.name} is partly outside the site.`, 'Move it inside the boundary.', b.id);
    for (const z of zones) if (z.kind !== 'nofly' && b.feet.some((f) => polysOverlap(f, z.poly))) stop('building', `${b.name} overlaps “${z.name}”.`, 'Move one of them.', b.id);
    for (const o of cp.blocks) if (o !== b && o.id > b.id && b.feet.some((f) => o.feet.some((g) => polysOverlap(f, g)))) stop('building', `${b.name} overlaps ${o.name}.`, 'Move them apart.', b.id);
    const wide = b.mods.find((m) => m.wid > 3.45);
    if (wide && !b.custom) warn('building', `Some modules in ${b.name} are wider than 3.4 m.`, 'That is over the road transport limit. Reduce the module width.', b.id);
  }
  const count = cp.blocks.reduce((s, b) => s + b.mods.length * b.floors, 0);
  if (count > LIMITS.modules) stop('building', `${count} modules is more than this app can handle.`, `Keep it under ${LIMITS.modules}.`);
  if (!cp.cranes.length) stop('cranes', 'There is no crane.', 'Add at least one.');
  if (!cp.bays.length) stop('cranes', 'There is no pickup bay.', 'Add at least one.');
  const hard = solids(project);
  cp.cranes.forEach((c, i) => {
    const nm = `Crane ${i + 1}`;
    if (outsideDepth(c.base, site.boundary) > 0.05) stop('cranes', `${nm} stands outside the site.`, 'Drag it inside the boundary.', c.id);
    if (hard.some((s) => polysOverlap(c.base, s))) stop('cranes', `${nm} stands on a building or a keep-out area.`, 'Drag it onto open ground.', c.id);
    for (const p of cp.bays) if (polysOverlap(c.base, p.shape)) stop('cranes', `${nm} stands on a pickup bay.`, 'Move one of them.', c.id);
    cp.cranes.slice(i + 1).forEach((o) => {
      const gap = dist(c.C, o.C), need = o.reach + MAST_GAP;
      if (gap < need) stop('cranes', `The jib of crane ${o.i + 1} can hit the mast of crane ${i + 1}.`, `They stand ${gap.toFixed(0)} m apart and need ${need.toFixed(0)} m. Move them apart or give crane ${o.i + 1} a shorter jib.`, o.id);
    });
    const fs = c.model.freeStanding;
    if (fs && c.hook > fs) warn('cranes', `${nm} needs ${c.hook} m under the hook but stands free only to ${fs} m.`, 'Allow for tying it to the building.', c.id);
  });
  cp.bays.forEach((p, i) => {
    const nm = `Pickup bay ${i + 1}`;
    if (outsideDepth(p.shape, site.boundary) > 0.05) stop('cranes', `${nm} is partly outside the site.`, 'Drag it inside the boundary.', p.id);
    else if (hard.some((s) => polysOverlap(p.shape, s))) stop('cranes', `${nm} overlaps a building or a keep-out area.`, 'Drag it onto open ground.', p.id);
    else if (p.route === null) stop('cranes', `Trucks cannot reach pickup bay ${i + 1}.`, 'Move the bay or a gate, or turn the bay.', p.id);
    else if (p.route?.reverse) warn('cranes', `Trucks must reverse out of pickup bay ${i + 1}.`, 'Turn the bay or add an exit gate so they can drive through.', p.id);
    cp.bays.slice(i + 1).forEach((q) => { if (polysOverlap(p.shape, q.shape)) stop('cranes', `Pickup bays ${i + 1} and ${q.i + 1} overlap.`, 'Move them apart.', q.id); });
  });
  if (cp.cranes.length && cp.bays.length) {
    const lost = cp.plan.filter((q) => !q.ways.length);
    if (lost.length) {
      const why = reasons(cp, lost);
      stop('cranes', `${lost.length} of ${cp.plan.length} module positions cannot be lifted.`, why);
    }
  }
  const cyc = (ops.hookMin + ops.alignMin) * 60 + 1500;
  if (cyc > longest(ops)) stop('conditions', 'One lift is longer than the working day allows.', 'Shorten the placing time or work longer hours.');
  return out;
}

const longest = (o) => (o.lunch > 0 && o.workStart < 12 && o.workEnd > 12 + o.lunch ? Math.max(12 - o.workStart, o.workEnd - 12 - o.lunch) : o.workEnd - o.workStart) * 3600;

function reasons(cp, lost) {
  let far = 0, heavy = 0, zone = 0;
  for (const q of lost) {
    let reach = false, lift = false;
    for (const c of cp.cranes) {
      const rd = dist(q.D, c.C);
      if (rd > c.reach || rd < c.minRadius) continue;
      reach = true;
      if (c.capacity(rd) >= q.load && cp.bays.some((p) => c.capacity(dist(p.P, c.C)) >= q.load)) lift = true;
    }
    if (!reach) far++; else if (!lift) heavy++; else zone++;
  }
  const t = [];
  if (heavy) t.push(`${heavy} too heavy at that distance`);
  if (far) t.push(`${far} out of reach`);
  if (zone) t.push(`${zone} blocked by a no-lifting area`);
  return `${t.join(', ')}. Press “Find best positions”, or pick a stronger crane.`;
}
