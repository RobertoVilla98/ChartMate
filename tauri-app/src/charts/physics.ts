import type { Rows } from '../source';
import { buildCarpetPlotFigure, buildThermalComfortFigure, buildDurationCurveFigure, buildCalibrationFigure, buildCompositePlateFigure } from '../scientific_modules';
import { state } from '../core/state';
import { renderPhysicsKpiBar } from '../ui/render_physics';
import { reduceTracesForDisplay } from './decimation';
import { PX_PER_CM, showFigure } from './figure_display';
import { estimateAxisWidth, type FigureMeasure } from './figure_fit';
import { frameFigure } from './figure_frame';

/** Draws a building-physics figure at its physical size, with margins fitted to the labels. */
function show(el: HTMLElement, traces: any[], base: any): void {
  const shown = reduceTracesForDisplay(traces, base.width).map(t => ({ ...t }));
  if (base.width < 400) {
    // Single journal column: the caption replaces the title, and in the comfort chart the limits
    // (same colour as their samples) leave the legend, otherwise no room is left for the plot.
    const [, metrics] = String(base.title?.text ?? '').split('<br>');
    if (metrics) base.title.text = metrics;
    else delete base.title;
    if (state.physicsMode === 'comfort') shown.forEach(t => { if (t.mode === 'lines') t.showlegend = false; });
  }
  // Legend symbols of small markers would be unreadable: a larger sample stands for them.
  for (const t of [...shown]) {
    if (t.mode !== 'markers' || t.showlegend === false || !(t.marker?.size < 5)) continue;
    t.showlegend = false;
    shown.push({ type: 'scatter', mode: 'markers', x: [null], y: [null], name: t.name, marker: { ...t.marker, size: 7, opacity: 0.9 } });
  }
  const legend = shown.filter(t => t.showlegend !== false && t.type !== 'heatmap' && t.type !== 'contour').length > 1 ? 'top' : 'none';
  const twoRows = !!base.xaxis2;
  showFigure(el, (m: FigureMeasure | null) => {
    const layout = structuredClone(base);
    const est = estimateAxisWidth(state.fontSize);
    const left = Math.max(m?.axes.yaxis?.left ?? est, twoRows ? m?.axes.yaxis2?.left ?? est : 0);
    frameFigure(layout, { fontSize: state.fontSize, legend, m, left, right: 0, xAxis: twoRows ? 'xaxis2' : 'xaxis' });
    return { traces: shown, layout };
  });
}

export function updatePhysicsChart() {
  const chartEl = document.getElementById('plotly-physics-chart');
  if (!chartEl || !state.dataset || state.dataset.columns.length === 0) return;

  const pxW = Math.round(state.widthCm * PX_PER_CM);
  const pxH = Math.round(state.heightCm * PX_PER_CM);
  const cols = state.dataset.columns;
  // Column table (typed columns); the text-row view is never built here.
  const rows: Rows = state.dataset;
  const tsCol = state.timestampCol || cols[0] || '';

  let fig: { traces: any[]; layout: any };
  if (state.physicsMode === 'carpet') {
    fig = buildCarpetPlotFigure(cols, rows, tsCol, state.carpetState, state.fontFamily, state.fontSize, pxW, pxH);
  } else if (state.physicsMode === 'comfort') {
    const f = buildThermalComfortFigure(cols, rows, tsCol, state.comfortState, state.fontFamily, state.fontSize, pxW, pxH);
    state.comfortKpi = f.kpi;
    fig = f;
  } else if (state.physicsMode === 'duration') {
    const f = buildDurationCurveFigure(cols, rows, state.durationState, state.fontFamily, state.fontSize, pxW, pxH, state.hasTimestamp ? tsCol : undefined);
    state.durationKpi = f.kpi;
    fig = f;
  } else {
    const f = buildCalibrationFigure(cols, rows, tsCol, state.calibState, state.fontFamily, state.fontSize, pxW, pxH);
    state.calibMetrics = f.metrics;
    fig = f;
  }
  const banner = document.getElementById('physics-kpi-banner');
  if (banner) banner.innerHTML = renderPhysicsKpiBar();
  show(chartEl, fig.traces, fig.layout);
}

export function updateEditorialSuite() {
  const plateEl = document.getElementById('plotly-plate-chart');
  if (!plateEl || !state.dataset || state.dataset.columns.length === 0) return;

  const { traces, layout, layoutFor } = buildCompositePlateFigure(
    state.dataset.columns,
    state.dataset,
    state.timestampCol || state.dataset.columns[0] || '',
    state.editorialState,
    state.fontFamily,
    state.fontSize,
    state.gridFrame,
    {
      carpet: state.carpetState,
      comfort: state.comfortState,
      duration: state.durationState,
      calibration: state.calibState
    }
  );
  const shown = reduceTracesForDisplay(traces, layout.width);
  showFigure(plateEl, m => ({ traces: shown, layout: layoutFor(m) }));
}
