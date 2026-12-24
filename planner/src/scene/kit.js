// kit.js - small helpers for building low-poly models out of boxes and struts.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Plan point (x east, y north) to 3D world (y up). */
export const W = (x, y, h = 0) => new THREE.Vector3(x, h, -y);

const white = new THREE.Color('#ffffff');
export function tint(g, colour) {
  const c = colour instanceof THREE.Color ? colour : new THREE.Color(colour || white);
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
}

export function box(w, h, d, x, y, z, colour, ry = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return tint(g, colour);
}

export function cyl(r1, r2, h, x, y, z, colour, seg = 12, axis = 'y') {
  const g = new THREE.CylinderGeometry(r1, r2, h, seg);
  if (axis === 'z') g.rotateX(Math.PI / 2);
  if (axis === 'x') g.rotateZ(Math.PI / 2);
  g.translate(x, y, z);
  return tint(g, colour);
}

const Y = new THREE.Vector3(0, 1, 0);
/** A square bar from a to b. */
export function bar(a, b, t, colour) {
  const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), d = q.clone().sub(p), L = d.length();
  const g = new THREE.BoxGeometry(t, L, t);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, d.normalize()));
  g.translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2);
  return tint(g, colour);
}

export const merge = (list) => mergeGeometries(list, false);

export const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.05 });
export const flat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, flatShading: true });

export function mesh(list, mat = paint, shadow = true) {
  const m = new THREE.Mesh(merge(list), mat);
  m.castShadow = shadow; m.receiveShadow = true;
  return m;
}

/** Flat polygon lying on the ground at height h. */
export function slab(poly, h, material) {
  const s = new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ShapeGeometry(s);
  g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, material);
  m.position.y = h; m.receiveShadow = true;
  return m;
}

/** Upright prism on a polygon footprint. */
export function prism(poly, height, material) {
  const s = new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: height, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, material);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

/** A flat strip following a line, for roads and outlines. */
export function ribbon(pts, width, closed = false) {
  const P = pts.filter((p, i) => !i || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 0.02);
  const n = P.length, pos = [], idx = [], uv = [];
  let run = 0;
  const count = closed ? n + 1 : n;
  for (let k = 0; k < count; k++) {
    const i = k % n, a = P[closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = P[i], c = P[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    let u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]];
    const lu = Math.hypot(...u), lv = Math.hypot(...v);
    u = lu ? [u[0] / lu, u[1] / lu] : [v[0] / lv, v[1] / lv]; v = lv ? [v[0] / lv, v[1] / lv] : u;
    let m = [-(u[1] + v[1]), u[0] + v[0]]; const lm = Math.hypot(...m) || 1; m = [m[0] / lm, m[1] / lm];
    const k2 = Math.min(2.5, 1 / Math.max(0.3, m[0] * -u[1] + m[1] * u[0])) * width / 2;
    if (k) run += lu;
    pos.push(b[0] + m[0] * k2, 0, -(b[1] + m[1] * k2), b[0] - m[0] * k2, 0, -(b[1] - m[1] * k2));
    uv.push(0, run, 1, run);
    if (k) { const o = (k - 1) * 2; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

export function canvasTexture(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Free everything under an object, except shared materials. */
export function drop(o) {
  o.removeFromParent();
  o.traverse((m) => { if (m.geometry && !m.userData.shared) m.geometry.dispose(); if (m.isInstancedMesh) m.dispose(); });
}
