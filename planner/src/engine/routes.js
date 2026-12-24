// routes.js - how trucks get from the gate to a pickup bay and out again.

import { bbox, clamp, depth, dist, lerp } from './geom.js';

export const BAY = { len: 14, wid: 5 };
const HALF = 1.9;                 // half a truck's width plus a little margin, m
export const SITE_SPEED = 2.8;    // m/s, about 10 km/h

/** Position and inward direction of a gate on the site boundary. */
export function gatePoint(site, gate) {
  const n = site.boundary.length, i = clamp(gate.edge, 0, n - 1);
  const a = site.boundary[i], b = site.boundary[(i + 1) % n], L = dist(a, b) || 1;
  const t = clamp(gate.t, Math.min(0.5, 5 / L), Math.max(0.5, 1 - 5 / L));
  const p = [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
  let nrm = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L];
  if (depth([p[0] + nrm[0], p[1] + nrm[1]], site.boundary) < 0) nrm = [-nrm[0], -nrm[1]];
  return { p, n: nrm };
}

/** Square grid over the site that knows where a truck can drive. */
export class Ground {
  constructor(site, solids) {
    this.site = site; this.solids = solids;
    const b = bbox(site.boundary);
    this.res = Math.max(b[2] - b[0], b[3] - b[1]) > 220 ? 2 : 1;
    this.x0 = b[0] - 2; this.y0 = b[1] - 2;
    this.nx = Math.ceil((b[2] - b[0] + 4) / this.res) + 1;
    this.ny = Math.ceil((b[3] - b[1] + 4) / this.res) + 1;
    this.room = new Float32Array(this.nx * this.ny);
    for (let j = 0; j < this.ny; j++)
      for (let i = 0; i < this.nx; i++) this.room[j * this.nx + i] = this.clearance(this.at(i, j));
  }
  at(i, j) { return [this.x0 + i * this.res, this.y0 + j * this.res]; }
  clearance(p) {
    let m = depth(p, this.site.boundary);
    for (const s of this.solids) { if (m < 0) break; m = Math.min(m, -depth(p, s)); }
    return m;
  }
  cell(p) {
    const i = Math.round((p[0] - this.x0) / this.res), j = Math.round((p[1] - this.y0) / this.res);
    return i < 0 || j < 0 || i >= this.nx || j >= this.ny ? -1 : j * this.nx + i;
  }
  free(c) { return c >= 0 && this.room[c] >= HALF; }
  nearestFree(p, max = 6) {
    const c = this.cell(p);
    if (this.free(c)) return c;
    let best = -1, bd = max;
    const R = Math.ceil(max / this.res), ci = Math.round((p[0] - this.x0) / this.res), cj = Math.round((p[1] - this.y0) / this.res);
    for (let j = cj - R; j <= cj + R; j++)
      for (let i = ci - R; i <= ci + R; i++) {
        if (i < 0 || j < 0 || i >= this.nx || j >= this.ny) continue;
        const d = dist(this.at(i, j), p), k = j * this.nx + i;
        if (d < bd && this.free(k)) { bd = d; best = k; }
      }
    return best;
  }
  /** Shortest drive from a point to everywhere (Dijkstra, prefers open space). */
  field(from) {
    const n = this.nx * this.ny, D = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1);
    const s = this.nearestFree(from);
    if (s < 0) return { D, prev, start: -1 };
    const heap = [[0, s]]; D[s] = 0;
    const push = (d, c) => { let i = heap.push([d, c]) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const t = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let i = 0; for (;;) { let a = 2 * i + 1; if (a >= heap.length) break; if (a + 1 < heap.length && heap[a + 1][0] < heap[a][0]) a++; if (heap[i][0] <= heap[a][0]) break; [heap[a], heap[i]] = [heap[i], heap[a]]; i = a; } } return t; };
    while (heap.length) {
      const [d, c] = pop();
      if (d > D[c] + 1e-6) continue;
      const i = c % this.nx, j = (c / this.nx) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a >= this.nx || b >= this.ny) continue;
        const k = b * this.nx + a;
        if (this.room[k] < HALF) continue;
        if (di && dj && (this.room[j * this.nx + a] < HALF || this.room[b * this.nx + i] < HALF)) continue;
        const nd = d + this.res * (di && dj ? 1.4142 : 1) * (1 + Math.max(0, 5 - this.room[k]) * 0.25);
        if (nd < D[k] - 1e-6) { D[k] = nd; prev[k] = c; push(nd, k); }
      }
    }
    return { D, prev, start: s };
  }
  path(f, to) {
    let c = this.nearestFree(to, 3);
    if (c < 0 || !Number.isFinite(f.D[c])) return null;
    const out = [];
    for (; c >= 0; c = f.prev[c]) out.push(this.at(c % this.nx, (c / this.nx) | 0));
    return out.reverse();
  }
  clearLine(a, b) {
    const n = Math.max(1, Math.ceil(dist(a, b) / 0.8));
    for (let i = 0; i <= n; i++) if (this.clearance([lerp(a[0], b[0], i / n), lerp(a[1], b[1], i / n)]) < HALF) return false;
    return true;
  }
}

/** Drop needless points: keep only the corners a truck really has to go round. */
function pull(pts, ground) {
  const s = [pts[0]];
  for (let i = 0; i < pts.length - 1;) {
    let j = pts.length - 1;
    while (j > i + 1 && !ground.clearLine(pts[i], pts[j])) j = i + 1 + ((j - i - 1) >> 1);
    s.push(pts[j]); i = j;
  }
  return s;
}

/** Round the corners so trucks steer smoothly. */
export function smooth(pts, radius = 9) {
  const s = pts.filter((p, i) => !i || dist(p, pts[i - 1]) > 0.3);
  const out = [s[0]];
  for (let i = 1; i < s.length - 1; i++) {
    const [a, b, c] = [s[i - 1], s[i], s[i + 1]];
    const la = dist(a, b), lc = dist(b, c), k = Math.min(radius, la / 2, lc / 2);
    const p = [lerp(b[0], a[0], k / la), lerp(b[1], a[1], k / la)], q = [lerp(b[0], c[0], k / lc), lerp(b[1], c[1], k / lc)];
    for (let n = 0; n <= 6; n++) {
      const u = n / 6;
      out.push([(1 - u) ** 2 * p[0] + 2 * u * (1 - u) * b[0] + u * u * q[0], (1 - u) ** 2 * p[1] + 2 * u * (1 - u) * b[1] + u * u * q[1]]);
    }
  }
  out.push(s[s.length - 1]);
  return out;
}

export const pathLength = (p) => p.reduce((s, q, i) => (i ? s + dist(p[i - 1], q) : 0), 0);

const ends = (bay, extra) => {
  const u = [Math.cos(bay.angle), Math.sin(bay.angle)], k = BAY.len / 2 + extra;
  return [[bay.x - u[0] * k, bay.y - u[1] * k], [bay.x + u[0] * k, bay.y + u[1] * k]];
};

/** Quick look-up used while optimising: metres driven, or null if a truck cannot get there. */
export function quickDrive(ground, fin, fout, bay) {
  let best = null;
  const E = ends(bay, 2);
  for (const [a, b] of [[0, 1], [1, 0]]) {
    const ca = ground.cell(E[a]), cb = ground.cell(E[b]);
    if (!ground.free(ca) || !Number.isFinite(fin.D[ca])) continue;
    const through = ground.free(cb) && Number.isFinite(fout.D[cb]);
    const m = fin.D[ca] + BAY.len + (through ? fout.D[cb] : fin.D[ca] + 60);
    if (best === null || m < best) best = m;
  }
  return best;
}

/** Full route for one bay: { in, out, reverse, inLen, outLen } or null. */
export function routeFor(ground, gates, bay) {
  const entries = gates.filter((g) => g.kind !== 'out'), exits = gates.filter((g) => g.kind !== 'in');
  let best = null;
  const E = ends(bay, 2), F = ends(bay, 7);
  for (const gi of entries) {
    const A = gatePoint(ground.site, gi), ain = [A.p[0] + A.n[0] * 3, A.p[1] + A.n[1] * 3];
    const fin = (gi.f ??= ground.field(ain));
    for (const [a, b] of [[0, 1], [1, 0]]) {
      const lead = ground.clearLine(F[a], E[a]) ? F[a] : E[a];
      const pin = ground.path(fin, lead);
      if (!pin) continue;
      const centre = [bay.x, bay.y];
      const inn = smooth([A.p, ...pull([ain, ...pin.slice(1, -1), lead], ground), E[a], centre]);
      for (const go of exits.length ? exits : [gi]) {
        const B = gatePoint(ground.site, go), bin = [B.p[0] + B.n[0] * 3, B.p[1] + B.n[1] * 3];
        const fo = (go.f ??= ground.field(bin));
        const tail = ground.clearLine(E[b], F[b]) ? F[b] : E[b];
        const pout = ground.path(fo, tail);
        if (!pout) continue;
        const out = smooth([centre, E[b], ...pull([tail, ...pout.reverse().slice(1, -1), bin], ground), B.p]);
        const L = pathLength(inn) + pathLength(out);
        if (!best || L < best.L) best = { L, in: inn, out, reverse: false, gateIn: gi, gateOut: go };
      }
      const L = 2 * pathLength(inn) + 80;
      if (!best || (best.reverse && L < best.L)) best = { L, in: inn, out: [...inn].reverse(), reverse: true, gateIn: gi, gateOut: gi };
    }
  }
  if (best) { best.inLen = pathLength(best.in); best.outLen = pathLength(best.out); }
  return best;
}
