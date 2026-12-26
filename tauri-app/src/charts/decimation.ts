import { timestampMs } from '../source.ts';

// ---------------------------------------------------------------------------
// Large series
// ---------------------------------------------------------------------------

/** Line/area traces longer than this are reduced with min-max decimation before drawing. */
export const DECIMATION_THRESHOLD = 20_000;
/** Marker-only traces longer than this are drawn with WebGL (scattergl). */
export const WEBGL_THRESHOLD = 50_000;

/**
 * Min-max decimation: the series is split into `targetPoints / 2` buckets of consecutive samples
 * and, for each bucket, the minimum and the maximum are kept in their original order. Every local
 * extreme wider than one bucket survives, so at screen or print resolution the line is visually
 * identical to the full series, while the SVG stays small. Non-finite values are kept as gaps.
 * Returns the kept indices (sorted).
 */
export function minMaxDecimationIndices(y: (number | null)[], targetPoints: number): number[] {
  const n = y.length;
  if (n <= targetPoints || targetPoints < 4) return Array.from({ length: n }, (_, i) => i);
  const buckets = Math.floor(targetPoints / 2);
  const size = n / buckets;
  const keep: number[] = [];
  for (let b = 0; b < buckets; b++) {
    const start = Math.floor(b * size);
    const end = Math.min(n, Math.floor((b + 1) * size));
    let iMin = -1, iMax = -1, gap = -1;
    for (let i = start; i < end; i++) {
      const v = y[i];
      if (v === null || !Number.isFinite(v)) { if (gap < 0) gap = i; continue; }
      if (iMin < 0 || v < (y[iMin] as number)) iMin = i;
      if (iMax < 0 || v > (y[iMax] as number)) iMax = i;
    }
    const sel = [iMin, iMax, gap].filter(i => i >= 0).sort((a, b) => a - b);
    for (const i of sel) if (keep[keep.length - 1] !== i) keep.push(i);
  }
  if (keep[0] !== 0) keep.unshift(0);
  if (keep[keep.length - 1] !== n - 1) keep.push(n - 1);
  return keep;
}

/** Applies min-max decimation to an x/y pair; returns the reduced arrays. */
export function decimateSeries<T, V extends number | null>(x: T[], y: V[], targetPoints: number): { x: T[]; y: V[]; decimated: boolean } {
  if (y.length <= DECIMATION_THRESHOLD) return { x, y, decimated: false };
  const idx = minMaxDecimationIndices(y, targetPoints);
  return { x: idx.map(i => x[i]), y: idx.map(i => y[i]), decimated: true };
}

/** Bar traces longer than this are averaged: more bars than pixels cannot be drawn. */
export const MAX_BARS = 2_000;

/** Mean of consecutive samples, so that at most `maxBars` bars are drawn. */
export function averageBars<T>(x: T[], y: (number | null)[], maxBars: number): { x: T[]; y: (number | null)[]; perBar: number } {
  const perBar = Math.max(1, Math.ceil(y.length / maxBars));
  if (perBar === 1) return { x, y, perBar };
  const ox: T[] = [], oy: (number | null)[] = [];
  for (let s = 0; s < y.length; s += perBar) {
    let sum = 0, n = 0;
    for (let i = s; i < Math.min(y.length, s + perBar); i++) {
      const v = y[i];
      if (v !== null && Number.isFinite(v)) { sum += v; n++; }
    }
    ox.push(x[s]);
    oy.push(n > 0 ? sum / n : null);
  }
  return { x: ox, y: oy, perBar };
}

/** Target number of drawn points for a plot `widthPx` wide: 4 per pixel column (2 min-max pairs). */
export function decimationTarget(widthPx: number): number {
  return Math.max(2_000, Math.round(widthPx * 4));
}

/**
 * Display reduction for any Plotly figure (used for the building-physics figures and the plate):
 * line traces longer than DECIMATION_THRESHOLD get min-max decimation, marker-only traces longer
 * than WEBGL_THRESHOLD are drawn with WebGL. Filled areas and non-scatter traces are untouched.
 * Statistics and KPIs are computed before this step, on all values.
 */
export function reduceTracesForDisplay(traces: any[], widthPx: number): any[] {
  return traces.map(t => {
    const isScatter = !t.type || t.type === 'scatter';
    const n = Array.isArray(t.y) || ArrayBuffer.isView(t.y) ? t.y.length : 0;
    if (!isScatter || n === 0 || t.fill) return t;
    const mode: string = t.mode || 'lines';
    if (mode.includes('lines') && n > DECIMATION_THRESHOLD) {
      const d = decimateSeries(Array.from(t.x ?? []), Array.from(t.y) as (number | null)[], decimationTarget(widthPx));
      return { ...t, x: d.x, y: d.y };
    }
    if (!mode.includes('lines') && n > WEBGL_THRESHOLD) {
      return { ...t, type: 'scattergl' };
    }
    return t;
  });
}

/** SVG marker traces longer than this are thinned, and only outlined while the layout is measured. */
export const MARKER_THRESHOLD = 3_000;

/** Position on a continuous axis: numbers and year-first dates; NaN for anything else. */
const axisPosition = (v: unknown): number =>
  typeof v === 'number' ? v : typeof v === 'string' ? timestampMs(v) : NaN;

const isPlainMarkers = (t: any): boolean =>
  (!t.type || t.type === 'scatter') && t.mode === 'markers' && (t.y?.length ?? 0) > MARKER_THRESHOLD &&
  !Number.isNaN(axisPosition(t.x?.[0])) &&
  // Per-point styles, labels and see-through markers carry information: left alone.
  !t.text && !t.customdata && (t.marker?.opacity ?? 1) === 1 && (t.opacity ?? 1) === 1 &&
  !Array.isArray(t.marker?.size) && !Array.isArray(t.marker?.color);

/**
 * Makes marker traces cheap to draw. `full` drops the points that fall on the same pixel as an
 * earlier one, which cannot be told apart; `outline` keeps only the extremes, which are enough to
 * find axis ranges, tick labels and margins. `outline` is null when no trace is long.
 */
export function lightenMarkers(traces: any[], layout: any): { full: any[]; outline: any[] | null } {
  let any = false;
  const outline: any[] = [];
  const full = traces.map(t => {
    if (!isPlainMarkers(t)) { outline.push(t); return t; }
    const n = t.y.length;
    const px = new Float64Array(n), py = new Float64Array(n);
    const ext = [-1, -1, -1, -1];
    for (let i = 0; i < n; i++) {
      px[i] = axisPosition(t.x[i]);
      py[i] = t.y[i] === null ? NaN : axisPosition(t.y[i]);
      if (Number.isNaN(px[i]) || Number.isNaN(py[i])) continue;
      if (ext[0] < 0 || px[i] < px[ext[0]]) ext[0] = i;
      if (ext[1] < 0 || px[i] > px[ext[1]]) ext[1] = i;
      if (ext[2] < 0 || py[i] < py[ext[2]]) ext[2] = i;
      if (ext[3] < 0 || py[i] > py[ext[3]]) ext[3] = i;
    }
    if (ext[0] < 0) { outline.push(t); return t; }
    any = true;
    const pick = (idx: number[]) => ({ ...t, x: idx.map(i => t.x[i]), y: idx.map(i => t.y[i]) });
    outline.push(pick([...new Set(ext)].sort((a, b) => a - b)));

    const axis = (ref: string) => layout[`${ref[0]}axis${ref.slice(1)}`] ?? {};
    const xa = axis(t.xaxis ?? 'x'), ya = axis(t.yaxis ?? 'y');
    if (xa.type === 'log' || ya.type === 'log') return t;
    // One cell per pixel of the figure, which is a little finer than the plot area.
    const cell = (lo: number, hi: number, range: any, size: number) => {
      const a = axisPosition(range?.[0]), b = axisPosition(range?.[1]);
      const span = Number.isNaN(a) || Number.isNaN(b) ? hi - lo : Math.min(hi - lo, Math.abs(b - a));
      return span > 0 ? span / size : 1;
    };
    const cx = cell(px[ext[0]], px[ext[1]], xa.range, layout.width);
    const cy = cell(py[ext[2]], py[ext[3]], ya.range, layout.height);
    const seen = new Set<string>();
    const keep: number[] = [];
    for (let i = 0; i < n; i++) {
      if (Number.isNaN(px[i]) || Number.isNaN(py[i])) continue;
      const k = `${Math.round((px[i] - px[ext[0]]) / cx)}_${Math.round((py[i] - py[ext[2]]) / cy)}`;
      if (seen.has(k) && !ext.includes(i)) continue;
      seen.add(k);
      keep.push(i);
    }
    return pick(keep);
  });
  return { full, outline: any ? outline : null };
}
