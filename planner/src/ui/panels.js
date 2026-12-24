// panels.js - what the side panel shows in each step. Returns HTML; main.js reacts to the buttons.

import { area, bbox } from '../engine/geom.js';
import { layoutFloor } from '../engine/blocks.js';
import { getModel, makeCrane } from '../engine/catalogue.js';
import { LIMITS, ZONES, heaviest, workRadius } from '../engine/project.js';
import { DAY } from '../engine/weather.js';
import { esc, field, icon, num, seg, slider, tick } from './dom.js';
import { TAG } from './editor.js';
import { dayText } from './player.js';

const btn = (d, label, cls = '', extra = '') => `<button type="button" class="b ${cls}" data-do="${d}" ${extra}>${label}</button>`;
const small = (d, ic, label, id = '', dis = false) => `<button type="button" class="b quiet icon" data-do="${d}" data-id="${esc(id)}" aria-label="${esc(label)}" title="${esc(label)}" ${dis ? 'disabled' : ''}>${icon(ic)}</button>`;
const size = (k, w, d, go, label) => `<div class="row gap"><span class="n grow"><input type="number" id="${k}w" value="${w}" min="5" max="600" aria-label="Width in metres"><i>m</i></span><span>by</span><span class="n grow"><input type="number" id="${k}d" value="${d}" min="5" max="600" aria-label="Depth in metres"><i>m</i></span>${btn(go, label)}</div>`;

export function notes(app, step) {
  const list = app.notes.filter((n) => !step || n.step === step);
  return list.map((n) => `<div class="note ${n.level}"><button type="button" data-do="goto" data-id="${esc(n.id || '')}" data-v="${n.step}"><b>${esc(n.text)}</b><span>${esc(n.fix)}</span></button></div>`).join('');
}

export function site(app) {
  const p = app.project, B = p.site.boundary, t = app.tool, on = (k, z) => (t && t.k === k && (!z || t.kind === z) ? 'on' : ''), b = bbox(B);
  return `<h2>Site</h2><p class="intro">Draw the boundary, then mark the truck gates and anything cranes and trucks must avoid.</p>
  ${notes(app, 'site')}
  <div class="row gap">${btn('draw-boundary', 'Draw the boundary', `grow ${t?.target === 'boundary' ? 'on' : 'main'}`)}</div>
  ${size('r', Math.round(b[2] - b[0]), Math.round(b[3] - b[1]), 'rect-site', 'Use')}
  <details data-k="corners"><summary>Type the corners instead</summary><textarea id="corners" rows="6" aria-label="Corners, one per line, x then y in metres">${B.map((q) => `${q[0]}, ${q[1]}`).join('\n')}</textarea><div class="row gap">${btn('apply-corners', 'Use these corners', 'small')}</div></details>
  <p class="intro" style="margin-bottom:0">${num(Math.abs(area(B)))} m² with ${B.length} corners. Drag a corner to move it. Double-click a corner to remove it.</p>
  <div class="sec"><h3>Truck gates</h3>
  ${p.site.gates.map((g, i) => `<div class="row" style="margin-top:8px"><b style="width:52px;font-weight:600">Gate ${i + 1}</b><div class="grow">${seg(`site.gates.${i}.kind`, [['in', 'In'], ['out', 'Out'], ['both', 'Both']], g.kind, `Gate ${i + 1} direction`)}</div>${small('del-gate', 'bin', `Remove gate ${i + 1}`, g.id)}</div>`).join('')}
  <div class="row gap">${btn('add-gate', `${icon('add')}Add a gate`, on('gate'), p.site.gates.length >= 6 ? 'disabled' : '')}</div></div>
  <div class="sec"><h3>Areas to avoid</h3>
  ${Object.entries(ZONES).map(([k, z]) => `<button type="button" class="kind ${on('poly', k)}" data-do="draw-zone" data-v="${k}"><i class="sw ${k}"></i><b>${z.label}</b><small>${z.hint}</small></button>`).join('')}
  ${p.zones.map((z, i) => `<div class="item ${app.sel?.id === z.id ? 'sel' : ''}"><header><i class="sw ${z.kind}"></i><input class="t grow" data-bind="zones.${i}.name" value="${esc(z.name)}" maxlength="40" aria-label="Name">${small('del-zone', 'bin', `Remove ${z.name}`, z.id)}</header>${z.kind === 'building' ? field(`zones.${i}.height`, 'Height', z.height, { min: 2, max: 300, unit: 'm' }) : ''}</div>`).join('')}</div>`;
}

export function building(app) {
  const p = app.project, b = app.block(), i = p.blocks.indexOf(b), t = app.tool;
  const on = t?.target === 'block';
  let body = '';
  if (b) {
    const all = layoutFloor({ ...b, removed: [] }), gone = new Set(b.removed || []), m = all.filter((q) => !gone.has(q.key)), top = Math.max(0, ...m.map((q) => q.weight));
    body = `${p.blocks.length > 1 ? `<div class="seg" style="margin-top:12px">${p.blocks.map((q) => `<button type="button" data-do="pick" data-id="${esc(q.id)}" aria-pressed="${q.id === b.id}">${esc(q.name)}</button>`).join('')}</div>` : ''}
    <div class="item"><header><input class="t grow" data-bind="blocks.${i}.name" value="${esc(b.name)}" maxlength="24" aria-label="Block name">${small('del-block', 'bin', `Remove ${b.name}`, b.id)}</header>
    ${slider(`blocks.${i}.floors`, 'Floors', b.floors, { min: 1, max: LIMITS.floors })}
    <dl class="facts" style="margin:8px 0 2px"><div><dt>Units on a floor</dt><dd>${m.length}</dd></div><div><dt>Units in total</dt><dd>${num(m.length * b.floors)}</dd></div><div><dt>Heaviest unit</dt><dd>${num(top, 1)} <small>t</small></dd></div><div><dt>Building height</dt><dd>${num(b.floors * b.floorH, 1)} <small>m</small></dd></div></dl></div>
    <div class="row gap">${btn('tool-units', t?.k === 'units' ? 'Done changing units' : 'Remove or add single units', `full ${t?.k === 'units' ? 'on' : ''}`)}</div>
    <div class="sec"><h3>PPVC units</h3>
    ${b.custom ? '<p class="intro">The layout comes from the original FYP report, so only height and weight can change.</p>' : `
    ${seg(`blocks.${i}.direction`, [['across', 'Across the block'], ['along', 'Along the block']], b.direction, 'Unit direction')}
    ${field(`blocks.${i}.modW`, 'Unit width', b.modW, { min: 2, max: 3.4, step: 0.1, unit: 'm', hint: 'Up to 3.4 m can travel on Singapore roads.' })}
    ${field(`blocks.${i}.modL`, 'Unit length', b.modL, { min: 4, max: 12, step: 0.5, unit: 'm' })}`}
    ${field(`blocks.${i}.floorH`, 'Floor height', b.floorH, { min: 2.4, max: 5, step: 0.05, unit: 'm' })}
    ${field(`blocks.${i}.density`, 'Weight', b.density, { min: 0.2, max: 2, step: 0.05, unit: 't/m²', hint: 'Concrete units are about 1 to 1.2. Steel units are about 0.5 to 0.7.' })}</div>`;
  }
  return `<h2>Building</h2><p class="intro">Draw the footprint. It fills with PPVC units, floor by floor.</p>${notes(app, 'building')}
  <div class="row gap">${btn('draw-block', b ? 'Draw another block' : 'Draw the footprint', `grow ${on ? 'on' : b ? '' : 'main'}`, p.blocks.length >= LIMITS.blocks ? 'disabled' : '')}</div>
  ${size('k', 48, 17, 'rect-block', 'Add')}${body}`;
}

export function cranes(app) {
  const p = app.project, load = heaviest(p);
  const counter = (k, label, n, max) => `<div class="step"><b>${label}</b><span class="count"><button type="button" class="b icon small" data-do="less-${k}" aria-label="One fewer" ${n < 1 ? 'disabled' : ''}>${icon('less')}</button><output>${n}</output><button type="button" class="b icon small" data-do="more-${k}" aria-label="One more" ${n >= max ? 'disabled' : ''}>${icon('add')}</button></span></div>`;
  return `<h2>Cranes and bays</h2><p class="intro">Pick how many, choose the models, then drag them into place or let the app find the spots.</p>
  ${counter('crane', 'Tower cranes', p.cranes.length, LIMITS.cranes)}${counter('bay', 'Pickup bays', p.bays.length, LIMITS.bays)}
  ${notes(app, 'cranes')}
  <div class="row gap">${btn('to-optimise', 'Find the best positions', 'main full')}</div>
  ${p.cranes.map((c, i) => {
    const m = getModel(c.model, p.custom), k = makeCrane(m, c.jib), W = workRadius(k, load), sel = app.sel?.id === c.id;
    return `<div class="item ${sel ? 'sel' : ''}"><header><i class="sw" style="background:${TAG[i]}"></i><button type="button" class="pick" data-do="pick" data-id="${esc(c.id)}">Crane ${i + 1}: ${esc(m.model)}</button>${i ? small('taller', 'up', `Make crane ${i + 1} stand taller`, c.id) : ''}${small('lock', c.locked ? 'lock' : 'free', c.locked ? 'Unlock position' : 'Lock position', c.id)}${small('del-crane', 'bin', `Remove crane ${i + 1}`, c.id)}</header>
    <p class="${W ? 'good' : 'bad'}">${W ? `Carries ${num(load, 1)} t out to ${num(W, 1)} m` : `Cannot lift ${num(load, 1)} t`}</p>
    <div class="row gap">${btn('garage', 'Change model', 'small grow', `data-id="${esc(c.id)}"`)}</div>
    ${m.jibs.length > 1 ? `<div class="row gap">${`<span style="font-size:14px">Jib</span><div class="grow">${seg(`cranes.${i}.jib`, m.jibs.map((j) => [j.len, `${Math.round(j.len)}`]), k.reach, 'Jib length in metres')}</div><span style="font-size:14px">m</span>`}</div>` : ''}
    ${sel ? `<div class="row">${field(`cranes.${i}.x`, 'East', c.x, { min: -500, max: 2000, step: 0.5, unit: 'm' })}${field(`cranes.${i}.y`, 'North', c.y, { min: -500, max: 2000, step: 0.5, unit: 'm' })}</div>` : ''}</div>`;
  }).join('')}
  ${p.cranes.length > 1 ? '<p class="intro" style="margin:10px 0 0">Crane 1 stands tallest. Each one after it passes under the one before.</p>' : ''}
  ${p.bays.map((c, i) => {
    const sel = app.sel?.id === c.id, deg = ((Math.round((c.angle * 180) / Math.PI) % 180) + 180) % 180;
    return `<div class="item ${sel ? 'sel' : ''}"><header><i class="sw" style="background:#d9dcd6;border:3px solid #ffc61a"></i><button type="button" class="pick" data-do="pick" data-id="${esc(c.id)}">Pickup bay ${i + 1}</button>${small('turn-bay', 'turn', `Turn bay ${i + 1}`, c.id)}${small('lock', c.locked ? 'lock' : 'free', c.locked ? 'Unlock position' : 'Lock position', c.id)}${small('del-bay', 'bin', `Remove bay ${i + 1}`, c.id)}</header>
    ${sel ? `<div class="row">${field(`bays.${i}.x`, 'East', c.x, { min: -500, max: 2000, step: 0.5, unit: 'm' })}${field(`bays.${i}.y`, 'North', c.y, { min: -500, max: 2000, step: 0.5, unit: 'm' })}</div>${slider(`bays.${i}.deg`, 'Turned', deg, { min: 0, max: 175, step: 5, unit: '°' })}` : ''}</div>`;
  }).join('')}`;
}

export function conditions(app) {
  const o = app.project.ops, f = (k, l, x) => field(`ops.${k}`, l, o[k], x);
  return `<h2>Conditions</h2><p class="intro">How fast the crew works, how many trucks you have, and what the weather does.</p>${notes(app, 'conditions')}
  <h3>Joining the units</h3>
  ${f('hookMin', 'Hook a unit on', { min: 1, max: 60, unit: 'min' })}
  ${f('alignMin', 'Lower, line up and let go', { min: 1, max: 240, unit: 'min', hint: 'The crane holds the unit all this time. 45 min gives the 10 to 12 units a day reported at The Clement Canopy with two cranes.' })}
  ${f('connectMin', 'Connect each unit', { min: 0, max: 600, unit: 'min' })}
  ${f('jointMin', 'Extra for each neighbour', { min: 0, max: 240, unit: 'min' })}
  ${f('crews', 'Connection crews', { min: 1, max: 12 })}
  ${f('floorHold', 'Wait before the next floor', { min: 0, max: 240, unit: 'h', hint: 'For grout to harden and for checks.' })}
  <div class="sec"><h3>Weather</h3>
  ${tick('ops.weather', 'Singapore weather', o.weather, 'Rain days follow the 1991 to 2020 monthly averages.')}
  ${o.weather ? `${slider('ops.rainFactor', 'Rain', o.rainFactor, { min: 0, max: 2, step: 0.1, unit: 'x normal' })}
  ${f('windLimit', 'Stop lifting above', { min: 4, max: 25, step: 0.5, unit: 'm/s gust', hint: 'Boxes catch the wind, so the limit is lower than the crane’s own. Check the lifting plan.' })}
  ${tick('ops.rainStopsCrews', 'Rain also stops the connection crews', o.rainStopsCrews)}
  <div class="row gap">${btn('new-weather', 'Try different weather', 'small')}<small style="color:var(--dim)">Pattern ${o.weatherSeed}</small></div>` : ''}</div>
  <div class="sec"><h3>Trucks</h3>
  ${f('trucks', 'Trucks in use', { min: 1, max: 20 })}${f('travelMin', 'Factory to site, one way', { min: 1, max: 600, unit: 'min' })}${f('loadMin', 'Loading at the factory', { min: 0, max: 240, unit: 'min' })}</div>
  <div class="sec"><h3>Working time</h3>
  <label class="f"><span>First day</span><input class="t" style="width:auto" type="date" data-bind="ops.startDate" value="${esc(o.startDate)}" min="2000-01-01" max="2099-12-31"></label>
  ${f('workStart', 'Start', { min: 0, max: 16, step: 0.5, unit: 'h' })}${f('workEnd', 'Finish', { min: 8, max: 24, step: 0.5, unit: 'h' })}${f('lunch', 'Lunch at noon', { min: 0, max: 2, step: 0.5, unit: 'h' })}
  ${f('daysPerWeek', 'Days a week', { min: 1, max: 7 })}</div>
  <div class="sec"><h3>Lifting</h3>
  <label class="f"><span>Order on each floor</span><select data-bind="ops.order" style="width:auto">${[['sweep', 'End to end'], ['far', 'Furthest from the bay first'], ['core', 'Middle first']].map(([k, t]) => `<option value="${k}" ${o.order === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
  ${f('rigging', 'Lifting frame weight', { min: 0, max: 15, step: 0.5, unit: 't' })}
  ${field('ops.speedFactor', 'Crane speed used', o.speedFactor, { min: 20, max: 100, step: 5, unit: '% of maximum', scale: 100 })}
  ${f('clearance', 'Gap over the building', { min: 1, max: 15, step: 0.5, unit: 'm' })}</div>`;
}

const verdict = (r) => r ? { finish: dayText(r.cp.ops, r.end), days: r.workDays, rate: r.rate, cyc: r.cycleMin, swing: r.lifts.reduce((s, l) => s + l.c.swing + l.c.swingBack, 0) / r.lifts.length / 60 } : null;
export function optimisePanel(app) {
  const p = app.project, o = app.opt, stops = app.notes.filter((n) => n.level === 'stop' && n.step !== 'cranes'), now = verdict(app.result), was = o.before;
  const locked = [...p.cranes, ...p.bays].filter((q) => q.locked).length;
  const line = (t, a, b, k = (v) => v) => `<tr><td>${t}</td>${was ? `<td>${a === undefined ? 'None' : k(a)}</td>` : ''}<td>${b === undefined ? 'None' : k(b)}</td></tr>`;
  return `<h2>Best positions</h2><p class="intro">The app tries thousands of crane and bay positions, throws out the ones that break a rule, and plays the best ones through the full schedule.</p>
  ${o.busy ? `<div class="bar" role="progressbar" aria-valuenow="${Math.round(o.part * 100)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${o.part * 100}%"></i></div><p class="intro"><span id="tried">${num(o.tried)}</span> layouts tried</p>${btn('stop-opt', 'Stop', 'full')}`
    : `${stops.length ? notes({ notes: stops }) : ''}${o.message ? `<div class="note stop"><b>No change made</b><span>${esc(o.message)}</span></div>` : ''}<div class="row gap">${btn('optimise', was ? 'Search again' : 'Find the best positions', 'main full', stops.length || !p.cranes.length || !p.bays.length ? 'disabled' : '')}</div>`}
  ${now || was ? `<table class="cmp"><thead><tr><th></th>${was ? '<th>Before</th>' : ''}<th>${was ? 'After' : 'This plan'}</th></tr></thead><tbody>
  ${line('Finish', was?.finish, now?.finish, (v) => v.replace(/^\w+ /, ''))}${line('Working days', was?.days, now?.days)}${line('Units a day', was?.rate, now?.rate, (v) => num(v, 1))}${line('Crane time for one lift', was?.cyc, now?.cyc, (v) => `${num(v)} min`)}${line('Of that, swinging', was?.swing, now?.swing, (v) => `${num(v, 1)} min`)}</tbody></table>${app.result ? `<p class="intro" style="margin:12px 0 0">${advice(app.result)}</p>` : ''}` : ''}
  ${was && !o.busy ? `<div class="row gap">${btn('undo-opt', 'Go back to my positions', 'small')}</div>` : ''}
  <div class="sec"><h3>Move them yourself</h3><p class="intro" style="margin:0">Drag a crane or a bay in the 3D view and the numbers update. Lock the ones that must stay (${locked ? `${locked} locked` : 'none locked'}).</p></div>
  ${notes(app, 'cranes')}`;
}

export const USE = [['lift', 'Lifting', '#ffc61a'], ['floor', 'Waiting for joints below', '#0b7285'], ['truck', 'Waiting for trucks', '#e07a3f'], ['clash', 'Waiting for the other crane', '#7a4fa3'], ['weather', 'Weather and short gaps', '#6fa8b5'], ['idle', 'No work left to do', '#aab4b0']];
export function build(app) {
  const r = app.result, pl = app.player;
  if (!r) return `<h2>Build it</h2>${app.notes.some((n) => n.level === 'stop') ? `<p class="intro">Fix these first, then the building can go up.</p>${notes({ notes: app.notes.filter((n) => n.level === 'stop') })}` : `<p class="intro">${app.simError ? esc(app.simError) : 'Working out the schedule…'}</p>`}`;
  const cams = [['free', 'Free camera'], ['orbit', 'Slow turn'], ['truck', 'Follow a truck'], ...r.cp.cranes.map((c, i) => [`crane${i}`, `Crane ${i + 1} cab`])];
  const lost = r.stormHours;
  return `<h2>${esc(dayText(r.cp.ops, r.end))}</h2><p class="intro">is when the last unit is up and connected. Press play and watch it happen.</p>
  <label class="f" style="grid-template-columns:auto 1fr"><span>Camera</span><select data-do="cam">${cams.map(([k, t]) => `<option value="${k}" ${pl.cam === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
  <label class="c"><input type="checkbox" data-do="routes" ${app.showRoutes ? 'checked' : ''}><span>Show truck routes</span></label>
  <label class="c"><input type="checkbox" data-do="tags" ${pl.tags ? 'checked' : ''}><span>Show what each crane and truck is doing</span></label>
  <label class="c"><input type="checkbox" data-do="nights" ${pl.nights ? 'checked' : ''}><span>Show nights and days off</span></label>
  <div class="sec"><h3>Result</h3><dl class="facts"><div><dt>Working days</dt><dd>${num(r.workDays)}</dd></div><div><dt>Units a day</dt><dd>${num(r.rate, 1)}</dd></div><div><dt>Best day</dt><dd>${r.busiest} <small>units</small></dd></div><div><dt>Crane time for one lift</dt><dd>${num(r.cycleMin)} <small>min</small></dd></div><div><dt>Truck trips</dt><dd>${num(r.trips.length)}</dd></div><div><dt>Lifting hours lost to weather</dt><dd>${num(lost)} <small>h</small></dd></div></dl></div>
  <div class="sec"><h3>Where the crane time goes</h3>
  ${r.use.map((u, i) => { const T = Math.max(1, u.span); return `<div class="use"><div class="row" style="justify-content:space-between"><b style="font-weight:600">Crane ${i + 1}</b><span style="color:var(--dim);font-size:14px">${num(r.mine[i].length)} lifts</span></div><div class="stack" role="img" aria-label="${USE.map(([k, t]) => `${t} ${num((u[k] / T) * 100)}%`).join(', ')}">${USE.filter(([k]) => u[k] / T > 0.004).map(([k, t, c]) => `<i style="flex:${u[k] / T};background:${c}" title="${t}: ${num((u[k] / T) * 100)}%"></i>`).join('')}</div>
  <div class="key">${USE.filter(([k]) => u[k] / T > 0.004).map(([k, t, c]) => `<i style="background:${c}"></i><span>${t}</span><span>${num((u[k] / T) * 100)}%</span>`).join('')}</div></div>`; }).join('')}
  <p class="intro" style="margin:12px 0 0">${advice(r)}</p></div>
  <div class="sec"><h3>Take it with you</h3><div class="row wrap">${btn('csv', 'Lift list (CSV)', 'small')}${btn('copy', 'Copy a summary', 'small')}</div></div>`;
}

/** One plain sentence on what holds the job back. */
export function advice(r) {
  const sum = Object.fromEntries(USE.map(([k]) => [k, r.use.reduce((s, u) => s + u[k], 0)])), T = r.use.reduce((s, u) => s + u.span, 0);
  const worst = ['floor', 'truck', 'clash', 'weather'].sort((a, b) => sum[b] - sum[a])[0], pc = num((sum[worst] / T) * 100);
  if (sum.lift / T > 0.8) return 'The cranes are busy almost all the time. Only faster placing or another crane would shorten this job.';
  return { floor: `Cranes wait ${pc}% of the time for the floor below to be connected. More connection crews or a shorter wait between floors would help most.`,
    truck: `Cranes wait ${pc}% of the time for trucks. Add trucks, or another pickup bay, to help most.`,
    clash: `Cranes wait ${pc}% of the time for each other. Moving them apart would help most.`,
    weather: `Weather and gaps too short for a full lift take ${pc}% of the time. Longer working hours would help most.` }[worst];
}

export function csv(r) {
  const o = r.cp.ops, at = (t) => new Date(Date.parse(`${o.startDate}T00:00:00Z`) + t * 1000).toISOString().slice(0, 16).replace('T', ' ');
  const q = (v) => { const s = String(v); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"` : s; };
  const rows = [['Lift', 'Crane', 'Pickup bay', 'Truck', 'Block', 'Floor', 'East (m)', 'North (m)', 'Weight (t)', 'Truck at gate', 'Lift starts', 'Unit placed', 'Unit connected', 'Crane time (min)']];
  for (const l of r.lifts) { const t = r.trips[l.n]; rows.push([l.n + 1, l.crane + 1, l.bay + 1, t.truck + 1, r.cp.blocks[l.block].name, l.floor + 1, l.D[0].toFixed(2), l.D[1].toFixed(2), l.weight.toFixed(1), at(t.enter), at(l.s), at(l.setAt), at(l.joined), (l.k.end / 60).toFixed(1)]); }
  return '\ufeff' + rows.map((w) => w.map((v, i) => (typeof v === 'string' && i !== 4 ? v : q(v))).join(',')).join('\r\n');
}
export function summary(p, r) {
  return [`${p.name}`, `Finish: ${dayText(r.cp.ops, r.end)} (${r.workDays} working days, ${Math.ceil(r.end / DAY)} calendar days)`, `Units: ${r.lifts.length}, ${num(r.rate, 1)} a day`,
    ...r.cp.cranes.map((c, i) => `Crane ${i + 1}: ${c.model.maker} ${c.model.model}, ${c.reach} m jib, at (${c.C[0]}, ${c.C[1]}) m, lifting ${num((r.use[i].lift / Math.max(1, r.use[i].span)) * 100)}% of the time`),
    ...r.cp.bays.map((b, i) => `Pickup bay ${i + 1}: (${b.x}, ${b.y}) m, turned ${Math.round((b.angle * 180) / Math.PI)}°`), advice(r)].join('\n');
}
