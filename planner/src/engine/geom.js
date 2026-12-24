// geom.js - small 2D geometry helpers. Points are [x, y] in metres, y pointing north.

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Signed smallest turn from angle a to angle b, in (-pi, pi]. */
export function turn(a, b) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d <= -Math.PI) d += TAU;
  return d;
}

export function area(poly) {
  let s = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++)
    s += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  return s / 2;
}

export function centroid(poly) {
  const a = area(poly);
  if (Math.abs(a) < 1e-9) return poly[0].slice();
  let x = 0, y = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const k = poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
    x += (poly[j][0] + poly[i][0]) * k; y += (poly[j][1] + poly[i][1]) * k;
  }
  return [x / (6 * a), y / (6 * a)];
}

export function bbox(poly) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of poly) {
    b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y);
    b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
  }
  return b;
}

export function inside(p, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** Closest point on segment ab to p, with its distance and position 0..1. */
export function toSegment(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L = dx * dx + dy * dy;
  const t = L ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L, 0, 1) : 0;
  const q = [a[0] + dx * t, a[1] + dy * t];
  return { d: dist(p, q), t, q };
}

export function distToEdge(p, poly) {
  let m = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++)
    m = Math.min(m, toSegment(p, poly[j], poly[i]).d);
  return m;
}

/** Signed distance: positive inside the polygon, negative outside. */
export const depth = (p, poly) => (inside(p, poly) ? 1 : -1) * distToEdge(p, poly);

export function rect(cx, cy, len, wid, ang = 0) {
  const c = Math.cos(ang), s = Math.sin(ang);
  return [[-len / 2, -wid / 2], [len / 2, -wid / 2], [len / 2, wid / 2], [-len / 2, wid / 2]]
    .map(([u, v]) => [cx + u * c - v * s, cy + u * s + v * c]);
}

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
export function segmentsCross(a, b, c, d) {
  const e = 1e-9;
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  return ((d1 > e && d2 < -e) || (d1 < -e && d2 > e)) && ((d3 > e && d4 < -e) || (d3 < -e && d4 > e));
}

export function polysOverlap(A, B) {
  for (let i = 0; i < A.length; i++)
    for (let j = 0; j < B.length; j++)
      if (segmentsCross(A[i], A[(i + 1) % A.length], B[j], B[(j + 1) % B.length])) return true;
  return A.some((p) => depth(p, B) > 1e-6) || B.some((p) => depth(p, A) > 1e-6)
    || inside(centroid(A), B) || inside(centroid(B), A);
}

export function selfCrosses(poly) {
  const n = poly.length;
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      if (j === i || (j + 1) % n === i || (i + 1) % n === j) continue;
      if (segmentsCross(poly[i], poly[(i + 1) % n], poly[j], poly[(j + 1) % n])) return true;
    }
  return false;
}

/** How deep polygon A pokes into polygon B (0 = clear). Used for graded penalties. */
export function overlapDepth(A, B) {
  let m = 0;
  for (const p of A) m = Math.max(m, depth(p, B));
  for (const p of B) m = Math.max(m, depth(p, A));
  if (m <= 0 && polysOverlap(A, B)) m = 1;
  return m;
}

/** How far polygon A sticks out of container B (0 = fully inside). */
export function outsideDepth(A, B) {
  let m = 0;
  for (const p of A) m = Math.max(m, -depth(p, B));
  return m;
}

/** Repeatable random numbers (mulberry32) so a project always gives the same result. */
export function rng(seed) {
  let a = seed >>> 0;
  const f = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.normal = () => Math.sqrt(-2 * Math.log(1 - f())) * Math.cos(TAU * f());
  return f;
}
