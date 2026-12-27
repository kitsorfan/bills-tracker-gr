import ExcelJS from 'exceljs';
import type { Cell, Matrix } from '../core/import/excel';

export interface SheetMatrix {
  name: string;
  matrix: Matrix;
}

/** Reads every worksheet of an .xlsx file into a matrix of plain values. */
export async function readWorkbook(filePath: string): Promise<SheetMatrix[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(filePath);
  const out: SheetMatrix[] = [];
  wb.eachSheet((ws) => {
    const matrix: Matrix = [];
    const colCount = ws.actualColumnCount || ws.columnCount;
    ws.eachRow({ includeEmpty: true }, (row, rowNumber) => {
      const cells: Cell[] = [];
      for (let c = 1; c <= Math.max(colCount, row.cellCount); c++) cells.push(toCell(row.getCell(c).value));
      matrix[rowNumber - 1] = cells;
    });
    for (let i = 0; i < matrix.length; i++) matrix[i] ??= [];
    out.push({ name: ws.name, matrix });
  });
  return out;
}

function toCell(v: ExcelJS.CellValue): Cell {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    // Formula cells: use the value Excel last calculated.
    if ('formula' in v || 'sharedFormula' in v) {
      const r = (v as ExcelJS.CellFormulaValue).result;
      if (r === undefined || r === null) return null;
      if (typeof r === 'object' && 'error' in r) return null;
      return r as Cell;
    }
    if ('richText' in v) return (v as ExcelJS.CellRichTextValue).richText.map((t) => t.text).join('');
    if ('text' in v) return String((v as ExcelJS.CellHyperlinkValue).text);
    if ('error' in v) return null;
  }
  return String(v);
}
