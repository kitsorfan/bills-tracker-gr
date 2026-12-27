import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { PdfDoc, PdfPage, PdfTextItem } from '../core/pdf/types';

const require_ = createRequire(__filename);

type PdfJs = typeof import('pdfjs-dist/legacy/build/pdf.mjs');
let pdfjsPromise: Promise<PdfJs> | null = null;

function loadPdfJs(): Promise<PdfJs> {
  // pdfjs-dist ships ESM only; a dynamic import keeps this file loadable from CommonJS.
  pdfjsPromise ??= import('pdfjs-dist/legacy/build/pdf.mjs');
  return pdfjsPromise;
}

function cmapDir(): string | undefined {
  try {
    // pdf.js wants a forward-slash path that ends in "/", even on Windows.
    const dir = path.join(path.dirname(require_.resolve('pdfjs-dist/package.json')), 'cmaps');
    return dir.replace(/\\/g, '/') + '/';
  } catch {
    return undefined;
  }
}

/** Reads a PDF and returns its text items with positions, page by page. */
export async function extractPdf(filePath: string): Promise<PdfDoc> {
  const data = new Uint8Array(await readFile(filePath));
  return extractPdfFromBytes(data);
}

export async function extractPdfFromBytes(data: Uint8Array): Promise<PdfDoc> {
  const pdfjs = await loadPdfJs();
  const cMapUrl = cmapDir();
  const task = pdfjs.getDocument({
    data,
    cMapUrl,
    cMapPacked: true,
    useSystemFonts: false,
    disableFontFace: true,
    verbosity: 0,
  });
  const doc = await task.promise;
  try {
    const pages: PdfPage[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items: PdfTextItem[] = [];
      for (const it of content.items) {
        if (!('str' in it)) continue;
        if (it.str === '' ) continue;
        const [, , , d, e, f] = it.transform as number[];
        items.push({
          str: it.str,
          x: round(e),
          y: round(viewport.height - f),
          w: round(it.width),
          h: round(it.height || Math.abs(d)),
          page: i - 1,
        });
      }
      pages.push({ index: i - 1, width: viewport.width, height: viewport.height, items });
      page.cleanup();
    }
    let meta: PdfDoc['meta'] = {};
    try {
      const md = await doc.getMetadata();
      const info = md.info as Record<string, unknown>;
      meta = {
        producer: typeof info?.Producer === 'string' ? info.Producer : undefined,
        creator: typeof info?.Creator === 'string' ? info.Creator : undefined,
        title: typeof info?.Title === 'string' ? info.Title : undefined,
      };
    } catch {
      /* metadata is optional */
    }
    return { pages, meta };
  } finally {
    await task.destroy();
  }
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
