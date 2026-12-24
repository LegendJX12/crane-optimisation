// replay.js - plays the calculated schedule in 3D. Nothing here decides anything:
// every truck, load and worker is placed from the schedule at time t.

import * as THREE from 'three';
import { clamp, dist, lerp, turn } from '../engine/geom.js';
import { gatePoint, smooth } from '../engine/routes.js';
import { pose } from '../engine/schedule.js';
import { DAY, HOUR } from '../engine/weather.js';
import { buildCrane } from './cranes.js';
import { COLOUR, finishOf, moduleMesh, putModule, roadside } from './site.js';
import { DECK, people, tractor, trailer, WRAP } from './props.js';
import { drop } from './kit.js';

const FAR = 300, ROAD_SPEED = 9, KING = 4.9, AXLE = 8.7, QUEUE = 20;
const TRUCKS = ['#0b7285', '#d5362b', '#f4f5f3', '#2b8a57', '#e08a1e', '#5b4b8a', '#34434a', '#c9a227'];
const ease = (u) => u * u * (3 - 2 * u);
/** Last index with key(list[i]) <= t, or -1. */
export function before(list, t, key) { let a = 0, b = list.length; while (a < b) { const m = (a + b) >> 1; if (key(list[m]) <= t) a = m + 1; else b = m; } return a - 1; }

class Path {
  constructor(p) { this.p = p.filter((q, i) => !i || dist(q, p[i - 1]) > 0.02); this.s = [0]; for (let i = 1; i < this.p.length; i++) this.s.push(this.s[i - 1] + dist(this.p[i - 1], this.p[i])); this.L = this.s[this.s.length - 1]; }
  at(s) {
    const { p, s: S } = this, i = clamp(before(S, s, (v) => v), 0, p.length - 2), u = (s - S[i]) / (S[i + 1] - S[i] || 1);
    return [lerp(p[i][0], p[i + 1][0], u), lerp(p[i][1], p[i + 1][1], u)];       // runs on straight past both ends
  }
}

export class Replay {
  constructor(stage, result) {
    this.stage = stage; this.r = result;
    const cp = result.cp;
    this.group = new THREE.Group(); stage.world.add(this.group);
    this.start = result.begin - 900; this.end = result.end + 1800; this.t = this.start;
    this.jobsBy = [...result.jobs].sort((a, b) => a.s - b.s);
    this.maxJob = Math.max(...result.jobs.map((j) => j.e - j.s));

    // building
    this.order = [...result.lifts].sort((a, b) => a.setAt - b.setAt);
    this.mods = moduleMesh(this.order.length); this.group.add(this.mods);
    this.tone = this.order.map((o) => new THREE.Color(finishOf({ x: o.D[0], y: o.D[1], ang: o.ang, wid: o.wid })));
    this.wrap = new THREE.Color(WRAP); this.look = new Uint8Array(this.order.length);
    this.order.forEach((o, i) => { putModule(this.mods, i, o.D[0], o.D[1], o.Z, o.len, o.H, o.wid, o.ang); this.mods.setColorAt(i, this.wrap); });

    // cranes climb as the building grows
    this.cranes = cp.cranes.map((c) => {
      const rig = buildCrane(c, { height: c.hook, band: [COLOUR.lagoon, '#a94f16', '#2b7a4f', '#5b4b8a'][c.i] });
      rig.group.position.set(c.C[0], 0, -c.C[1]); this.group.add(rig.group);
      const load = moduleMesh(1); load.setColorAt(0, this.wrap); this.group.add(load);
      return { c, rig, load, list: result.mine[c.i], state: {} };
    });
    const need = [...result.lifts].sort((a, b) => a.s - b.s); let top = 0;
    this.climb = [];
    for (const o of need) { const h = Math.max(top, Math.ceil((o.c.top + o.H + 9) / 6) * 6); if (h > top || !this.climb.length) { top = h; this.climb.push({ t: o.s, h }); } }

    // trucks
    const site = cp.project.site;
    this.paths = cp.bays.map((b) => {
      if (!b.route) return null;
      const A = gatePoint(site, b.route.gateIn), a = roadside(site.boundary, A);
      const pre = smooth([[a.mouth[0] - a.dir[0] * FAR, a.mouth[1] - a.dir[1] * FAR], a.mouth, A.p], 10);
      const inn = [...pre, ...b.route.in.slice(1)], gate = new Path(pre).L, bay = new Path(inn).L;
      if (b.route.reverse) {
        const u = b.route.in, k = u.length - 1, d = dist(u[k - 1], u[k]) || 1;
        const on = [u[k][0] + ((u[k][0] - u[k - 1][0]) / d) * 12, u[k][1] + ((u[k][1] - u[k - 1][1]) / d) * 12];
        const by = [[a.mouth[0] - a.dir[0] * FAR, a.mouth[1] - a.dir[1] * FAR], [a.mouth[0] + a.dir[0] * FAR, a.mouth[1] + a.dir[1] * FAR]];
        return { main: new Path([...inn, on]), gate, bay, reverse: true, by: new Path(by), back: FAR - 24, key: `${A.p}` };
      }
      const B = gatePoint(site, b.route.gateOut), o = roadside(site.boundary, B);
      const post = smooth([B.p, o.mouth, [o.mouth[0] + o.dir[0] * FAR, o.mouth[1] + o.dir[1] * FAR]], 10);
      const all = [...inn, ...b.route.out.slice(1), ...post.slice(1)];
      return { main: new Path(all), gate, bay, exit: new Path([...inn, ...b.route.out.slice(1)]).L, key: `${A.p}` };
    });
    this.trips = Array.from({ length: cp.ops.trucks }, () => []);
    const trips = [...result.trips].sort((a, b) => a.enter - b.enter);
    for (const q of trips) {
      q.show = Math.max(q.ready, q.enter - 2700);                       // nobody queues overnight
      q.ahead = trips.filter((o) => o !== q && this.paths[o.bay]?.key === this.paths[q.bay]?.key && o.enter < q.enter && o.enter > q.show - 60);
      this.trips[q.truck].push(q);
    }
    this.trucks = this.trips.map((list, i) => {
      const g = new THREE.Group(), head = tractor(TRUCKS[i % TRUCKS.length]), tail = trailer(), box = moduleMesh(1);
      box.setColorAt(0, this.wrap); g.add(head, tail); this.group.add(g, box);
      return { list, g, head, tail, box, pos: null };
    });
    this.crew = people(120); this.group.add(this.crew.group);
    this.rain = this.makeRain(); stage.scene.add(this.rain);
    this.flash = 0; this.set(this.start);
  }

  makeRain() {
    const n = 2600, p = new Float32Array(n * 6), k = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { const x = (Math.random() - 0.5) * 260, y = Math.random() * 130, z = (Math.random() - 0.5) * 260; p.set([x, y, z, x + 0.25, y + 3.4, z], i * 6); k[i * 2 + 1] = 1; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('k', new THREE.BufferAttribute(k, 1));
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { time: { value: 0 }, a: { value: 0 } },
      vertexShader: 'uniform float time; attribute float k; varying float v; void main(){ vec3 p = position; float base = p.y - k*3.4; p.y = mod(base - time*95.0, 130.0) + k*3.4; v = k; gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.0);}',
      fragmentShader: 'uniform float a; varying float v; void main(){ gl_FragColor = vec4(0.86,0.92,0.96, a*(0.15+0.4*v)); }' });
    const r = new THREE.LineSegments(g, m); r.frustumCulled = false; r.visible = false; return r;
  }

  heightAt(t) {
    const i = Math.max(0, before(this.climb, t + 1500, (q) => q.t)), a = this.climb[i], b = this.climb[i - 1];
    return b ? lerp(b.h, a.h, ease(clamp((t + 1500 - a.t) / 900, 0, 1))) : a.h;
  }

  /** What a crane is doing at time t. */
  craneAt(q, t) {
    const i = before(q.list, t, (o) => o.s), op = q.list[i], next = q.list[i + 1];
    if (op && t < op.s + op.k.end) return { op, u: t - op.s, i };
    return { idle: true, last: op, next, since: op ? op.s + op.k.end : -Infinity, i };
  }

  set(t) {
    const { r } = this, { cp, cal } = r;
    this.t = t = clamp(t, this.start, this.end);
    const n = before(this.order, t, (o) => o.setAt) + 1;
    this.mods.count = n; let dirty = false;
    for (let i = 0; i < n; i++) { const w = this.order[i].joined <= t ? 2 : 1; if (this.look[i] !== w) { this.look[i] = w; this.mods.setColorAt(i, w === 2 ? this.tone[i] : this.wrap); dirty = true; } }
    if (dirty) this.mods.instanceColor.needsUpdate = true;
    this.placed = n;

    const wx = this.wx = cal.at(t), day = cal.day(Math.floor(t / DAY));
    const onCrew = day.crew.some(([a, b]) => t >= a && t < b);
    const P = this.crew; P.begin();
    const base = this.heightAt(t), last = cp.cranes.length - 1;
    this.moving = false;
    const lifted = new Set();

    for (const q of this.cranes) {
      const { c, rig, load } = q, s = this.craneAt(q, t);
      rig.setHeight(base + (last - c.i) * 9);
      load.count = 0;
      if (!s.idle) {
        const { op, u } = s, k = op.k, p = pose(op, u), B = cp.bays[op.bay];
        const under = p.h + DECK * (u < k.up ? 1 : 1 - clamp((u - k.up) / (k.top - k.up || 1), 0, 1)) + (u > k.lower ? DECK * clamp((u - k.lower) / (k.end - k.lower || 1), 0, 1) : 0);
        // the block turns from the truck's direction to its final one while it swings
        const from = this.bayHeading(op.bay), f = u < k.down ? ease(clamp((u - k.swing) / (k.down - k.swing || 1), 0, 1)) : 1;
        let d = turn(from, op.ang); if (d > Math.PI / 2) d -= Math.PI; if (d < -Math.PI / 2) d += Math.PI;
        const back = u > k.clear ? 1 - ease(clamp((u - k.clear) / (k.backEnd - k.clear || 1), 0, 1)) : f;
        const spin = from + d * (u > k.clear ? back : f);
        rig.set({ a: p.a, r: p.r, h: under, load: op.H, len: op.len, wid: op.wid, spin });
        const at = [c.C[0] + Math.cos(p.a) * p.r, c.C[1] + Math.sin(p.a) * p.r];
        if (u >= k.up && u < k.free) { putModule(load, 0, at[0], at[1], under, op.len, op.H, op.wid, spin); load.count = 1; load.instanceMatrix.needsUpdate = true; lifted.add(op.n); }
        if (u >= k.up) lifted.add(op.n);
        q.state = { op, phase: p.phase, u, at, h: under };
        if (u >= k.up && u < k.set) this.moving = true;
        if (u > k.free && u < k.free + 60) this.moving = true;
        if (p.phase === 'hook') for (const e of [-1, 1]) { const g = B.angle, x = B.x + Math.cos(g) * 5 * e - Math.sin(g) * 3.4, y = B.y + Math.sin(g) * 5 * e + Math.cos(g) * 3.4; P.add(x, y, 0, g + Math.PI * (e > 0 ? 1 : 0), '#ff7a2f'); }
        if (u > k.down - 240 && u < k.free + 40) {                     // placing gang around the block
          const A = op.ang, hl = op.len / 2 + 0.7, hw = op.wid / 2 + 0.7, sway = Math.sin(t / 40) * 0.6;
          const near = [[hl, sway], [-hl, -sway], [sway, hw]];
          for (const [a, b] of near) P.add(op.D[0] + Math.cos(A) * a - Math.sin(A) * b, op.D[1] + Math.sin(A) * a + Math.cos(A) * b, op.Z, A + Math.PI + Math.atan2(b, a), '#c7f04a', '#ffffff');
        }
      } else {
        // between lifts the hook is raised out of the way
        const up = Math.min(clamp((t - s.since) / 240, 0, 1), s.next ? clamp((s.next.s - t) / 240, 0, 1) : 1);
        const o = s.last || s.next, a = s.last ? o.c.ap : s.next?.a0 ?? 0, rad = s.last ? o.c.rp : s.next?.r0 ?? 15;
        const h = DECK + ease(up) * Math.max(0, rig.height - 22);
        rig.set({ a, r: rad, h, load: o?.H || 3, len: o?.len, wid: o?.wid, spin: this.bayHeading(o?.bay || 0) });
        q.state = { idle: true, next: s.next, why: this.whyIdle(s.next, t, wx, r), at: [c.C[0] + Math.cos(a) * rad, c.C[1] + Math.sin(a) * rad], h };
      }
    }

    this.active = 0;
    for (const T of this.trucks) this.truck(T, t, lifted);

    // workers joining modules
    this.joining = [];
    if (onCrew) for (let i = before(this.jobsBy, t, (j) => j.s); i >= 0 && this.jobsBy[i].s > t - this.maxJob - 1; i--) {
      const j = this.jobsBy[i]; if (t >= j.e) continue;
      const o = r.lifts[j.lift]; this.joining.push(j);
      const A = o.ang, k = t / 70;
      for (const [q, e] of [[0, 1], [2.1, -1]]) { const a = Math.sin(k + q) * o.len * 0.38, b = e * o.wid * 0.3; P.add(o.D[0] + Math.cos(A) * a - Math.sin(A) * b, o.D[1] + Math.sin(A) * a + Math.cos(A) * b, o.Z + o.H, A + (e > 0 ? 1.57 : -1.57), '#5cc8d8', '#ffffff'); }
    }
    if (day.open.some(([a, b]) => t >= a - 900 && t < b)) for (const g of cp.project.site.gates) { const q = gatePoint(cp.project.site, g); P.add(q.p[0] - q.n[1] * 5.6 + q.n[0], q.p[1] + q.n[0] * 5.6 + q.n[1], 0, Math.atan2(-q.n[1], -q.n[0]), '#ffc61a', '#d5362b'); }
    P.end();

    const hour = (t % DAY) / HOUR;
    this.wet = wx.rain;
    this.hour = hour;
  }

  /** Heading of a truck standing in a bay. */
  bayHeading(i) {
    const p = this.paths[i]; if (!p) return this.r.cp.bays[i]?.angle || 0;
    const a = p.main.at(p.bay - 2), b = p.main.at(p.bay + 2); return Math.atan2(b[1] - a[1], b[0] - a[0]);
  }

  whyIdle(next, t, wx, r) {
    if (!next) return 'Finished';
    if (wx.stop && r.cal.at(t).open) return `Stopped: ${wx.stop.toLowerCase()}`;
    if (!wx.open) return 'Off shift';
    const trip = r.trips[next.n];
    if (trip && t < trip.at) return trip.enter > t ? 'Waiting for the next truck' : 'Truck driving in';
    const under = r.lifts.find((o) => o.block === next.block && o.pos === next.pos && o.floor === next.floor - 1);
    if (under && t < under.joined) return 'Waiting for joints below';
    return next.s - t > 60 ? 'Waiting for a clear moment' : 'Ready';
  }

  truck(T, t, lifted) {
    const i = before(T.list, t, (q) => q.show - FAR / ROAD_SPEED), q = T.list[i], p = q && this.paths[q.bay];
    const hide = () => { T.g.visible = false; T.box.count = 0; T.pos = null; T.doing = null; };
    if (!p) return hide();
    let s, path = p.main;
    const stand = p.bay + KING;
    if (t < q.enter) {
      let hold = p.gate - 4 - KING; for (const o of q.ahead) hold -= QUEUE * (1 - ease(clamp((t - o.enter) / 14, 0, 1)));
      s = Math.min(hold, (t - q.show) * ROAD_SPEED + FAR - 60);
      T.doing = 'Waiting at the gate';
    } else if (t < q.at) { const from = p.gate - 4 - KING, u = (t - q.enter) / (q.at - q.enter); s = lerp(from, stand, 1 - (1 - u) ** 1.6); T.doing = 'Driving to the bay'; }
    else if (t < q.leave) { s = stand; T.doing = 'In the bay'; }
    else if (!p.reverse) { const u = (t - q.leave) / (q.out - q.leave); s = u < 1 ? lerp(stand, p.exit, u ** 1.4) : p.exit + (t - q.out) * ROAD_SPEED; if (s > p.main.L) return hide(); T.doing = 'Leaving empty'; }
    else {
      const u = (t - q.leave) / (q.out - q.leave); T.doing = 'Reversing out';
      if (u < 1) s = lerp(stand, p.back, ease(u)); else { path = p.by; s = p.back + (t - q.out) * ROAD_SPEED; T.doing = 'Leaving empty'; if (s > path.L) return hide(); }
    }
    const k = path.at(s), f = path.at(s + 3.1), b = path.at(s - AXLE);
    const ha = Math.atan2(f[1] - k[1], f[0] - k[0]), ta = Math.atan2(k[1] - b[1], k[0] - b[0]);
    T.g.visible = true;
    T.head.position.set(k[0], 0, -k[1]); T.head.rotation.y = ha;
    const mid = [k[0] - Math.cos(ta) * KING, k[1] - Math.sin(ta) * KING];
    T.tail.position.set(mid[0], 0, -mid[1]); T.tail.rotation.y = ta;
    const o = this.r.lifts[q.lift], on = t < o.s + o.k.up;
    T.box.count = on ? 1 : 0;
    if (on) { putModule(T.box, 0, mid[0], mid[1], DECK, o.len, o.H, o.wid, ta); T.box.instanceMatrix.needsUpdate = true; }
    T.pos = { at: mid, a: ta, loaded: on }; this.active++;
  }

  /** Per-frame effects that do not depend on the schedule. */
  effects(dt, calm) {
    const wet = (this.showWet = lerp(this.showWet ?? this.wet, this.wet, Math.min(1, dt * 4)));
    if (this.wx.storm && !calm && Math.random() < dt * 0.35) this.flash = 1;
    this.flash = Math.max(0, this.flash - dt * 3.2);
    this.stage.setSky(this.hour, wet, this.flash);
    const u = this.rain.material.uniforms; u.time.value = (u.time.value + dt) % 1000; u.a.value = wet;
    this.rain.visible = wet > 0.03; this.rain.position.copy(this.stage.controls.target);
  }

  dispose() { drop(this.group); drop(this.rain); }
}
