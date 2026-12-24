// stage.js - renderer, light, sky and the neighbourhood around the site.

import * as THREE from 'three';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bbox, clamp, lerp, rng } from '../engine/geom.js';
import { box, canvasTexture, drop, flat, mesh, paint, tint } from './kit.js';
import { carGeometry, moduleMaterials, trees } from './props.js';

export const ROAD = { gap: 15, width: 10 };      // public road: distance from the site and width, m

const SKY = {                                     // by hour: top, horizon, sun colour, sun power, fill
  night: ['#0d1a2b', '#26384d', '#9fb8d8', 0.55, 0.5],
  dawn: ['#6f9cc4', '#f6cfa4', '#ffd09a', 2.0, 0.9],
  day: ['#4fa3d9', '#d9eef5', '#fff3dd', 3.1, 1.25],
  storm: ['#5d6c76', '#9aa7ad', '#cfd8dc', 0.8, 1.0],
};

export class Stage {
  constructor(host) {
    this.host = host;
    const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1.22;
    this.renderer = r; host.appendChild(r.domElement);
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog('#d9eef5', 420, 1150);
    this.camera = new THREE.PerspectiveCamera(32, 1, 2, 2600);
    this.controls = new MapControls(this.camera, r.domElement);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.09, maxPolarAngle: 1.5, minDistance: 25, maxDistance: 700, zoomToCursor: true });
    this.sun = new THREE.DirectionalLight('#fff', 3);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.5;
    this.fill = new THREE.HemisphereLight('#cfe8f5', '#8b7f6a', 1.2);
    this.scene.add(this.sun, this.sun.target, this.fill);
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1800, 24, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { a: { value: new THREE.Color() }, b: { value: new THREE.Color() } },
      vertexShader: 'varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 a; uniform vec3 b; varying float h; void main(){ gl_FragColor = vec4(mix(b, a, smoothstep(-0.02, 0.45, h)), 1.0);\n#include <colorspace_fragment>\n}',
    }));
    this.scene.add(this.sky);
    this.world = new THREE.Group(); this.scene.add(this.world);
    this.clouds = this.makeClouds(); this.scene.add(this.clouds);
    this.ticks = new Set();
    this.clock = new THREE.Clock();
    this.setSky(10, 0);
    this.resize = this.resize.bind(this);
    this.ro = new ResizeObserver(this.resize); this.ro.observe(host); this.resize();
    this.running = true;
    this.slow = 0; this.ratio = Math.min(window.devicePixelRatio || 1, 2);
    const loop = () => { this.raf = requestAnimationFrame(loop); if (this.running) this.frame(Math.min(0.1, this.clock.getDelta())); };
    loop();
  }

  resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setPixelRatio(this.ratio || 1); this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    const p = this.pad || { l: 0, t: 0, b: 0 };                 // keep the middle of the view clear of the panels
    this.camera.setViewOffset(w, h, -p.l / 2, -(p.t - p.b) / 2, w, h);
    this.open = [Math.max(200, w - p.l), Math.max(160, h - p.t - p.b)];
  }

  frame(dt) {
    for (const f of this.ticks) f(dt);
    if (this.flight && !this.hold) this.fly(dt);
    if (!this.hold) this.controls.update();
    this.sky.position.copy(this.camera.position);
    // haze starts behind the site however far out the camera is
    const back = Math.max(0, this.camera.position.distanceTo(this.hold ? this.camera.position : this.controls.target) - 130);
    this.scene.fog.near = this.haze[0] + back; this.scene.fog.far = this.haze[1] + back;
    this.clouds.position.x = (this.clouds.position.x + dt * 1.5) % 200;
    this.renderer.render(this.scene, this.camera);
    // on a slow computer, draw fewer pixels instead of stuttering
    this.slow = lerp(this.slow, dt, 0.04);
    if (this.slow > 0.045 && this.ratio > 0.8 && document.visibilityState === 'visible') { this.ratio = Math.max(0.8, this.ratio * 0.8); this.slow = 0.02; this.resize(); }
  }

  /** hour 0..24, wet 0..1 */
  setSky(hour, wet = 0, flash = 0) {
    const day = clamp((Math.min(hour - 6.2, 19 - hour)) / 1.1, 0, 1);       // Singapore: light from about 7 to 19
    const gold = 1 - clamp(Math.abs(Math.min(hour - 6.9, 18.9 - hour)) / 1.3, 0, 1);
    const mix = (k) => {
      if (k >= 3) return lerp(lerp(lerp(SKY.night[k], SKY.day[k], day), SKY.dawn[k], gold * 0.6), SKY.storm[k] * (0.35 + 0.65 * day), wet);
      const c = new THREE.Color(SKY.night[k]).lerp(new THREE.Color(SKY.day[k]), day).lerp(new THREE.Color(SKY.dawn[k]), gold * 0.75);
      return c.lerp(new THREE.Color(SKY.storm[k]).multiplyScalar(0.3 + 0.7 * day), wet * 0.9);
    };
    const u = this.sky.material.uniforms, hor = mix(1);
    u.a.value.copy(mix(0)); u.b.value.copy(hor); this.scene.fog.color.copy(hor);
    this.haze = [lerp(420, 170, wet), lerp(1150, 760, wet)];
    if (flash > 0) { u.a.value.lerp(new THREE.Color('#ffffff'), flash * 0.7); }
    this.sun.color.copy(mix(2)); this.sun.intensity = mix(3); this.fill.intensity = mix(4) + flash * 3;
    const t = clamp((hour - 6.5) / 12.4, 0.08, 0.92), A = Math.PI * t;
    const night = day < 0.05;
    const dir = night ? [0.5, 0.75, 0.45] : [Math.cos(A), Math.max(0.28, Math.sin(A) * 0.95), 0.55];
    this.sunDir = new THREE.Vector3(...dir).normalize();
    this.placeSun();
    const lit = clamp(1 - day * 1.15 + wet * 0.25, 0, 1);
    moduleMaterials().lit(lit * 0.9);
    if (this.cityMat) this.cityMat.emissiveIntensity = lit * 0.85;
    this.lampsOn = lit;
  }

  placeSun() {
    const c = this.centre || new THREE.Vector3(), R = this.radius || 90;
    this.sun.target.position.copy(c); this.sun.position.copy(c).addScaledVector(this.sunDir, R * 3 + 200);
    const s = this.sun.shadow.camera, k = R * 1.5 + 25;
    Object.assign(s, { left: -k, right: k, top: k, bottom: -k, near: 20, far: R * 6 + 500 }); s.updateProjectionMatrix();
  }

  makeClouds() {
    const g = new THREE.Group(), R = rng(5), mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true, transparent: true, opacity: 0.9, fog: false });
    for (let i = 0; i < 9; i++) {
      const parts = [];
      for (let k = 0; k < 5; k++) { const q = new THREE.IcosahedronGeometry(14 + R() * 14, 1); q.scale(1.5, 0.5, 1); q.translate(k * 17 - 34 + R() * 8, R() * 7, R() * 16); q.deleteAttribute('uv'); parts.push(q); }
      const m = new THREE.Mesh(mergeGeometries(parts), mat);
      m.position.set((R() - 0.5) * 1500, 300 + R() * 90, -260 - R() * 650); g.add(m);
    }
    return g;
  }

  /** Build the streets and buildings around a site. */
  setCity(site) {
    const key = JSON.stringify(bbox(site.boundary).map((v) => Math.round(v / 2)));
    const b = bbox(site.boundary);
    this.box = b;
    this.centre = new THREE.Vector3((b[0] + b[2]) / 2, 0, -(b[1] + b[3]) / 2);
    this.radius = Math.hypot(b[2] - b[0], b[3] - b[1]) / 2;
    this.placeSun();
    if (key === this.cityKey) return;
    this.cityKey = key;
    if (this.city) drop(this.city);
    const G = this.city = new THREE.Group(); this.world.add(G);
    const X0 = b[0] - ROAD.gap, X1 = b[2] + ROAD.gap, Y0 = b[1] - ROAD.gap, Y1 = b[3] + ROAD.gap;
    this.ring = { X0, X1, Y0, Y1 };
    const far = 900, pitch = 118, w = ROAD.width;
    const xs = [X0, X1], ys = [Y0, Y1];
    for (let k = 1; k <= 4; k++) { xs.push(X0 - k * pitch, X1 + k * pitch); ys.push(Y0 - k * pitch, Y1 + k * pitch); }
    xs.sort((p, q) => p - q); ys.sort((p, q) => p - q);
    const cx = this.centre.x, cz = this.centre.z;

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(4200, 4200), new THREE.MeshStandardMaterial({ color: '#8db36b', roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.position.set(cx, -0.12, cz); ground.receiveShadow = true; G.add(ground);

    const tar = '#5b6467', line = '#e9ece6', kerb = '#b9c0bb';
    const roads = [], marks = [];
    const lay = (list, along) => list.forEach((v) => {
      const quad = (len, wid, x, z, y, c) => { const g = new THREE.PlaneGeometry(along === 'x' ? len : wid, along === 'x' ? wid : len); g.rotateX(-Math.PI / 2); g.translate(x, y, z); return tint(g, c); };
      const at = (o) => (along === 'x' ? [cx, -(v + o)] : [v + o, cz]);
      roads.push(quad(far * 2, w + 5, ...at(0), along === 'x' ? -0.09 : -0.085, kerb), quad(far * 2, w, ...at(0), along === 'x' ? -0.05 : -0.045, tar));
      for (let s = -far; s < far; s += 9) {
        const p = along === 'x' ? [cx + s, -v] : [v, cz + s];
        const near = (along === 'x' ? xs : ys.map((y) => -y)).some((q) => Math.abs(q - (along === 'x' ? p[0] : p[1])) < w / 2 + 3);
        if (!near) marks.push(quad(3.6, 0.22, ...p, -0.02, line));
      }
    });
    lay(ys, 'x'); lay(xs, 'y');
    const rm = mesh([...roads], paint, false); G.add(rm); G.add(mesh(marks, paint, false));

    // blocks of the town between the streets
    const R = rng(11 + Math.round(b[2] - b[0])), solid = [], walls = [], tree = [];
    for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < ys.length; j++) {
      const c = [xs[i] + w / 2 + 4, ys[j] + w / 2 + 4, xs[i + 1] - w / 2 - 4, ys[j + 1] - w / 2 - 4];
      if (c[0] < (b[0] + b[2]) / 2 && c[2] > (b[0] + b[2]) / 2 && c[1] < (b[1] + b[3]) / 2 && c[3] > (b[1] + b[3]) / 2) continue;
      this.fillCell(c, R, solid, walls, tree, Math.hypot((c[0] + c[2]) / 2 - cx, (c[1] + c[3]) / 2 + cz));
    }
    for (const v of ys) for (let s = -420; s < 420; s += 15) if (!xs.some((q) => Math.abs(q - (cx + s)) < 13)) { const o = v === Y0 || v === Y1 ? [v === Y0 ? -8.4 : 8.4] : [-8.4, 8.4]; for (const q of o) if (R() < 0.75) tree.push([cx + s + R() * 4, v + q, 0.75 + R() * 0.4, R()]); }
    if (solid.length) G.add(mesh(solid, flat));
    G.add(trees(tree));
    if (!this.cityMat) {
      const win = canvasTexture(128, 128, (c) => { c.fillStyle = '#ffffff'; c.fillRect(0, 0, 128, 128); c.fillStyle = '#cfd5d3'; c.fillRect(0, 0, 128, 10); for (const x of [14, 72]) { c.fillStyle = '#5e8494'; c.fillRect(x, 32, 42, 54); c.fillStyle = '#8fb1be'; c.fillRect(x, 32, 42, 14); } }, true);
      const glow = canvasTexture(256, 256, (c) => { c.fillStyle = '#000'; c.fillRect(0, 0, 256, 256); const q = rng(3); for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) for (const k of [14, 72]) if (q() < 0.55) { c.fillStyle = q() < 0.7 ? '#ffcf86' : '#fff0d0'; c.fillRect(x * 128 + k, y * 128 + 32, 42, 54); } }, true);
      glow.repeat.set(0.5, 0.5);
      this.cityMat = new THREE.MeshStandardMaterial({ map: win, emissiveMap: glow, emissive: '#fff', emissiveIntensity: 0, vertexColors: true, roughness: 0.85 });
    }
    const wall = new THREE.Mesh(mergeGeometries(walls), this.cityMat); wall.castShadow = false; wall.receiveShadow = true; G.add(wall);
    this.makeCars(xs, ys, G);
  }

  fillCell([x0, y0, x1, y1], R, solid, walls, tree, away) {
    const W = x1 - x0, H = y1 - y0; if (W < 18 || H < 18) return;
    const greens = (n) => { for (let i = 0; i < n; i++) tree.push([x0 + 3 + R() * (W - 6), y0 + 3 + R() * (H - 6), 0.7 + R() * 0.6, R()]); };
    const tower = (x, y, w, d, floors, colour, roof = '#c9cdca') => {
      const h = floors * 3, g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, n = g.attributes.normal;
      for (let i = 0; i < uv.count; i++) { const side = Math.abs(n.getX(i)) > 0.5 ? d : w; if (Math.abs(n.getY(i)) > 0.5) uv.setXY(i, 0, 0.02); else uv.setXY(i, uv.getX(i) * Math.round(side / 4.5), uv.getY(i) * floors); }
      g.translate(x, h / 2, -y);
      const c = new THREE.Color(colour), a = new Float32Array(uv.count * 3); for (let i = 0; i < uv.count; i++) a.set([c.r, c.g, c.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(a, 3)); walls.push(g.toNonIndexed());
      solid.push(box(w * 0.98, 0.7, d * 0.98, x, h + 0.35, -y, roof));
      if (floors > 7) solid.push(box(Math.min(7, w * 0.3), 4, Math.min(7, d * 0.7), x, h + 2, -y, '#e6e8e3'));
    };
    const near = away < 185, pick = near ? (R() < 0.3 ? 0.1 : 0.7) : R(), cap = away < 300 ? 14 : 24;      // keep the streets beside the site low so they never hide it
    if (pick < 0.16) {                                                                           // park with a pond
      const pond = Math.min(W, H) * 0.2, from = tree.length;
      greens(Math.round((W * H) / 260));
      for (let i = tree.length - 1; i >= from; i--) if (Math.hypot(tree[i][0] - (x0 + W * 0.5), tree[i][1] - (y0 + H * 0.5)) < pond + 3) tree.splice(i, 1);
      const p = new THREE.CircleGeometry(pond, 20); p.rotateX(-Math.PI / 2); p.translate(x0 + W * 0.5, 0.03, -(y0 + H * 0.5)); solid.push(tint(p, '#6db7c9'));
    } else if (pick < 0.62) {                                                                    // housing slabs
      const tone = [['#fbf7ee', '#d9826a'], ['#fbf9f3', '#5ba3a8'], ['#fdf6e7', '#e3b04b'], ['#f7f7f4', '#8aa66b']][Math.floor(R() * 4)];
      const n = Math.max(1, Math.floor(H / 38)), f = 9 + Math.floor(R() * (cap - 6));
      for (let i = 0; i < n; i++) { const L = W * (0.62 + R() * 0.2), y = y0 + ((i + 0.5) * H) / n, x = x0 + W / 2 + (R() - 0.5) * (W - L) * 0.6; tower(x, y, L, 13, f, tone[0]); solid.push(box(L + 0.3, 2.2, 13.3, x, f * 3 - 4, -y, tone[1]), box(L + 0.3, 1.2, 13.3, x, 3.2, -y, tone[1])); }
      greens(Math.round((W * H) / 420));
    } else if (pick < 0.8) {                                                                     // shophouses with tiled roofs
      const tones = ['#f3cfa6', '#cfe0c8', '#f1e3b4', '#e8b9a6', '#c9d9e4', '#f6ead8'];
      for (const y of [y0 + 9, y1 - 9]) for (let x = x0 + 5; x < x1 - 5; x += 7) { const c = tones[Math.floor(R() * 6)], f = 2 + Math.floor(R() * 2); tower(x, y, 6.6, 13, f, c); const g = new THREE.CylinderGeometry(0.01, 1, 1, 4, 1); g.rotateY(Math.PI / 4); g.scale(4.9, 3, 9.8); g.translate(x, f * 3 + 2, -y); solid.push(tint(g, '#b9583c')); }
      if (H > 46) greens(10);
    } else {                                                                                     // taller point blocks
      const nx = Math.max(1, Math.floor(W / 40)), ny = Math.max(1, Math.floor(H / 42));
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) if (R() < 0.85) tower(x0 + ((i + 0.5) * W) / nx, y0 + ((j + 0.5) * H) / ny, 17 + R() * 6, 17 + R() * 6, 8 + Math.floor(R() * (cap + 2)), ['#eef2f2', '#f4ede2', '#dfe8ea'][Math.floor(R() * 3)]);
      greens(Math.round((W * H) / 520));
    }
  }

  makeCars(xs, ys, G) {
    const R = rng(21), list = [], { X0, X1, Y0, Y1 } = this.ring;
    // drive on the left. Lanes next to the site are left free for the module trucks.
    const lanes = [...ys.map((v) => ['x', v]), ...xs.map((v) => ['y', v])];
    for (const [ax, v] of lanes) for (const s of [1, -1]) {
      const inner = (ax === 'x' && ((v === Y0 && s === 1) || (v === Y1 && s === -1))) || (ax === 'y' && ((v === X1 && s === 1) || (v === X0 && s === -1)));
      if (inner) continue;
      const n = 2 + Math.floor(R() * 3);
      for (let i = 0; i < n; i++) list.push({ ax, v, s, p: -450 + R() * 900, k: 9 + R() * 5 });
    }
    const m = this.cars = new THREE.InstancedMesh(carGeometry(), paint, list.length);
    m.frustumCulled = false; m.castShadow = false;
    const c = new THREE.Color(), tones = ['#f4f5f3', '#d8dcdb', '#3b4447', '#c0473b', '#3f7fa6', '#e0b341', '#ffffff'];
    list.forEach((_, i) => m.setColorAt(i, c.set(tones[Math.floor(R() * 7)])));
    this.carList = list; G.add(m); this.moveCars(0);
  }
  moveCars(dt) {
    if (!this.cars) return;
    const M = new THREE.Matrix4(), cx = this.centre.x, cy = -this.centre.z;
    this.carList.forEach((q, i) => {
      q.p += q.k * dt; if (q.p > 450) q.p -= 900;
      const o = 2.4, along = q.s * q.p;
      if (q.ax === 'x') M.makeRotationY(q.s > 0 ? 0 : Math.PI).setPosition(cx + along, 0, -(q.v + q.s * o));
      else M.makeRotationY(q.s > 0 ? Math.PI / 2 : -Math.PI / 2).setPosition(q.v - q.s * o, 0, -(cy + along));
      this.cars.setMatrixAt(i, M);
    });
    this.cars.instanceMatrix.needsUpdate = true;
  }

  // ---- camera ----
  /** Glide to a view. dir: 'top' | 'game' | 'low' */
  view(dir = 'game', { target, height = 0, size, now = false } = {}) {
    const t = (target ? target.clone() : this.centre.clone()); t.y = height;
    const R = size || this.radius, [ow, oh] = this.open, full = this.host.clientHeight / oh, d = (R * (dir === 'top' ? 3.7 : 3.75) * full) / Math.max(0.5, Math.min(1.15, ow / oh));
    const p = dir === 'top' ? new THREE.Vector3(0, d, 0.01) : dir === 'low' ? new THREE.Vector3(0.62, 0.3, 0.72).multiplyScalar(d * 0.85) : new THREE.Vector3(0.52, 0.62, 0.66).multiplyScalar(d);
    p.add(t);
    if (now) { this.camera.position.copy(p); this.controls.target.copy(t); this.controls.update(); this.flight = null; return; }
    this.flight = { p0: this.camera.position.clone(), t0: this.controls.target.clone(), p1: p, t1: t, u: 0 };
  }
  fly(dt) {
    const f = this.flight; f.u = Math.min(1, f.u + dt / 0.9);
    const e = f.u < 0.5 ? 4 * f.u ** 3 : 1 - (-2 * f.u + 2) ** 3 / 2;
    this.camera.position.lerpVectors(f.p0, f.p1, e); this.controls.target.lerpVectors(f.t0, f.t1, e);
    if (f.u >= 1) this.flight = null;
  }

  /** Point on the ground (plan coordinates) under a screen position. */
  ground(cx, cy, h = 0) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    const ray = this.ray || (this.ray = new THREE.Raycaster()); ray.setFromCamera(v, this.camera);
    const p = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -h), new THREE.Vector3());
    return p ? [p.x, -p.z] : null;
  }
  /** Screen position of a plan point. */
  screen([x, y], h = 0) {
    const r = this.renderer.domElement, v = new THREE.Vector3(x, h, -y).project(this.camera);
    return { x: ((v.x + 1) / 2) * r.clientWidth, y: ((1 - v.y) / 2) * r.clientHeight, ok: v.z < 1 };
  }
}
