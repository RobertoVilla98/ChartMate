// @ts-ignore
import Plotly from 'plotly.js-dist-min';
import { previewScale, sameMeasure, type AxisExtent, type FigureMeasure } from './figure_fit';
import { lightenMarkers } from './decimation';

/** CSS pixels per centimetre (96 px/in). */
export const PX_PER_CM = 96 / 2.54;

export interface Figure { traces: any[]; layout: any }
export type FigureBuilder = (m: FigureMeasure | null) => Figure;

/** Drawing generation per element: a newer call cancels the second pass of an older one. */
const generation = new WeakMap<HTMLElement, number>();

/**
 * Draws a figure at its physical size (the same pixels used by the SVG, PDF and PNG exports) and
 * scales it on screen to fill the viewport, so that the preview is exactly what is exported.
 */
export async function showFigure(el: HTMLElement, build: FigureBuilder): Promise<void> {
  const gen = (generation.get(el) ?? 0) + 1;
  generation.set(el, gen);
  const cfg = { responsive: false, displayModeBar: false };
  const first = build(null);
  // Long marker traces are slow to redraw: the layout is found on their extremes, then they are
  // drawn once.
  const { full, outline } = lightenMarkers(first.traces, first.layout);
  applyPreviewScale(el, first.layout.width, first.layout.height);
  await Plotly.newPlot(el, outline ?? full, first.layout, cfg);
  const current = () => generation.get(el) === gen && el.isConnected;
  if (!current()) return;
  // Web fonts change the text width: measure only once they are loaded.
  await document.fonts?.ready;
  // Usually one refinement is enough; a second one runs when the new layout changed the text (a
  // legend that wraps, tick labels with one digit more).
  let measured = measureFigure(el);
  let layout = first.layout;
  for (let pass = 0; pass < 3; pass++) {
    layout = build(measured).layout;
    // Trace arrays are the same as in the first pass: only the layout changes.
    await Plotly.relayout(el, layout);
    if (!current()) return;
    const next = measureFigure(el);
    if (sameMeasure(measured, next)) break;
    measured = next;
  }
  if (outline) await Plotly.react(el, full, layout, cfg);
}

/** Scales the drawn element; the negative margins make it occupy its scaled size in the page. */
export function applyPreviewScale(el: HTMLElement, w: number, h: number): void {
  const host = el.closest<HTMLElement>('.chart-viewport, .plate-viewport');
  if (!host) return;
  const cs = getComputedStyle(host);
  const availW = host.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const isPlate = host.classList.contains('plate-viewport');
  const availH = isPlate ? Infinity : host.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - 24;
  const s = previewScale(w, h, availW, isPlate ? h * 1.6 : availH);
  el.dataset.figW = String(w);
  el.dataset.figH = String(h);
  Object.assign(el.style, {
    width: `${w}px`, height: `${h}px`, flex: 'none',
    transformOrigin: '0 0', transform: `scale(${s})`,
    marginRight: `${w * (s - 1)}px`, marginBottom: `${h * (s - 1)}px`
  });
}

window.addEventListener('resize', () => {
  document.querySelectorAll<HTMLElement>('.plot-wrapper[data-fig-w]').forEach(el => {
    applyPreviewScale(el, Number(el.dataset.figW), Number(el.dataset.figH));
  });
});

/** Reads the drawn size of axis labels, axis titles and legends, in figure pixels. */
export function measureFigure(gd: any): FigureMeasure {
  const out: FigureMeasure = { axes: {}, legends: {} };
  const fl = gd._fullLayout;
  const root = gd.getBoundingClientRect();
  const s = root.width / fl.width || 1;
  const rel = (e: Element) => {
    const r = e.getBoundingClientRect();
    return { l: (r.left - root.left) / s, r: (r.right - root.left) / s, t: (r.top - root.top) / s, b: (r.bottom - root.top) / s, w: r.width / s };
  };
  for (const key of Object.keys(fl)) {
    if (/^[xy]axis\d*$/.test(key)) {
      const ax = fl[key];
      const isX = key[0] === 'x';
      const id: string = ax._id;
      // Plot rectangle of the subplot this axis belongs to.
      const main = fl._plots?.[ax._mainSubplot] ?? Object.values(fl._plots ?? {}).find((p: any) => p.xaxis?._id === id || p.yaxis?._id === id);
      if (!main) continue;
      const xa = (main as any).xaxis, ya = (main as any).yaxis;
      // A free axis is measured from its own line, not from the plot edge.
      const free = !isX && ax.anchor === 'free';
      const L = xa._offset, R = free ? fl._size.l + ax.position * fl._size.w : xa._offset + xa._length, T = ya._offset, B = ya._offset + ya._length;
      const e: AxisExtent = { left: 0, right: 0, top: 0, bottom: 0 };
      gd.querySelectorAll(`g.${id}tick text, .g-${id}title text`).forEach((n: Element) => {
        const r = rel(n);
        if (r.w === 0) return;
        if (isX) {
          e.bottom = Math.max(e.bottom, r.b - B);
          e.top = Math.max(e.top, T - r.t);
        } else if (ax.side === 'right') {
          e.right = Math.max(e.right, r.r - R);
        } else {
          e.left = Math.max(e.left, L - r.l);
        }
      });
      out.axes[key] = e;
    } else if (/^legend\d*$/.test(key)) {
      const g = gd.querySelector(`g.${key}`);
      if (g) {
        const l = fl[key];
        out.legends[key] = { w: l._width ?? rel(g).w, h: l._height ?? 0 };
      }
    }
  }
  return out;
}
