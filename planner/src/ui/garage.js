// garage.js - the crane showroom: turntable, stats and load curve.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CRANES, CUSTOM, TYPE_LABEL, getModel, lookup, makeCrane } from '../engine/catalogue.js';
import { heaviest, workRadius } from '../engine/project.js';
import { buildCrane } from '../scene/cranes.js';
import { drop } from '../scene/kit.js';
import { people } from '../scene/props.js';
import { moduleMesh, putModule } from '../scene/site.js';
import { $, esc, icon, num, put, settle } from './dom.js';

const MAXI = { load: Math.max(...CRANES.map((c) => c.maxLoad)), reach: 80, hoist: 60, slew: Math.max(...CRANES.map((c) => c.slewRpm)), tip: 20, free: Math.max(...CRANES.map((c) => c.freeStanding || 0)) };

export class Garage {
  constructor(app) {
    this.app = app; this.box = $('#garage');
    this.box.addEventListener('close', () => this.shut());
    this.box.addEventListener('click', (e) => this.click(e));
    this.box.addEventListener('change', (e) => { const t = e.target, k = t.dataset.c; if (k) this.type(k, t.value, +t.min, +t.max); });
  }
  open(id) {
    const c = this.app.project.cranes.find((q) => q.id === id); if (!c) return;
    this.id = id; this.model = c.model; this.jib = c.jib; this.custom = JSON.parse(JSON.stringify(this.app.project.custom || CUSTOM));
    this.load = heaviest(this.app.project); this.n = this.app.project.cranes.indexOf(c) + 1;
    this.box.innerHTML = `<div class="gh"><h2>Choose crane ${this.n}</h2><p>Your heaviest lift is ${num(this.load, 1)} t, with its lifting frame</p><button type="button" class="b main" data-g="use">Use this crane</button><button type="button" class="b icon" data-g="close" aria-label="Close without changing">${icon('x')}</button></div><div class="models"></div><div class="turn"><canvas></canvas><div class="plate"><b></b><span></span></div></div><div class="stats"></div>`;
    this.box.showModal(); this.app.stage.running = false; this.scene(); this.draw();
  }
  scene() {
    const c = $('.turn canvas', this.box);
    this.gl = new THREE.WebGLRenderer({ canvas: c, antialias: true, alpha: true }); this.gl.shadowMap.enabled = true; this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    const S = this.S = new THREE.Scene(); this.eye = new THREE.PerspectiveCamera(28, 1, 1, 900);
    const sun = new THREE.DirectionalLight('#fff3dd', 3); sun.position.set(60, 110, 70); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -95, right: 95, top: 95, bottom: -95, far: 320 }); sun.shadow.normalBias = 0.4;
    S.add(sun, new THREE.HemisphereLight('#cfe8f5', '#9b8a6a', 1.4));
    this.table = new THREE.Group(); S.add(this.table);
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(15, 15.6, 1, 48), new THREE.MeshStandardMaterial({ color: '#d8dcd6', roughness: 0.9 })); plate.position.y = -0.5; plate.receiveShadow = true; this.table.add(plate);
    const man = people(3); man.begin(); man.add(5.2, 1.5, 0, 0); man.add(6.1, 0.2, 0, 2, '#c7f04a', '#ffffff'); man.end(); this.table.add(man.group);
    this.orb = new OrbitControls(this.eye, c); Object.assign(this.orb, { enablePan: false, minDistance: 25, maxDistance: 330, maxPolarAngle: 1.56, enableDamping: true });
    this.touched = false; this.orb.addEventListener('start', () => { this.touched = true; });
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches; let last = performance.now();
    const loop = (t) => { this.raf = requestAnimationFrame(loop); const dt = Math.min(0.1, (t - last) / 1000); last = t; this.age = (this.age || 0) + (still ? 0 : dt); if (!this.touched) { this.table.rotation.y = 0.35 + Math.sin(this.age * 0.35) * 0.5; this.aim(); } this.frame(); };
    this.raf = requestAnimationFrame(loop);
  }
  /** Frame the whole crane, long jib or short. */
  aim() {
    const luff = this.rig?.crane.model.type === 'luffing', L = (this.jib || 45) * (luff ? 1.25 : 1), a = this.table.rotation.y + 0.25, mid = (L - 16) / 2, wide = Math.min(1.25, (this.w || 1) / (this.h || 1));
    const d = Math.max(luff ? 160 : 105, ((L + 24) / 2 / Math.tan(((this.eye.fov / 2) * Math.PI) / 180) / wide) * 1.02), k = 0.08;
    const T = new THREE.Vector3(Math.cos(a) * mid * (luff ? 0.4 : 1), luff ? 33 : 20, -Math.sin(a) * mid * (luff ? 0.4 : 1)), P = new THREE.Vector3(0.3, 0.17, 0.94).normalize().multiplyScalar(d).add(T);
    if (!this.near) { this.orb.target.copy(T); this.eye.position.copy(P); this.near = true; } else { this.orb.target.lerp(T, k); this.eye.position.lerp(P, k); }
  }
  frame() {
    const c = this.gl.domElement, w = c.clientWidth, h = c.clientHeight; if (!w || !h) return;
    if (this.w !== w || this.h !== h) { this.w = w; this.h = h; this.gl.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); this.gl.setSize(w, h, false); this.eye.aspect = w / h; this.eye.fov = w / h > 1.1 ? 28 : 42; this.eye.updateProjectionMatrix(); }
    this.orb.update(); this.gl.render(this.S, this.eye);
  }
  shut() {
    cancelAnimationFrame(this.raf); if (this.rig) drop(this.rig.group); this.rig = null; if (this.unit) drop(this.unit); this.unit = null;
    this.orb?.dispose(); this.S?.traverse((o) => o.geometry?.dispose()); this.gl?.dispose(); this.gl?.forceContextLoss?.(); this.gl = null; this.key = ''; this.w = 0; this.near = false; this.age = 0; this.box.innerHTML = '';
    this.app.stage.running = true; this.app.stage.clock.getDelta();
  }
  crane(id = this.model, jib = this.jib) { const m = getModel(id, this.custom); return makeCrane(m, m.jibs.some((j) => j.len === jib) ? jib : this.fit(m)); }
  /** Shortest jib that carries the load furthest: a sensible first choice. */
  fit(m) { let best = m.jibs[0].len, r = -1; for (const j of m.jibs) { const w = workRadius(makeCrane(m, j.len), this.load); if (w > r + 0.5) { r = w; best = j.len; } } return best; }

  draw() {
    const k = this.crane(), m = k.model; this.jib = k.reach;
    put($('.models', this.box), [...CRANES, getModel('custom', this.custom)].map((c) => { const W = workRadius(this.crane(c.id, c.id === this.model ? this.jib : null), this.load); return `<button type="button" data-g="model" data-v="${c.id}" data-k="m-${c.id}" aria-pressed="${c.id === this.model}"><b>${esc(c.model)}</b><span>${esc(c.maker)}, ${TYPE_LABEL[c.type].toLowerCase()}</span><br><span class="${W ? 'ok' : 'no'}">${W ? `Your lift out to ${num(W)} m` : 'Too small for your lift'}</span></button>`; }).join(''));
    const W = workRadius(k, this.load), up = lookup(m.hoist, this.load);
    const s = (t, v, u, part) => `<div class="stat"><span>${t}</span><b>${v} ${u}</b><i style="--v:${Math.round(Math.min(1, part) * 100)}%"></i></div>`;
    put($('.stats', this.box), `<div class="verdict ${W ? '' : 'no'}"><b>${W ? `Carries it out to ${num(W, 1)} m` : 'Cannot lift your heaviest unit'}</b>${W ? (W >= k.reach - 0.1 ? 'That is the whole length of this jib.' : `Beyond that, up to ${k.reach} m, only lighter loads.`) : 'Pick a stronger crane or make the units lighter.'}</div>
    <span>Jib length, m</span><div class="seg" role="group" aria-label="Jib length">${m.jibs.map((j) => `<button type="button" data-g="jib" data-v="${j.len}" data-k="j-${j.len}" aria-pressed="${j.len === k.reach}">${j.len}</button>`).join('')}</div>
    ${s('Strongest lift', num(k.max, k.max % 1 ? 1 : 0), 't', k.max / MAXI.load)}${s('Lift at the jib tip', num(k.tip, 1), 't', k.tip / MAXI.tip)}${s('Reach', num(k.reach, k.reach % 1 ? 1 : 0), 'm', k.reach / MAXI.reach)}${s('Hoisting your unit', W ? num(up) : '0', 'm/min', W ? up / MAXI.hoist : 0)}${s('Swing', num(m.slewRpm, 2), 'turns/min', m.slewRpm / MAXI.slew)}${s('Stands without ties', m.freeStanding ? num(m.freeStanding) : 'Not given', m.freeStanding ? 'm' : '', (m.freeStanding || 0) / MAXI.free)}
    <h3>What it lifts, and how far</h3>${this.curve(k, W)}
    ${this.model === 'custom' ? this.form() : ''}
    ${m.note ? `<p style="margin-top:12px">${esc(m.note)}</p>` : ''}<small>${esc(m.basis)}</small>${m.sources.map(([t, u]) => `<small><a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t)}</a></small>`).join('')}
    <small>For planning only. Check the maker’s load chart before a real lift.</small>`);
    $('.plate b', this.box).textContent = m.model; $('.plate span', this.box).textContent = `${m.maker}, ${TYPE_LABEL[m.type].toLowerCase()}`;
    const key = JSON.stringify([this.model, k.reach, m.type, m.colour]);
    if (key !== this.key) {
      this.key = key; if (this.rig) drop(this.rig.group); if (this.unit) drop(this.unit);
      const r = Math.max(k.minRadius + 2, Math.min(k.reach * 0.62, W || 20)); this.rig = buildCrane({ ...k, hook: 38 }, { height: 38 }); this.rig.set({ a: 0.25, r, h: 9, load: 3, len: 8.5, wid: 3, spin: 0.25 });
      this.unit = moduleMesh(1); putModule(this.unit, 0, Math.cos(0.25) * r, Math.sin(0.25) * r, 9, 8.5, 3, 3, 0.25); this.unit.setColorAt(0, new THREE.Color('#9fd0ea')); this.unit.count = 1; this.table.add(this.rig.group, this.unit);
    }
  }
  curve(k, W) {
    const X = (r) => 34 + (r / 82) * 290, top = Math.max(k.max, this.load) * 1.12, Y = (q) => 150 - (q / top) * 136, pts = [];
    for (let r = k.minRadius; r <= k.reach + 0.01; r += 0.5) pts.push([X(r), Y(k.capacity(Math.min(r, k.reach)))]);
    const line = pts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' '), step = top > 45 ? 20 : 10;
    return `<svg class="curve" viewBox="0 0 332 182" role="img" aria-label="Load chart: ${num(k.max)} tonnes close in, ${num(k.tip, 1)} tonnes at ${k.reach} metres">
    ${[0, 1, 2, 3, 4].map((i) => i * step).filter((v) => v < top).map((v) => `<path d="M34 ${Y(v)}H324" stroke="#3a4649"/><text x="28" y="${Y(v) + 4}" text-anchor="end">${v}</text>`).join('')}${[0, 20, 40, 60, 80].map((v) => `<text x="${X(v)}" y="166" text-anchor="middle">${v}</text>`).join('')}<text x="179" y="180" text-anchor="middle">Distance from the mast, m</text><text x="34" y="9">Tonnes</text>
    <polygon points="${X(k.minRadius)},150 ${line} ${X(k.reach)},150" fill="#ffc61a33"/><polyline points="${line}" fill="none" stroke="#ffc61a" stroke-width="2.5"/>
    <path d="M34 ${Y(this.load)}H324" stroke="#fff" stroke-dasharray="4 4"/><text x="322" y="${Y(this.load) - 5}" text-anchor="end" style="fill:#fff">Your lift, ${num(this.load, 1)} t</text>${W ? `<circle cx="${X(W)}" cy="${Y(this.load)}" r="5" fill="#fff"/>` : ''}</svg>`;
  }
  form() {
    const c = this.custom, j = c.jibs[0], n = (k, t, v, u, a, b, s = 1) => `<label class="f"><span>${t}</span><span class="n"><input type="number" data-c="${k}" data-k="c-${k}" value="${v}" min="${a}" max="${b}" step="${s}"><i>${u}</i></span></label>`;
    return `<h3>Your crane’s numbers</h3><label class="f"><span>Name</span><input class="t" style="width:170px" data-c="model" data-k="c-model" maxlength="28" value="${esc(c.model)}"></label><label class="f"><span>Type</span><select data-c="type" data-k="c-type" style="width:170px">${Object.entries(TYPE_LABEL).map(([k, t]) => `<option value="${k}" ${c.type === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    ${n('maxLoad', 'Strongest lift', c.maxLoad, 't', 1, 300, 0.5)}${n('full', 'Full load out to', j.full, 'm', 3, 100, 0.5)}${n('len', 'Jib length', j.len, 'm', 15, 100)}${n('tip', 'Lift at the jib tip', j.tip, 't', 0.5, 200, 0.5)}${n('hoist', 'Hoisting, fully loaded', c.hoist[0][1], 'm/min', 2, 200)}${n('trolley', 'Trolley speed', c.trolley[0][1], 'm/min', 2, 200)}${n('slewRpm', 'Swing', c.slewRpm, 'turns/min', 0.1, 2, 0.05)}`;
  }
  type(k, value, lo, hi) {
    const c = this.custom, j = c.jibs[0];
    if (k === 'model') c.model = value.trim() || 'Custom crane'; else if (k === 'type') { c.type = value; c.luffSeconds = 125; }
    else {
      let v = parseFloat(value); if (!Number.isFinite(v)) return settle(() => this.draw()); v = Math.min(hi, Math.max(lo, v));
      if (k === 'full' || k === 'len' || k === 'tip') j[k] = v; else if (k === 'hoist') c.hoist = [[c.maxLoad, v]]; else if (k === 'trolley') c.trolley = [[c.maxLoad, v]]; else c[k] = v;
      j.full = Math.min(j.full, j.len); j.tip = Math.min(j.tip, c.maxLoad); this.jib = j.len;
    }
    settle(() => { if (this.box.open) this.draw(); });
  }
  click(e) {
    const b = e.target.closest('[data-g]'); if (!b) return; const g = b.dataset.g;
    if (g === 'close') this.box.close();
    if (g === 'model') { this.model = b.dataset.v; this.jib = this.fit(getModel(this.model, this.custom)); this.draw(); }
    if (g === 'jib') { this.jib = +b.dataset.v; this.draw(); }
    if (g === 'use') { const { id, model, jib } = this, custom = model === 'custom' ? this.custom : null; this.box.close(); this.app.edit((p) => { const c = p.cranes.find((q) => q.id === id); c.model = model; c.jib = jib; if (custom) p.custom = custom; }); this.app.say(`Crane ${this.n} is now a ${getModel(model, custom).model}.`); }
  }
}
