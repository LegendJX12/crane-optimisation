// main.js - holds the project, reacts to buttons, and keeps panel, checks, schedule and 3D view in step.

import './style.css';
import { bbox } from '../engine/geom.js';
import { BAY } from '../engine/routes.js';
import { feet } from '../engine/blocks.js';
import { LIMITS, PRESETS, ZONES, check, compile, makeProject, newBay, newBlock, newCrane, parseProject, uid } from '../engine/project.js';
import { simulate } from '../engine/schedule.js';
import { optimise } from '../engine/optimise.js';
import { Stage } from '../scene/stage.js';
import { SiteView } from '../scene/site.js';
import { $, download, esc, getPath, icon, num, put, setPath, settle, typing } from './dom.js';
import { Editor } from './editor.js';
import { Player, dayText } from './player.js';
import { Garage } from './garage.js';
import * as panels from './panels.js';

const STEPS = [['site', 'Site', panels.site], ['building', 'Building', panels.building], ['cranes', 'Cranes', panels.cranes], ['conditions', 'Conditions', panels.conditions], ['optimise', 'Best spot', panels.optimisePanel], ['build', 'Build', panels.build]];
const KEY = 'crane-site-planner';
const panel = $('#panel');

class App {
  constructor() {
    Object.assign(this, { project: makeProject('slab'), step: 'build', sel: null, tool: null, cp: null, notes: [], result: null, simError: '', past: [], future: [], opt: { busy: false }, showRoutes: true, bare: false });
    this.stage = new Stage($('#scene'));
    this.view = new SiteView(this.stage);
    this.player = new Player(this, this.stage);
    this.editor = new Editor(this, this.stage, $('#over'));
    this.garage = new Garage(this);
    this.finished = () => this.say('Finished. The full numbers are in the panel.');
    this.events(); this.top(); this.views();
  }

  // ---- changing the project ----
  snapshot() { return JSON.stringify(this.project); }
  remember(s) { this.past.push(s); if (this.past.length > 80) this.past.shift(); this.future = []; }
  edit(fn) { const s = this.snapshot(); fn(this.project); if (this.snapshot() === s) return this.refresh(); this.remember(s); this.changed(); }
  begin() { this.before = this.snapshot(); this.dragging = true; }
  touch() { this.changed(true); }
  end() { this.dragging = false; if (this.before && this.before !== this.snapshot()) this.remember(this.before); this.before = null; this.changed(); }
  undo() { if (!this.past.length || this.opt.busy) return; this.future.push(this.snapshot()); this.project = JSON.parse(this.past.pop()); this.after(); }
  redo() { if (!this.future.length || this.opt.busy) return; this.past.push(this.snapshot()); this.project = JSON.parse(this.future.pop()); this.after(); }
  after() { this.opt = { busy: false }; if (this.tool) this.setTool(null); this.changed(); }
  load(p, step = 'site') { this.project = p; this.past = []; this.future = []; this.sel = null; this.tool = null; this.opt = { busy: false }; this.result = null; this.go(step, true); this.changed(); this.look('game', true); }

  changed(live = false) {
    if (!live) this.opt.before = this.opt.keep ? this.opt.before : null; this.opt.keep = false;
    this.result = live ? this.result : null; this.simError = '';
    if (live) { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.redraw(); }); clearTimeout(this.lag); this.lag = setTimeout(() => this.recheck(), 70); return; }
    clearTimeout(this.lag); this.recheck(); this.store();
  }
  recheck() {
    try { this.cp = compile(this.project); this.notes = check(this.project, this.cp); }
    catch (e) { console.error(e); this.cp = null; this.notes = [{ level: 'stop', step: 'site', text: 'This shape cannot be worked out.', fix: 'Undo the last change, or move a corner.' }]; }
    this.redraw(); this.refresh(); clearTimeout(this.simLag);
    if (!this.dragging) this.simLag = setTimeout(() => this.work(), this.step === 'build' ? 30 : 280);
  }
  /** Work out the schedule for the current plan. */
  work() {
    if (this.opt.busy || this.dragging) return;
    if (!this.cp || this.notes.some((n) => n.level === 'stop')) { this.result = null; this.player.unload(); this.refresh(); return; }
    if (!this.result) { try { this.result = simulate(this.cp); } catch (e) { this.simError = e.message; } }
    if (this.step === 'build') this.startBuild();
    this.refresh();
  }
  startBuild() { if (!this.result || (this.player.replay && this.player.result === this.result)) return; this.player.load(this.result); this.redraw(); if (this.autoplay) { this.autoplay = false; this.player.toggle(true); } }

  redraw() {
    const s = this.step, tool = this.tool, mode = s === 'build' && this.result ? 'none' : s === 'building' && tool?.k !== 'units' && !tool ? 'solid' : s === 'conditions' ? 'solid' : 'ghost';
    const still = s === 'build' && !!this.result;
    this.view.draw(this.project, { mode, cp: this.cp && !this.dragging ? this.cp : this.cp, sel: this.editor.placing() ? this.sel : null, lines: s === 'cranes' || s === 'optimise' || s === 'site' || (s === 'build' && this.showRoutes), lift: this.editor.placing(), still, city: !this.dragging });
    if (still) this.view.hideCranes();
  }

  // ---- steps, selection, tools ----
  go(step, quiet) {
    if (this.opt.busy) return; const was = this.step; this.step = step; this.tool = null; this.sel = null; $('#app').classList.toggle('playing', step === 'build'); $('#play').classList.toggle('on', step === 'build');
    if (was === 'build' && step !== 'build') { this.player.unload(); }
    if (step === 'building') this.sel = this.project.blocks[0] ? { id: this.project.blocks[0].id } : null;
    panel.classList.toggle('min', step === 'build' && innerWidth <= 820); if ($('.scroll', panel)) $('.scroll', panel).scrollTop = 0;
    if (quiet) { this.top(); return; }
    this.hint(); this.redraw(); this.refresh(true); this.fitView(); if (step === 'cranes' || step === 'build') this.lookIfNeeded(); if (step === 'build') { this.autoplay = true; this.work(); }
  }
  select(sel, { quiet } = {}) { this.sel = sel?.id ? sel : null; if (this.step === 'building' && !this.sel) this.sel = this.project.blocks[0] ? { id: this.project.blocks[0].id } : null; if (!quiet) { this.redraw(); this.refresh(); } }
  block() { return this.project.blocks.find((b) => b.id === this.sel?.id) || this.project.blocks[0]; }
  setTool(t) { const was = this.tool; this.tool = t; if (t && (t.k === 'poly' || t.k === 'units') && !was) this.look('top'); if (!t && was && was.k !== 'gate') this.look(); this.stage.host.style.cursor = t ? 'crosshair' : ''; this.hint(); this.redraw(); this.refresh(); }
  hint() {
    const t = this.tool, h = $('#hint'); if (!t) { h.innerHTML = ''; return; }
    const n = t.pts?.length || 0, what = { boundary: 'the site boundary', block: 'the footprint', zone: (ZONES[t.kind]?.label || '').toLowerCase() }[t.target];
    const text = t.k === 'gate' ? 'Click the boundary where the gate should be.' : t.k === 'units' ? 'Click a unit to take it out, or an empty place to put it back.' : n === 0 ? `Click the ground to start ${what}.` : n < 3 ? 'Click the next corner.' : 'Click the first corner to close the shape.';
    h.innerHTML = `<span>${text}</span>${t.k === 'poly' && n >= 3 ? '<button class="b small main" data-do="finish">Finish shape</button>' : ''}<button class="b small" data-do="cancel">${t.k === 'units' ? 'Done' : 'Cancel'}</button>`;
  }
  finishShape(t, pts) {
    this.tool = null;
    if (t.target === 'boundary') this.edit((p) => this.newBoundary(p, pts));
    else if (t.target === 'block') { const b = newBlock(pts, { name: `Block ${'ABCDEF'[this.project.blocks.length] || 'X'}`, floors: this.project.blocks[0]?.floors || 12 }); this.sel = { id: b.id }; this.edit((p) => p.blocks.push(b)); }
    else { const z = { id: uid('z'), kind: t.kind, name: ZONES[t.kind].label, poly: pts, height: ZONES[t.kind].height }; this.sel = { id: z.id }; this.edit((p) => p.zones.push(z)); }
    this.hint(); this.look();
  }
  /** New boundary: keep things that still make sense and give it two gates on the road side. */
  newBoundary(p, pts) {
    p.site.boundary = pts; const y = (i) => pts[i][1] + pts[(i + 1) % pts.length][1]; let e = 0; pts.forEach((_, i) => { if (y(i) < y(e)) e = i; });
    p.site.gates = [{ id: uid('g'), edge: e, t: 0.12, kind: 'in' }, { id: uid('g'), edge: e, t: 0.88, kind: 'out' }];
  }
  removeSelected() { const id = this.sel?.id; if (!id) return; this.sel = null; this.edit((p) => { p.zones = p.zones.filter((q) => q.id !== id); p.site.gates = p.site.gates.filter((q) => q.id !== id); if (this.step === 'building') p.blocks = p.blocks.filter((q) => q.id !== id); p.cranes = p.cranes.filter((q) => q.id !== id); p.bays = p.bays.filter((q) => q.id !== id); }); }

  /** A free spot near the building for something new. */
  spot(i) {
    const b = bbox(this.project.site.boundary), u = [[0.5, 0.25], [0.25, 0.75], [0.75, 0.75], [0.5, 0.5]][i % 4];
    return { x: Math.round(b[0] + (b[2] - b[0]) * u[0]), y: Math.round(b[1] + (b[3] - b[1]) * u[1]) };
  }

  // ---- best positions ----
  async search() {
    if (this.opt.busy) return; const start = this.snapshot(), was = this.result ? panelsVerdict(this.result) : {};
    this.opt = { busy: true, part: 0, tried: 0 }; this.refresh();
    let last = 0;
    let r; try { r = await optimise(JSON.parse(start), { effort: 1, seed: 1 + ((Math.random() * 1e6) | 0), cancelled: () => this.opt.stop, onProgress: ({ part, tried }) => { this.opt.part = part; this.opt.tried = tried; const b = $('.bar i', panel); if (b) b.style.width = `${part * 100}%`; if (tried - last > 200) { last = tried; const n = $('#tried'); if (n) n.textContent = num(tried); } } }); }
    catch (e) { console.error(e); r = { ok: false, message: 'The search ran into a problem. Your positions are unchanged.' }; }
    if (!r.ok) { this.opt = { busy: false, message: r.cancelled ? '' : r.message }; this.refresh(); this.work(); return; }
    const spots = (q) => JSON.stringify([...q.cranes, ...q.bays].map((o) => [o.x, o.y, o.angle || 0]));
    if (spots(r.project) === spots(this.project)) { this.opt = { busy: false }; this.refresh(); this.work(); this.say(`Tried ${num(r.tried)} layouts. None beat the positions you have.`); return; }
    this.opt = { busy: false, before: was, keep: true, start }; this.remember(start); this.project = r.project; this.changed();
    this.say(`Tried ${num(r.tried)} layouts and kept the best one.`);
  }

  // ---- drawing the page around the scene ----
  top() {
    const n = STEPS.findIndex((s) => s[0] === this.step), bad = (k) => this.notes.filter((q) => q.step === k && q.level === 'stop').length;
    put($('#top'), `<div class="brand"><b>Crane site planner</b><input data-do="name" value="${esc(this.project.name)}" maxlength="60" aria-label="Site name"></div>
    <nav class="jib" aria-label="Steps"><div class="trolley" style="transform:translateX(${n * 100}%)"><i></i></div>${STEPS.map(([k, t]) => `<button type="button" data-step="${k}" ${k === this.step ? 'aria-current="step"' : ''}><span>${t}${bad(k) ? `<em class="flag" style="font-style:normal" aria-label="${bad(k)} to fix">${bad(k)}</em>` : ''}</span></button>`).join('')}</nav>
    <div class="files"><button type="button" data-do="undo" aria-label="Undo" title="Undo" ${this.past.length ? '' : 'disabled'}>${icon('undo')}</button><button type="button" class="opt" data-do="redo" aria-label="Redo" title="Redo" ${this.future.length ? '' : 'disabled'}>${icon('redo')}</button><button type="button" class="opt" data-do="save" title="Save this site as a file">${icon('save')}<span class="txt">Save</span></button><button type="button" data-do="start" title="Start or open a site">${icon('open')}<span class="txt">Sites</span></button></div>`);
  }
  views() { $('#views').innerHTML = [['game', '3D view'], ['top', 'From above'], ['low', 'Street view']].map(([k, t]) => `<button type="button" class="b small" data-view="${k}">${t}</button>`).join('') + '<button type="button" class="b small slim" data-do="undo">Undo</button>'; }
  refresh(force) {
    // wait while someone is typing or holding a button, then draw once they are done
    if (!force && typing(panel, $('#top'))) { if (!this.late) { this.late = true; settle(() => { if (this.late) this.refresh(); }); } return; }
    this.late = false; this.top(); const [, , draw] = STEPS.find((s) => s[0] === this.step), r = this.result, stops = this.notes.filter((n) => n.level === 'stop');
    const next = { site: 'building', building: 'cranes', cranes: 'conditions', conditions: 'optimise', optimise: 'build' }[this.step];
    const order = STEPS.map((q) => q[0]), here = stops.filter((n) => order.indexOf(n.step) <= order.indexOf(this.step)), todo = { building: 'draw the building', cranes: 'add cranes and a pickup bay' }[next];
    const foot = !next ? '' : `<div class="foot"><p>${this.opt.busy ? '<b>Searching…</b>' : !r && stops.length && !here.length && todo ? `<b>${this.step === 'site' ? 'Site' : 'Building'} ready</b>Next, ${todo}.` : r ? `<b>${num(r.workDays)} working days</b>done on ${dayText(r.cp.ops, r.end)}` : stops.length ? `<b>${stops.length === 1 ? 'One thing' : `${stops.length} things`} to fix</b>${esc(stops[0].text)}` : this.simError ? `<b>No schedule</b>${esc(this.simError)}` : '<b>Working it out…</b>'}</p><button type="button" class="b main" data-step="${next}" ${this.opt.busy ? 'disabled' : ''}>${next === 'build' ? 'Build it' : 'Next'}</button></div>`;
    put(panel, `<button type="button" class="grip" data-do="grip" aria-label="Show or hide the panel"></button><div class="scroll">${draw(this)}</div>${foot}`);
  }
  /** Tell the 3D view how much of it the panels cover, so the site sits in the open part. */
  fitView() {
    const slim = innerWidth <= 820, on = this.step === 'build', bar = on ? $('#play').offsetHeight || 118 : 0;
    this.stage.pad = slim ? { l: 0, t: 64, b: (on ? bar : 0) + (panel.classList.contains('min') ? 88 : innerHeight * 0.46) } : { l: panel.offsetWidth, t: $('#top').offsetHeight, b: bar };
    this.stage.resize();
  }
  /** Move the camera so the site, the building and the cranes all fit. */
  look(dir = 'game', now = false) {
    this.fitView(); if (dir !== 'top') this.seen = Math.max(1, ...(this.cp?.cranes || []).map((c) => c.hook)) + this.stage.radius; const tall = Math.max(0, ...(this.cp?.cranes || []).map((c) => c.hook + 12), ...this.project.blocks.map((b) => b.floors * b.floorH));
    this.stage.view(dir, { now, height: dir === 'top' ? 0 : tall * 0.4, size: Math.max(this.stage.radius, dir === 'top' ? 0 : tall * 0.58) });
  }
  /** Move the camera only when the job has grown or shrunk a lot since the last look. */
  lookIfNeeded() { const t = Math.max(1, ...(this.cp?.cranes || []).map((c) => c.hook)) + this.stage.radius; if (Math.abs(t / (this.seen || t * 2) - 1) > 0.15) this.look(); }
  say(t) { const b = $('#toast'); b.textContent = t; b.classList.add('on'); clearTimeout(this.quiet); this.quiet = setTimeout(() => b.classList.remove('on'), 3600); }

  // ---- buttons and boxes ----
  events() {
    document.addEventListener('click', (e) => {
      const s = e.target.closest('[data-step]'); if (s) return this.go(s.dataset.step);
      const v = e.target.closest('[data-view]'); if (v) { if (this.player.cam !== 'free') { this.player.camera('free'); this.refresh(); } return this.look(v.dataset.view); }
      const q = e.target.closest('[data-set]'); if (q) { const old = getPath(this.project, q.dataset.set), val = typeof old === 'number' ? +q.dataset.v : q.dataset.v; return this.edit((p) => setPath(p, q.dataset.set, val)); }
      const b = e.target.closest('button[data-do]'); if (b) this.act(b.dataset.do, b.dataset);
    });
    document.addEventListener('change', (e) => {
      const t = e.target, k = t.dataset.bind, v = t.value, edit = (fn) => settle(() => this.edit(fn)), redo = () => settle(() => this.refresh(true));
      if (/^(INPUT|TEXTAREA)$/.test(t.tagName) && (k || t.dataset.do === 'name')) t.defaultValue = v;       // taken: no longer counts as half-typed
      if (t.dataset.do === 'cam') { this.player.camera(t.value); return; }
      if (t.dataset.do === 'routes') { this.showRoutes = t.checked; return this.redraw(); }
      if (t.dataset.do === 'tags') { this.player.tags = t.checked; return; }
      if (t.dataset.do === 'nights') { this.player.nights = t.checked; return; }
      if (t.dataset.do === 'name') return edit((p) => { p.name = v.trim() || 'My site'; });
      if (t.dataset.live) return this.sliding ? (this.sliding = false, this.end()) : null;
      if (!k) return;
      if (t.type === 'checkbox') { const on = t.checked; return edit((p) => setPath(p, k, on)); }
      if (t.type !== 'number') { if (t.type === 'date' && !/^20\d\d-\d\d-\d\d$/.test(v)) return redo(); return edit((p) => setPath(p, k, v.trim() || getPath(p, k))); }
      let val = parseFloat(v); if (!Number.isFinite(val)) return redo();
      const lo = +t.min, hi = +t.max; if (val < lo || val > hi) this.say(`That must be between ${lo} and ${hi}.`);
      val = Math.min(hi, Math.max(lo, val)) / (+t.dataset.scale || 1);
      edit((p) => { setPath(p, k, /floors|crews|trucks|daysPerWeek/.test(k) ? Math.round(val) : val); if (p.ops.workEnd < p.ops.workStart + 2) p.ops.workEnd = Math.min(24, p.ops.workStart + 2); });
    });
    document.addEventListener('focusout', () => settle(() => { if (this.late) this.refresh(); }));
    document.addEventListener('input', (e) => {
      const k = e.target.dataset.live; if (!k) return; const v = +e.target.value;
      if (!this.sliding) { this.sliding = true; this.begin(); }
      const o = document.querySelector(`[data-out="${CSS.escape(k)}"]`); if (o) o.textContent = v;
      if (k.endsWith('.deg')) setPath(this.project, k.replace('.deg', '.angle'), (v * Math.PI) / 180); else setPath(this.project, k, v);
      clearTimeout(this.lag); if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; try { this.cp = compile(this.project, { routes: false }); } catch { /* checked again on release */ } this.redraw(); });
    });
    window.addEventListener('resize', () => this.fitView());
    window.addEventListener('error', (e) => { if (e.message && !/ResizeObserver/.test(e.message)) this.say('Something went wrong. Undo the last step, or save your site and reload the page.'); });
    $('#start').addEventListener('click', (e) => { const b = e.target.closest('[data-start]'); if (b) this.begins(b.dataset.start); });
  }

  act(k, d) {
    const p = this.project, id = d.id, val = (q) => Math.min(600, Math.max(5, +$(q).value || 0));
    const drop = (list) => this.edit((q) => { q[list] = q[list].filter((o) => o.id !== id); });
    const poly = (target, kind) => (this.tool?.target === target && this.tool.kind === kind ? this.setTool(null) : this.setTool({ k: 'poly', target, kind, pts: [] }));
    const rectAt = (w, h, x = 0, y = 0) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
    ({
      undo: () => this.undo(), redo: () => this.redo(), save: () => this.save(), start: () => this.welcome(), grip: () => { panel.classList.toggle('min'); setTimeout(() => this.fitView(), 280); },
      cancel: () => this.setTool(null), finish: () => this.editor.finish(),
      goto: () => { if (d.v !== this.step) this.go(d.v); if (id) this.select({ id }); },
      pick: () => this.select({ id }),
      'draw-boundary': () => poly('boundary'), 'draw-zone': () => (p.zones.length < LIMITS.zones ? poly('zone', d.v) : this.say(`This app handles up to ${LIMITS.zones} areas.`)), 'draw-block': () => poly('block'),
      'rect-site': () => { const w = Math.max(20, val('#rw')), h = Math.max(20, val('#rd')); this.edit((q) => this.newBoundary(q, rectAt(w, h))); this.look(); },
      'apply-corners': () => { const pts = $('#corners').value.split(/\n/).map((l) => l.trim()).filter(Boolean).map((l) => l.split(/[\s,;]+/).map(Number)); if (pts.length < 3 || pts.length > 60 || pts.some((q) => q.length !== 2 || q.some((v) => !Number.isFinite(v) || Math.abs(v) > 2000))) return this.say('Write one corner per line, like 90, 70. You need at least three.'); this.edit((q) => this.newBoundary(q, pts)); this.look(); },
      'add-gate': () => this.setTool(this.tool?.k === 'gate' ? null : { k: 'gate' }), 'del-gate': () => this.edit((q) => { q.site.gates = q.site.gates.filter((g) => g.id !== id); }),
      'del-zone': () => drop('zones'), 'del-block': () => { this.sel = null; drop('blocks'); }, 'del-crane': () => drop('cranes'), 'del-bay': () => drop('bays'),
      'rect-block': () => { if (p.blocks.length >= LIMITS.blocks) return this.say(`This app handles up to ${LIMITS.blocks} blocks.`); const w = val('#kw'), h = val('#kd'), b = bbox(p.site.boundary), n = newBlock(rectAt(w, h, Math.round((b[0] + b[2] - w) / 2), Math.round((b[1] + b[3] - h) / 2)), { name: `Block ${'ABCDEF'[p.blocks.length] || 'X'}` }); this.sel = { id: n.id }; this.edit((q) => q.blocks.push(n)); },
      'tool-units': () => this.setTool(this.tool?.k === 'units' ? null : { k: 'units' }),
      'more-crane': () => { const last = p.cranes[p.cranes.length - 1], c = newCrane({ ...this.spot(p.cranes.length), ...(last ? { model: last.model, jib: last.jib } : {}) }); this.sel = { id: c.id }; this.edit((q) => q.cranes.push(c)); this.lookIfNeeded(); },
      'less-crane': () => { this.sel = null; this.edit((q) => q.cranes.pop()); },
      'more-bay': () => { const s = this.spot(p.bays.length + 1), c = newBay({ x: s.x, y: Math.max(bbox(p.site.boundary)[1] + BAY.wid, s.y) }); this.sel = { id: c.id }; this.edit((q) => q.bays.push(c)); },
      'less-bay': () => { this.sel = null; this.edit((q) => q.bays.pop()); },
      taller: () => this.edit((q) => { const i = q.cranes.findIndex((c) => c.id === id); if (i > 0) [q.cranes[i - 1], q.cranes[i]] = [q.cranes[i], q.cranes[i - 1]]; }),
      lock: () => this.edit((q) => { const o = [...q.cranes, ...q.bays].find((c) => c.id === id); o.locked = !o.locked; }),
      'turn-bay': () => this.edit((q) => { const b = q.bays.find((c) => c.id === id); b.angle = (b.angle + Math.PI / 4) % (2 * Math.PI); }),
      garage: () => this.garage.open(id), 'to-optimise': () => { this.go('optimise'); if (!this.notes.some((n) => n.level === 'stop' && n.step !== 'cranes')) this.search(); },
      'new-weather': () => this.edit((q) => { q.ops.weatherSeed = (q.ops.weatherSeed % 999) + 1; }),
      optimise: () => this.search(), 'stop-opt': () => { this.opt.stop = true; }, 'undo-opt': () => this.undo(),
      csv: () => this.give(`${this.slug()}-lifts.csv`, panels.csv(this.result), 'text/csv', 'Saved the lift list to your downloads.'),
      copy: async () => { const t = panels.summary(p, this.result); try { await navigator.clipboard.writeText(t); this.say('Copied. Paste it anywhere.'); } catch { const a = document.createElement('textarea'); a.value = t; document.body.append(a); a.select(); const ok = document.execCommand('copy'); a.remove(); this.say(ok ? 'Copied. Paste it anywhere.' : 'Your browser blocked copying. Use the CSV button instead.'); } },
    })[k]?.();
  }

  // ---- saving and opening ----
  slug() { return this.project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'site'; }
  save() { this.give(`${this.slug()}.json`, JSON.stringify(this.project, null, 1), 'application/json', 'Saved to your downloads. Open it again from Sites.'); }
  async give(name, text, type, done) { const r = await download(name, text, type); if (r === 'saved') this.say(done); else if (r === 'blocked') this.say('This page is not allowed to save files here. Open the planner from GitHub or your computer to save.'); }
  store() { if (this.demo) return; try { localStorage.setItem(KEY, this.snapshot()); } catch { /* private window: saving to a file still works */ } }
  stored() { try { const t = localStorage.getItem(KEY); return t ? parseProject(t) : null; } catch { return null; } }
  openFile() {
    const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json';
    i.onchange = async () => { const f = i.files[0]; if (!f) return; if (f.size > LIMITS.fileKB * 1024) return this.say(`That file is over ${LIMITS.fileKB / 1024} MB, so it is not a saved site.`); try { const p = parseProject(await f.text()); this.demo = false; $('#start').close(); this.load(p); } catch (e) { this.say(e.message); } };
    i.click();
  }
  welcome() {
    const thumb = (d) => { const b = bbox(d.site.boundary), w = b[2] - b[0], h = b[3] - b[1], pts = (q) => q.map((v) => `${v[0]},${b[3] - v[1] + b[1]}`).join(' '), k = 0.12; return `<svg viewBox="${b[0] - w * k} ${b[1] - h * k} ${w * (1 + 2 * k)} ${h * (1 + 2 * k)}" aria-hidden="true"><polygon points="${pts(d.site.boundary)}" fill="#efe1c6" stroke="#fff" stroke-width="${w / 45}"/>${d.zones.map((z) => `<polygon points="${pts(z.poly)}" fill="${{ building: '#a9604a', nobuild: '#e08a80', nofly: '#a98bc6' }[z.kind]}"/>`).join('')}${d.blocks.flatMap(feet).map((f) => `<polygon points="${pts(f)}" fill="#0b7285"/>`).join('')}${d.cranes.map((c) => `<circle cx="${c.x}" cy="${b[3] - c.y + b[1]}" r="${Math.min(w, h) * 0.045}" fill="#ffc61a" stroke="#22292c" stroke-width="${w / 110}"/>`).join('')}</svg>`; };
    const old = this.stored();
    $('#start').innerHTML = `<div class="st"><h1>Plan the lifts, then watch it build</h1><p>Draw a site, choose real tower cranes, and see every PPVC unit arrive by truck and go up floor by floor.</p>
    <div class="row">${old ? `<button type="button" class="b main" data-start="old">Carry on with ${esc(old.name)}</button>` : ''}<button type="button" class="b ${old ? '' : 'main'}" data-start="draw">Draw my own site</button><button type="button" class="b" data-start="file">Open a saved file</button>${this.demo ? '' : '<button type="button" class="b quiet" data-start="close">Back to my site</button>'}</div>
    <h3>Or start from a sample</h3><div class="cards">${Object.entries(PRESETS).map(([k, q]) => `<button type="button" class="card" data-start="${k}">${thumb(q.make())}<b>${q.name}</b><span>${q.about}</span></button>`).join('')}</div></div>`;
    const s = $('#start'); if (!s.open) s.showModal(); s.oncancel = (e) => { if (this.demo) { e.preventDefault(); this.begins('slab'); } };
  }
  begins(k) {
    if (k === 'file') return this.openFile();
    $('#start').close(); if (k === 'close') return; const old = k === 'old' ? this.stored() : null; this.demo = false;
    if (old) return this.load(old, 'cranes');
    if (k !== 'draw') return this.load(makeProject(k), 'cranes');
    const p = makeProject('slab'); Object.assign(p, { name: 'My site', preset: null, zones: [], blocks: [], cranes: [], bays: [] }); this.load(p, 'site'); this.setTool({ k: 'poly', target: 'boundary', pts: [] });
  }
}
const panelsVerdict = (r) => ({ finish: dayText(r.cp.ops, r.end), days: r.workDays, rate: r.rate, cyc: r.cycleMin, swing: r.lifts.reduce((s, l) => s + l.c.swing + l.c.swingBack, 0) / r.lifts.length / 60 });

function boot(state) {
  let app;
  try { app = new App(); } catch (e) {
    console.error(e); $('#app').innerHTML = '<div style="max-width:46ch;margin:18vh auto;padding:0 20px"><h2>The 3D view could not start</h2><p style="margin-top:10px">This planner needs WebGL. Turn on hardware acceleration in your browser settings, or open this page in a recent Chrome, Edge, Firefox or Safari.</p></div>'; return;
  }
  globalThis.planner = app;
  document.fonts?.ready.then(() => app.refresh());
  try { window.claude?.hot?.snapshot?.(() => ({ project: app.project, step: app.step, demo: !!app.demo })); } catch { /* not running as an artifact */ }
  if (state?.project && !state.demo) { try { app.load(parseProject(JSON.stringify(state.project)), state.step || 'site'); return; } catch { /* start fresh */ } }
  // first visit: a half-built sample is already going up behind the welcome card
  app.demo = true; app.load(makeProject('slab'), 'build'); app.work(); if (app.player.replay) { app.player.seek(app.player.replay.start + (app.player.replay.end - app.player.replay.start) * 0.42); app.player.toggle(true); app.look('game', true); }
  app.welcome();
}
if (window.claude?.hot?.ready) Promise.resolve(window.claude.hot.ready).then((s) => boot(s), () => boot()); else boot();
