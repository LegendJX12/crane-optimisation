// blocks.js - fill a building footprint with PPVC modules.

import { area, bbox, centroid, dist, rect } from './geom.js';

/** Transport limits for a PPVC module on Singapore roads (KHL, 2020): 3.4 m wide, 12 m long. */
export const MAX_WIDTH = 3.4, MAX_LENGTH = 12;

const spin = ([x, y], c, s) => [x * c + y * s, -x * s + y * c];     // world -> local
const back = ([u, v], c, s) => [u * c - v * s, u * s + v * c];      // local -> world

/** Direction of the longest edge: modules line up with it. */
export function mainAngle(poly) {
  let best = 0, ang = 0;
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length], d = dist(a, b);
    if (d > best + 1e-6) { best = d; ang = Math.atan2(b[1] - a[1], b[0] - a[0]); }
  });
  while (ang > Math.PI / 2 + 1e-9) ang -= Math.PI;
  while (ang <= -Math.PI / 2 + 1e-9) ang += Math.PI;
  return ang;
}

/** Where the vertical line at u is inside the polygon, as [from, to] pairs. */
function spans(poly, u) {
  const v = [];
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = [poly[j], poly[i]];
    if ((a[0] > u) !== (b[0] > u)) v.push(a[1] + ((b[1] - a[1]) * (u - a[0])) / (b[0] - a[0]));
  }
  v.sort((p, q) => p - q);
  const out = [];
  for (let i = 0; i + 1 < v.length; i += 2) out.push([v[i], v[i + 1]]);
  return out;
}

const overlapSpans = (A, B) => A.flatMap(([a, b]) =>
  B.map(([c, d]) => [Math.max(a, c), Math.min(b, d)]).filter(([p, q]) => q > p));

/**
 * Modules on one floor: [{ key, x, y, len, wid, ang, weight }].
 * Strip edges follow the corners of the footprint, so L, T and U shapes tile cleanly.
 */
export function layoutFloor(block) {
  if (block.custom) {
    return block.custom.map((m, i) => ({ key: 'c' + i, ...m, weight: m.weight ?? m.len * m.wid * block.density }))
      .filter((m) => !(block.removed || []).includes(m.key));
  }
  if (!block.poly || block.poly.length < 3 || Math.abs(area(block.poly)) < 8) return [];
  const along = block.direction === 'along';
  const ang = mainAngle(block.poly) + (along ? Math.PI / 2 : 0);
  const c = Math.cos(ang), s = Math.sin(ang);
  const L = block.poly.map((p) => spin(p, c, s));
  const cuts = [...new Set(L.map((p) => Math.round(p[0] * 100) / 100))].sort((a, b) => a - b);
  const lines = [cuts[0]];
  for (const u of cuts.slice(1)) if (u - lines[lines.length - 1] > 1.2) lines.push(u);
  const out = [];
  let strip = 0;
  for (let i = 0; i + 1 < lines.length; i++) {
    const w = lines[i + 1] - lines[i];
    let n = Math.max(1, Math.round(w / block.modW));
    if (w / n > MAX_WIDTH + 0.01) n++;
    for (let k = 0; k < n; k++, strip++) {
      const wid = w / n, u0 = lines[i] + k * wid, u1 = u0 + wid;
      const fit = overlapSpans(overlapSpans(spans(L, u0 + 0.05), spans(L, (u0 + u1) / 2)), spans(L, u1 - 0.05));
      fit.forEach(([v0, v1], f) => {
        const len = v1 - v0;
        if (len < 3 || wid < 1.5) return;
        let m = Math.max(1, Math.round(len / block.modL));
        if (len / m > Math.min(MAX_LENGTH, block.modL * 1.3)) m++;
        for (let q = 0; q < m; q++) {
          const l = len / m;
          const [x, y] = back([(u0 + u1) / 2, v0 + (q + 0.5) * l], c, s);
          out.push({ key: `${strip}-${f}-${q}`, x, y, len: l, wid, ang: ang + Math.PI / 2, weight: l * wid * block.density });
        }
      });
    }
  }
  return out;
}

/** Modules left after the ones the user took out. */
export const activeModules = (block) => {
  const gone = new Set(block.removed || []);
  return layoutFloor(block).filter((m) => !gone.has(m.key));
};

/** For each module, which others on the same floor it is joined to (shared side of 1 m or more). */
export function joints(mods) {
  const near = mods.map(() => []);
  for (let i = 0; i < mods.length; i++) {
    const a = mods[i], c = Math.cos(a.ang), s = Math.sin(a.ang);
    for (let j = i + 1; j < mods.length; j++) {
      const b = mods[j];
      const [du, dv] = spin([b.x - a.x, b.y - a.y], c, s).map(Math.abs);
      const gu = du - (a.len + b.len) / 2, gv = dv - (a.wid + b.wid) / 2;
      if ((Math.abs(gu) < 0.3 && gv < -1) || (Math.abs(gv) < 0.3 && gu < -1)) { near[i].push(j); near[j].push(i); }
    }
  }
  return near;
}

const moduleRect = (m) => rect(m.x, m.y, m.len, m.wid, m.ang);

/** Solid ground taken by the block, as one or more polygons. */
export const feet = (block) => (block.custom ? block.custom.map(moduleRect) : block.poly?.length >= 3 ? [block.poly] : []);

/** Middle of the block, for labels and cameras. */
export function middle(block) {
  if (!block.custom) return centroid(block.poly);
  const b = bbox(feet(block).flat());
  return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
}
