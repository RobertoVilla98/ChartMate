/**
 * PNG files of the figures. A browser draws an SVG image without the fonts of the page, so the
 * bundled fonts are embedded in the SVG first; the resolution is then written in the file, so that
 * Word, InDesign and LaTeX place the figure at its physical size.
 */
import outfit400 from '@fontsource/outfit/files/outfit-latin-400-normal.woff2?url';
import outfit700 from '@fontsource/outfit/files/outfit-latin-700-normal.woff2?url';
import mono400 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2?url';
import mono700 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2?url';

let fontCss: Promise<string> | null = null;

function bundledFonts(): Promise<string> {
  fontCss ??= Promise.all(([['Outfit', 400, outfit400], ['Outfit', 700, outfit700], ['JetBrains Mono', 400, mono400], ['JetBrains Mono', 700, mono700]] as const)
    .map(async ([family, weight, url]) => {
      const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
      let bin = '';
      for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return `@font-face{font-family:'${family}';font-weight:${weight};src:url(data:font/woff2;base64,${btoa(bin)}) format('woff2')}`;
    })).then(list => list.join(''));
  return fontCss;
}

/** Draws an SVG text on a canvas `scale` times its size and returns the PNG bytes. */
export async function svgToPng(svg: string, width: number, height: number, scale: number): Promise<Uint8Array> {
  const css = await bundledFonts();
  const withFonts = svg.replace(/(<svg[^>]*>)/, (_, tag) => `${tag}<defs><style>${css}</style></defs>`);
  const url = URL.createObjectURL(new Blob([withFonts], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/png'));
    if (!blob) throw new Error('the image is too large');
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}
