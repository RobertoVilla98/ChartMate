import { formatNumberWithDecimals, getTickFormat, parseGeoCoordinate, parseNumericValue } from './chart_utils';
import { state, t } from '../core/state';
import { applyDatasetMetadata } from '../data/loader';
import { arrMin, arrMax, resolvePlotlyColorscale } from '../scientific_modules';
import { getColumn, isNumericColumn, rowCount, type ColumnData } from '../data/table';
import { PX_PER_CM, showFigure } from './figure_display';
import { bubbleSizes, categoryColors, colorRange, densityMax, fitView, isCategorical } from './map_utils';

export function computeMathematicalAggregation(
  values: number[],
  rawStrings: string[],
  agg: string,
  decimals: 'auto' | '0' | '1' | '2' | '3'
): { val: number; label: string } {
  if (agg === 'count') {
    return { val: rawStrings.length, label: `N = ${rawStrings.length}` };
  }
  if (agg === 'mode') {
    const freq: Record<string, number> = {};
    let bestKey = rawStrings[0] || '0';
    let bestCount = 0;
    for (const s of rawStrings) {
      const k = s.trim();
      if (!k) continue;
      freq[k] = (freq[k] || 0) + 1;
      if (freq[k] > bestCount) {
        bestCount = freq[k];
        bestKey = k;
      }
    }
    const numVal = parseNumericValue(bestKey) ?? bestCount;
    return { val: numVal, label: `Mo: ${bestKey} (${bestCount}×)` };
  }

  if (values.length === 0) return { val: 0, label: 'N/A' };

  if (agg === 'sum') {
    const s = values.reduce((a, b) => a + b, 0);
    return { val: s, label: `Σ = ${formatNumberWithDecimals(s, decimals)}` };
  }
  if (agg === 'max') {
    const m = arrMax(values);
    return { val: m, label: `Max = ${formatNumberWithDecimals(m, decimals)}` };
  }
  if (agg === 'min') {
    const m = arrMin(values);
    return { val: m, label: `Min = ${formatNumberWithDecimals(m, decimals)}` };
  }
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return { val: mean, label: `μ = ${formatNumberWithDecimals(mean, decimals)}` };
}

/** Column values as coordinates: numeric columns are used directly, text goes through the parser. */
function coordinates(c: ColumnData | null, limit: number): Float64Array {
  if (!c) return new Float64Array(0);
  const out = new Float64Array(c.length);
  const direct = isNumericColumn(c) && state.geoCoordFormat === 'decimal_degrees';
  for (let i = 0; i < c.length; i++) {
    const v = direct ? (c[i] as number) : parseGeoCoordinate(c[i], state.geoCoordFormat) ?? NaN;
    out[i] = Number.isFinite(v) && Math.abs(v) <= limit ? v : NaN;
  }
  return out;
}

interface MapPoints {
  lats: number[];
  lons: number[];
  /** Colour value; null when the record has none. */
  vals: (number | null)[];
  /** Category per point when the colour variable is text. */
  cats: string[] | null;
  sizes: number[];
  labels: string[];
}

function collectPoints(): MapPoints {
  const out: MapPoints = { lats: [], lons: [], vals: [], cats: null, sizes: [], labels: [] };
  const ds = state.dataset;
  if (!ds) {
    // Demonstration points, only when no data are loaded.
    for (const [la, lo, v] of [[45.4781, 9.2270, 21.4], [45.4795, 9.2292, 22.8], [45.4768, 9.2251, 20.9], [45.4810, 9.2315, 24.1], [45.4752, 9.2288, 23.2]]) {
      out.lats.push(la);
      out.lons.push(lo);
      out.vals.push(v);
      out.sizes.push(12);
      out.labels.push(`Demo: <b>${v} °C</b>`);
    }
    return out;
  }
  if (!state.geoLatCol || !state.geoLonCol) applyDatasetMetadata(ds, false);
  const lat = coordinates(getColumn(ds, state.geoLatCol), 90);
  const lon = coordinates(getColumn(ds, state.geoLonCol), 180);
  const color = state.mapColorCol ? getColumn(ds, state.mapColorCol) : null;
  const size = state.mapSizeCol ? getColumn(ds, state.mapSizeCol) : null;
  const n = Math.min(rowCount(ds), lat.length, lon.length);
  const valid: number[] = [];
  for (let i = 0; i < n; i++) {
    // (0, 0) is the usual placeholder of a failed geocoding.
    if (!Number.isNaN(lat[i]) && !Number.isNaN(lon[i]) && !(lat[i] === 0 && lon[i] === 0)) valid.push(i);
  }
  state.mapValidGpsCount = valid.length;
  const numAt = (c: ColumnData, i: number): number | null =>
    isNumericColumn(c) ? (Number.isFinite(c[i]) ? c[i] : null) : parseNumericValue(c[i]);
  const categorical = !!color && !isNumericColumn(color) && isCategorical(color);

  if (state.mapClusterEnabled) {
    const grid = state.mapClusterGridDeg || 0.002;
    const bins = new Map<string, { la: number; lo: number; n: number; nums: number[]; raws: string[] }>();
    for (const i of valid) {
      const key = `${Math.round(lat[i] / grid)}_${Math.round(lon[i] / grid)}`;
      let b = bins.get(key);
      if (!b) bins.set(key, b = { la: 0, lo: 0, n: 0, nums: [], raws: [] });
      b.la += lat[i];
      b.lo += lon[i];
      b.n++;
      if (color) {
        b.raws.push(String(color[i] ?? ''));
        const v = numAt(color, i);
        if (v !== null) b.nums.push(v);
      } else {
        b.raws.push('1');
        b.nums.push(1);
      }
    }
    // The most frequent value of a text variable stays a category.
    const modeOfText = categorical && state.mapClusterAgg === 'mode';
    if (modeOfText) out.cats = [];
    const counts: number[] = [];
    bins.forEach(b => {
      const noNumbers = b.nums.length === 0 && state.mapClusterAgg !== 'count' && state.mapClusterAgg !== 'mode';
      const agg = computeMathematicalAggregation(b.nums, b.raws, state.mapClusterAgg, state.mapDecimals);
      out.lats.push(b.la / b.n);
      out.lons.push(b.lo / b.n);
      out.vals.push(noNumbers ? null : agg.val);
      if (modeOfText) out.cats!.push(mostFrequent(b.raws));
      counts.push(b.n);
      out.labels.push(`<b>Cluster (${b.n} pts)</b><br>${state.mapColorCol || 'N'}: <b>${noNumbers ? t('map_missing') : agg.label}</b>`);
    });
    out.sizes = bubbleSizes(counts, 6, 22);
    state.mapLastClusterCount = out.lats.length;
    state.mapLastSummaryStat = `${state.mapClusterAgg.toUpperCase()} · ${out.lats.length} clusters (${valid.length} pts)`;
    return out;
  }

  if (categorical) out.cats = [];
  const sizeVals: (number | null)[] = [];
  for (const i of valid) {
    const v = color && !categorical ? numAt(color, i) : null;
    out.lats.push(lat[i]);
    out.lons.push(lon[i]);
    out.vals.push(v);
    if (categorical) out.cats!.push(String(color![i] ?? '').trim());
    if (size) sizeVals.push(numAt(size, i));
    const shown = !color ? '' : categorical ? String(color[i] ?? '') : v === null ? t('map_missing') : formatNumberWithDecimals(v, state.mapDecimals);
    out.labels.push(color ? `${state.mapColorCol}: <b>${shown}</b>` : '');
  }
  // Fixed markers get smaller as the points get denser.
  out.sizes = size ? bubbleSizes(sizeVals, 4, 20) : new Array(valid.length).fill(valid.length > 20_000 ? 3 : valid.length > 2_000 ? 5 : 9);
  state.mapLastClusterCount = valid.length;
  state.mapLastSummaryStat = `Raw · ${valid.length.toLocaleString()} GPS pts`;
  return out;
}

function mostFrequent(raws: string[]): string {
  const freq = new Map<string, number>();
  let best = '', bestN = 0;
  for (const r of raws) {
    const k = r.trim();
    if (!k) continue;
    const c = (freq.get(k) ?? 0) + 1;
    freq.set(k, c);
    if (c > bestN) { bestN = c; best = k; }
  }
  return best;
}

export function updateMapChart() {
  const chartEl = document.getElementById('plotly-map-chart');
  if (!chartEl) return;
  // Physical size: the export uses the same pixels, hence the same extent and zoom.
  const pxW = Math.round(state.mapWidthCm * PX_PER_CM);
  const pxH = Math.round(state.mapHeightCm * PX_PER_CM);
  const p = collectPoints();

  const cntEl = document.getElementById('lbl-cluster-count');
  const stEl = document.getElementById('lbl-cluster-stat');
  if (cntEl) cntEl.textContent = (state.mapClusterEnabled ? state.mapLastClusterCount : state.mapValidGpsCount).toLocaleString();
  if (stEl) stEl.textContent = state.mapLastSummaryStat || 'Ready';

  const fs = state.fontSize;
  const black = '#000000';
  const scaleTitle = state.mapColorCol
    ? `${state.mapColorCol}${state.mapClusterEnabled ? ` (${state.mapClusterAgg})` : ''}`
    : 'N';
  const colorbar = {
    title: { text: scaleTitle, side: 'right', font: { size: fs, color: black } },
    thickness: 12, len: 0.92, outlinewidth: 0,
    tickformat: getTickFormat(state.mapDecimals),
    tickfont: { family: 'JetBrains Mono, monospace', size: fs - 1, color: black }
  };
  const colorscale = resolvePlotlyColorscale(state.mapColorscale);
  const pick = <T>(a: T[], idx: number[]) => idx.map(i => a[i]);
  const all = p.lats.map((_, i) => i);
  const base = (idx: number[]) => ({
    type: 'scattermap',
    lat: pick(p.lats, idx), lon: pick(p.lons, idx), text: pick(p.labels, idx),
    hovertemplate: 'Lat %{lat:.5f}, Lon %{lon:.5f}<br>%{text}<extra></extra>'
  });
  const traces: any[] = [];
  const hasColor = !state.dataset || !!state.mapColorCol || state.mapClusterEnabled;

  const hasLegend = !!p.cats && state.mapMode !== 'density';
  const mapW = pxW - (hasLegend || hasColor ? 90 : 12);
  const view = p.lats.length > 0
    ? fitView(p.lats, p.lons, mapW, pxH - 12, { min: arrMin, max: arrMax })
    : { lat: 45.478, lon: 9.227, zoom: 12 };

  if (state.mapMode === 'density') {
    // Without a numeric variable every point weighs 1 (plain point density).
    const idx = p.vals.some(v => v !== null) ? all.filter(i => p.vals[i] !== null) : all;
    const z = idx.map(i => p.vals[i] ?? 1);
    const radius = idx.length > 20_000 ? 8 : 18;
    const weighted = p.vals.some(v => v !== null);
    traces.push({
      ...base(idx), type: 'densitymap', z, radius, colorscale,
      zmin: 0, zmax: densityMax(pick(p.lats, idx), pick(p.lons, idx), z, view.zoom, radius),
      colorbar: { ...colorbar, tickformat: undefined, nticks: 6, title: { ...colorbar.title, text: weighted ? `Density weighted by ${state.mapColorCol}` : 'Point density' } }
    });
  } else {
    if (state.mapMode === 'track') {
      traces.push({ ...base(all), mode: 'lines', line: { width: 2, color: '#059669' }, hoverinfo: 'skip', hovertemplate: undefined, showlegend: false });
    }
    const opacity = p.lats.length > 20_000 ? 0.6 : 0.85;
    if (p.cats) {
      // One trace per category: discrete colours and a legend instead of a colour bar.
      const colors = categoryColors(p.cats);
      const groups = new Map<string, number[]>([...colors.keys()].map(k => [k, []]));
      p.cats.forEach((c, i) => groups.get(c)?.push(i));
      groups.forEach((idx, cat) => {
        if (idx.length > 0) traces.push({ ...base(idx), mode: 'markers', name: cat || t('map_missing'), marker: { size: pick(p.sizes, idx), opacity, color: colors.get(cat) } });
      });
    } else {
      // Records without a value are grey, never drawn as zero.
      const missing = hasColor ? all.filter(i => p.vals[i] === null) : [];
      const withValue = hasColor ? all.filter(i => p.vals[i] !== null) : all;
      if (missing.length > 0) {
        traces.push({ ...base(missing), mode: 'markers', name: t('map_missing'), showlegend: false, marker: { size: pick(p.sizes, missing), opacity: 0.35, color: '#94a3b8' } });
      }
      const values = withValue.map(i => p.vals[i] as number);
      const rng = hasColor ? colorRange(values) : null;
      const bar = rng ? { ...colorbar, title: { ...colorbar.title, text: `${scaleTitle} · 2nd–98th percentile` } } : colorbar;
      traces.push({
        ...base(withValue), mode: 'markers', name: state.mapColorCol || 'GPS', showlegend: false,
        marker: hasColor
          ? { size: pick(p.sizes, withValue), opacity, color: values, cmin: rng?.min, cmax: rng?.max, colorscale, showscale: true, colorbar: bar }
          : { size: pick(p.sizes, withValue), opacity, color: '#059669' }
      });
    }
  }

  const raster = (url: string, attribution: string) => ({
    style: 'white-bg',
    layers: [{ sourcetype: 'raster', source: [url], sourceattribution: attribution, below: 'traces' }]
  });
  const basemap = state.mapBasemap === 'esri-satellite'
    ? raster('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', 'Esri, Maxar, Earthstar Geographics')
    : state.mapBasemap === 'opentopomap'
      ? raster('https://a.tile.opentopomap.org/{z}/{x}/{y}.png', '© OpenStreetMap, SRTM | © OpenTopoMap (CC-BY-SA)')
      : { style: state.mapBasemap };

  const layout: any = {
    width: pxW,
    height: pxH,
    margin: { l: 6, r: 6, t: 6, b: 6 },
    paper_bgcolor: '#ffffff',
    font: { family: state.fontFamily, size: fs, color: black },
    map: { ...basemap, center: { lat: view.lat, lon: view.lon }, zoom: view.zoom },
    showlegend: hasLegend,
    legend: { title: { text: state.mapColorCol, font: { size: fs, color: black } }, font: { size: fs - 1, color: black }, itemsizing: 'constant' }
  };

  showFigure(chartEl, () => ({ traces, layout }));
}
