/**
 * Figure layout from measured sizes (pure functions, unit-tested in tests/figure_fit.test.ts).
 *
 * Every figure is laid out twice: a first pass with estimated sizes, then a second pass with the
 * sizes of tick labels, axis titles and legends read from the drawing. Margins and gaps therefore
 * always match the actual text, whatever the font, the number of digits or the number of axes.
 */

/** Space taken outside the plot rectangle by one axis (tick labels + title), px. */
export interface AxisExtent { left: number; right: number; top: number; bottom: number }

export interface FigureMeasure {
  /** Per axis id as in the layout ('xaxis', 'yaxis2', ...). */
  axes: Record<string, AxisExtent>;
  /** Per legend id ('legend', 'legend2', ...): drawn size. */
  legends: Record<string, { w: number; h: number }>;
}

/**
 * Breaks a Plotly text (with <b>, <span>, <sub> tags) into lines at most `maxPx` wide, estimating
 * 0.56 em per character. Existing <br> are kept.
 */
export function wrapText(text: string, maxPx: number, fontPx: number): string {
  const perLine = Math.max(8, Math.floor(maxPx / (fontPx * 0.56)));
  return text.split(/<br\s*\/?>/).map(line => {
    let out = '', used = 0;
    // Words outside tags; a tag has no width.
    for (const word of line.match(/(?:<[^>]*>|[^\s<])+/g) ?? []) {
      // A long name without spaces is broken after an underscore or before a capital.
      if (!word.includes('<') && word.length > perLine) {
        const parts = word.split(/(?<=_)|(?<=[a-z])(?=[A-Z])/);
        for (const [k, part] of parts.entries()) {
          if (used > 0 && used + (k === 0 ? 1 : 0) + part.length > perLine) {
            out += '<br>';
            used = 0;
          } else if (k === 0 && out) {
            out += ' ';
            used++;
          }
          out += part;
          used += part.length;
        }
        continue;
      }
      const w = word.replace(/<[^>]*>/g, '').replace(/&[a-z]+;/g, 'x').length;
      if (used > 0 && used + 1 + w > perLine) {
        out += '<br>';
        used = 0;
      } else if (out) {
        out += ' ';
        used++;
      }
      out += word;
      used += w;
    }
    return out;
  }).join('<br>');
}

/** True when two measures agree within 2 px, so another layout pass would change nothing. */
export function sameMeasure(a: FigureMeasure, b: FigureMeasure): boolean {
  const close = (p: Record<string, any>, q: Record<string, any>) =>
    Object.keys(q).every(k => p[k] && Object.keys(q[k]).every(f => Math.abs(p[k][f] - q[k][f]) <= 2));
  return close(a.axes, b.axes) && close(a.legends, b.legends);
}

/** Gap between two neighbouring right-hand axes, px. */
export const AXIS_GAP = 10;
/** Clear border around the figure, px. */
export const EDGE = 6;

/**
 * Distances (px, from the right edge of the plot) of the right-hand axes, placed side by
 * side outside the plot area, and the total width they need.
 */
export function stackRightAxes(widths: number[], gap = AXIS_GAP): { shifts: number[]; total: number } {
  const shifts: number[] = [];
  let at = 0;
  widths.forEach((w, i) => {
    shifts.push(at);
    at += w + (i < widths.length - 1 ? gap : 0);
  });
  return { shifts, total: at };
}

/** Width estimate of an axis before it is drawn: tick marks, ~5 digits, rotated title. */
export function estimateAxisWidth(fontSize: number): number {
  return Math.round(fontSize * 0.62 * 5 + fontSize * 1.8 + 10);
}

/** Height estimate of a horizontal axis: tick marks, one or two lines of labels, title. */
export function estimateAxisHeight(fontSize: number): number {
  return Math.round(fontSize * 4.4 + 10);
}

/** Cell domains (fractions of the plot area) for a grid with fixed pixel gaps. */
export function gridDomains(count: number, plotPx: number, gapPx: number): [number, number][] {
  // Never let the gaps take more than 60 % of the plot area.
  const gap = count > 1 ? Math.min(gapPx, (0.6 * plotPx) / (count - 1)) / Math.max(1, plotPx) : 0;
  const size = (1 - gap * (count - 1)) / count;
  return Array.from({ length: count }, (_, i) => {
    const a = i * (size + gap);
    return [Math.max(0, a), Math.min(1, a + size)] as [number, number];
  });
}

/** Largest preview scale at which the whole figure is visible, limited to [0.35, 2]. */
export function previewScale(figW: number, figH: number, availW: number, availH: number): number {
  if (!(figW > 0 && figH > 0 && availW > 0 && availH > 0)) return 1;
  return Math.max(0.35, Math.min(2, availW / figW, availH / figH));
}
