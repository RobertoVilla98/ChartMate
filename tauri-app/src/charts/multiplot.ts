import { axisValues, numericValues, timeOrder } from '../data/table';
import { averageBars, buildAxisStyle, decimateSeries, decimationTarget, MAX_BARS, WEBGL_THRESHOLD } from './chart_utils';
import { ensurePanelNormalized, getMultiPlotDimensions, getPanelLetter } from '../core/panels';
import { DEFAULT_PALETTE, state } from '../core/state';
import type { AxisScaleConfig } from '../core/types';
import { PX_PER_CM, showFigure } from './figure_display';
import { EDGE, estimateAxisHeight, estimateAxisWidth, gridDomains, wrapText, type FigureMeasure } from './figure_fit';

const axisKey = (letter: 'x' | 'y', i: number) => `${letter}axis${i === 0 ? '' : i + 1}`;
const axisRef = (letter: 'x' | 'y', i: number) => `${letter}${i === 0 ? '' : i + 1}`;
/** The secondary axis of panel i gets a number that no primary axis uses (up to 25 panels). */
const y2Number = (i: number) => i + 30;

function buildTraces(count: number, cols: number, pxW: number): any[] {
  const ds = state.dataset;
  let xVals: any[] = [];
  const order = ds ? timeOrder(ds, state.selectedX) : undefined;
  if (ds && state.selectedX && ds.columns.includes(state.selectedX)) xVals = axisValues(ds, state.selectedX, order);
  if (xVals.length === 0) xVals = Array.from({ length: 24 }, (_, i) => `2026-09-01 ${String(i).padStart(2, '0')}:00`);

  const traces: any[] = [];
  for (let i = 0; i < count; i++) {
    const letter = getPanelLetter(i);
    const pCfg = ensurePanelNormalized(i);
    const common = { xaxis: axisRef('x', i), legend: state.mpLegendMode === 'per_panel' && i > 0 ? `legend${i + 1}` : 'legend' };

    if (!ds) {
      // Demonstration curve, only when no data are loaded.
      traces.push({
        ...common, x: xVals, y: xVals.map((_, k) => 20 + (i + 1) * 2 * Math.sin((k + i * 3) / 3)),
        name: `${letter} Demo`, yaxis: axisRef('y', i), type: 'scatter', mode: 'lines',
        line: { color: DEFAULT_PALETTE[i % DEFAULT_PALETTE.length], width: 1.8 }
      });
      continue;
    }

    const drawable = pCfg.traces.filter(tr => ds.columns.includes(tr.column));
    if (drawable.length === 0) {
      // Keeps the empty panel's axes visible without inventing data.
      traces.push({ ...common, x: [xVals[0]], y: [null], yaxis: axisRef('y', i), type: 'scatter', mode: 'lines', showlegend: false, hoverinfo: 'skip' });
    }
    for (const tr of drawable) {
      const yVals = numericValues(ds, tr.column, order);
      const decCfg = pCfg.y1Decimals || 'auto';
      const hoverFmt = decCfg === 'auto' || tr.axis === 'y2' ? '' : `:.${decCfg}f`;
      const isLine = tr.chartType === 'line' || tr.chartType === 'area';
      // Large series: averaged bars, min-max decimation for lines (per panel width), WebGL markers.
      const d = tr.chartType === 'bar'
        ? averageBars(xVals, yVals, MAX_BARS)
        : state.decimateLargeSeries && isLine
          ? decimateSeries(xVals, yVals, decimationTarget((pxW * 2) / Math.max(1, cols)))
          : { x: xVals, y: yVals };
      const useGl = tr.chartType === 'scatter' && yVals.length > WEBGL_THRESHOLD;
      traces.push({
        ...common,
        x: d.x,
        y: d.y,
        name: state.mpLegendMode === 'per_panel' ? tr.column : `${letter} ${tr.column}`,
        yaxis: tr.axis === 'y2' ? `y${y2Number(i)}` : axisRef('y', i),
        type: tr.chartType === 'bar' ? 'bar' : (useGl ? 'scattergl' : 'scatter'),
        mode: tr.chartType === 'scatter' ? 'markers' : (tr.chartType === 'bar' ? undefined : 'lines'),
        fill: tr.chartType === 'area' ? 'tozeroy' : undefined,
        line: { color: tr.color, width: tr.lineWidth || 1.8, dash: tr.lineDash || 'solid' },
        marker: { color: tr.color, size: 4 },
        hovertemplate: `%{x}<br><b>${tr.column}</b>: %{y${hoverFmt}}<extra></extra>`
      });
    }
  }
  return traces;
}

export function updateMultiPlotChart() {
  const chartEl = document.getElementById('plotly-multi-chart');
  if (!chartEl) return;

  // Physical size: the exports use the same pixels, so the preview matches them exactly.
  const pxW = Math.round(state.mpWidthCm * PX_PER_CM);
  const pxH = Math.round(state.mpHeightCm * PX_PER_CM);
  const { rows, cols, count } = getMultiPlotDimensions();
  const traces = buildTraces(count, cols, pxW);
  const fs = state.fontSize;
  const black = '#000000';

  // Panels whose legend turned out wider than the panel. Kept between passes: a stacked legend is
  // narrow again, and must not go back to one row.
  const stackedPanels = new Set<number>();
  const build = (m: FigureMeasure | null) => {
    const layout: any = {
      width: pxW,
      height: pxH,
      paper_bgcolor: '#ffffff',
      plot_bgcolor: '#ffffff',
      font: { family: state.fontFamily, size: fs, color: black },
      showlegend: state.mpLegendMode !== 'none'
    };
    const annotations: any[] = [];
    const cell = (i: number) => ({ r: Math.floor(i / cols), c: i % cols });
    const panels = Array.from({ length: count }, (_, i) => ensurePanelNormalized(i));
    const hasY2 = panels.map(p => p.traces.some(tr => tr.axis === 'y2' && (!state.dataset || state.dataset.columns.includes(tr.column))));

    // ---- space needed around each panel (measured in the second pass)
    const est = estimateAxisWidth(fs);
    const leftOf = (i: number) => m?.axes[axisKey('y', i)]?.left ?? est;
    const rightOf = (i: number) => (hasY2[i] ? m?.axes[`yaxis${y2Number(i)}`]?.right ?? est : 0);
    const bottomOf = (i: number) => m?.axes[axisKey('x', i)]?.bottom ?? (cell(i).r === rows - 1 ? estimateAxisHeight(fs) : state.mpShareX ? 4 : fs * 2.6);
    const maxOver = (f: (i: number) => number, keep: (i: number) => boolean) => {
      let v = 0;
      for (let i = 0; i < count; i++) if (keep(i)) v = Math.max(v, f(i));
      return v;
    };

    const letterH = state.mpAutoLettering && state.mpLetterPos === 'outside_top' ? (fs + 2) * 1.35 : 0;
    const letterW = state.mpAutoLettering && state.mpLetterPos === 'outside_side' ? (fs + 2) * 1.9 : 0;
    const legId = (i: number) => (i === 0 ? 'legend' : `legend${i + 1}`);
    const legFont = { family: state.fontFamily, size: Math.max(6, fs - 2), color: black };
    const perPanel = state.mpLegendMode === 'per_panel';

    const left = maxOver(leftOf, i => cell(i).c === 0) + letterW + EDGE + (state.mpMacroY ? (fs + 2) * 1.6 : 0);
    const right = Math.max(maxOver(rightOf, i => cell(i).c === cols - 1) + EDGE, fs * 1.8);
    const hGap = maxOver(leftOf, i => cell(i).c > 0) + maxOver(rightOf, i => cell(i).c < cols - 1) + letterW + 12;
    const plotW = Math.max(40, pxW - left - right);
    const xDom = gridDomains(cols, plotW, hGap);
    const panelW = (xDom[0][1] - xDom[0][0]) * plotW;

    // A legend wider than its panel is stacked vertically instead of running into the next panel.
    const measuredStacked = new Set(stackedPanels);
    panels.forEach((_, i) => {
      const w = m?.legends[legId(i)]?.w ?? 0;
      if (perPanel && w > panelW - (letterH ? fs * 2.4 : 0)) stackedPanels.add(i);
    });
    const stacked = panels.map((_, i) => stackedPanels.has(i));
    const legendH = (i: number) => {
      if (!perPanel) return 0;
      const n = panels[i].traces.length;
      return stacked[i] && !measuredStacked.has(i) ? n * (legFont.size * 1.45) + 6 : m?.legends[legId(i)]?.h ?? legFont.size * 2;
    };
    const topOf = (i: number) => Math.max(letterH, legendH(i)) + 4;

    const global = m?.legends.legend?.h ?? fs * 2;
    const macroXH = state.mpMacroX ? (fs + 2) * 1.6 : 0;
    const top = maxOver(topOf, i => cell(i).r === 0) + EDGE + macroXH + (state.mpLegendMode === 'global_top' ? global : 0);
    const bottom = maxOver(bottomOf, i => cell(i).r === rows - 1) + EDGE + (state.mpLegendMode === 'global_bottom' ? global + 4 : 0);
    const vGap = maxOver(bottomOf, i => cell(i).r < rows - 1) + maxOver(topOf, i => cell(i).r > 0) + 6;
    const plotH = Math.max(40, pxH - top - bottom);
    const yDom = gridDomains(rows, plotH, vGap).reverse();
    const panelH = (yDom[0][1] - yDom[0][0]) * plotH;
    layout.margin = { l: Math.ceil(left), r: Math.ceil(right), t: Math.ceil(top), b: Math.ceil(bottom), pad: 0 };

    // ---- global legend
    const gFont = { size: Math.max(6, fs - 1), color: black };
    if (state.mpLegendMode === 'global_top') {
      layout.legend = { orientation: 'h', xref: 'container', x: 0.5, xanchor: 'center', yref: 'container', y: 1 - (EDGE + macroXH) / pxH, yanchor: 'top', font: gFont };
    } else if (state.mpLegendMode === 'global_bottom') {
      layout.legend = { orientation: 'h', xref: 'container', x: 0.5, xanchor: 'center', yref: 'container', y: EDGE / pxH, yanchor: 'bottom', font: gFont };
    }

    panels.forEach((pCfg, i) => {
      const { r, c } = cell(i);
      const [x0, x1] = xDom[c];
      const [y0, y1] = yDom[r];
      const isBottomRow = r === rows - 1;
      const letter = getPanelLetter(i);
      const y1Trace = pCfg.traces.find(tr => tr.axis !== 'y2');
      const scale: AxisScaleConfig = {
        title: pCfg.yTitle || y1Trace?.column || `Panel ${letter}`,
        min: pCfg.y1Min,
        max: pCfg.y1Max,
        decimals: pCfg.y1Decimals || 'auto',
        majorStep: pCfg.y1MajorStep,
        minorStep: pCfg.y1MinorStep
      };

      layout[axisKey('x', i)] = {
        ...buildAxisStyle(isBottomRow ? (state.xTitle || state.selectedX || 'Time') : '', black, undefined, true),
        domain: [x0, x1],
        anchor: axisRef('y', i),
        showticklabels: !(state.mpShareX && !isBottomRow),
        nticks: Math.max(2, Math.round(panelW / (fs * 6))),
        ...(state.mpShareX && i > 0 ? { matches: 'x' } : {})
      };
      layout[axisKey('y', i)] = {
        ...buildAxisStyle(wrapText(scale.title, panelH + fs, fs), black, scale, false),
        domain: [y0, y1],
        anchor: axisRef('x', i),
        ...(hasY2[i] ? { mirror: false } : {}),
        ...(state.mpShareY && c > 0 ? { matches: axisRef('y', r * cols) } : {})
      };

      if (hasY2[i]) {
        const own = pCfg.traces.filter(tr => tr.axis === 'y2');
        layout[`yaxis${y2Number(i)}`] = {
          ...buildAxisStyle(wrapText(pCfg.y2Title || own[0].column, panelH + fs, fs), own[0].color || '#0284c7', undefined, false),
          domain: [y0, y1],
          anchor: axisRef('x', i),
          overlaying: axisRef('y', i),
          side: 'right',
          tickmode: 'auto',
          showgrid: false,
          zeroline: false,
          mirror: false
        };
      }

      if (perPanel) {
        layout[legId(i)] = {
          x: x1, xanchor: 'right', y: y1 + 2 / plotH, yanchor: 'bottom',
          orientation: stacked[i] ? 'v' : 'h', bgcolor: 'rgba(255,255,255,0)', font: legFont
        };
      }

      if (state.mpAutoLettering) {
        const pos = state.mpLetterPos === 'outside_side'
          ? { x: x0, y: y1, xanchor: 'right', yanchor: 'top', xshift: -leftOf(i) - 2 }
          : state.mpLetterPos === 'inside'
            ? { x: x0, y: y1, xanchor: 'left', yanchor: 'top', xshift: 5, yshift: -4, bgcolor: 'rgba(255,255,255,0.8)' }
            : { x: x0, y: y1, xanchor: 'left', yanchor: 'bottom', yshift: 2 };
        annotations.push({
          text: `<b>${letter}</b>`, xref: 'paper', yref: 'paper', showarrow: false, borderpad: 0,
          font: { family: state.fontFamily, size: fs + 2, color: black }, ...pos
        });
      }
    });

    // ---- outer labels of the matrix
    const macroFont = { family: state.fontFamily, size: fs + 2, color: black };
    if (state.mpMacroX) {
      annotations.push({ text: `<b>${state.mpMacroX}</b>`, xref: 'paper', yref: 'paper', x: 0.5, y: 1, xanchor: 'center', yanchor: 'top', yshift: Math.ceil(top) - EDGE, showarrow: false, borderpad: 0, font: macroFont });
    }
    if (state.mpMacroY) {
      annotations.push({ text: `<b>${state.mpMacroY}</b>`, xref: 'paper', yref: 'paper', x: 0, y: 0.5, xanchor: 'left', yanchor: 'middle', xshift: -Math.ceil(left) + EDGE, textangle: -90, showarrow: false, borderpad: 0, font: macroFont });
    }
    layout.annotations = annotations;
    return { traces, layout };
  };

  showFigure(chartEl, build);
}
