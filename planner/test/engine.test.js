import test from 'node:test';
import assert from 'node:assert/strict';
import { activeModules, joints, layoutFloor } from '../src/engine/blocks.js';
import { area, dist, inside, polysOverlap, rect, toSegment } from '../src/engine/geom.js';
import { PRESETS, check, compile, heaviest, makeProject, newBlock, parseProject, workRadius } from '../src/engine/project.js';
import { pose, simulate } from '../src/engine/schedule.js';
import { Calendar, DAY, HOUR, RAIN_DAYS } from '../src/engine/weather.js';
import { CRANES, makeCrane } from '../src/engine/catalogue.js';
import { fits, optimise } from '../src/engine/optimise.js';

const L = [[0, 0], [42, 0], [42, 17], [17, 17], [17, 42], [0, 42]];

test('modules fill rectangles and L shapes without gaps or overlaps', () => {
  for (const poly of [[[0, 0], [48, 0], [48, 17], [0, 17]], L]) {
    const m = layoutFloor(newBlock(poly));
    const covered = m.reduce((s, q) => s + q.len * q.wid, 0);
    assert.ok(covered / Math.abs(area(poly)) > 0.98, `covered ${covered}`);
    for (const q of m) { assert.ok(q.wid <= 3.41 && q.len <= 12.01); assert.ok(inside([q.x, q.y], poly)); }
    for (let i = 0; i < m.length; i++) for (let j = i + 1; j < m.length; j++) {
      const s = (q) => rect(q.x, q.y, q.len - 0.02, q.wid - 0.02, q.ang);
      assert.ok(!polysOverlap(s(m[i]), s(m[j])), `${m[i].key} on ${m[j].key}`);
    }
  }
});

test('a rotated footprint tiles the same as a straight one', () => {
  const a = 0.5, turn = ([x, y]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
  assert.equal(layoutFloor(newBlock(L.map(turn))).length, layoutFloor(newBlock(L)).length);
});

test('taking a module out removes only that one', () => {
  const b = newBlock(L), all = layoutFloor(b);
  assert.equal(activeModules({ ...b, removed: [all[3].key] }).length, all.length - 1);
});

test('neighbours are found', () => {
  const m = layoutFloor(newBlock([[0, 0], [18, 0], [18, 17], [0, 17]]));     // 6 strips x 2
  assert.equal(m.length, 12);
  const j = joints(m).map((x) => x.length).sort();
  assert.deepEqual(j, [2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3]);
});

test('yearly rain days match the Singapore average within 8%', () => {
  const ops = { ...makeProject().ops, startDate: '2027-01-01' };
  let wet = 0; const years = 12;
  for (let s = 0; s < years; s++) {
    const cal = new Calendar({ ...ops, weatherSeed: s + 1 });
    for (let d = 0; d < 365; d++) if (cal.day(d).wx.showers.length) wet++;
  }
  const want = RAIN_DAYS.reduce((a, b) => a + b);
  assert.equal(want, 171);
  assert.ok(Math.abs(wet / years / want - 1) < 0.08, `${wet / years}`);
});

test('the calendar skips nights, lunch and Sundays', () => {
  const cal = new Calendar({ ...makeProject().ops, weather: false });   // starts on a Monday
  assert.equal(cal.slot('open', 0, 60), 8 * HOUR);
  assert.equal(cal.slot('lift', 11.5 * HOUR, HOUR), 13 * HOUR);
  assert.equal(cal.slot('open', 5 * DAY + 20 * HOUR, 60), 7 * DAY + 8 * HOUR);
  assert.equal(cal.finish('crew', 17 * HOUR, 2 * HOUR), DAY + 9 * HOUR);
});

for (const id of Object.keys(PRESETS)) test(`starter site "${id}" is valid and builds completely`, () => {
  const p = makeProject(id), cp = compile(p);
  const stops = check(p, cp).filter((n) => n.level === 'stop');
  assert.deepEqual(stops, []);
  const r = simulate(cp);
  const want = cp.blocks.reduce((s, b) => s + b.mods.length * b.floors, 0);
  assert.equal(r.lifts.length, want);
  audit(cp, r);
});

/** Independent check of a finished schedule against the rules it claims to follow. */
function audit(cp, r) {
  const { ops } = cp;
  for (const c of cp.cranes) {
    const mine = r.lifts.filter((l) => l.crane === c.i).sort((a, b) => a.s - b.s);
    for (let i = 1; i < mine.length; i++) assert.ok(mine[i].s >= mine[i - 1].s + mine[i - 1].k.end - 1e-3, 'a crane does two lifts at once');
    for (const l of mine) {
      const rd = dist(l.D, c.C), rp = dist(cp.bays[l.bay].P, c.C);
      assert.ok(l.weight + ops.rigging <= Math.min(c.capacity(rd), c.capacity(rp)) + 1e-6, 'overload');
      assert.ok(l.c.top + l.H + 1 < c.hook, 'lifted higher than the hook can go');
      assert.ok(r.cal.between('lift', l.s, l.s + l.k.end) >= l.k.end - 1, 'lifting outside working time or in a storm');
    }
  }
  const set = new Map(r.lifts.map((l) => [`${l.block}:${l.floor}:${l.pos}`, l]));
  assert.equal(set.size, r.lifts.length, 'a position filled twice');
  for (const l of r.lifts) {
    if (l.floor) {
      const below = set.get(`${l.block}:${l.floor - 1}:${l.pos}`);
      assert.ok(l.s + l.k.hook >= below.joined - 1, 'placed on a module that is not connected');
      assert.ok(l.s + l.k.hook >= r.floors.get(`${l.block}:${l.floor - 1}`) - 1, 'floor below not finished');
    }
    const t = r.trips[l.n];
    assert.ok(t.at <= l.s + l.k.hook + 1, 'hooked on before the truck arrived');
    assert.ok(t.enter >= t.ready - 1);
  }
  for (const b of cp.bays) {
    const q = r.trips.filter((t) => t.bay === b.i).sort((x, y) => x.at - y.at);
    for (let i = 1; i < q.length; i++) assert.ok(q[i].at >= q[i - 1].leave, 'two trucks in one bay');
  }
  for (let i = 0; i < cp.cranes.length; i++) for (let j = i + 1; j < cp.cranes.length; j++) {
    const hi = cp.cranes[i], lo = cp.cranes[j];
    for (const a of r.lifts) for (const b of r.lifts) {
      if (a.crane !== i || b.crane !== j) continue;
      const s = Math.max(a.s, b.s), e = Math.min(a.s + a.k.end, b.s + b.k.end);
      if (e - s < 5) continue;
      if (a.n > 400) continue;
      for (let t = s; t < e; t += 3) {
        const p = pose(a, t - a.s), q = pose(b, t - b.s);
        const load = [hi.C[0] + Math.cos(p.a) * p.r, hi.C[1] + Math.sin(p.a) * p.r];
        const d = toSegment(load, lo.C, [lo.C[0] + Math.cos(q.a) * lo.reach, lo.C[1] + Math.sin(q.a) * lo.reach]).d;
        assert.ok(d > 5, `load ${d.toFixed(1)} m from the other crane's jib`);
      }
    }
  }
}

test('two cranes sharing one long block never clash', () => {
  const p = makeProject('slab');
  p.site.boundary = [[0, 0], [130, 0], [130, 70], [0, 70]];
  p.blocks = [newBlock([[20, 34], [110, 34], [110, 51], [20, 51]], { floors: 4 })];
  p.cranes = [{ ...p.cranes[0], x: 42, y: 28 }, { ...p.cranes[0], id: 'c2', x: 90, y: 28 }];
  p.bays = [{ ...p.bays[0], x: 40, y: 14 }, { ...p.bays[0], id: 'p2', x: 88, y: 14 }];
  p.ops.trucks = 8;
  const cp = compile(p);
  assert.deepEqual(check(p, cp).filter((n) => n.level === 'stop'), []);
  const r = simulate(cp);
  audit(cp, r);
  const each = [0, 1].map((k) => r.lifts.filter((l) => l.crane === k).length);
  assert.ok(Math.min(...each) / Math.max(...each) > 0.7, `work is shared: ${each}`);
});

test('pose runs smoothly from truck to final position', () => {
  const cp = compile(makeProject('slab')), r = simulate(cp), l = r.lifts[40];
  let prev = null;
  for (let t = 0; t <= l.k.end; t += 1) {
    const p = pose(l, t);
    if (prev) { assert.ok(Math.abs(p.h - prev.h) < 2.5); assert.ok(Math.abs(p.r - prev.r) < 2.5); assert.ok(Math.abs(p.a - prev.a) < 0.12); }
    prev = p;
  }
  const end = pose(l, l.k.free - 1), c = cp.cranes[0].C;
  assert.ok(dist([c[0] + Math.cos(end.a) * end.r, c[1] + Math.sin(end.a) * end.r], l.D) < 1e-6);
  assert.ok(Math.abs(end.h - l.Z) < 1e-6);
});

test('a Clement Canopy-size job lands near its published 10 to 12 modules a day', () => {
  const r = simulate(compile(makeProject('twin')));
  assert.ok(r.rate > 8 && r.rate < 14, `rate ${r.rate.toFixed(1)}`);
  assert.ok(r.busiest <= 20, `busiest ${r.busiest}`);
});

test('no-lifting areas are never crossed', () => {
  const cp = compile(makeProject('corner')), z = cp.project.zones.find((q) => q.kind === 'nofly').poly;
  for (const q of cp.plan) for (const w of q.ways) {
    const c = cp.cranes[w.c], P = cp.bays[w.b].P, ap = Math.atan2(P[1] - c.C[1], P[0] - c.C[0]), rp = dist(P, c.C), rd = dist(q.D, c.C);
    for (let t = 0; t <= 1; t += 0.02) {
      const a = ap + w.out * t, r = rp + (rd - rp) * t;
      assert.ok(!inside([c.C[0] + Math.cos(a) * r, c.C[1] + Math.sin(a) * r], z));
    }
  }
});

test('more trucks, more crews or no rain never slow the job much', () => {
  const run = (o) => { const p = makeProject('slab'); Object.assign(p.ops, o); return simulate(compile(p)).end; };
  const base = run({ trucks: 2 });
  assert.ok(run({ trucks: 6 }) <= base * 1.02);
  assert.ok(run({ trucks: 2, weather: false }) <= base * 1.02);
  assert.ok(run({ trucks: 2, alignMin: 90 }) > base);
});

test('problems are reported in words', () => {
  const p = makeProject('slab');
  p.cranes[0].x = 30; p.cranes[0].y = 40;                     // on the building
  p.bays[0].x = 500;
  const text = check(p).map((n) => n.text).join(' ');
  assert.match(text, /stands on a building/); assert.match(text, /outside the site/);
});

test('saved files load, damaged ones are refused', () => {
  const p = makeProject('corner');
  assert.deepEqual(parseProject(JSON.stringify(p)).blocks, p.blocks);
  for (const bad of ['', 'hello', '{}', '{"version":1}', JSON.stringify({ ...p, blocks: [{ floors: 1e9, poly: p.blocks[0].poly }] })])
    assert.throws(() => parseProject(bad));
});

test('work radius is where the crane stops being able to lift the load', () => {
  const c = makeCrane(CRANES[0], 60), r = workRadius(c, 20);
  assert.ok(c.capacity(r) >= 20 - 1e-3 && c.capacity(r + 0.5) < 20);
  assert.equal(workRadius(c, 60), 0);
  assert.ok(heaviest(makeProject('slab')) > 20);
});

test('the optimiser finds a legal layout from a bad start', async () => {
  const p = makeProject('corner');
  Object.assign(p.cranes[0], { x: 5, y: 5 }); Object.assign(p.bays[0], { x: 6, y: 6 });
  assert.ok(!fits(p));
  const r = await optimise(p, { effort: 0.5 });
  assert.ok(r.ok, r.message);
  assert.deepEqual(check(r.project).filter((n) => n.level === 'stop'), []);
});

test('the optimiser keeps locked cranes where they are and is at least as good as the sample layout', async () => {
  const p = makeProject('slab'), before = simulate(compile(p)).end;
  const r = await optimise(p, { effort: 0.5 });
  assert.ok(r.ok && r.result.end <= before * 1.001);
  const q = makeProject('slab'); q.cranes[0].locked = true;
  const s = await optimise(q, { effort: 0.3 });
  assert.equal(s.project.cranes[0].x, q.cranes[0].x);
});

test('saving and opening a site gives the same site back', () => {
  for (const k of Object.keys(PRESETS)) { const p = makeProject(k); assert.deepEqual(parseProject(JSON.stringify(p)), JSON.parse(JSON.stringify(p))); }
});

test('a hand-edited file is pulled back into safe ranges', () => {
  const p = makeProject('slab');
  Object.assign(p.ops, { crews: 1e9, alignMin: -5, startDate: '"><script>', order: 'x', trucks: 'many' });
  p.blocks[0].id = '"><img onerror=1>'; p.custom = { model: 'A'.repeat(99), maxLoad: 'big', type: 'rocket' }; p.cranes[0].model = 'nope'; p.site.gates[0].edge = 77;
  const q = parseProject(JSON.stringify(p));
  assert.equal(q.ops.crews, 12); assert.equal(q.ops.alignMin, 1); assert.equal(q.ops.startDate, '2027-01-04'); assert.equal(q.ops.order, 'sweep'); assert.equal(q.ops.trucks, 4);
  assert.match(q.blocks[0].id, /^[\w-]+$/); assert.equal(q.custom.maxLoad, 32); assert.equal(q.custom.type, 'hammerhead'); assert.equal(q.cranes[0].model, 'mct1005'); assert.equal(q.site.gates[0].edge, 3);
  assert.ok(simulate(compile(q)).lifts.length > 0);
});
