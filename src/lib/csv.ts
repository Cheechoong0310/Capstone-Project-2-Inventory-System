// Pure CSV helpers: export (escape + formula-injection guard + BOM) and import (parse + validate).

export const CSV_BOM = '﻿';

/** Escape one cell. Text starting with = + - @ (tab/CR too) gets a leading ' so spreadsheets don't run it as a formula. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let s: string;
  if (typeof value === 'number') {
    s = Number.isFinite(value) ? String(value) : '';
    return s; // real numbers (incl. negatives) are safe and stay numeric
  }
  s = String(value);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** Build CSV text (CRLF rows) with a UTF-8 BOM so Excel reads Chinese text correctly. */
export function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers, ...rows].map((r) => r.map(csvCell).join(','));
  return CSV_BOM + lines.join('\r\n') + '\r\n';
}

export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** RFC 4180 parser: quoted fields, escaped quotes, commas/newlines inside quotes, CRLF/LF/CR, BOM. */
export function parseCsv(text: string): string[][] {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  const endRow = () => { row.push(field); field = ''; rows.push(row); row = []; };
  while (i < text.length) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQuotes = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"' && field === '') { inQuotes = true; i++; continue; }
    if (c === ',') { row.push(field); field = ''; i++; continue; }
    if (c === '\r') { endRow(); i += text[i + 1] === '\n' ? 2 : 1; continue; }
    if (c === '\n') { endRow(); i++; continue; }
    field += c; i++;
  }
  if (field !== '' || row.length > 0) endRow();
  return rows.filter((r) => !(r.length === 1 && r[0].trim() === ''));
}

// ---------- Inventory import ----------

export const INVENTORY_IMPORT_COLUMNS = [
  'purchase_date', 'product_name', 'quantity', 'cost_rmb', 'cost_rm',
  'delivery_fee_rmb', 'location', 'tracking_number', 'remarks',
] as const;

export const INVENTORY_IMPORT_TEMPLATE = toCsv(
  [...INVENTORY_IMPORT_COLUMNS],
  [['2026-10-21', 'Example product', 2, 100, 60, 10, 'JB', 'SF1234567890', 'optional note']],
);

export interface InventoryImportRow {
  line: number; // 1-based line in the file (header = 1)
  purchaseDate: string; // DD/MM/YYYY (how the app stores it)
  productName: string;
  quantity: number;
  costRmb: number;
  costRm: number;
  deliveryFeeRmb: number;
  location: string;
  trackingNumber: string;
  remarks: string;
  errors: string[];
}

function isValidIsoDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

const NUM = /^\d+(\.\d+)?$/;

export function parseInventoryImport(text: string): { rows: InventoryImportRow[]; fileError?: string } {
  const table = parseCsv(text);
  if (table.length === 0) return { rows: [], fileError: 'The file is empty.' };
  const header = table[0].map((h) => h.trim().toLowerCase());
  const idx = (name: string) => header.indexOf(name);
  if (idx('product_name') < 0) return { rows: [], fileError: 'Missing the product_name column. Use the template.' };
  const get = (r: string[], name: string) => {
    const i = idx(name);
    return i < 0 ? '' : (r[i] ?? '').trim();
  };
  const rows = table.slice(1).map((r, n): InventoryImportRow => {
    const errors: string[] = [];
    const productName = get(r, 'product_name');
    if (!productName) errors.push('Missing product_name');

    const date = get(r, 'purchase_date');
    let purchaseDate = '';
    if (!date) errors.push('Missing purchase_date');
    else if (!isValidIsoDate(date)) errors.push('Bad purchase_date (use YYYY-MM-DD)');
    else purchaseDate = `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;

    const q = get(r, 'quantity');
    let quantity = 1;
    if (q === '') errors.push('Missing quantity');
    else if (!/^\d+$/.test(q)) errors.push('Quantity must be a whole number, 0 or more');
    else quantity = Number(q);

    const num = (col: string): number | null => {
      const v = get(r, col);
      if (v === '') return 0;
      if (!NUM.test(v)) { errors.push(`${col} must be a number, 0 or more`); return null; }
      return Number(v);
    };
    const costRmb = num('cost_rmb');
    const costRmRaw = get(r, 'cost_rm');
    const deliveryFeeRmb = num('delivery_fee_rmb');
    const costRmParsed = num('cost_rm');
    // When cost_rm is blank, derive it like the Inventory page does: (RMB cost + delivery) x 0.6.
    const costRm = costRmRaw === '' ? ((costRmb ?? 0) + (deliveryFeeRmb ?? 0)) * 0.6 : (costRmParsed ?? 0);

    const locRaw = get(r, 'location').toUpperCase();
    const location = locRaw || 'JB';
    if (!['JB', 'KL'].includes(location)) errors.push('Location must be JB or KL');

    return {
      line: n + 2, purchaseDate, productName, quantity,
      costRmb: costRmb ?? 0, costRm: Math.round(costRm * 100) / 100, deliveryFeeRmb: deliveryFeeRmb ?? 0,
      location, trackingNumber: get(r, 'tracking_number') || '-', remarks: get(r, 'remarks'), errors,
    };
  });
  return { rows };
}
