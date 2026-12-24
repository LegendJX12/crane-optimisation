// catalogue.js - tower cranes to choose from.
//
// Every number is either read from a published source (listed in `sources`) or
// worked out from published points; `basis` says which. Loads in tonnes, radius
// in metres, speeds in m/min, slewing in rev/min.
//
//   jib.table : published capacity points [radius, tonnes]
//   jib.full  : radius up to which the crane lifts its maximum load
//   jib.tip   : capacity at the end of the jib
// Where there is no table, capacity follows Q = M/(r - 1.5) - q through the two
// published points. On the Liebherr 630 EC-H 40 (where the full table is known)
// that curve stays within 4% of the table.

export const CRANES = [
  {
    id: 'lh630', maker: 'Liebherr', model: '630 EC-H 40', type: 'hammerhead', colour: '#FFC61A',
    maxLoad: 40, minRadius: 4.3, slewRpm: 0.6, freeStanding: 80,
    trolley: [[20, 68], [40, 25]], hoist: [[2, 57], [10, 32], [19.7, 16], [40, 8]],
    jibs: [
      { len: 36, table: [[18, 40], [20, 35.44], [25, 27.25], [30, 22.24], [36, 18]] },
      { len: 48, table: [[17.2, 40], [20, 33.56], [25, 25.76], [30, 20.98], [36, 16.94], [40, 14.9], [48, 11.8]] },
      { len: 60, table: [[16.4, 40], [20, 31.61], [25, 24.21], [30, 19.67], [36, 15.84], [40, 13.9], [48, 10.97], [55, 9.08], [60, 8]] },
      { len: 70, table: [[15.2, 40], [20, 28.92], [25, 22.08], [30, 17.88], [36, 14.34], [40, 12.55], [48, 9.83], [55, 8.09], [60, 7.08], [65, 6.23], [70, 5.5]] },
      { len: 80, table: [[14, 40], [15, 36.89], [20, 26.19], [25, 19.91], [30, 16.06], [36, 12.81], [40, 11.16], [48, 8.67], [55, 7.07], [60, 6.15], [65, 5.37], [70, 4.7], [75, 4.11], [80, 3.6]] },
    ],
    basis: 'Load chart from the maker’s data sheet (4-fall, LM 1). Hoist: 65 kW winch.',
    sources: [['Liebherr 630 EC-H 40 data sheet', 'https://assets-cdn.liebherr.com/assets/api/81244b0c-eaee-4fa5-be84-42ba365b661c/Original']],
  },
  {
    id: 'lh1000', maker: 'Liebherr', model: '1000 EC-H 40', type: 'hammerhead', colour: '#FFC61A',
    maxLoad: 40, minRadius: 4.9, slewRpm: 0.6, freeStanding: 88.4,
    trolley: [[20, 70], [40, 25]], hoist: [[2, 57], [10, 54], [20, 27], [40, 13.5]],
    jibs: [
      { len: 34.5, full: 27.1, tip: 31 },
      { len: 60, full: 25.2, tip: 16.2 },
      { len: 80, full: 24.1, tip: 11.5 },
    ],
    note: 'Two of these built The Clement Canopy, the first all-concrete PPVC towers in Singapore.',
    basis: 'Published: 40 t at 27.1 m (34.5 m jib) and 11.5 t at 80 m. The curve between and the 60 m jib are estimated. Hoist speed is worked out from the 110 kW winch rating.',
    sources: [
      ['Liebherr 1000 EC-H 40 product page', 'https://www.liebherr.com/en-ie/p/72379-8470664'],
      ['KHL: Under the PPVC, tower cranes', 'https://www.khl.com/international-cranes-and-specialized-transport/under-the-ppvc-tower-cranes/145053.article'],
    ],
  },
  {
    id: 'mct1005', maker: 'Potain', model: 'MCT 1005 M50', type: 'flattop', colour: '#F2F2EE',
    maxLoad: 50, minRadius: 4.4, slewRpm: 0.7, freeStanding: 69.7,
    trolley: [[2.5, 100], [10, 67], [20, 50], [40, 33], [50, 28]], hoist: [[5, 88], [20, 40], [30, 27.7], [40, 20.8], [50, 16.6]],
    jibs: [
      { len: 35, full: 24.9, tip: 34.3 },
      { len: 45, full: 24, tip: 24.8 },
      { len: 80, full: 16.8, tip: 8 },
    ],
    note: 'Used on an HDB PPVC project in Yishun with a 35 m jib.',
    basis: 'Published tip loads, and 50 t to 16.8 m on the 80 m jib. The rest of the curve is estimated. Hoist speeds are worked out from the winch rating; trolley speeds are taken from the MDT 809.',
    sources: [
      ['Cranepedia: Potain MCT 1005 M50', 'https://cranepedia.com/spec/tower-crane/flat-top/potain-mct-1005-m50/'],
      ['Crane Briefing: Singapore’s first MCT 1005', 'https://www.cranebriefing.com/news/singapores-first-potain-mct-1005-set-to-work/8034546.article'],
    ],
  },
  {
    id: 'mdt809', maker: 'Potain', model: 'MDT 809 M40', type: 'flattop', colour: '#F2F2EE',
    maxLoad: 40, minRadius: 4.2, slewRpm: 0.7, freeStanding: 79,
    trolley: [[2.5, 100], [10, 67], [20, 50], [40, 33]], hoist: [[8, 81], [10, 71], [20, 49], [30, 33.5], [40, 25.5]],
    jibs: [
      { len: 35, full: 18.6, tip: 18.7 },
      { len: 45, full: 18.6, tip: 13.6 },
      { len: 60, full: 18.6, tip: 9.2 },
      { len: 80, full: 18.6, tip: 6 },
    ],
    note: 'The fastest hoist in this list: good for tall blocks.',
    basis: 'Load curve from the 80 m row of the data sheet (40, 36.7, 28.2 and 22.6 t at 18.6, 20, 25 and 30 m). Shorter jibs use the same curve, so their real capacity is higher. Hoist: 270 LVF winch.',
    sources: [['Potain MDT 809 M40 data sheet', 'https://www.manitowoc.com/media/13556/download']],
  },
  {
    id: 'mr608', maker: 'Potain', model: 'MR 608', type: 'luffing', colour: '#F2F2EE',
    maxLoad: 32, minRadius: 4.2, slewRpm: 1, freeStanding: 77.8, luffSeconds: 125,
    hoist: [[5, 61], [10, 42], [20, 24.5], [32, 16.4]],
    jibs: [
      { len: 30, table: [[22.6, 32], [25, 28.8], [27, 26.6], [30, 23.8]] },
      { len: 40, table: [[22.5, 32], [25, 28.7], [27, 26.5], [30, 23.7], [32, 22.2], [35, 20.2], [37, 19], [40, 17.5]] },
      { len: 45, maxLoad: 24, table: [[28.4, 24], [30, 22.8], [32, 21.4], [35, 19.6], [37, 18.6], [40, 17.2], [41, 16.8], [45, 15.4]] },
      { len: 60, maxLoad: 24, full: 29.1, tip: 9 },
    ],
    note: 'Luffing jib: it tilts up instead of using a trolley, so it needs less room to swing.',
    basis: 'Load chart from the data sheet for 30, 40 and 45 m jibs. The 60 m jib is a curve through two published points. Hoist speeds are worked out from the 110 kW winch rating.',
    sources: [
      ['Potain MR 608 data sheet', 'https://www.manitowoc.com/media/13878'],
      ['Potain MR 608 brochure', 'https://www.manitowoc.com/media/13879'],
    ],
  },
  {
    id: 'md569', maker: 'Potain', model: 'MD 569', type: 'hammerhead', colour: '#F2F2EE',
    maxLoad: 25, minRadius: 3.8, slewRpm: 0.7, freeStanding: null,
    trolley: [[6.3, 110], [12.5, 100], [20, 80], [25, 66]], hoist: [[1, 110], [12.5, 33], [25, 17]],
    jibs: [
      { len: 35, table: [[23.3, 25], [25, 23], [27, 21], [30, 18.6], [35, 15.5]] },
      { len: 50, full: 23.4, tip: 10.1 },
      { len: 80, full: 23.4, tip: 5.4 },
    ],
    note: 'For lighter precast. Too small for most concrete PPVC blocks.',
    basis: 'Load chart from the data sheet for the 35 m jib and the 80 m tip load. The 50 m jib uses the 80 m curve, so its real capacity is higher. The hoist speed between the end points is estimated.',
    sources: [['Potain MD 569 data sheet', 'https://www.manitowoc.com/media/13633/download']],
  },
];

/** The blank card a user can fill in with their own crane. */
export const CUSTOM = {
  id: 'custom', maker: 'Your own', model: 'Custom crane', type: 'hammerhead', colour: '#8FD0C4',
  maxLoad: 32, minRadius: 5, slewRpm: 0.6, freeStanding: null,
  trolley: [[32, 40]], hoist: [[32, 20]],
  jibs: [{ len: 50, full: 22, tip: 12 }], basis: 'Numbers you typed in.', sources: [],
};

const R0 = 1.5;
/** Constants M and q of Q = M/(r - R0) - q through (full, max) and (len, tip). */
export function fitCurve(max, full, len, tip) {
  if (len - full < 0.5) return { M: max * (len - R0), q: 0 };
  const M = (max - tip) / (1 / (full - R0) - 1 / (len - R0));
  return { M, q: M / (len - R0) - tip };
}

/** Straight-line lookup in a sorted [[x, y], ...] list, flat beyond both ends. */
export function lookup(list, x) {
  if (x <= list[0][0]) return list[0][1];
  for (let i = 1; i < list.length; i++)
    if (x <= list[i][0]) {
      const [x0, y0] = list[i - 1], [x1, y1] = list[i];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  return list[list.length - 1][1];
}

/** Find a crane model, using the project's own numbers for the custom one. */
export function getModel(id, custom) {
  if (id === 'custom') return { ...CUSTOM, ...(custom || {}) };
  const m = CRANES.find((c) => c.id === id);
  if (!m) throw new Error(`Unknown crane model "${id}"`);
  return m;
}

/** A ready-to-use crane: one model with one jib length. */
export function makeCrane(model, jibLen) {
  const jib = model.jibs.find((j) => j.len === jibLen) || model.jibs[0];
  const max = jib.maxLoad || model.maxLoad;
  const curve = jib.table ? null : fitCurve(max, jib.full, jib.len, jib.tip);
  const capacity = (r) => {
    if (r > jib.len + 1e-6 || r < model.minRadius - 1e-6) return 0;
    if (!curve) {
      const t = jib.table;
      if (r <= t[0][0]) return max;
      // interpolate the load moment: closer to the real curve than the load itself
      return lookup(t.map(([a, b]) => [a, a * b]), r) / r;
    }
    return r <= jib.full ? max : Math.min(max, curve.M / (r - R0) - curve.q);
  };
  return { model, jib, reach: jib.len, minRadius: model.minRadius, max, capacity, tip: capacity(jib.len) };
}

export const TYPE_LABEL = { hammerhead: 'Hammerhead', flattop: 'Flat-top', luffing: 'Luffing jib' };
