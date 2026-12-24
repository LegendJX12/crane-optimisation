// props.js - trucks, workers, trees, cars and the PPVC module look.

import * as THREE from 'three';
import { box, canvasTexture, cyl, flat, mesh, merge, paint, tint } from './kit.js';

const TYRE = '#23282a', STEEL = '#4a5356';

/** Lorry head. Origin is the coupling point, facing +x. */
export function tractor(colour = '#0b7285') {
  const g = [box(5.2, 0.5, 2.3, 1.2, 0.95, 0, STEEL), box(2.3, 2.5, 2.4, 2.9, 2.35, 0, colour), box(0.1, 1.05, 2.1, 4.07, 2.75, 0, '#27404a'),
    box(1.3, 0.8, 0.1, 3.1, 2.8, 1.21, '#27404a'), box(1.3, 0.8, 0.1, 3.1, 2.8, -1.21, '#27404a'), box(0.3, 0.6, 2.35, 4.1, 1.2, 0, '#e8ecea'), box(2, 0.35, 2.2, 2.8, 3.75, 0, colour)];
  for (const x of [-0.6, 0.6, 3.1]) for (const z of [-0.95, 0.95]) g.push(cyl(0.52, 0.52, 0.5, x, 0.52, z, TYRE, 12, 'z'));
  return mesh(g);
}
/** Flat trailer, 12.4 m. Origin is its middle. */
export function trailer() {
  const g = [box(12.4, 0.35, 2.5, 0, 1.25, 0, '#ffc61a'), box(12.2, 0.4, 1.1, 0, 0.95, 0, STEEL)];
  for (const x of [-5, -3.8, -2.6]) for (const z of [-1, 1]) g.push(cyl(0.5, 0.5, 0.45, x, 0.5, z, TYRE, 12, 'z'));
  return mesh(g);
}
export const DECK = 1.45;

/** A person about 1.75 m tall. Two instanced meshes: body and helmet. */
export function people(max) {
  const body = merge([box(0.46, 0.8, 0.28, 0, 0.42, 0, '#34434a'), box(0.56, 0.66, 0.34, 0, 1.12, 0, '#ffffff'), box(0.6, 0.12, 0.37, 0, 1.12, 0, '#f3f3d0'), cyl(0.15, 0.15, 0.26, 0, 1.56, 0, '#c58c66', 8)]);
  const hat = merge([cyl(0.13, 0.21, 0.17, 0, 1.75, 0, '#ffffff', 10), cyl(0.25, 0.25, 0.03, 0.03, 1.67, 0, '#ffffff', 10)]);
  const B = new THREE.InstancedMesh(body, paint, max), H = new THREE.InstancedMesh(hat, paint, max);
  B.castShadow = H.castShadow = true; B.frustumCulled = H.frustumCulled = false;
  const g = new THREE.Group(); g.add(B, H);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), s = new THREE.Vector3(1.15, 1.15, 1.15), p = new THREE.Vector3(), c = new THREE.Color();
  let n = 0;
  return { group: g, begin() { n = 0; },
    add(x, y, h, face, vest = '#ff7a2f', helmet = '#ffd94a') { if (n >= max) return; p.set(x, h, -y); q.setFromAxisAngle(up, face); m.compose(p, q, s); B.setMatrixAt(n, m); H.setMatrixAt(n, m); B.setColorAt(n, c.set(vest)); H.setColorAt(n, c.set(helmet)); n++; },
    end() { for (const k of [B, H]) { k.count = n; k.instanceMatrix.needsUpdate = true; if (k.instanceColor) k.instanceColor.needsUpdate = true; } } };
}

export function trees(list) {
  const blob = (r, x, y, z, c) => { const g = new THREE.IcosahedronGeometry(r, 1); g.scale(1, 0.82, 1); g.translate(x, y, z); return tint(g, c); };
  const leaf = merge([blob(2.5, 0, 5.4, 0, '#fff'), blob(1.8, 1.6, 4.6, 0.7, '#e8e8e8'), blob(1.7, -1.3, 4.8, -0.9, '#dedede')]);
  const trunk = merge([cyl(0.22, 0.36, 3.8, 0, 1.9, 0, '#7a5c43', 7)]);
  const A = new THREE.InstancedMesh(leaf, flat, list.length), B = new THREE.InstancedMesh(trunk, flat, list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
  const greens = ['#5f9a4a', '#6fa955', '#4f8a45', '#7fb35c', '#88b04b'];
  list.forEach(([x, y, k, a], i) => { q.setFromAxisAngle(up, a * 6); m.compose(new THREE.Vector3(x, 0, -y), q, new THREE.Vector3(k, k * (0.9 + a * 0.3), k)); A.setMatrixAt(i, m); B.setMatrixAt(i, m); A.setColorAt(i, c.set(greens[Math.floor(a * 4.99)])); });
  A.castShadow = true; B.castShadow = false; A.receiveShadow = true;
  const g = new THREE.Group(); g.add(A, B); return g;
}

export const carGeometry = () => merge([box(4.2, 0.75, 1.8, 0, 0.75, 0, '#ffffff'), box(2.2, 0.62, 1.6, -0.2, 1.4, 0, '#34474f'), ...[-1.3, 1.3].flatMap((x) => [-0.8, 0.8].map((z) => cyl(0.34, 0.34, 0.25, x, 0.34, z, TYRE, 10, 'z')))]);

let mats = null;
/** Materials for a module: ends with a big window, long sides with small ones, plain roof. */
export function moduleMaterials() {
  if (mats) return mats;
  const face = (w, h, draw) => canvasTexture(w, h, (c) => {
    c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#c9cfcd'; c.fillRect(0, 0, w, 7); c.fillRect(0, h - 5, w, 5); c.fillRect(0, 0, 4, h); c.fillRect(w - 4, 0, 4, h);
    draw(c);
  });
  const win = (c, x, y, w, h) => { c.fillStyle = '#8f9a9b'; c.fillRect(x - 3, y - 3, w + 6, h + 6); const g = c.createLinearGradient(x, y, x + w, y + h); g.addColorStop(0, '#6fa3b8'); g.addColorStop(0.5, '#3f6f86'); g.addColorStop(1, '#2c5265'); c.fillStyle = g; c.fillRect(x, y, w, h); c.fillStyle = '#dfe5e4'; c.fillRect(x + w / 2 - 1.5, y, 3, h); };
  const glow = (w, h, list) => { const t = canvasTexture(w, h, (c) => { c.fillStyle = '#000'; c.fillRect(0, 0, w, h); c.fillStyle = '#ffd48a'; list.forEach((r) => c.fillRect(...r)); }); return t; };
  const make = (map, emissiveMap = null) => new THREE.MeshStandardMaterial({ map, emissiveMap, emissive: emissiveMap ? '#ffffff' : '#000000', emissiveIntensity: 0, roughness: 0.8 });
  const end = make(face(128, 128, (c) => { win(c, 24, 26, 80, 62); c.fillStyle = '#b5bdbb'; c.fillRect(18, 96, 92, 6); }), glow(128, 128, [[24, 26, 80, 62]]));
  const side = make(face(256, 128, (c) => { win(c, 40, 34, 40, 44); win(c, 172, 34, 40, 44); c.fillStyle = '#d9dedc'; c.fillRect(126, 0, 3, 128); }), glow(256, 128, [[40, 34, 40, 44], [172, 34, 40, 44]]));
  const roof = make(canvasTexture(128, 64, (c) => { c.fillStyle = '#d8dcd9'; c.fillRect(0, 0, 128, 64); c.strokeStyle = '#9da5a2'; c.lineWidth = 4; c.strokeRect(2, 2, 124, 60); c.fillStyle = '#7d8683'; for (const [x, y] of [[14, 10], [108, 10], [14, 48], [108, 48]]) c.fillRect(x, y, 6, 6); }));
  mats = [end, end, roof, roof, side, side];
  mats.lit = (v) => { end.emissiveIntensity = v; side.emissiveIntensity = v; };
  return mats;
}
export const unitBox = () => { const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, 0.5, 0); return g; };

/** Colours a finished module can have, by the column it stands in. */
export const FINISH = ['#f6efe2', '#f6efe2', '#f0b99b', '#f6efe2', '#f6efe2', '#a9cdc6'];
export const WRAP = '#9fd0ea';
