// weather.js - Singapore weather and the working calendar.
//
// Rain days per month are the 1991-2020 averages of the Meteorological Service
// Singapore. When in the day it rains, how long, and the wind are simple random
// models (assumptions), repeatable for a given seed.

import { clamp, rng } from './geom.js';

export const RAIN_DAYS = [13, 9, 12, 15, 15, 13, 14, 14, 13, 15, 19, 19];
export const DAY = 86400, HOUR = 3600;
const MONSOON_WIND = [1, 1.2, 0.8, 0, 0, 0.4, 0.6, 0.6, 0.4, 0, 0, 0.6];

export function dateOf(ops, day) {
  const [y, m, d] = ops.startDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + day));
}

function dayWeather(ops, day) {
  const r = rng(((ops.weatherSeed || 1) * 7919 + day * 104729) >>> 0);
  const month = dateOf(ops, day).getUTCMonth();
  const daysIn = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month];
  const showers = [];
  const wind = [];
  let drift = r.normal() * 0.8;
  for (let h = 0; h < 24; h++) {
    drift = drift * 0.7 + r.normal() * 0.6;
    const seaBreeze = 2 * Math.max(0, Math.sin(((h - 9) / 12) * Math.PI));
    wind.push(Math.max(0.5, 3 + MONSOON_WIND[month] + seaBreeze + drift));
  }
  if (ops.weather !== false && r() < clamp((RAIN_DAYS[month] / daysIn) * (ops.rainFactor ?? 1), 0, 0.98)) {
    const n = 1 + (r() < 0.35 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const pick = r();
      const at = pick < 0.62 ? 13 + r() * 5 : pick < 0.8 ? 5 + r() * 4 : r() * 23;
      const len = clamp(0.4 - Math.log(1 - r()) * 1.1, 0.4, 4);
      const storm = r() < 0.75;
      showers.push({ s: at * HOUR, e: Math.min(DAY, (at + len) * HOUR), storm });
      if (storm) for (let h = Math.floor(at); h < Math.min(24, at + 1); h++) wind[h] += 3 + r() * 6;
    }
  }
  return { showers: showers.sort((a, b) => a.s - b.s), wind };
}

const cut = (list, s, e) => list.flatMap(([a, b]) =>
  e <= a || s >= b ? [[a, b]] : [[a, Math.min(b, s)], [Math.max(a, e), b]].filter(([p, q]) => q - p > 1));

/** Working time, day by day. Times are seconds from midnight on the start date. */
export class Calendar {
  constructor(ops) { this.ops = ops; this.days = new Map(); }

  day(d) {
    if (this.days.has(d)) return this.days.get(d);
    const { ops } = this;
    const wd = (dateOf(ops, d).getUTCDay() + 6) % 7;                 // 0 = Monday
    const on = wd < ops.daysPerWeek;
    const wx = dayWeather(ops, d);
    const base = on ? [[ops.workStart * HOUR, ops.workEnd * HOUR]] : [];
    let open = ops.lunch > 0 ? base.flatMap(([a, b]) => cut([[a, b]], 12 * HOUR, (12 + ops.lunch) * HOUR)) : base;
    let lift = open, crew = open;
    const stops = [];
    const stop = (s, e, why, lifts, crews) => {
      stops.push({ s, e, why });
      if (lifts) lift = cut(lift, s, e);
      if (crews) crew = cut(crew, s, e);
    };
    if (ops.weather !== false) {
      for (const w of wx.showers) {
        if (w.storm) stop(w.s, Math.min(DAY, w.e + HOUR / 2), 'Lightning', true, true);   // 30 min all-clear
        else stop(w.s, w.e, 'Rain', false, ops.rainStopsCrews);
      }
      let from = null;
      for (let h = 0; h <= 24; h++) {
        const over = h < 24 && wx.wind[h] * 1.4 > ops.windLimit;      // gust = 1.4 x mean
        if (over && from === null) from = h;
        if (!over && from !== null) { stop(from * HOUR, h * HOUR, 'Strong wind', true, false); from = null; }
      }
    }
    const abs = (l) => l.map(([a, b]) => [a + d * DAY, b + d * DAY]);
    const rec = { d, open: abs(open), lift: abs(lift), crew: abs(crew), wx, stops, on };
    this.days.set(d, rec);
    return rec;
  }

  /** Earliest start at or after t with `dur` seconds of unbroken time of this kind. */
  slot(kind, t, dur) {
    for (let d = Math.max(0, Math.floor(t / DAY)); d < 7300; d++)
      for (const [a, b] of this.day(d)[kind]) {
        const s = Math.max(a, t);
        if (s + dur <= b + 1e-6) return s;
      }
    return Infinity;
  }

  /** Finish time of a job that can pause overnight, for lunch or for rain. */
  finish(kind, t, dur) {
    let left = dur;
    for (let d = Math.max(0, Math.floor(t / DAY)); d < 7300; d++)
      for (const [a, b] of this.day(d)[kind]) {
        const s = Math.max(a, t);
        if (s >= b) continue;
        if (left <= b - s) return s + left;
        left -= b - s;
      }
    return Infinity;
  }

  /** Seconds of `kind` time between two moments. */
  between(kind, s, e) {
    let sum = 0;
    for (let d = Math.max(0, Math.floor(s / DAY)); d <= Math.floor(e / DAY); d++)
      for (const [a, b] of this.day(d)[kind]) sum += Math.max(0, Math.min(b, e) - Math.max(a, s));
    return sum;
  }

  /** Longest unbroken lifting window on a dry day: a lift cycle must fit inside it. */
  longest() {
    const { workStart: a, workEnd: b, lunch } = this.ops;
    return (lunch > 0 && a < 12 && b > 12 + lunch ? Math.max(12 - a, b - 12 - lunch) : b - a) * HOUR;
  }

  /** Weather at a moment, for the 3D view and the status bar. */
  at(t) {
    const d = Math.max(0, Math.floor(t / DAY)), rec = this.day(d), s = t - d * DAY;
    const shower = rec.wx.showers.find((w) => s >= w.s && s < w.e);
    const stop = rec.stops.find((w) => s >= w.s && s < w.e && w.why !== 'Rain');
    const h = Math.min(23, Math.floor(s / HOUR));
    return {
      rain: shower ? (shower.storm ? 1 : 0.5) : 0, storm: !!shower?.storm, stop: stop?.why || null,
      wind: rec.wx.wind[h], open: rec.open.some(([a, b]) => t >= a && t < b),
    };
  }
}
