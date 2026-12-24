// site.js - draws the project: ground, fence, gates, constraint areas, building, bays and cranes.

import * as THREE from 'three';
import { bbox, dist } from '../engine/geom.js';
import { BAY, gatePoint } from '../engine/routes.js';
import { feet, layoutFloor } from '../engine/blocks.js';
import { getModel, makeCrane } from '../engine/catalogue.js';
import { heaviest, workRadius } from '../engine/project.js';
import { box, canvasTexture, drop, merge, mesh, prism, ribbon, slab } from './kit.js';
import { buildCrane } from './cranes.js';
import { FINISH, moduleMaterials, unitBox } from './props.js';
import { ROAD } from './stage.js';

export const COLOUR = { yellow: '#ffc61a', asphalt: '#22292c', lagoon: '#0b7285', red: '#d5362b', green: '#2b8a57' };
const LANE = 2.4;

const hatch = (bg, fg, a = 1) => canvasTexture(64, 64, (c) => {
  c.clearRect(0, 0, 64, 64); c.globalAlpha = a; c.fillStyle = bg; c.fillRect(0, 0, 64, 64); c.globalAlpha = 1; c.strokeStyle = fg; c.lineWidth = 11;
  for (let i = -64; i < 128; i += 32) { c.beginPath(); c.moveTo(i, 70); c.lineTo(i + 76, -6); c.stroke(); }
}, true);
let M = null;
const mats = () => {
  if (M) return M;
  const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.95, ...o });
  const lift = (n) => ({ polygonOffset: true, polygonOffsetFactor: -n, polygonOffsetUnits: -n });
  const no = hatch('#d5362b', '#ffffff', 0.55), fly = hatch('#7a4fa3', '#e9dcf5', 0.5);
  for (const t of [no, fly]) t.repeat.set(0.16, 0.16);
  M = {
    earth: std({ color: '#cdb08a' }), out: std({ color: '#9fb67d' }), haul: std({ color: '#a9a59b', ...lift(2), side: THREE.DoubleSide }), tar: std({ color: '#5b6467', ...lift(1), side: THREE.DoubleSide }),
    pad: std({ color: '#c4c8c3', ...lift(3) }), bay: std({ color: '#d9dcd6', ...lift(4) }), mark: std({ color: COLOUR.yellow, ...lift(6), side: THREE.DoubleSide }),
    no: std({ map: no, transparent: true, ...lift(5) }), fly: std({ map: fly, transparent: true, ...lift(5) }),
    air: new THREE.MeshBasicMaterial({ color: '#8d5fb8', transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }),
    old: std({ color: '#d7c3a5' }), oldRoof: std({ color: '#a9604a' }), ghost: new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.28, depthWrite: false }),
    edge: new THREE.LineBasicMaterial({ color: '#4a5a60', transparent: true, opacity: 0.7 }),
    route: new THREE.MeshBasicMaterial({ color: COLOUR.lagoon, transparent: true, opacity: 0.85, depthWrite: false, ...lift(8), side: THREE.DoubleSide }),
    ringY: new THREE.MeshBasicMaterial({ color: COLOUR.yellow, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide, ...lift(9) }),
    ringW: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide, ...lift(9) }),
    reach: new THREE.MeshBasicMaterial({ color: COLOUR.yellow, transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide, ...lift(7) }),
    ok: std({ color: '#ffffff' }),
  };
  return M;
};

/** Where a gate meets the public road, and which way traffic runs there (the site is on the driver's left). */
export function roadside(boundary, gate) {
  const b = bbox(boundary), g = ROAD.gap - LANE;
  const [X0, Y0, X1, Y1] = [b[0] - g, b[1] - g, b[2] + g, b[3] + g], d = [-gate.n[0], -gate.n[1]], p = gate.p;
  const hits = [];
  if (d[1] < -1e-6) hits.push([(Y0 - p[1]) / d[1], [1, 0]]);
  if (d[0] > 1e-6) hits.push([(X1 - p[0]) / d[0], [0, 1]]);
  if (d[1] > 1e-6) hits.push([(Y1 - p[1]) / d[1], [-1, 0]]);
  if (d[0] < -1e-6) hits.push([(X0 - p[0]) / d[0], [0, -1]]);
  const [t, dir] = hits.sort((a, q) => a[0] - q[0])[0];
  return { mouth: [p[0] + d[0] * t, p[1] + d[1] * t], dir };
}

/** Every module of a block on every floor, as one instanced mesh. */
export function moduleMesh(count) {
  const m = new THREE.InstancedMesh(unitBox(), moduleMaterials(), Math.max(1, count));
  m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.count = 0;
  return m;
}
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0);
export function putModule(mesh_, i, x, y, h, len, H, wid, ang) {
  _p.set(x, h, -y); _q.setFromAxisAngle(UP, ang); _s.set(len - 0.08, H - 0.1, wid - 0.08); _m.compose(_p, _q, _s); mesh_.setMatrixAt(i, _m);
}
export const finishOf = (m) => FINISH[Math.abs(Math.round((m.x * Math.cos(m.ang + Math.PI / 2) + m.y * Math.sin(m.ang + Math.PI / 2)) / Math.max(2, m.wid))) % FINISH.length];

export class SiteView {
  constructor(stage) {
    this.stage = stage;
    this.root = new THREE.Group(); stage.world.add(this.root);
    this.fixed = new THREE.Group(); this.root.add(this.fixed);
    this.over = new THREE.Group(); this.root.add(this.over);
    this.cranes = new Map();
  }

  /**
   * mode: 'solid' (whole building), 'ghost' (ground floor and an outline), 'none' (playback draws it)
   * cp: result of compile(), when it is up to date, for routes and which modules can be lifted
   */
  draw(project, { mode = 'solid', cp = null, sel = null, lines = true, lift = false, still = false, city = true } = {}) {
    if (city) this.stage.setCity(project.site);
    drop(this.fixed); this.fixed = new THREE.Group(); this.root.add(this.fixed);
    const G = this.fixed, m = mats(), { boundary, gates } = project.site;
    G.add(slab(boundary, 0, m.earth));
    this.fence(project, G);
    for (const z of project.zones) this.zone(z, G);
    for (const b of project.blocks) for (const f of feet(b)) G.add(slab(f, 0.03, m.pad));
    const routes = cp ? cp.bays.filter((b) => b.route) : [];
    for (const b of routes) for (const k of b.route.reverse ? ['in'] : ['in', 'out']) {
      const g = new THREE.Mesh(ribbon(b.route[k], 5), m.haul); g.position.y = 0.02; g.receiveShadow = true; G.add(g);
    }
    if (mode !== 'none') this.building(project, G, mode, cp, lift);
    this.bays(project, G, sel);
    if (lines) for (const b of routes) {
      for (const k of b.route.reverse ? ['in'] : ['in', 'out']) { const g = new THREE.Mesh(ribbon(b.route[k], 0.5), m.route); g.position.y = 0.12; G.add(g); this.arrows(b.route[k], G); }
    }
    if (!still) this.placeCranes(project, cp, sel);
    this.reach(project, sel);
  }

  fence(project, G) {
    const { boundary, gates } = project.site, m = mats(), list = [];
    const G2 = gates.map((g) => ({ ...gatePoint(project.site, g), g }));
    boundary.forEach((a, i) => {
      const b = boundary[(i + 1) % boundary.length], L = dist(a, b); if (L < 0.5) return;
      const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], ang = Math.atan2(u[1], u[0]);
      const holes = G2.filter((q) => q.g.edge === i).map((q) => (q.p[0] - a[0]) * u[0] + (q.p[1] - a[1]) * u[1]);
      const n = Math.max(1, Math.round(L / 2.4)), w = L / n;
      for (let k = 0; k < n; k++) {
        const s = (k + 0.5) * w; if (holes.some((h) => Math.abs(h - s) < 5)) continue;
        const x = a[0] + u[0] * s, y = a[1] + u[1] * s;
        list.push(box(w - 0.06, 2.3, 0.12, x, 1.2, -y, k % 6 === 2 ? COLOUR.lagoon : '#f4f6f3', ang), box(w - 0.06, 0.24, 0.16, x, 2.3, -y, COLOUR.yellow, ang));
      }
    });
    for (const q of G2) {
      const t = [-q.n[1], q.n[0]];
      for (const s of [-4.6, 4.6]) list.push(box(0.5, 3.6, 0.5, q.p[0] + t[0] * s, 1.8, -(q.p[1] + t[1] * s), COLOUR.asphalt));
      const hut = [q.p[0] + t[0] * 7.4 + q.n[0] * 3, q.p[1] + t[1] * 7.4 + q.n[1] * 3];
      if (q.g.kind !== 'out') list.push(box(2.6, 2.6, 2.6, hut[0], 1.3, -hut[1], '#e8ecea', Math.atan2(q.n[1], q.n[0])), box(3, 0.25, 3, hut[0], 2.7, -hut[1], COLOUR.lagoon, Math.atan2(q.n[1], q.n[0])));
      const r = roadside(project.site.boundary, q);
      const d = new THREE.Mesh(ribbon([q.p, r.mouth], 8.4), m.tar); d.position.y = 0.0; d.receiveShadow = true; G.add(d);
      for (const s of [-1, 1]) {        // rounded corners where the drive meets the road
        const c = [r.mouth[0] + q.n[0] * 2.6 + t[0] * 4.2 * s, r.mouth[1] + q.n[1] * 2.6 + t[1] * 4.2 * s];
        G.add(slab([c, [c[0] + t[0] * 4 * s, c[1] + t[1] * 4 * s], [c[0] + t[0] * 1.2 * s + q.n[0] * 1.2, c[1] + t[1] * 1.2 * s + q.n[1] * 1.2], [c[0] + q.n[0] * 4, c[1] + q.n[1] * 4]].map((v) => v), 0.0, m.tar));
      }
    }
    if (list.length) G.add(mesh(list));
  }

  zone(z, G) {
    if (z.poly.length < 3) return;
    const m = mats();
    if (z.kind === 'building') {
      const h = Math.max(2, z.height || 0);
      G.add(prism(z.poly, h, m.old)); const r = slab(z.poly, h + 0.05, m.oldRoof); G.add(r);
      G.add(new THREE.LineSegments(new THREE.EdgesGeometry(G.children[G.children.length - 2].geometry, 30), m.edge));
    } else {
      G.add(slab(z.poly, 0.06, z.kind === 'nofly' ? m.fly : m.no));
      if (z.kind === 'nofly') { const w = prism(z.poly, 22, m.air); w.castShadow = w.receiveShadow = false; G.add(w); }
    }
  }

  building(project, G, mode, cp, lift) {
    const m = mats();
    for (const b of project.blocks) {
      const mods = layoutFloor({ ...b, removed: [] }), gone = new Set(b.removed || []);
      const live = mods.filter((q) => !gone.has(q.key));
      const floors = mode === 'solid' ? b.floors : 1;
      const I = moduleMesh(live.length * floors), c = new THREE.Color();
      let bad = null;
      if (lift && cp) { const bi = cp.blocks.findIndex((q) => q.id === b.id); bad = new Map(cp.plan.filter((q) => q.bi === bi).map((q) => [q.m.key, !q.ways.length])); }
      let i = 0;
      for (let f = 0; f < floors; f++) for (const q of live) {
        putModule(I, i, q.x, q.y, f * b.floorH, q.len, b.floorH, q.wid, q.ang);
        I.setColorAt(i++, c.set(bad ? (bad.get(q.key) ? '#e5574c' : '#8fd6a8') : finishOf(q)));
      }
      I.count = i; if (I.instanceColor) I.instanceColor.needsUpdate = true;
      G.add(I);
      if (mode === 'solid' && live.length && b.floors > 3) {
        const a = live[Math.floor(live.length / 2)]; G.add(mesh([box(Math.min(7, a.len * 0.7), 3, 2.6, a.x, b.floors * b.floorH + 1.4, -a.y, '#e6e8e3', a.ang)]));
      }
      for (const q of mods) if (gone.has(q.key) && mode !== 'solid') {
        const e = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(q.len - 0.2, 0.3, q.wid - 0.2)), m.edge); e.position.set(q.x, 0.2, -q.y); e.rotation.y = q.ang; G.add(e);
      }
      if (mode === 'ghost' && b.floors > 1 && !b.custom) {
        const h = b.floors * b.floorH, g = prism(b.poly, h, m.ghost); g.castShadow = false; g.receiveShadow = false; G.add(g);
        G.add(new THREE.LineSegments(new THREE.EdgesGeometry(g.geometry, 20), m.edge));
      } else if (mode === 'ghost' && b.custom) {
        const h = b.floors * b.floorH, bb = bbox(feet(b).flat()), g = new THREE.BoxGeometry(bb[2] - bb[0], h, bb[3] - bb[1]);
        const e = new THREE.LineSegments(new THREE.EdgesGeometry(g), m.edge); e.position.set((bb[0] + bb[2]) / 2, h / 2, -(bb[1] + bb[3]) / 2); G.add(e);
      }
    }
  }

  bays(project, G, sel) {
    const m = mats(), g = [];
    for (const b of project.bays) {
      const grp = new THREE.Group(); grp.position.set(b.x, 0, -b.y); grp.rotation.y = b.angle;
      const p = new THREE.Mesh(new THREE.PlaneGeometry(BAY.len, BAY.wid), m.bay); p.rotation.x = -Math.PI / 2; p.position.y = 0.05; p.receiveShadow = true; grp.add(p);
      const L = BAY.len / 2, W = BAY.wid / 2;
      const r = new THREE.Mesh(ribbon([[-L, -W], [L, -W], [L, W], [-L, W]], 0.3, true), m.mark); r.position.y = 0.08; grp.add(r);
      for (const x of [-4.5, 0, 4.5]) { const s = new THREE.Mesh(ribbon([[x - 0.9, -1.2], [x + 0.9, 0], [x - 0.9, 1.2]], 0.35), m.mark); s.position.y = 0.08; grp.add(s); }
      grp.add(mesh([-L, L].flatMap((x) => [-W, W].map((z) => box(0.3, 0.9, 0.3, x, 0.45, z, '#ff7a2f')))));
      if (sel?.id === b.id) { const h = new THREE.Mesh(ribbon([[-L - 0.8, -W - 0.8], [L + 0.8, -W - 0.8], [L + 0.8, W + 0.8], [-L - 0.8, W + 0.8]], 0.45, true), m.route); h.position.y = 0.14; grp.add(h); }
      G.add(grp); g.push(grp);
    }
  }

  arrows(path, G) {
    const g = [];
    let run = 0, next = 6;
    for (let i = 1; i < path.length; i++) {
      const [a, b] = [path[i - 1], path[i]], L = dist(a, b);
      while (run + L > next) {
        const u = (next - run) / L, x = a[0] + (b[0] - a[0]) * u, y = a[1] + (b[1] - a[1]) * u, q = Math.atan2(b[1] - a[1], b[0] - a[0]);
        const s = new THREE.Shape([[1.5, 0], [-0.8, 1.15], [-0.3, 0], [-0.8, -1.15]].map(([c, d]) => new THREE.Vector2(c, d))), k = new THREE.ShapeGeometry(s);
        k.rotateX(-Math.PI / 2); k.rotateY(q); k.translate(x, 0, -y); k.deleteAttribute('uv'); g.push(k); next += 11;
      }
      run += L;
    }
    if (g.length) { const k = new THREE.Mesh(merge(g), mats().route); k.position.y = 0.16; G.add(k); }
  }

  /** Crane models are kept between redraws and only moved. */
  placeCranes(project, cp, sel) {
    const seen = new Set();
    project.cranes.forEach((c, i) => {
      const k = makeCrane(getModel(c.model, project.custom), c.jib);
      const hook = cp?.cranes[i]?.hook || this.cranes.get(c.id)?.hook || 45;
      const key = `${c.model}/${k.reach}/${k.model.type}/${k.model.colour}`;
      let v = this.cranes.get(c.id);
      if (!v || v.key !== key || v.hook < hook - 0.5) {
        if (v) drop(v.rig.group);
        const rig = buildCrane({ ...k, hook }, { height: hook }); v = { key, hook, rig }; this.root.add(rig.group); this.cranes.set(c.id, v);
      }
      v.rig.setHeight(hook);
      v.rig.group.position.set(c.x, 0, -c.y);
      const b = project.bays[0], a = b ? Math.atan2(b.y - c.y, b.x - c.x) : 0.6 + i;
      v.rig.set({ a: a + 0.35, r: Math.min(k.reach * 0.75, Math.max(k.minRadius + 2, b ? dist([b.x, b.y], [c.x, c.y]) : 20)), h: hook * 0.72 });
      v.rig.group.visible = true; seen.add(c.id);
    });
    for (const [id, v] of this.cranes) if (!seen.has(id)) { drop(v.rig.group); this.cranes.delete(id); }
  }
  hideCranes() { for (const v of this.cranes.values()) v.rig.group.visible = false; }

  /** Rings on the ground: how far the selected crane reaches, and how far it can carry the heaviest unit. */
  reach(project, sel) {
    drop(this.over); this.over = new THREE.Group(); this.root.add(this.over);
    const c = project.cranes.find((q) => q.id === sel?.id); if (!c) return;
    const k = makeCrane(getModel(c.model, project.custom), c.jib), m = mats(), W = workRadius(k, heaviest(project));
    const ring = (r) => Array.from({ length: 96 }, (_, i) => [c.x + Math.cos((i / 96) * Math.PI * 2) * r, c.y + Math.sin((i / 96) * Math.PI * 2) * r]);
    const add = (r, w, mat) => { const g = new THREE.Mesh(ribbon(ring(r), w, true), mat); g.position.y = 0.2; g.renderOrder = 3; this.over.add(g); };
    add(k.reach, 0.45, m.ringW);
    if (W > 0) { add(W, 0.7, m.ringY); const d = new THREE.Mesh(new THREE.RingGeometry(k.minRadius, W, 72), m.reach); d.rotation.x = -Math.PI / 2; d.position.set(c.x, 0.17, -c.y); this.over.add(d); }
  }

  show(v) { this.root.visible = v; }
}

