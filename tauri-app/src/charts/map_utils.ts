/** Pure helpers of the Maps tab (unit-tested in tests/map_utils.test.ts). */

/** Up to this many distinct texts a column is drawn with one colour per category. */
export const MAX_CATEGORIES = 20;

/** True when a text column holds few distinct non-numeric values (energy class, zone, use…). */
export function isCategorical(values: ArrayLike<string>): boolean {
  const seen = new Set<string>();
  let text = 0, filled = 0;
  for (let i = 0; i < values.length; i++) {
    const v = (values[i] ?? '').trim();
    if (!v) continue;
    filled++;
    if (!Number.isFinite(Number(v.replace(',', '.')))) text++;
    seen.add(v);
    if (seen.size > MAX_CATEGORIES) return false;
  }
  return filled > 0 && text > filled * 0.5;
}

const CATEGORY_COLORS = [
  '#0284c7', '#d97706', '#059669', '#e11d48', '#7c3aed', '#92400e', '#db2777', '#475569', '#ca8a04', '#0d9488',
  '#4338ca', '#65a30d', '#be185d', '#0369a1', '#b45309', '#15803d', '#9f1239', '#5b21b6', '#78716c', '#0f766e'
];

/** Energy performance classes, from green (best) to red (worst). */
const ENERGY_CLASSES = ['A4', 'A3', 'A2', 'A1', 'A', 'B', 'C', 'D', 'E', 'F', 'G'];
const ENERGY_COLORS = ['#006837', '#1a9850', '#4db35e', '#86cb66', '#a6d96a', '#d0ec83', '#f5e663', '#fdbe5f', '#f98e52', '#e34a33', '#a50026'];

/** Colour of every category, in legend order. Missing values are grey and come last. */
export function categoryColors(cats: string[]): Map<string, string> {
  const distinct = [...new Set(cats)];
  const filled = distinct.filter(c => c !== '');
  const out = new Map<string, string>();
  const energy = filled.length > 1 && filled.every(c => ENERGY_CLASSES.includes(c.replace('+', '')));
  if (energy) {
    filled.sort((a, b) => ENERGY_CLASSES.indexOf(a.replace('+', '')) - ENERGY_CLASSES.indexOf(b.replace('+', '')));
    filled.forEach(c => out.set(c, ENERGY_COLORS[ENERGY_CLASSES.indexOf(c.replace('+', ''))]));
  } else {
    filled.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    filled.forEach((c, i) => out.set(c, CATEGORY_COLORS[i % CATEGORY_COLORS.length]));
  }
  if (distinct.length > filled.length) out.set('', '#94a3b8');
  return out;
}

/**
 * Marker diameters whose AREA is proportional to the value, scaled on the 2nd–98th percentile so
 * that one outlier does not flatten all the others. Missing values get the smallest size.
 */
export function bubbleSizes(values: (number | null)[], minPx: number, maxPx: number): number[] {
  const s = Float64Array.from(values.filter((v): v is number => v !== null && Number.isFinite(v))).sort();
  if (s.length === 0) return values.map(() => minPx);
  const lo = s[Math.floor((s.length - 1) * 0.02)], hi = s[Math.ceil((s.length - 1) * 0.98)];
  if (!(hi > lo)) return values.map(() => (minPx + maxPx) / 2);
  return values.map(v => {
    if (v === null || !Number.isFinite(v)) return minPx;
    const f = Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
    return Math.sqrt(minPx ** 2 + f * (maxPx ** 2 - minPx ** 2));
  });
}

/** 2nd–98th percentile of the values, used as colour range when outliers would flatten the scale. */
export function colorRange(values: number[]): { min: number; max: number; clipped: boolean } | null {
  const s = Float64Array.from(values).sort();
  if (s.length < 50) return null;
  const lo = s[Math.floor((s.length - 1) * 0.02)], hi = s[Math.ceil((s.length - 1) * 0.98)];
  const full = s[s.length - 1] - s[0];
  return hi > lo && full > 1.5 * (hi - lo) ? { min: lo, max: hi, clipped: true } : null;
}

/**
 * Value at the top of the density scale: the kernel sum of the densest places (99th percentile), so
 * that crowded maps do not saturate. The kernel is the MapLibre one: Gaussian with σ = radius / 3
 * and peak 0.4, whose integral is 0.279·radius².
 */
export function densityMax(lats: number[], lons: number[], weights: number[], zoom: number, radius: number): number {
  const world = 512 * 2 ** zoom;
  const cells = new Map<string, number>();
  for (let i = 0; i < lats.length; i++) {
    const key = `${Math.floor(((lons[i] + 180) / 360) * world / radius)}_${Math.floor((mercatorY(lats[i]) * world) / radius)}`;
    cells.set(key, (cells.get(key) ?? 0) + Math.max(0, weights[i]));
  }
  const s = Float64Array.from(cells.values()).sort();
  if (s.length === 0) return 1;
  // A lone point still reaches 0.4 of its own weight.
  const peak = weights.length > 0 ? weights.reduce((a, b) => Math.max(a, b), 0) * 0.4 : 1;
  return Math.max(s[Math.floor((s.length - 1) * 0.99)] * 0.279, peak) || 1;
}

/** Cell sizes offered by the clustering menu, degrees. */
const CLUSTER_CELLS = [0.0005, 0.002, 0.005, 0.02, 0.1];

/** Cell that gives about 15 rows of clusters over the central 98 % of the latitudes. */
export function clusterCell(lats: ArrayLike<number>): number {
  const s = Float64Array.from(lats).filter(v => Number.isFinite(v) && v !== 0 && Math.abs(v) <= 90).sort();
  if (s.length === 0) return 0.002;
  const span = s[Math.ceil((s.length - 1) * 0.99)] - s[Math.floor((s.length - 1) * 0.01)];
  return CLUSTER_CELLS.find(c => c * 15 >= span) ?? 0.1;
}

const mercatorY = (lat: number) => {
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
};

/**
 * Centre and zoom that show the points inside a w × h px map (Web Mercator, 512 px world at zoom 0).
 * With many points the extent is the 0.5th–99.5th percentile: a few wrong coordinates would
 * otherwise zoom the map out to a whole continent.
 */
export function fitView(
  lats: number[], lons: number[], w: number, h: number,
  ext: { min: (a: number[]) => number; max: (a: number[]) => number }
): { lat: number; lon: number; zoom: number } {
  const range = (a: number[]): [number, number] => {
    if (a.length < 200) return [ext.min(a), ext.max(a)];
    const s = Float64Array.from(a).sort();
    return [s[Math.floor((s.length - 1) * 0.005)], s[Math.ceil((s.length - 1) * 0.995)]];
  };
  const [la0, la1] = range(lats);
  const [lo0, lo1] = range(lons);
  const fx = Math.max((lo1 - lo0) / 360, 1e-7);
  const fy = Math.max(Math.abs(mercatorY(la0) - mercatorY(la1)), 1e-7);
  const zoom = Math.min(Math.log2((w * 0.9) / (512 * fx)), Math.log2((h * 0.9) / (512 * fy)));
  return { lat: (la0 + la1) / 2, lon: (lo0 + lo1) / 2, zoom: Math.max(0, Math.min(16, zoom)) };
}
