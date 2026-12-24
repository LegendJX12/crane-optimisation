// dom.js - small helpers for building the panels.

export const $ = (s, r = document) => r.querySelector(s);
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const num = (v, d = 0) => Number(v).toLocaleString('en-SG', { minimumFractionDigits: d, maximumFractionDigits: d });

const I = {
  undo: '<path d="M8 5 4 9l4 4"/><path d="M4 9h9a6 6 0 0 1 0 12h-3"/>', redo: '<path d="m16 5 4 4-4 4"/><path d="M20 9h-9a6 6 0 0 0 0 12h3"/>',
  save: '<path d="M12 4v11m-5-5 5 5 5-5"/><path d="M4 20h16"/>', open: '<path d="M3 19V6h6l2 2h10v11z"/>', add: '<path d="M12 5v14M5 12h14"/>', less: '<path d="M5 12h14"/>',
  bin: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>', lock: '<path d="M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3"/>', free: '<path d="M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 6.500-1.500"/>',
  up: '<path d="m6 14 6-6 6 6"/>', turn: '<path d="M20 5v5h-5"/><path d="M20 10a8 8 0 1 0 0 6"/>', play: '<path d="M7 4v16l13-8z"/>', pause: '<path d="M6 4h4v16H6zM14 4h4v16h-4z"/>', home: '<path d="M4 20V9l8-5 8 5v11z"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
};
export const icon = (k) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>`;

/** Number box tied to a place in the project, e.g. key "ops.crews". */
export const field = (key, label, value, { min = 0, max = 1e6, step = 1, unit = '', hint = '', scale = 1 } = {}) =>
  `<label class="f"><span>${label}</span><span class="n"><input type="number" inputmode="decimal" data-bind="${esc(key)}" data-scale="${scale}" min="${min}" max="${max}" step="${step}" value="${+(value * scale).toFixed(3)}">${unit ? `<i>${unit}</i>` : ''}</span>${hint ? `<small>${hint}</small>` : ''}</label>`;
export const slider = (key, label, value, { min, max, step = 1, unit = '', hint = '' }) =>
  `<label class="f"><span>${label}</span><span><b data-out="${esc(key)}">${value}</b> ${unit}</span><input style="grid-column:1/-1" type="range" data-live="${esc(key)}" min="${min}" max="${max}" step="${step}" value="${value}">${hint ? `<small>${hint}</small>` : ''}</label>`;
export const tick = (key, label, on, hint = '') => `<label class="c"><input type="checkbox" data-bind="${esc(key)}" ${on ? 'checked' : ''}><span>${label}${hint ? `<br><small style="color:var(--dim)">${hint}</small>` : ''}</span></label>`;
export const seg = (key, list, value, label) => `<div class="seg" role="group" aria-label="${esc(label)}">${list.map(([v, t]) => `<button type="button" data-set="${esc(key)}" data-v="${esc(v)}" aria-pressed="${String(v) === String(value)}">${t}</button>`).join('')}</div>`;

/** Replace a panel's content without losing the scroll position or the focused box. */
export function put(host, html) {
  const a = document.activeElement, sc = $('.scroll', host)?.scrollTop || 0;
  const mark = a && host.contains(a) ? ['data-bind', 'data-live', 'data-do', 'data-set', 'data-k'].map((k) => a.getAttribute(k) !== null ? `[${k}="${CSS.escape(a.getAttribute(k))}"]${a.dataset.v !== undefined ? `[data-v="${CSS.escape(a.dataset.v)}"]` : ''}${a.dataset.id !== undefined ? `[data-id="${CSS.escape(a.dataset.id)}"]` : ''}` : '').find(Boolean) : '';
  const open = [...host.querySelectorAll('details[open]')].map((d) => d.dataset.k);
  host.innerHTML = html;
  for (const k of open) { const d = host.querySelector(`details[data-k="${k}"]`); if (d) d.open = true; }
  const s = $('.scroll', host); if (s) s.scrollTop = sc;
  if (mark) $(mark, host)?.focus({ preventScroll: true });
}

export const getPath = (o, path) => path.split('.').reduce((q, k) => q?.[k], o);
export function setPath(o, path, v) { const k = path.split('.'), last = k.pop(); const q = k.reduce((a, b) => a[b], o); if (q) q[last] = v; }

/** Send a file to the browser's downloads. */
export function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type })), a = document.createElement('a');
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
}
