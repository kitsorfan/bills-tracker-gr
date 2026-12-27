/** A piece of text on a PDF page, in top-down page coordinates (points). */
export interface PdfTextItem {
  str: string;
  /** Left edge. */
  x: number;
  /** Baseline, measured from the top of the page. */
  y: number;
  w: number;
  h: number;
  page: number;
}

export interface PdfPage {
  index: number;
  width: number;
  height: number;
  /** Items in content-stream order (the order the PDF draws them). */
  items: PdfTextItem[];
}

export interface PdfDoc {
  pages: PdfPage[];
  meta: { producer?: string; creator?: string; title?: string };
}
