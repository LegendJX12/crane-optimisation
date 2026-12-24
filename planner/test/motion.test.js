import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cycle } from '../src/engine/motion.js';
import { CRANES, makeCrane, fitCurve } from '../src/engine/catalogue.js';

const golden = JSON.parse(readFileSync(new URL('./golden.json', import.meta.url)));

test('crane cycle time matches the Python engine', () => {
  for (const c of golden.cases) {
    const s = { slew: c.slew, up: c.up, empty: c.empty, radial: c.trolley, radialEmpty: c.trolley };
    const r = cycle(s, c, c.C, c.P, c.D, c.P, c.Z, c.H);
    assert.ok(Math.abs(r.deliver - c.deliver) < 1e-6, `deliver ${r.deliver} vs ${c.deliver}`);
    assert.ok(Math.abs(r.ret - c.ret) < 1e-6, `return ${r.ret} vs ${c.ret}`);
  }
});

test('the FYP report total (3942.93 s for 43 modules) is reproduced', () => {
  const rows = readFileSync(new URL('../../data/components_case3.csv', import.meta.url), 'utf8')
    .trim().split('\n').slice(1).map((l) => l.split(',').map(Number));
  const { crane, pickup, total } = golden.report;
  const s = { slew: 0.07, up: 0.6, empty: 0.6, radial: 1, radialEmpty: 1 };
  let t = 0;
  rows.forEach((r, i) => {
    // v1: a fixed 3 m up and 3 m down on every move, one motion after another
    const c = cycle(s, { alpha: 1, beta: 1, liftTo: 3 }, crane, pickup, [r[1], r[2]], pickup, 0, 0);
    const last = i === rows.length - 1;
    t += c.deliver + 15 + (last ? 0 : c.ret + 25);
  });
  assert.ok(Math.abs(t - total) < 0.01, `${t}`);
});

test('every catalogue crane has a falling load curve that hits its published points', () => {
  for (const m of CRANES) {
    assert.ok(m.sources.length && m.basis, m.model);
    for (const j of m.jibs) {
      const c = makeCrane(m, j.len);
      let prev = Infinity;
      for (let r = m.minRadius; r <= j.len; r += 0.5) {
        const q = c.capacity(r);
        assert.ok(q > 0 && q <= prev + 1e-9, `${m.model} ${j.len} m jib at ${r} m: ${q}`);
        prev = q;
      }
      if (j.tip) assert.ok(Math.abs(c.capacity(j.len) - j.tip) < 0.01);
      for (const [r, t] of j.table || []) assert.ok(Math.abs(c.capacity(r) - t) < 0.02);
      assert.equal(c.capacity(j.len + 1), 0);
    }
  }
});

test('the two-point curve is within 4% of the full 630 EC-H table', () => {
  const j = CRANES[0].jibs.find((x) => x.len === 80);
  const { M, q } = fitCurve(40, 14, 80, 3.6);
  for (const [r, t] of j.table) assert.ok(Math.abs((M / (r - 1.5) - q) / t - 1) < 0.045, `at ${r} m`);
});
