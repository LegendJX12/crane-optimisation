// editor.js - drawing and dragging on the ground, and the labels on top of the 3D view.

import { area, centroid, clamp, dist, inside, rect, toSegment } from '../engine/geom.js';
import { BAY, gatePoint } from '../engine/routes.js';
import { feet, layoutFloor, middle } from '../engine/blocks.js';
import { LIMITS, uid } from '../engine/project.js';

const INK = '#22292c', LAGOON = '#0b7285', YELLOW = '#ffc61a';
export const TAG = [LAGOON, '#a94f16', '#2b7a4f', '#5b4b8a'];

export class Editor {
  constructor(app, stage, canvas) {
    Object.assign(this, { app, stage, canvas, hover: null, mouse: null, drag: null });
    const host = stage.host;
    host.addEventListener('pointerdown', (e) => this.down(e), true);
    host.addEventListener('pointermove', (e) => this.move(e), true);
    window.addEventListener('pointerup', (e) => this.up(e), true);
    window.addEventListener('pointercancel', (e) => this.up(e), true);
    host.addEventListener('dblclick', (e) => this.double(e));
    host.addEventListener('pointerleave', () => { this.mouse = null; });
    window.addEventListener('keydown', (e) => this.key(e));
    stage.ticks.add(() => this.paint());
  }

  // ---- what can be grabbed in this step ----
  shapes() {
    const { project: p, step, sel } = this.app, out = [];
    if (step === 'site') {
      out.push({ kind: 'boundary', poly: p.site.boundary, edit: true, fixed: true });
      for (const z of p.zones) out.push({ kind: 'zone', id: z.id, poly: z.poly, edit: sel?.id === z.id });
    }
    if (step === 'building') for (const b of p.blocks) if (b.poly) out.push({ kind: 'block', id: b.id, poly: b.poly, edit: sel?.id === b.id }); else out.push({ kind: 'block', id: b.id, feet: feet(b) });
    return out;
  }
  handles() {
    const { app } = this, out = [];
    if (app.tool || app.step === 'build') return out;
    const p = app.project;
    if (app.step === 'site') for (const g of p.site.gates) { const q = gatePoint(p.site, g); out.push({ type: 'gate', id: g.id, p: q.p, r: 13 }); }
    for (const s of this.shapes()) if (s.edit && s.poly) {
      s.poly.forEach((q, i) => out.push({ type: 'corner', s, i, p: q, r: 8 }));
      s.poly.forEach((q, i) => { const n = s.poly[(i + 1) % s.poly.length]; if (dist(q, n) > 6) out.push({ type: 'mid', s, i, p: [(q[0] + n[0]) / 2, (q[1] + n[1]) / 2], r: 5 }); });
    }
    if (this.placing()) for (const b of p.bays) if (app.sel?.id === b.id) out.push({ type: 'spin', id: b.id, p: [b.x + Math.cos(b.angle) * (BAY.len / 2 + 4), b.y + Math.sin(b.angle) * (BAY.len / 2 + 4)], r: 8 });
    return out;
  }
  placing() { return this.app.step === 'cranes' || this.app.step === 'optimise'; }

  local(e) { const r = this.canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  hit(e) {
    const m = this.local(e), more = e.pointerType === 'touch' ? 12 : 4, app = this.app, p = app.project;
    let best = null, bd = Infinity;
    for (const h of this.handles()) { const s = this.stage.screen(h.p), d = Math.hypot(s.x - m.x, s.y - m.y); if (s.ok && d < h.r + more && d < bd) { bd = d; best = h; } }
    if (best) return best;
    if (app.tool || app.step === 'build') return null;
    const g = this.stage.ground(e.clientX, e.clientY); if (!g) return null;
    if (this.placing()) {
      for (const b of p.bays) if (inside(g, rect(b.x, b.y, BAY.len + 1, BAY.wid + 1, b.angle))) return { type: 'bay', id: b.id, g };
      for (const c of p.cranes) {
        const a = this.stage.screen([c.x, c.y]), b = this.stage.screen([c.x, c.y], app.cp?.cranes.find((k) => k.id === c.id)?.hook || 40);
        if (dist(g, [c.x, c.y]) < 4 || toSegment([m.x, m.y], [a.x, a.y], [b.x, b.y]).d < 9 + more) return { type: 'crane', id: c.id, g };
      }
      return null;
    }
    for (const s of this.shapes().reverse()) if (!s.fixed && (s.poly ? inside(g, s.poly) : s.feet.some((f) => inside(g, f)))) return { type: 'body', s, g };
    return null;
  }

  snap(p, e, step = 1) { const k = e?.altKey ? 0.1 : step; return p.map((v) => Math.round(v / k) * k).map((v) => +v.toFixed(2)); }

  // ---- pointer ----
  down(e) {
    if (e.button !== 0 || !e.isPrimary) return;
    this.start = { x: e.clientX, y: e.clientY, far: false };
    this.mouse = this.stage.ground(e.clientX, e.clientY);
    const h = this.hit(e); if (!h) return;
    e.stopPropagation(); e.preventDefault();
    this.stage.controls.enabled = false; this.stage.host.setPointerCapture?.(e.pointerId);
    const { app } = this;
    this.drag = { h, g: this.stage.ground(e.clientX, e.clientY), live: false, touch: e.pointerType === 'touch' };
    if (h.id || h.s?.id) app.select({ id: h.id || h.s.id }, { quiet: true });
  }

  move(e) {
    this.mouse = this.stage.ground(e.clientX, e.clientY);
    if (this.start && Math.hypot(e.clientX - this.start.x, e.clientY - this.start.y) > (this.drag?.touch ? 9 : 5)) this.start.far = true;
    if (!this.drag) { if (e.pointerType !== 'touch') { this.hover = this.hit(e); this.stage.host.style.cursor = this.app.tool ? 'crosshair' : this.hover ? 'grab' : ''; } return; }
    e.stopPropagation();
    if (!this.start?.far || !this.mouse) return;
    const { app, drag } = this, { h } = drag, g = this.mouse, p = app.project;
    if (!drag.live) {
      app.begin(); drag.live = true; this.stage.host.style.cursor = 'grabbing';
      if (h.type === 'mid') { const poly = this.polyOf(h.s); poly.splice(h.i + 1, 0, [...h.p]); h.type = 'corner'; h.i++; if (h.s.kind === 'boundary') for (const q of p.site.gates) if (q.edge >= h.i) q.edge++; }
      if (h.type === 'body') { const b = p.blocks.find((q) => q.id === h.s.id); drag.from = JSON.parse(JSON.stringify(b?.custom || this.polyOf(h.s))); }
      if (h.type === 'crane' || h.type === 'bay') { const o = [...p.cranes, ...p.bays].find((q) => q.id === h.id); drag.off = [o.x - drag.g[0], o.y - drag.g[1]]; }
    }
    if (h.type === 'corner') this.polyOf(h.s)[h.i] = this.snap(g, e);
    else if (h.type === 'gate') Object.assign(p.site.gates.find((q) => q.id === h.id), this.onEdge(g));
    else if (h.type === 'body') {
      const d = this.snap([g[0] - drag.g[0], g[1] - drag.g[1]], e), b = p.blocks.find((q) => q.id === h.s.id);
      if (b?.custom) b.custom = drag.from.map((m) => ({ ...m, x: m.x + d[0], y: m.y + d[1] }));
      else this.setPoly(h.s, drag.from.map((q) => [q[0] + d[0], q[1] + d[1]]));
    } else if (h.type === 'crane' || h.type === 'bay') {
      const o = [...p.cranes, ...p.bays].find((q) => q.id === h.id), q = this.snap([g[0] + drag.off[0], g[1] + drag.off[1]], e, 0.5); o.x = q[0]; o.y = q[1];
    } else if (h.type === 'spin') { const b = p.bays.find((q) => q.id === h.id), k = Math.PI / 36; let a = Math.round(Math.atan2(g[1] - b.y, g[0] - b.x) / k) * k; b.angle = a; }
    app.touch();
  }

  up(e) {
    if (!this.start || !e.isPrimary) return;
    const { far } = this.start, d = this.drag; this.start = null; this.drag = null;
    this.stage.controls.enabled = !this.stage.hold; this.stage.host.style.cursor = '';
    if (d) { if (d.live) this.app.end(); else this.app.select({ id: d.h.id || d.h.s?.id || null }); return; }
    if (far || !this.stage.host.contains(e.target)) return;
    const g = this.stage.ground(e.clientX, e.clientY); if (g) this.click(g, e);
  }

  click(g, e) {
    const { app } = this, t = app.tool;
    if (!t) { if (app.sel) app.select(null); return; }
    if (t.k === 'poly') {
      const m = this.local(e), first = t.pts[0] && this.stage.screen(t.pts[0]);
      if (t.pts.length >= 3 && first && Math.hypot(first.x - m.x, first.y - m.y) < 16) return this.finish();
      const q = this.guide(g, e); if (t.pts.length && dist(q, t.pts[t.pts.length - 1]) < 0.5) return;
      if (t.pts.length < 40) t.pts.push(q); app.hint();
    } else if (t.k === 'gate') { const q = this.onEdge(g); app.edit((p) => p.site.gates.push({ id: uid('g'), ...q, kind: 'both' })); app.setTool(null); }
    else if (t.k === 'units') {
      const b = app.block(); if (!b) return;
      const top = this.stage.ground(e.clientX, e.clientY, b.floorH) || g;
      const m = layoutFloor({ ...b, removed: [] }).find((q) => inside(top, rect(q.x, q.y, q.len, q.wid, q.ang)));
      if (m) app.edit((p) => { const k = p.blocks.find((q) => q.id === b.id); k.removed = k.removed?.includes(m.key) ? k.removed.filter((q) => q !== m.key) : [...(k.removed || []), m.key]; });
    }
  }
  double(e) {
    const { app } = this;
    if (app.tool?.k === 'poly') { this.finish(); return; }
    const h = this.hit(e); if (h?.type === 'corner') this.removeCorner(h);
  }
  removeCorner(h) {
    if (this.polyOf(h.s).length <= 3) return this.app.say('A shape needs at least three corners.');
    this.app.edit((p) => { this.polyOf(h.s).splice(h.i, 1); if (h.s.kind === 'boundary') for (const q of p.site.gates) { if (q.edge >= h.i) q.edge = Math.max(0, q.edge - 1); q.edge = Math.min(q.edge, p.site.boundary.length - 1); } });
  }

  key(e) {
    const { app } = this; if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || document.querySelector('dialog[open]')) return;
    const t = app.tool;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) app.redo(); else app.undo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); app.redo(); return; }
    if (t?.k === 'poly') { if (e.key === 'Enter') { e.preventDefault(); return this.finish(); } if (e.key === 'Backspace') { e.preventDefault(); t.pts.pop(); return app.hint(); } }
    if (e.key === 'Escape') { if (t) app.setTool(null); else if (app.sel) app.select(null); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && !t) { if (this.hover?.type === 'corner') { const h = this.hover; this.hover = null; return this.removeCorner(h); } if (app.sel) app.removeSelected(); }
    if (e.key === ' ' && app.step === 'build' && e.target.tagName !== 'BUTTON') { e.preventDefault(); app.player.toggle(); }
  }

  finish() {
    const { app } = this, t = app.tool, pts = t.pts.filter((q, i) => !i || dist(q, t.pts[i - 1]) > 0.4);
    if (pts.length < 3) return app.say('Place at least three corners first.');
    if (Math.abs(area(pts)) < 12) return app.say('That shape is too small. Draw a bigger one.');
    app.finishShape(t, area(pts) < 0 ? pts.reverse() : pts);
  }

  /** Straighten a line that is nearly square to the last one, and snap to whole metres. */
  guide(g, e) {
    const q = this.snap(g, e), t = this.app.tool, a = t?.pts?.[t.pts.length - 1]; if (!a || e?.altKey) return q;
    const dx = Math.abs(q[0] - a[0]), dy = Math.abs(q[1] - a[1]);
    if (dy < dx * 0.09) q[1] = a[1]; else if (dx < dy * 0.09) q[0] = a[0];
    return q;
  }
  onEdge(g) {
    const B = this.app.project.site.boundary; let best = null;
    B.forEach((a, i) => { const b = B[(i + 1) % B.length], s = toSegment(g, a, b); if (!best || s.d < best.d) { const L2 = dist(a, b) ** 2 || 1; best = { d: s.d, edge: i, t: clamp(((g[0] - a[0]) * (b[0] - a[0]) + (g[1] - a[1]) * (b[1] - a[1])) / L2, 0, 1) }; } });
    return { edge: best.edge, t: best.t };
  }
  polyOf(s) { const p = this.app.project; return s.kind === 'boundary' ? p.site.boundary : (s.kind === 'zone' ? p.zones : p.blocks).find((q) => q.id === s.id).poly; }
  setPoly(s, v) { const p = this.app.project; if (s.kind === 'boundary') p.site.boundary = v; else (s.kind === 'zone' ? p.zones : p.blocks).find((q) => q.id === s.id).poly = v; }

  // ---- labels and handles drawn over the 3D view ----
  paint() {
    const c = this.canvas, d = Math.min(window.devicePixelRatio || 1, 2), w = c.clientWidth, h = c.clientHeight;
    if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); }
    const x = this.x = c.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, w, h);
    const { app, stage } = this, p = app.project; if (!p || app.bare) return;
    const S = (q, z = 0) => stage.screen(q, z);
    if (app.step === 'build') { app.player.labels((q, z, t, o) => this.tag(S(q, z), t, o)); return; }

    if (app.tool?.k !== 'poly') for (const s of this.shapes()) if (s.edit && s.poly) this.sides(s.poly);
    if (app.step === 'site') {
      for (const z of p.zones) if (z.poly.length) this.tag(S(centroid(z.poly), z.kind === 'building' ? z.height : 0), z.name, { bg: z.kind === 'nofly' ? '#5f3a85' : z.kind === 'building' ? '#7d4333' : '#a3251c' });
      p.site.gates.forEach((g) => { const q = S(gatePoint(p.site, g).p); this.dot(q, 13, app.sel?.id === g.id ? LAGOON : INK, '#fff'); this.word(q, { in: 'In', out: 'Out', both: 'Gate' }[g.kind], g.kind === 'both' ? 9 : 11, '#fff'); });
    }
    if (app.step === 'building' || app.step === 'site') for (const b of p.blocks) this.tag(S(middle(b), app.step === 'building' ? b.floors * b.floorH + 5 : 3), `${b.name}, ${b.floors} floors`, { bg: app.sel?.id === b.id && app.step === 'building' ? LAGOON : INK });
    if (this.placing()) {
      p.cranes.forEach((k, i) => { const H = app.cp?.cranes.find((q) => q.id === k.id)?.hook || 40; this.tag(S([k.x, k.y], H + 16), `Crane ${i + 1}${k.locked ? ', locked' : ''}`, { bg: app.sel?.id === k.id ? LAGOON : INK }); });
      p.bays.forEach((k, i) => this.tag(S([k.x, k.y], 0), `Bay ${i + 1}${k.locked ? ', locked' : ''}`, { bg: app.sel?.id === k.id ? LAGOON : INK, drop: 24 }));
    }
    for (const q of this.handles()) {
      const s = S(q.p); if (!s.ok) continue; const hot = this.hover && this.hover.type === q.type && this.hover.i === q.i && this.hover.s?.id === q.s?.id && this.hover.id === q.id;
      if (q.type === 'corner') this.dot(s, hot ? 9 : 7, '#fff', INK); else if (q.type === 'mid') this.dot(s, hot ? 7 : 4.5, hot ? YELLOW : '#ffffffcc', INK); else if (q.type === 'spin') { this.dot(s, 9, YELLOW, INK); this.word(s, '↻', 13, INK); }
    }
    if (app.tool?.k === 'poly') this.draft();
    if (app.tool?.k === 'gate' && this.mouse) { const q = this.onEdge(this.mouse), g = gatePoint(p.site, q); this.dot(S(g.p), 13, YELLOW, INK); }
  }
  sides(poly) {
    poly.forEach((a, i) => { const b = poly[(i + 1) % poly.length], L = dist(a, b); if (L < 2) return; const p = this.stage.screen(a), q = this.stage.screen(b); if (!p.ok || !q.ok) return; this.x.strokeStyle = '#ffffff'; this.x.lineWidth = 2.5; this.x.beginPath(); this.x.moveTo(p.x, p.y); this.x.lineTo(q.x, q.y); this.x.stroke();
      if (Math.hypot(p.x - q.x, p.y - q.y) > 54) { const c = this.stage.screen(centroid(poly)), m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, k = Math.hypot(m.x - c.x, m.y - c.y) || 1; this.pill(m.x + ((m.x - c.x) / k) * 20, m.y + ((m.y - c.y) / k) * 16, `${+L.toFixed(1)} m`, '#fff', INK); } });
  }
  draft() {
    const { x, stage, app } = this, t = app.tool, pts = [...t.pts]; const live = this.mouse && this.guide(this.mouse, null); if (live) pts.push(live); if (!pts.length) return;
    const s = pts.map((q) => stage.screen(q)); x.beginPath(); s.forEach((q, i) => (i ? x.lineTo(q.x, q.y) : x.moveTo(q.x, q.y))); if (pts.length > 2) { x.closePath(); x.fillStyle = '#ffc61a55'; x.fill(); } x.strokeStyle = INK; x.lineWidth = 2.5; x.stroke();
    t.pts.forEach((q, i) => this.dot(s[i], i ? 5 : 8, i ? '#fff' : YELLOW, INK)); if (live) this.dot(s[s.length - 1], 4, INK, '#fff');
    if (live && t.pts.length) { const a = t.pts[t.pts.length - 1], e = s[s.length - 1]; this.pill(e.x, e.y - 22, `${+dist(a, live).toFixed(1)} m`, INK, '#fff'); }
  }
  dot(s, r, fill, line) { const { x } = this; x.beginPath(); x.arc(s.x, s.y, r, 0, 7); x.fillStyle = fill; x.fill(); x.lineWidth = 2; x.strokeStyle = line; x.stroke(); }
  word(s, t, size, fill) { const { x } = this; x.font = `600 ${size}px Barlow, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = fill; x.fillText(t, s.x, s.y + 0.5); }
  pill(px, py, t, bg, fg) { const { x } = this; x.font = '600 14px "Barlow Condensed", sans-serif'; const w = x.measureText(t).width + 14; x.fillStyle = bg; x.beginPath(); x.roundRect(px - w / 2, py - 10, w, 20, 4); x.fill(); x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, px, py + 0.5); }
  tag(s, t, { bg = INK, fg = '#fff', sub = '', drop = 0 } = {}) {
    if (!s.ok) return; const { x } = this; x.font = '600 16px "Barlow Condensed", sans-serif'; let w = x.measureText(t).width; x.font = '500 13px Barlow, sans-serif'; if (sub) w = Math.max(w, x.measureText(sub).width); w += 18;
    const h = sub ? 40 : 25, y = drop ? s.y + drop : s.y - h - 9; x.fillStyle = bg; x.beginPath(); x.roundRect(s.x - w / 2, y, w, h, 5); x.fill();
    if (!drop) { x.beginPath(); x.moveTo(s.x - 6, y + h - 0.5); x.lineTo(s.x + 6, y + h - 0.5); x.lineTo(s.x, y + h + 7); x.fill(); }
    x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '600 16px "Barlow Condensed", sans-serif'; x.fillText(t, s.x, y + 13); if (sub) { x.font = '500 13px Barlow, sans-serif'; x.fillStyle = '#ffd96b'; x.fillText(sub, s.x, y + 29); }
  }
}

/** Largest number of corners etc. is guarded here so every tool uses the same limit. */
export const room = (p, kind) => p[kind].length < LIMITS[kind];
