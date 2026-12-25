import { EDGE, estimateAxisHeight, wrapText, type FigureMeasure } from './figure_fit.ts';

export type LegendPos = 'top' | 'right' | 'bottom' | 'inside' | 'none';

/**
 * Places title, legend and margins of a single-plot figure from measured sizes (pure). Title and
 * legend get their own rows above the plot, so they never cover each other or the data.
 */
export function frameFigure(layout: any, opt: {
  fontSize: number;
  legend: LegendPos;
  m: FigureMeasure | null;
  /** Width of the axes on the left and right side, px. */
  left: number;
  right: number;
  /** Id of the bottom x axis. */
  xAxis?: string;
}): { plotW: number; areaW: number } {
  const { fontSize, m, legend } = opt;
  const W = layout.width, H = layout.height;
  let titleH = 0;
  if (layout.title?.text) {
    layout.title.text = wrapText(layout.title.text, W - 2 * EDGE, fontSize + 2);
    titleH = Math.round((fontSize + 2) * 1.32 * layout.title.text.split('<br>').length) + 4;
  }
  const leg = m?.legends.legend ?? { w: legend === 'right' ? 110 : W * 0.5, h: fontSize * 1.8 };
  const xH = Math.max(m?.axes[opt.xAxis ?? 'xaxis']?.bottom ?? estimateAxisHeight(fontSize), fontSize * 2);
  const margin = { l: Math.ceil(opt.left + EDGE), r: EDGE, t: titleH + EDGE + Math.ceil(fontSize * 0.7), b: Math.ceil(xH + EDGE), pad: 0 };
  const font = { size: Math.max(6, fontSize - 1), color: '#000000' };
  layout.showlegend = legend !== 'none';
  if (legend === 'top') {
    layout.legend = { orientation: 'h', font, xref: 'container', x: 0.5, xanchor: 'center', yref: 'container', y: 1 - (EDGE + titleH) / H, yanchor: 'top' };
    margin.t += Math.ceil(leg.h);
  } else if (legend === 'bottom') {
    layout.legend = { orientation: 'h', font, xref: 'container', x: 0.5, xanchor: 'center', yref: 'container', y: EDGE / H, yanchor: 'bottom' };
    margin.b += Math.ceil(leg.h + 4);
  } else if (legend === 'right') {
    layout.legend = { orientation: 'v', font, xref: 'container', x: 1 - EDGE / W, xanchor: 'right', yref: 'paper', y: 1, yanchor: 'top' };
    margin.r += Math.ceil(leg.w + 8);
  } else if (legend === 'inside') {
    layout.legend = { orientation: 'v', font, x: 0.98, y: 0.98, xanchor: 'right', yanchor: 'top', bgcolor: 'rgba(255,255,255,0.85)', bordercolor: '#cbd5e1', borderwidth: 1 };
  }
  // Axis titles longer than their axis are broken into lines instead of running over the edge.
  const plotH = Math.max(40, H - margin.t - margin.b);
  for (const key of Object.keys(layout)) {
    const title = /^[xy]axis\d*$/.test(key) ? layout[key]?.title : null;
    if (!title?.text) continue;
    const dom = layout[key].domain ?? [0, 1];
    const len = key[0] === 'y' ? plotH * (dom[1] - dom[0]) + fontSize * 2 : W - margin.l - margin.r;
    title.text = wrapText(title.text, Math.max(len, fontSize * 6), fontSize);
  }
  // The right-hand axes live inside the plot area, next to the (narrower) x domain: `position` can
  // then place each of them exactly.
  // The last x tick label may stick out of the plot by half its width.
  if (opt.right === 0) margin.r = Math.max(margin.r, Math.round(fontSize * 1.8));
  layout.margin = margin;
  if (titleH) {
    // Drawn as an annotation: Plotly anchors a multi-line title by its first line and cuts it.
    layout.annotations = [...(layout.annotations ?? []), {
      text: layout.title.text, font: { ...layout.title.font }, showarrow: false, align: 'left', borderpad: 0,
      xref: 'paper', yref: 'paper', x: 0, y: 1, xanchor: 'left', yanchor: 'top',
      xshift: EDGE - margin.l, yshift: margin.t - EDGE
    }];
    delete layout.title;
  }
  const areaW = Math.max(40, W - margin.l - margin.r);
  const plotW = Math.max(20, areaW - Math.ceil(opt.right));
  if (legend === 'inside') layout.legend.x = (plotW / areaW) * 0.98;
  const x = layout[opt.xAxis ?? 'xaxis'];
  if (x) {
    x.domain = [0, plotW / areaW];
    x.nticks = Math.max(2, Math.round(plotW / (fontSize * 6)));
  }
  return { plotW, areaW };
}
