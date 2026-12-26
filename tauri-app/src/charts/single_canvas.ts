import { axisValues, cellText, getColumn, isNumericColumn, numericValues, rowCount, timeOrder } from '../data/table';
import { averageBars, buildAxisStyle, calculatePeakAnnotations, decimateSeries, decimationTarget, MAX_BARS, MAX_PEAK_DAYS, WEBGL_THRESHOLD } from './chart_utils';
import { PX_PER_CM, showFigure } from './figure_display';
import { frameFigure } from './figure_frame';
import { estimateAxisWidth, stackRightAxes, type FigureMeasure } from './figure_fit';
import { state, t } from '../core/state';
import { toISODate } from '../data/loader';

export function updateChart() {
  const chartEl = document.getElementById('plotly-chart');
  if (!chartEl) return;

  // Physical size: the exports use the same pixels, so the preview matches them exactly.
  const pxW = Math.round(state.widthCm * PX_PER_CM);
  const pxH = Math.round(state.heightCm * PX_PER_CM);
  const notes: string[] = [];

  let xVals: any[] = [];
  let traces: any[] = [];
  const annotations: any[] = [];
  const decimatedTraces: string[] = [];
  let drawnPoints = 0;

  if (state.dataset && state.selectedX) {
    const ds = state.dataset;
    // Row selection for the time window, as indices into the typed columns.
    let sel = timeOrder(ds, state.selectedX);
    if (state.timeframeMode !== 'all' && state.hasTimestamp && state.selectedX === state.timestampCol && (state.startDate || state.endDate)) {
      const xc = getColumn(ds, state.selectedX);
      const base = sel;
      sel = [];
      const n = base?.length ?? rowCount(ds);
      for (let k = 0; k < n; k++) {
        const i = base ? base[k] : k;
        const val = toISODate(xc && !isNumericColumn(xc) ? xc[i] : cellText(ds, i, ds.columns.indexOf(state.selectedX)));
        if (val && state.startDate && val < state.startDate) continue;
        if (val && state.endDate && val > state.endDate) continue;
        sel.push(i);
      }
    }

    xVals = axisValues(ds, state.selectedX, sel);

    state.traces.forEach((tr) => {
      const yIdx = state.dataset!.columns.indexOf(tr.column);
      if (yIdx === -1) return;

      const yVals = numericValues(ds, tr.column, sel);
      const decCfg = state.axisScales[tr.axis]?.decimals || 'auto';
      const hoverFmt = decCfg === 'auto' ? '' : `:.${decCfg}f`;

      let pType = 'scatter';
      let pMode: string | undefined = 'lines';
      let pFill: string | undefined = undefined;

      if (tr.chartType === 'line') {
        pType = 'scatter';
        pMode = 'lines';
      } else if (tr.chartType === 'scatter') {
        pType = 'scatter';
        pMode = 'markers';
      } else if (tr.chartType === 'area') {
        pType = 'scatter';
        pMode = 'lines';
        pFill = 'tozeroy';
      } else if (tr.chartType === 'bar') {
        pType = 'bar';
        pMode = undefined;
      }

      // Large series: min-max decimation for lines/areas, WebGL for very large marker clouds.
      let xs: any[] = xVals;
      let ys: (number | null)[] = yVals;
      if (tr.chartType === 'bar' && yVals.length > MAX_BARS) {
        const d = averageBars(xVals, yVals, MAX_BARS);
        xs = d.x;
        ys = d.y;
        notes.push(`${tr.column}: ${t('bars_averaged').replace('{k}', String(d.perBar))}`);
      } else if (state.decimateLargeSeries && (tr.chartType === 'line' || tr.chartType === 'area')) {
        const d = decimateSeries(xVals, yVals, decimationTarget(pxW * 2));
        xs = d.x;
        ys = d.y;
        if (d.decimated) decimatedTraces.push(`${tr.column}: ${ys.length.toLocaleString()} / ${yVals.length.toLocaleString()}`);
      } else if (tr.chartType === 'scatter' && yVals.length > WEBGL_THRESHOLD) {
        pType = 'scattergl';
      }
      drawnPoints += ys.length;

      const traceObj: any = {
        x: xs,
        y: ys,
        name: tr.column,
        yaxis: tr.axis === 'y1' ? 'y' : tr.axis,
        type: pType,
        mode: pMode,
        fill: pFill,
        line: { color: tr.color, width: tr.lineWidth, dash: tr.lineDash },
        marker: { size: 5, color: tr.color },
        hovertemplate: `%{x}<br><b>${tr.column}</b>: %{y${hoverFmt}}<extra></extra>`
      };

      if (tr.chartType === 'bar') {
        traceObj.marker = { color: tr.color, opacity: 0.85 };
        delete traceObj.mode;
        delete traceObj.line;
      }

      traces.push(traceObj);

      if (state.peakMode !== 'none' && yVals.length > 0 && tr.axis === 'y1') {
        const drawn = calculatePeakAnnotations(xVals, yVals, state.peakMode, annotations, 'y', decCfg);
        if (!drawn) notes.push(t('peak_daily_limited').replace('{n}', String(MAX_PEAK_DAYS)));
      }
    });

    if (traces.length === 0) {
      annotations.push({
        text: t('no_traces_msg'),
        xref: 'paper',
        yref: 'paper',
        x: 0.5,
        y: 0.5,
        showarrow: false,
        font: { size: 13, color: '#64748b' }
      });
    } else if (traces.every(tr => !tr.y.some((v: number | null) => v !== null))) {
      annotations.push({
        text: t('no_numeric_msg'), xref: 'paper', yref: 'paper', x: 0.5, y: 0.5,
        showarrow: false, font: { size: 13, color: '#e11d48' }
      });
    }
  } else {
    const steps = 30;
    xVals = Array.from({ length: steps }, (_, i) => `2026-09-01 ${String(i % 24).padStart(2, '0')}:00`);
    const yVals = Array.from({ length: steps }, (_, i) => 21.0 + 4.0 * Math.sin(i / 3));
    traces.push({
      x: xVals,
      y: yVals,
      name: 'Indoor Temperature (°C)',
      type: 'scatter',
      mode: 'lines+markers',
      line: { color: '#000000', width: 2.2 },
      marker: { size: 5, color: '#000000' }
    });
  }

  // Right-hand axes in use, from the plot outwards.
  const axisTitles = { y1: state.y1Title, y2: state.y2Title, y3: state.y3Title, y4: state.y4Title };
  const defaultColors = { y2: '#0284c7', y3: '#d97706', y4: '#7c3aed' };
  const rightAxes = (['y2', 'y3', 'y4'] as const).filter(ax => state.traces.some(tr => tr.axis === ax));
  const shapes: any[] = [];

  if (state.comfortBand) {
    shapes.push({
      type: 'rect',
      xref: 'x domain',
      yref: 'y',
      x0: 0,
      x1: 1,
      y0: state.comfortMin,
      y1: state.comfortMax,
      fillcolor: state.comfortSeason === 'winter' ? 'rgba(5, 150, 105, 0.12)' : 'rgba(217, 119, 6, 0.12)',
      line: { width: 0 },
      layer: 'below'
    });
  }

  const build = (m: FigureMeasure | null) => {
    const layout: any = {
      width: pxW,
      height: pxH,
      paper_bgcolor: '#ffffff',
      plot_bgcolor: '#ffffff',
      font: { family: state.fontFamily, size: state.fontSize, color: '#000000' },
      annotations,
      shapes,
      xaxis: buildAxisStyle(state.xTitle || state.selectedX || 'Time / Parameter', '#000000', undefined, true),
      yaxis: buildAxisStyle(state.y1Title || 'Primary Y1', '#000000', state.axisScales.y1, false)
    };
    // The box frame would run through the first right-hand axis.
    if (rightAxes.length > 0) layout.yaxis.mirror = false;

    // Right-hand axes stand side by side outside the plot area, each as wide as its own labels.
    const est = estimateAxisWidth(state.fontSize);
    const widths = rightAxes.map(ax => m?.axes[`yaxis${ax[1]}`]?.right || est);
    const { shifts, total } = stackRightAxes(widths);
    rightAxes.forEach(ax => {
      // One series on the axis: the axis takes its colour.
      const own = state.traces.filter(tr => tr.axis === ax);
      const color = own.length === 1 ? own[0].color : defaultColors[ax];
      layout[`yaxis${ax[1]}`] = {
        ...buildAxisStyle(axisTitles[ax] || own[0].column, color, state.axisScales[ax], false),
        overlaying: 'y',
        side: 'right',
        anchor: 'free',
        showgrid: false,
        minor: { showgrid: false },
        zeroline: false,
        mirror: false
      };
    });
    const { plotW, areaW } = frameFigure(layout, {
      fontSize: state.fontSize, legend: state.legendPos, m,
      left: m?.axes.yaxis?.left || est, right: total
    });
    rightAxes.forEach((ax, i) => { layout[`yaxis${ax[1]}`].position = Math.min(1, (plotW + shifts[i]) / areaW); });
    return { traces, layout };
  };

  // Shown in the interface, never drawn into the exported figure.
  state.decimationInfo = decimatedTraces.length > 0 ? decimatedTraces.join(' · ') : '';
  const t0 = performance.now();
  showFigure(chartEl, build).then(() => {
    state.renderTiming = { renderMs: performance.now() - t0, points: drawnPoints };
    const el = document.getElementById('render-timing');
    if (el) {
      el.textContent = `${t('render_time_label')} ${state.renderTiming.renderMs.toFixed(0)} ms · ${drawnPoints.toLocaleString()} pts` +
        (state.decimationInfo ? ` · ${t('decimation_label')} ${state.decimationInfo}` : '') +
        notes.map(n => ` · ${n}`).join('');
    }
  });
}
