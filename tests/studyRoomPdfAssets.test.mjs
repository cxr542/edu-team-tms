import { describe, expect, it } from 'vitest';
import { pdfjsAssets } from '../scripts/vite-pdfjs-assets.mjs';
import { pdfAssetOptions } from '../src/utils/studyPdfAssets.js';

describe('pdf.js assets', () => {
  it('ships the Korean CMaps, standard fonts and decoders where pdf.js looks for them', () => {
    const emitted = [];
    pdfjsAssets().generateBundle.call({ emitFile: (f) => emitted.push(f.fileName) });
    const options = pdfAssetOptions('/');
    expect(options.cMapPacked).toBe(true);
    expect(emitted).toContain(`${options.cMapUrl.slice(1)}KSCms-UHC-H.bcmap`);
    expect(emitted.some((n) => n.startsWith(options.standardFontDataUrl.slice(1)))).toBe(true);
    expect(emitted.some((n) => n.startsWith(options.wasmUrl.slice(1)))).toBe(true);
  });
});
