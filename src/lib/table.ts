/**
 * 从 PDF 文本层提取表格并导出 CSV。
 *
 * 思路：pdf.js 的每个文本片断都带 transform（基线坐标），先按 y 聚成行、
 * 再按 x 推断列边界。适合规则表格；扫描件需先走 OCR 生成文本层。
 * 纯前端计算，不需要后端或额外依赖。
 */
import { loadPdfJsDoc } from './thumb';

export interface ExtractedTable {
  pageNumber: number;
  rows: string[][];
}

interface Cell {
  text: string;
  x0: number;
  x1: number;
  y: number;
  h: number;
}

type Progress = (done: number, total: number, status: string) => void;

const ROW_TOLERANCE = 2.5;
const COLUMN_GAP = 12;
const JOIN_GAP = 2;

function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function groupRows(cells: Cell[]): Cell[][] {
  const sorted = [...cells].sort((a, b) => b.y - a.y || a.x0 - b.x0);
  const rows: Cell[][] = [];
  let current: Cell[] = [];
  let anchor = 0;
  for (const cell of sorted) {
    if (!current.length || Math.abs(cell.y - anchor) <= ROW_TOLERANCE) {
      if (!current.length) anchor = cell.y;
      current.push(cell);
    } else {
      rows.push(current);
      current = [cell];
      anchor = cell.y;
    }
  }
  if (current.length) rows.push(current);
  return rows;
}

/** 把同一行里紧挨着、属于同一单元格的文字片断合并 */
function mergeInline(row: Cell[]): Cell[] {
  const sorted = [...row].sort((a, b) => a.x0 - b.x0);
  const out: Cell[] = [];
  for (const cell of sorted) {
    const prev = out[out.length - 1];
    if (prev && cell.x0 - prev.x1 < JOIN_GAP) {
      prev.text += cell.text;
      prev.x1 = Math.max(prev.x1, cell.x1);
      prev.h = Math.max(prev.h, cell.h);
    } else {
      out.push({ ...cell });
    }
  }
  return out;
}

function inferColumns(rows: Cell[][]): number[] {
  const xs: number[] = [];
  rows.forEach((row) => row.forEach((cell) => xs.push(cell.x0)));
  xs.sort((a, b) => a - b);
  const groups: number[][] = [];
  for (const x of xs) {
    const last = groups[groups.length - 1];
    if (last && x - last[last.length - 1] <= COLUMN_GAP) last.push(x);
    else groups.push([x]);
  }
  return groups.map(median);
}

function rowToColumns(row: Cell[], columns: number[]): string[] {
  const cells = new Array<string>(columns.length).fill('');
  const used = new Set<number>();
  for (const cell of row) {
    let best = 0;
    let dist = Infinity;
    for (let i = 0; i < columns.length; i++) {
      const d = Math.abs(cell.x0 - columns[i]);
      if (d < dist) { dist = d; best = i; }
    }
    cells[best] = used.has(best) ? `${cells[best]} ${cell.text}` : cell.text;
    used.add(best);
  }
  return cells;
}

/** 逐页提取表格。返回至少 2 行 2 列的区域。 */
export async function extractTables(
  bytes: Uint8Array,
  pageNumbers: number[],
  onProgress?: Progress,
): Promise<ExtractedTable[]> {
  const doc = await loadPdfJsDoc(bytes);
  const out: ExtractedTable[] = [];
  try {
    for (let i = 0; i < pageNumbers.length; i++) {
      const page = await doc.getPage(pageNumbers[i]);
      const content = await page.getTextContent();
      const cells: Cell[] = [];
      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue;
        const dir = Number(item.dir);
        if (dir && dir % 180 !== 0) continue;
        const e = item.transform[4];
        const f = item.transform[5];
        const h = Math.abs(item.transform[3]) || 10;
        cells.push({
          text: item.str,
          x0: e,
          x1: e + (item.width || 0),
          y: f - h / 2,
          h,
        });
      }

      const rows = groupRows(cells).map(mergeInline).filter((r) => r.length > 0);
      const columns = inferColumns(rows);
      if (rows.length >= 2 && columns.length >= 2) {
        out.push({
          pageNumber: pageNumbers[i],
          rows: rows.map((r) => rowToColumns(r, columns)),
        });
      }
      onProgress?.(i + 1, pageNumbers.length, '分析文本坐标');
    }
  } finally {
    await doc.destroy();
  }
  return out;
}

function csvCell(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function tablesToCsv(tables: ExtractedTable[]): string {
  const lines: string[] = [];
  for (const table of tables) {
    if (lines.length) lines.push('');
    lines.push(`# 第 ${table.pageNumber} 页`);
    table.rows.forEach((row) => lines.push(row.map(csvCell).join(',')));
  }
  return lines.join('\r\n');
}
