/** Font handling for exported figures (pure functions, unit-tested in tests/analysis_defects.test.ts). */

export type FontCategory = 'sans' | 'serif' | 'mono';

/** Category of a CSS font-family list: monospace, serif or sans-serif. */
export function fontCategory(family: string): FontCategory {
  const f = family.toLowerCase();
  if (/mono|courier|consol/.test(f)) return 'mono';
  if (/times|georgia|garamond|cambria|serif/.test(f) && !/sans/.test(f)) return 'serif';
  return 'sans';
}

const STANDARD_FONTS: Record<'pdf' | 'svg', Record<FontCategory, string>> = {
  // PDF standard-14 fonts: present in every PDF reader, no embedding needed. Lower case, as in the
  // font list of jsPDF: any other spelling is silently replaced by Times.
  pdf: { sans: 'helvetica', serif: 'times', mono: 'courier' },
  // Fonts installed on every desktop system, with generic fallbacks.
  svg: { sans: 'Arial, Helvetica, sans-serif', serif: "'Times New Roman', Times, serif", mono: "'Courier New', Courier, monospace" }
};

/**
 * The standard PDF fonts only have the Windows-1252 characters: the others would print as wrong
 * signs (Plotly writes negative numbers with U+2212), so they get the closest available form.
 */
const PDF_CHARS: Record<string, string> = {
  '\u2212': '\u2013', '\u2080': '0', '\u2081': '1', '\u2082': '2', '\u2083': '3', '\u2084': '4', '\u2085': '5',
  '\u2264': '<=', '\u2265': '>=', '\u2192': '->', '\u2248': '~', '\u03bc': '\u00b5', '\u22c5': '\u00b7', '\u2009': ' ', '\u200b': '', '\u202f': ' ',
  '\u0394': 'Delta ', '\u03a3': 'Sum ', '\u03c3': 'sigma', '\u03b1': 'alpha', '\u03b2': 'beta', '\u03b7': 'eta', '\u03b8': 'theta', '\u03bb': 'lambda', '\u03c1': 'rho', '\u03c6': 'phi'
};

/**
 * svg2pdf only knows sizes in px and the weights normal and bold: relative sizes of subscripts
 * ("70%") would become 0 and a 600 weight would fall back to another font.
 */
function absoluteTextSizes(svg: string): string {
  return svg
    // Plotly returns to the baseline with an empty span, which svg2pdf skips: the text goes inside it.
    .replace(/(<tspan dy="[^"]*">)\u200b<\/tspan>([^<]*)/g, '$1$2</tspan>')
    .replace(/font-weight:\s*[6-9]00/g, 'font-weight: bold')
    .replace(/<text[^>]*?font-size:\s*([\d.]+)px[\s\S]*?<\/text>/g, (el, px) =>
      el.replace(/font-size:\s*([\d.]+)%/g, (_, pct) => `font-size: ${((parseFloat(px) * parseFloat(pct)) / 100).toFixed(2)}px`));
}

export function toWinAnsi(svg: string): string {
  // "<=" and ">=" are written as entities, because the text is SVG source.
  return svg.replace(/[^\u0000-\u00ff]/g, c => (PDF_CHARS[c] ?? c).replace('<', '&lt;').replace('>', '&gt;'));
}

/**
 * Sets every text element of an exported figure in one standard font, chosen from the category of
 * the figure font set by the user (sans-serif by default). Tick labels and annotations, which the
 * interface draws in a monospace face, therefore follow the user's font in exported files.
 */
export function standardizeFontsFor(svg: string, target: 'pdf' | 'svg', userFamily: string): string {
  if (target === 'pdf') svg = toWinAnsi(absoluteTextSizes(svg));
  const std = STANDARD_FONTS[target][fontCategory(userFamily || 'sans-serif')];
  return svg
    .replace(/font-family:\s*([^;"]+)/g, () => `font-family: ${std}`)
    .replace(/font-family="[^"]*"/g, () => `font-family="${std.replace(/"/g, "'")}"`);
}

