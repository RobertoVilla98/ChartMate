// Tests for the figure layout, map helpers, column roles, axis titles and export metadata.
// Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gridDomains, previewScale, sameMeasure, stackRightAxes, wrapText } from '../src/charts/figure_fit.ts';
import { bubbleSizes, categoryColors, clusterCell, colorRange, densityMax, fitView, isCategorical } from '../src/charts/map_utils.ts';
import { withPngDpi } from '../src/charts/png_dpi.ts';
import { standardizeFontsFor, toWinAnsi } from '../src/charts/export_fonts.ts';
import { followSeries } from '../src/core/axis_titles.ts';
import { detectColumnRoles, suggestUnit } from '../src/data/column_roles.ts';
import { buildCarpetPlotFigure, buildThermalComfortFigure, escapeLatex, spanRange } from '../src/scientific_modules.ts';

// ---------------------------------------------------------------- layout
test('right-hand axes never overlap: each starts after the previous one plus the gap', () => {
  const { shifts, total } = stackRightAxes([40, 55, 30], 10);
  assert.deepEqual(shifts, [0, 50, 115]);
  assert.equal(total, 145);
  assert.deepEqual(stackRightAxes([]), { shifts: [], total: 0 });
});

test('grid cells are ordered, equal and separated by the requested gap', () => {
  const d = gridDomains(3, 300, 30);
  assert.equal(d.length, 3);
  for (let i = 1; i < 3; i++) assert.ok(Math.abs((d[i][0] - d[i - 1][1]) * 300 - 30) < 1e-6);
  assert.ok(Math.abs(d[2][1] - 1) < 1e-9);
  // Gaps larger than the figure leave room for the cells.
  assert.ok(gridDomains(5, 100, 500).every(([a, b]) => b > a));
});

test('long titles are wrapped at spaces, underscores and capitals without losing characters', () => {
  const flat = (s: string) => s.replace(/<br>/g, ' ');
  assert.equal(flat(wrapText('Indoor operative temperature [°C]', 90, 10)), 'Indoor operative temperature [°C]');
  assert.ok(wrapText('Indoor operative temperature [°C]', 90, 10).includes('<br>'));
  const name = wrapText('Room1_North_RelativeHumidity', 90, 10);
  assert.ok(name.includes('<br>'));
  assert.equal(name.replace(/<br>/g, ''), 'Room1_North_RelativeHumidity');
  assert.equal(wrapText('T<sub>rm</sub> [°C]', 500, 10), 'T<sub>rm</sub> [°C]');
});

test('layout passes stop when the measures agree within 2 px', () => {
  const m = (w: number) => ({ axes: { yaxis: { left: w, right: 0, top: 0, bottom: 0 } }, legends: {} });
  assert.ok(sameMeasure(m(40), m(41.5)));
  assert.ok(!sameMeasure(m(40), m(44)));
  assert.equal(previewScale(0, 10, 10, 10), 1);
  assert.equal(previewScale(400, 200, 800, 300), 1.5);
});

// ---------------------------------------------------------------- maps
test('categorical columns are recognised and energy classes are ordered from best to worst', () => {
  assert.ok(isCategorical(['A1', 'G', 'F', '']));
  assert.ok(!isCategorical(['1', '2', '3']));
  assert.ok(!isCategorical(Array.from({ length: 40 }, (_, i) => `name ${i}`)));
  assert.deepEqual([...categoryColors(['G', 'A1', '', 'B', 'A4']).keys()], ['A4', 'A1', 'B', 'G', '']);
});

test('colour range ignores outliers, and is left alone when there are none', () => {
  const v = Array.from({ length: 1000 }, (_, i) => i / 10);
  assert.equal(colorRange(v), null);
  const r = colorRange([...v, 1e6])!;
  assert.ok(r.max < 101 && r.min >= 0);
  assert.equal(colorRange([1, 2, 1e9]), null);
});

test('bubble area grows with the value; missing values get the smallest marker', () => {
  const s = bubbleSizes([0, 50, 100, null], 4, 20);
  assert.equal(s[0], 4);
  assert.equal(s[2], 20);
  assert.equal(s[3], 4);
  assert.ok(Math.abs(s[1] ** 2 - (4 ** 2 + 20 ** 2) / 2) < 1e-6);
});

test('density scale rises with crowding and stays positive', () => {
  const at = (n: number) => densityMax(Array(n).fill(45.46), Array(n).fill(9.19), Array(n).fill(1), 11, 18);
  assert.ok(at(100) > at(10));
  assert.ok(Math.abs(at(1000) - 279) < 1e-6);
  assert.equal(densityMax([], [], [], 11, 18), 1);
});

test('the map view contains the points and ignores a few wrong coordinates', () => {
  const ext = { min: (a: number[]) => Math.min(...a), max: (a: number[]) => Math.max(...a) };
  const lat = Array.from({ length: 999 }, (_, i) => 45.4 + (i % 100) / 1000);
  const lon = Array.from({ length: 999 }, (_, i) => 9.1 + (i % 100) / 1000);
  const v = fitView([...lat, 0], [...lon, 0], 600, 400, ext);
  assert.ok(Math.abs(v.lat - 45.45) < 0.01 && Math.abs(v.lon - 9.15) < 0.01);
  assert.ok(v.zoom > 9);
});

// ---------------------------------------------------------------- columns and titles
test('default columns: indoor, outdoor, humidity and the measured/simulated pair', () => {
  const cols = ['id', 'lat', 'Supply_WaterTemperature', 'Room1_North_AirTemperature', 'Room1_North_RelativeHumidity', 'Outdoor_AirTemperature', 'power_kw', 'sim_power_kw', 'note'];
  const r = detectColumnRoles(cols, c => c !== 'note', ['lat']);
  assert.equal(r.indoorTemp, 'Room1_North_AirTemperature');
  assert.equal(r.outdoorTemp, 'Outdoor_AirTemperature');
  assert.equal(r.rh, 'Room1_North_RelativeHumidity');
  assert.equal(r.measured, 'power_kw');
  assert.equal(r.simulated, 'sim_power_kw');
  assert.ok(!r.series.includes('id') && !r.series.includes('lat') && !r.series.includes('note'));
  assert.deepEqual(suggestUnit('Room1_North_CO2'), { unit: 'ppm', threshold: 1000 });
  assert.equal(suggestUnit('Outdoor_AirTemperature').threshold, null);
});

test('automatic axis titles follow the series, typed titles are kept', () => {
  const cols = ['temp', 'rh', 'co2'];
  assert.equal(followSeries('temp', ['rh'], cols), 'rh');
  assert.equal(followSeries('temp', ['rh', 'temp'], cols), 'temp');
  assert.equal(followSeries('Temperature [°C]', ['rh'], cols), 'Temperature [°C]');
  assert.equal(followSeries('temp', [], cols), '');
  assert.equal(followSeries('Panel (a)', ['co2'], cols), 'co2');
});

// ---------------------------------------------------------------- export
test('PNG files carry the resolution in a valid pHYs chunk', () => {
  // Signature, IHDR (13 bytes of data) and IEND of a 1 × 1 image.
  const png = Uint8Array.from(Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108000000003a7e9b550000000049454e44ae426082', 'hex'));
  const out = withPngDpi(png, 300);
  assert.equal(out.length, png.length + 21);
  const v = new DataView(out.buffer);
  assert.equal(v.getUint32(33), 9);
  assert.equal(String.fromCharCode(...out.subarray(37, 41)), 'pHYs');
  assert.equal(v.getUint32(41), 11811); // 300 / 0.0254
  assert.equal(out[49], 1);
  assert.equal(v.getUint32(50), 0x78a53f76); // CRC of this chunk, as written by Pillow
  assert.deepEqual([...out.subarray(54)], [...png.subarray(33)]);
});

test('PDF text only uses characters of the standard fonts', () => {
  assert.equal(toWinAnsi('−5 ≤ Δ'), '–5 &lt;= Delta ');
  assert.equal(toWinAnsi('°C · ±'), '°C · ±');
  assert.ok(standardizeFontsFor('<text style="font-family: Outfit">−1</text>', 'pdf', 'Outfit, sans-serif').includes('–1'));
  assert.ok(standardizeFontsFor('<text style="font-family: Outfit">−1</text>', 'svg', 'Outfit, sans-serif').includes('−1'));
});

test('PDF subscripts keep a readable size and semi-bold becomes bold', () => {
  const svg = '<text style="font-family: Outfit; font-size: 10px; font-weight: 600">T\u200b<tspan style="font-size:70%" dy="0.3em">rm</tspan></text>';
  const out = standardizeFontsFor(svg, 'pdf', 'Outfit, sans-serif');
  assert.ok(out.includes('font-size: 7.00px') && out.includes('font-weight: bold') && out.includes('font-family: helvetica'));
  assert.ok(!out.includes('\u200b'));
});

test('LaTeX special characters in names are escaped', () => {
  assert.equal(escapeLatex('power_kw & 5%'), 'power\\_kw \\& 5\\%');
});

// ---------------------------------------------------------------- physics
test('one faulty reading in a long series does not set the axis range', () => {
  const v = Array.from({ length: 5000 }, (_, i) => 20 + (i % 50) / 10);
  assert.deepEqual(spanRange([...v, -45], 18, 26), [18, 26]);
  // Short series keep every point.
  assert.ok(spanRange([20, 21, -45], 18, 26)[0] <= -45);
});

const pad = (n: number) => String(n).padStart(2, '0');
const stamp = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ':00';

test('carpet plot keeps the days without data as empty columns', () => {
  const rows: string[][] = [];
  for (const day of [5, 6, 9]) for (let h = 0; h < 24; h++) rows.push([`2026-01-${pad(day)} ${pad(h)}:00:00`, String(h)]);
  const fig: any = buildCarpetPlotFigure(['ts', 'v'], rows, 'ts',
    { variableCol: 'v', aggMethod: 'mean', dayFilter: 'all', colorscale: 'Viridis', showContours: false, contourStep: null, zMin: null, zMax: null, decimals: 'auto' },
    'Arial', 10, 480, 300);
  const heat = fig.traces.find((t: any) => t.type === 'heatmap' || t.type === 'contour');
  assert.equal(heat.x.length, 5);
  assert.ok(heat.z.every((r: any[]) => r[2] === null && r[3] === null && r[0] !== null));
});

test('comfort hours do not depend on the sampling step', () => {
  const run = (stepMin: number) => {
    const n = (20 * 24 * 60) / stepMin;
    const rows = Array.from({ length: n }, (_, i) => [stamp(Date.UTC(2026, 5, 1) + i * stepMin * 60_000), '25', '20', '50']);
    return buildThermalComfortFigure(['ts', 'ti', 'to', 'rh'], rows, 'ts',
      { normMode: 'en16798', indoorTempCol: 'ti', outdoorTempCol: 'to', rhCol: 'rh', computeRunningMean: true, alpha: 0.8 }, 'Arial', 10, 640, 400).kpi;
  };
  const hourly = run(60), tenMin = run(10);
  assert.ok(hourly.totalHours > 0);
  assert.equal(hourly.totalHours, tenMin.totalHours);
  assert.equal(hourly.cat1Hours, tenMin.cat1Hours);
});

test('the default cluster cell follows the extent of the points', () => {
  const span = (d: number) => Array.from({ length: 1000 }, (_, i) => 45 + (d * i) / 999);
  assert.equal(clusterCell(span(0.004)), 0.0005);
  assert.equal(clusterCell(span(0.15)), 0.02);
  assert.equal(clusterCell(span(8)), 0.1);
  assert.equal(clusterCell([...span(0.004), 60, 0]), 0.0005, 'a stray point does not count');
  assert.equal(clusterCell([]), 0.002);
});
