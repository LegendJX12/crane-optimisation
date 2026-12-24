// cranes.js - tower crane models, built to the real jib length and height.

import * as THREE from 'three';
import { bar, box, cyl, merge, mesh, paint } from './kit.js';

const STEEL = '#3a4245', GLASS = '#5d8fa3', BLOCK = '#9aa09c', RED = '#d5362b';
const MAST = 2.3, SECTION = 5;
let sectionGeo = null;

function mastSection(colour) {
  const g = [], h = MAST / 2, c = [[-h, -h], [h, -h], [h, h], [-h, h]];
  c.forEach(([x, z], i) => {
    const [x2, z2] = c[(i + 1) % 4];
    g.push(bar([x, 0, z], [x, SECTION, z], 0.24, colour));
    g.push(bar([x, 0, z], [x2, SECTION / 2, z2], 0.12, colour), bar([x2, SECTION / 2, z2], [x, SECTION, z], 0.12, colour));
    g.push(bar([x, 0, z], [x2, 0, z2], 0.14, colour));
  });
  return merge(g);
}

/** Triangular lattice from x0 to x1 along +x, bottom at y = 0. */
function truss(x0, x1, depth, width, colour, up = true) {
  const g = [], n = Math.max(2, Math.round((x1 - x0) / 2.6)), s = (x1 - x0) / n, y = up ? depth : -depth, w = width / 2;
  g.push(bar([x0, 0, -w], [x1, 0, -w], 0.2, colour), bar([x0, 0, w], [x1, 0, w], 0.2, colour), bar([x0, y, 0], [x1 - s / 2, y, 0], 0.24, colour));
  for (let i = 0; i < n; i++) {
    const a = x0 + i * s, m = a + s / 2, b = a + s;
    for (const z of [-w, w]) g.push(bar([a, 0, z], [m, y, 0], 0.1, colour), bar([m, y, 0], [b, 0, z], 0.1, colour));
    g.push(bar([a, 0, -w], [a, 0, w], 0.1, colour));
  }
  return g;
}

/**
 * @returns {{ group, set(pose), setHeight(h), hookTop }}
 * `pose` is { a: angle, r: radius, h: height of the load's underside, load: metres of load height or 0 }
 */
export function buildCrane(crane, { height = crane.hook, colour = crane.model.colour, band = '#0b7285' } = {}) {
  const type = crane.model.type, L = crane.reach, luff = type === 'luffing';
  const group = new THREE.Group();
  const base = mesh([box(7, 1, 7, 0, 0.5, 0, '#b9beba'), box(MAST + 1, 0.6, MAST + 1, 0, 1.2, 0, STEEL)]);
  group.add(base);
  const maxSections = Math.ceil((height + 12) / SECTION);
  sectionGeo = mastSection(colour);
  const mast = new THREE.InstancedMesh(sectionGeo, paint, maxSections);
  const M = new THREE.Matrix4();
  for (let i = 0; i < maxSections; i++) mast.setMatrixAt(i, M.makeTranslation(0, 1 + i * SECTION, 0));
  mast.castShadow = true; mast.frustumCulled = false;
  group.add(mast);

  const top = new THREE.Group(); group.add(top);               // everything that slews
  const parts = [cyl(1.7, 1.7, 1, 0, 0.5, 0, STEEL, 16), box(2.9, 1.2, 2.9, 0, 1.5, 0, colour)];
  // operator's cab
  parts.push(box(2.2, 2.3, 1.7, 1.9, 1.7, 2.2, '#f4f5f2'), box(0.12, 1.3, 1.5, 3.02, 1.9, 2.2, GLASS), box(1.7, 1.1, 0.12, 2, 2, 3.08, GLASS));
  const jib = new THREE.Group();
  const tail = luff ? 9 : type === 'flattop' ? Math.min(18, 11 + L * 0.09) : Math.min(20, 12 + L * 0.1);
  const y0 = 2.6;
  const deck = truss(-tail, -1, 1.1, 2, colour, false).map((g) => g.translate(0, y0 + 0.4, 0));
  parts.push(...deck);
  const nW = Math.max(2, Math.round(L / 18));
  for (let i = 0; i < nW; i++) parts.push(box(1.1, 3.4, 2.3, -tail + 0.9 + i * 1.3, y0 - 1.2, 0, BLOCK));
  parts.push(box(2.6, 1.5, 1.8, -tail + nW * 1.3 + 2.4, y0 + 1.2, 0, STEEL));        // winch
  const steel = [];
  let apex = null;
  if (type === 'hammerhead') {
    apex = [0, y0 + 8.5, 0];
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) parts.push(bar([x, y0, z], apex, 0.28, colour));
    parts.push(bar([-0.6, y0 + 4, -0.6], [0.6, y0 + 4, 0.6], 0.14, colour));
    steel.push(bar(apex, [L * 0.38, y0 + 1.9, 0], 0.13, STEEL), bar(apex, [L * 0.76, y0 + 1.9, 0], 0.13, STEEL), bar(apex, [-tail + 1.5, y0 + 0.5, 0], 0.16, STEEL));
  }
  if (luff) {
    apex = [-3.4, y0 + 9, 0];
    for (const z of [-1, 1]) parts.push(bar([1, y0, z], apex, 0.26, colour), bar([-tail + 2, y0 + 0.4, z], apex, 0.22, colour));
  }
  const body = mesh(parts); top.add(body);
  if (steel.length) top.add(mesh(steel));
  const tipBand = [box(1.6, 0.5, 1.9, L - 0.9, 0.25, 0, band)];
  if (luff) {
    jib.add(mesh([...truss(0, L + 1.5, 1.6, 1.6, colour), ...tipBand, cyl(0.5, 0.5, 0.5, L + 1.4, 0.2, 0, STEEL, 10, 'z')]));
    jib.position.set(1.2, y0, 0);
  } else {
    const d = type === 'flattop' ? 2.3 : 1.8;
    jib.add(mesh([...truss(0.6, L + 1.4, d, 1.7, colour), ...tipBand]));
    jib.position.set(0, y0, 0);
  }
  top.add(jib);
  // red aircraft light
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 6), new THREE.MeshStandardMaterial({ color: RED, emissive: RED, emissiveIntensity: 1.2 }));
  lamp.position.set(...(apex || [0.6, y0 + 2.2, 0])); lamp.position.y += 0.5; top.add(lamp);

  const trolley = luff ? new THREE.Group() : mesh([box(2.2, 0.5, 2.1, 0, -0.3, 0, STEEL), box(1.2, 0.9, 1.2, 0, -0.8, 0, RED)]);
  top.add(trolley);
  const ropeMat = new THREE.MeshBasicMaterial({ color: '#20272a' });
  const ropeGeo = new THREE.BoxGeometry(0.1, 1, 0.1); ropeGeo.translate(0, -0.5, 0);
  const ropes = [[-0.5, -0.4], [0.5, -0.4], [-0.5, 0.4], [0.5, 0.4]].map(([x, z]) => { const r = new THREE.Mesh(ropeGeo, ropeMat); r.position.set(x, 0, z); trolley.add(r); return r; });
  const hook = new THREE.Group(); top.add(hook);
  hook.add(mesh([box(1.3, 1.2, 1, 0, 0.6, 0, '#ffc61a'), box(0.5, 0.9, 0.5, 0, -0.3, 0, STEEL)]));
  const pend = luff ? new THREE.Mesh(ropeGeo, ropeMat) : null;
  if (pend) top.add(pend);

  // lifting frame and slings, shown only while carrying
  const rig = new THREE.Group(); hook.add(rig);
  let rigKey = '';
  const setRig = (len, wid) => {
    const key = `${len.toFixed(1)}x${wid.toFixed(1)}`; if (key === rigKey) return; rigKey = key;
    rig.clear();
    const l = len * 0.42, w = wid * 0.42, g = [];
    for (const [x, z] of [[-l, -w], [l, -w], [l, w], [-l, w]]) g.push(bar([0, -0.6, 0], [x, -3.6, z], 0.09, STEEL), bar([x, -3.7, z], [x, -4.4, z], 0.09, STEEL));
    for (const z of [-w, w]) g.push(bar([-l, -3.65, z], [l, -3.65, z], 0.26, '#ffc61a'));
    for (const x of [-l, l]) g.push(bar([x, -3.65, -w], [x, -3.65, w], 0.26, '#ffc61a'));
    rig.add(mesh(g));
  };

  let H = height;
  const api = {
    group, top, hook, rig, crane,
    /** Set the hook height the crane can reach; the mast grows to suit. */
    setHeight(h) {
      H = h;
      const mastTop = h + 1.5;
      mast.count = Math.min(maxSections, Math.max(1, Math.ceil(mastTop / SECTION)));
      top.position.y = 1 + mastTop;
      mast.position.y = 1 + mastTop - (1 + mast.count * SECTION);
    },
    /** a: plan angle, r: radius, h: underside of the load, load: load height in metres (0 = bare hook) */
    set({ a, r, h, load = 0, len = 8, wid = 3, spin = 0 }) {
      top.rotation.y = a;                                     // plan angle, anticlockwise from east
      const hookY = h + (load ? load + 4.4 : 1.2) - top.position.y;
      if (luff) {
        const th = Math.acos(THREE.MathUtils.clamp((r - 1.2) / L, 0.05, 0.985));
        jib.rotation.z = th;
        trolley.position.set(r, y0 + Math.sin(th) * L, 0);
        const tip = new THREE.Vector3(1.2 + Math.cos(th) * L * 0.9, y0 + Math.sin(th) * L * 0.9 + 1.2, 0), A = new THREE.Vector3(...apex);
        const d = tip.clone().sub(A);
        pend.position.copy(A); pend.scale.set(1.6, d.length(), 1.6);
        pend.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), d.normalize());
      } else trolley.position.set(r, y0 - 0.1, 0);
      const gap = Math.max(0.5, trolley.position.y - 0.9 - (hookY + 1.2));
      for (const q of ropes) { q.position.y = luff ? 0 : -0.9; q.scale.y = gap + (luff ? 0.9 : 0); }
      hook.position.set(r, hookY, 0);
      rig.visible = load > 0;
      if (load > 0) { setRig(len, wid); rig.rotation.y = spin - a; }
    },
    get height() { return H; },
  };
  api.setHeight(height);
  api.set({ a: 0.6, r: Math.min(L * 0.6, 24), h: height * 0.55 });
  return api;
}
