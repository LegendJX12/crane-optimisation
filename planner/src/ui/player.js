// player.js - the clock, the camera and the control bar for watching the job.

import * as THREE from 'three';
import { clamp, lerp } from '../engine/geom.js';
import { DAY, HOUR, dateOf } from '../engine/weather.js';
import { Replay } from '../scene/replay.js';
import { $, icon, num } from './dom.js';
import { TAG } from './editor.js';

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dayText = (ops, t, year = true) => { const d = dateOf(ops, Math.floor(t / DAY)); return `${DOW[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}${year ? ` ${d.getUTCFullYear()}` : ''}`; };
export const timeText = (t) => { const m = Math.floor((((t % DAY) + DAY) % DAY) / 60); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const DOING = { move: 'Moving to the bay', hook: 'Hooking on', up: 'Lifting', swing: 'Swinging', down: 'Lowering', set: 'Placing', emptyUp: 'Raising the hook', back: 'Swinging back', emptyDown: 'Lowering the hook' };
const SPEEDS = [['lift', 'Lift by lift'], ['300', '5 min a second'], ['3600', '1 hour a second'], ['all', 'Whole job']];

export class Player {
  constructor(app, stage) {
    Object.assign(this, { app, stage, on: false, speed: 'lift', cam: 'free', nights: false, tags: true, rate: 300 });
    this.bar = $('#play'); this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    stage.ticks.add((dt) => this.tick(dt));
    this.bar.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.go !== undefined) this.toggle();
      if (b.dataset.speed) { this.speed = b.dataset.speed; if (!this.on) this.toggle(); this.buttons(); }
    });
    this.bar.addEventListener('input', (e) => { if (e.target.type === 'range') this.seek(this.replay.start + (e.target.value / 1000) * (this.replay.end - this.replay.start)); });
  }

  load(result) {
    this.unload(); this.replay = new Replay(this.stage, result); this.result = result; this.t = this.replay.start;
    this.bar.innerHTML = `<div class="pl"><button class="go" data-go aria-label="Play"></button><div class="clock"><b></b><span></span></div>
      <div class="now"><div><b></b><span>placed</span></div><div><b></b><span>building</span></div><div><b></b><span>weather</span></div></div>
      <div class="seg" role="group" aria-label="Speed">${SPEEDS.map(([k, t]) => `<button data-speed="${k}">${t}</button>`).join('')}</div></div>
      <div class="track"><canvas></canvas><input type="range" min="0" max="1000" step="1" value="0" aria-label="Move through the job"><span></span></div>`;
    this.el = { go: $('.go', this.bar), clock: $('.clock b', this.bar), date: $('.clock span', this.bar), now: this.bar.querySelectorAll('.now b'), range: $('input', this.bar), track: $('canvas', this.bar) };
    this.strip = null; this.buttons(); this.show();
  }
  unload() { if (this.replay) this.replay.dispose(); this.replay = null; this.on = false; this.camera('free'); this.stage.setSky(10, 0); }

  toggle(v = !this.on) {
    if (!this.replay) return;
    if (v && this.t >= this.replay.end - 1) { this.t = this.replay.start; this.replay.set(this.t); }
    this.on = v; this.buttons();
  }
  buttons() {
    if (!this.el) return;
    this.el.go.innerHTML = icon(this.on ? 'pause' : 'play'); this.el.go.setAttribute('aria-label', this.on ? 'Pause' : 'Play');
    for (const b of this.bar.querySelectorAll('[data-speed]')) b.setAttribute('aria-pressed', b.dataset.speed === this.speed);
  }
  seek(t) { if (!this.replay) return; this.t = clamp(t, this.replay.start, this.replay.end); this.replay.set(this.t); this.show(); }

  tick(dt) {
    const R = this.replay; if (!R) return;
    if (this.on) {
      const busy = R.moving || (this.cam === 'truck' && R.trucks.some((q) => q.doing && q.doing !== 'In the bay' && q.doing !== 'Waiting at the gate'));
      const want = this.speed === 'lift' ? (busy ? (this.cam === 'truck' && !R.moving ? 12 : 36) : 1000) : this.speed === 'all' ? this.span() / 75 : +this.speed;
      this.rate = this.speed === 'lift' ? lerp(this.rate, want, Math.min(1, dt * (want < this.rate ? 14 : 3))) : want;
      let left = this.rate * dt;                                    // small steps so a lift is never jumped over
      const step = this.speed === 'lift' ? 40 : 1e9;
      while (left > 0) { const k = Math.min(left, step); this.t += k; left -= k; if (this.speed === 'lift' && step < left) { const m = R.cranes.some((q) => { const s = R.craneAt(q, this.t); return !s.idle && s.u >= s.op.k.up && s.u < s.op.k.up + 40; }); if (m) break; } }
      if (!this.nights) this.skip();
      if (this.t >= R.end) { this.t = R.end; this.on = false; this.buttons(); this.app.finished?.(); }
      R.set(this.t); this.show();
    }
    R.effects(this.on ? dt * Math.min(3, 1 + this.rate / 900) : dt, this.calm || this.speed === 'all');
    this.stage.moveCars(this.on ? dt * 1.2 : 0);
    this.follow(dt);
  }
  span() { let s = 0; const c = this.result.cal; for (let d = Math.floor(this.replay.start / DAY); d <= this.replay.end / DAY; d++) if (c.day(d).on) s += (this.result.cp.ops.workEnd - this.result.cp.ops.workStart) * HOUR; return Math.max(DAY, s); }
  /** Jump over nights and days off, unless something is still moving. */
  skip() {
    const { ops } = this.result.cp, d = Math.floor(this.t / DAY), h = (this.t % DAY) / HOUR, on = this.result.cal.day(d).on;
    if (this.t >= this.replay.end - DAY / 3 && this.replay.placed === this.replay.order.length) return;
    if (this.replay.cranes.some((q) => !this.replay.craneAt(q, this.t).idle)) return;
    if (on && h < ops.workStart - 0.45) this.t = (d + (ops.workStart - 0.45) / 24) * DAY;
    else if (!on || h > ops.workEnd + 0.4) { let n = d + 1; while (!this.result.cal.day(n).on && n < d + 9) n++; this.t = (n + (ops.workStart - 0.4) / 24) * DAY; }
  }

  show() {
    const { replay: R, el, result: r } = this, ops = r.cp.ops, t = this.t, wx = R.wx;
    const set = (n, v) => { if (n.textContent !== v) n.textContent = v; };
    set(el.clock, timeText(t)); set(el.date, `${dayText(ops, t)}`);
    set(el.now[0], `${num(R.placed)} of ${num(R.order.length)}`);
    const o = R.order[Math.min(R.placed, R.order.length - 1)]; set(el.now[1], R.placed === R.order.length ? 'All floors up' : `${r.cp.blocks[o.block].name}, floor ${o.floor + 1}`);
    set(el.now[2], wx.storm ? 'Thunderstorm' : wx.rain ? 'Rain' : wx.stop === 'Strong wind' ? 'Strong wind' : wx.wind > 6 ? 'Breezy' : 'Dry');
    const u = (t - R.start) / (R.end - R.start); if (document.activeElement !== el.range || this.on) el.range.value = u * 1000;
    el.range.setAttribute('aria-valuetext', `${dayText(ops, t)}, ${timeText(t)}`);
    this.trackPaint(u);
  }

  /** One bar per day (modules placed), with rain and storm days marked. */
  trackPaint(u) {
    const c = this.el.track, d = Math.min(devicePixelRatio || 1, 2), w = c.clientWidth, h = c.clientHeight; if (!w) return;
    const { replay: R, result: r } = this, X = (t) => ((t - R.start) / (R.end - R.start)) * w;
    if (!this.strip || this.strip.width !== Math.round(w * d)) {
      const s = this.strip = document.createElement('canvas'); s.width = Math.round(w * d); s.height = Math.round(h * d); const x = s.getContext('2d'); x.scale(d, d);
      x.fillStyle = '#30393d'; x.fillRect(0, 0, w, h);
      const last = Math.floor(R.end / DAY), one = X(DAY) - X(0);
      for (let k = Math.floor(R.start / DAY); k <= last; k++) {
        const n = r.perDay.get(k) || 0, x0 = Math.max(0, X(k * DAY)), g = one > 4 ? 1 : 0.2, q = r.cal.day(k);
        if (n) { x.fillStyle = '#ffc61a'; const b = (n / r.busiest) * (h - 14); x.fillRect(x0, h - b, Math.max(0.6, one - g), b); }
        if (q.wx.showers.some((z) => z.e > r.cp.ops.workStart * HOUR && z.s < r.cp.ops.workEnd * HOUR)) { x.fillStyle = q.wx.showers.some((z) => z.storm) ? '#8fd4e2' : '#5b99a8'; x.fillRect(x0, 3, Math.max(0.6, one - g), 5); }
      }
    }
    c.width = this.strip.width; c.height = this.strip.height; const x = c.getContext('2d'); x.globalAlpha = 0.42; x.drawImage(this.strip, 0, 0);
    x.globalAlpha = 1; const px = Math.round(u * c.width); if (px > 0) x.drawImage(this.strip, 0, 0, px, c.height, 0, 0, px, c.height); x.fillStyle = '#fff'; x.fillRect(px - d, 0, d * 2, c.height);
  }

  labels(tag) {
    const R = this.replay; if (!R || !this.tags) return;
    R.cranes.forEach((q, i) => {
      if (this.cam === `crane${i}`) return; const s = q.state, op = s.op;
      const sub = s.idle ? s.why : s.phase === 'set' || s.phase === 'down' ? `${DOING[s.phase]} on floor ${op.floor + 1}` : DOING[s.phase];
      tag(q.c.C, q.rig.top.position.y + (q.c.model.type === 'hammerhead' ? 13 : 9), `Crane ${i + 1}`, { sub, bg: TAG[i] });
    });
    if (this.speed === 'lift' || this.cam === 'truck' || !this.on) R.trucks.forEach((q, i) => { if (q.pos && q.doing !== 'In the bay' && (q.doing !== 'Waiting at the gate' || this.cam === 'truck')) tag(q.pos.at, 5, `Truck ${i + 1}`, { sub: q.doing }); });
  }

  // ---- camera ----
  camera(k) {
    this.cam = k; const S = this.stage; S.hold = k.startsWith('crane'); S.controls.enabled = !S.hold; this.chase = null;
    if (!S.hold && this.was) { S.camera.position.copy(this.was.p); S.controls.target.copy(this.was.t); this.was = null; S.camera.fov = 32; S.camera.updateProjectionMatrix(); }
    if (S.hold && !this.was) { this.was = { p: S.camera.position.clone(), t: S.controls.target.clone() }; S.flight = null; S.camera.fov = 58; S.camera.updateProjectionMatrix(); this.look = null; }
  }
  follow(dt) {
    const S = this.stage, R = this.replay;
    if (this.cam.startsWith('crane')) {
      const q = R.cranes[+this.cam.slice(5)]; if (!q) return this.camera('free');
      q.rig.group.updateMatrixWorld(true);
      const eye = q.rig.top.localToWorld(new THREE.Vector3(4.2, 3.4, 5.4)), at = new THREE.Vector3(q.state.at[0], q.state.h + 1, -q.state.at[1]);
      this.look = this.look ? this.look.lerp(at, Math.min(1, dt * 6)) : at; S.camera.position.copy(eye); S.camera.lookAt(this.look);
    } else if (this.cam === 'truck') {
      const live = R.trucks.filter((q) => q.pos); let q = this.chase && this.chase.pos ? this.chase : null;
      if (!q || (q.doing === 'In the bay' && !q.pos.loaded) || q.doing === 'Leaving empty') q = live.find((k) => k.doing === 'Driving to the bay') || live.find((k) => k.pos.loaded) || live[0];
      if (!q) return; const p = new THREE.Vector3(q.pos.at[0], 2, -q.pos.at[1]);
      if (this.chase !== q) { this.chase = q; const a = q.pos.a; const off = new THREE.Vector3(-Math.cos(a) * 34 + Math.sin(a) * 14, 19, Math.sin(a) * 34 + Math.cos(a) * 14); S.controls.target.copy(p); S.camera.position.copy(p).add(off); }
      else { const d = p.clone().sub(S.controls.target); S.controls.target.add(d); S.camera.position.add(d); }
    } else if (this.cam === 'orbit') {
      const T = S.controls.target, v = S.camera.position.clone().sub(T); v.applyAxisAngle(new THREE.Vector3(0, 1, 0), dt * 0.06); S.camera.position.copy(T).add(v);
    }
  }
}
