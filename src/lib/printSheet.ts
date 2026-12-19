import { getActiveBusinessId, getAllPages } from '@/lib/api';
import { getPreferences, normalizePreferences, type Preferences } from '@/lib/preferences';
import type { Business } from '@/types';

/**
 * Printing for registers, reports and statements, laid out like a printed invoice: a title bar, the company block
 * (logo, name, address, phone, email and GSTIN, following Settings → Print), the details of what is printed, an optional
 * row of totals, then the table. It prints through a hidden frame, so menus, sidebars and filters never reach the paper.
 */

export type SheetRow = { cells: Array<string | number>; strong?: boolean };
export type Sheet = {
  title: string;
  /** Label / value lines under "Details", e.g. ['Period', 'This month']. Empty values are left out. */
  details?: Array<[string, string | number | null | undefined]>;
  tiles?: Array<{ label: string; value: string }>;
  headers: string[];
  rows: SheetRow[];
  /** Totals rows printed after the body, in bold. */
  footer?: SheetRow[];
  /** Column indexes to right-align (amounts, quantities). */
  right?: number[];
  note?: string;
};

export const escapeHtml = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] as string);

type PrintSettings = Preferences<'printRegular'>;
export type PrintBusiness = { firm: Business | null; settings: PrintSettings };

/** The active company and its Print settings (server copy first, then this browser's copy). */
export async function loadPrintBusiness(): Promise<PrintBusiness> {
  const firm = await getAllPages<Business>('/businesses')
    .then(({ data }) => data.find((entry) => entry.id === getActiveBusinessId()) ?? data[0] ?? null)
    .catch(() => null);
  return { firm, settings: firm?.preferences ? normalizePreferences(firm.preferences).printRegular : getPreferences('printRegular') };
}

/** Shared page styles: the invoice's thin slate frame, header and table. */
export function sheetStyles({ settings }: PrintBusiness) {
  return `
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font: 12px/1.45 ${settings.template === 'classic' ? 'Georgia, serif' : 'Arial, Helvetica, sans-serif'}; color: #0f172a; }
    p { margin: 0; }
    .sheet { border: 1px solid #94a3b8; }
    .title { position: relative; border-bottom: 1px solid #94a3b8; padding: 10px 24px; text-align: center; }
    .title h1 { margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -0.01em; }
    .company { display: flex; align-items: center; gap: 16px; border-bottom: 1px solid #94a3b8; padding: 14px 24px; }
    .company img { width: 64px; height: 64px; flex-shrink: 0; border-radius: 4px; object-fit: contain; }
    .company p + p { margin-top: 4px; }
    .firm { font-size: 20px; font-weight: 800; line-height: 1.2; }
    .pre { white-space: pre-line; }
    .dot { margin: 0 6px; }
    .label { background: #f1f5f9; border-bottom: 1px solid #94a3b8; padding: 5px 16px; font-weight: 700; }
    .details { border-bottom: 1px solid #94a3b8; padding: 10px 16px; }
    .details p + p { margin-top: 2px; }
    .cols { display: flex; border-bottom: 1px solid #94a3b8; }
    .cols > div { flex: 1; }
    .cols > div + div { border-left: 1px solid #94a3b8; }
    .cols .label { border-bottom: 1px solid #94a3b8; }
    .cols .details { border-bottom: 0; }
    .tiles { display: flex; border-bottom: 1px solid #94a3b8; }
    .tile { flex: 1; padding: 8px 16px; }
    .tile + .tile { border-left: 1px solid #94a3b8; }
    .tile span { display: block; font-size: 10px; text-transform: uppercase; color: #475569; }
    .tile b { font-size: 13px; }
    table { width: 100%; border-collapse: collapse; }
    thead { display: table-header-group; }
    th, td { border-bottom: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
    th + th, td + td { border-left: 1px solid #cbd5e1; }
    th { background: #f1f5f9; font-size: 11px; font-weight: 700; border-bottom-color: #94a3b8; }
    tr { page-break-inside: avoid; }
    .r { text-align: right; white-space: nowrap; }
    .strong td { font-weight: 700; background: #f8fafc; }
    .empty { padding: 16px; text-align: center; }
    .totals { display: flex; justify-content: flex-end; border-top: 1px solid #94a3b8; }
    .totals table { width: 280px; }
    .totals td { border-left: 1px solid #cbd5e1; }
    .note { border-top: 1px solid #94a3b8; padding: 8px 16px; font-size: 11px; }
    .note + .note { border-top: 0; padding-top: 0; }
    footer { margin-top: 8px; font-size: 10px; color: #475569; }
  `;
}

/** The invoice's title bar and company block. */
export function sheetHeader(title: string, { firm, settings }: PrintBusiness) {
  const name = firm?.legalName || firm?.name || '';
  const logo = /^(data:image\/|https?:\/\/)/.test(settings.companyLogo ?? '') ? settings.companyLogo : '';
  const contact = [
    settings.showPhone && firm?.phone ? `Phone: <b>${escapeHtml(firm.phone)}</b>` : '',
    settings.showEmail && firm?.email ? `Email: <b>${escapeHtml(firm.email)}</b>` : '',
  ].filter(Boolean).join('<span class="dot">·</span>');
  const company = [
    settings.showCompanyName && name ? `<p class="firm">${escapeHtml(name)}</p>` : '',
    settings.showAddress && firm?.address ? `<p class="pre">${escapeHtml(firm.address)}</p>` : '',
    contact ? `<p>${contact}</p>` : '',
    settings.showGstin && firm?.gstin ? `<p>GSTIN: <b>${escapeHtml(firm.gstin)}</b></p>` : '',
  ].join('');
  return `<div class="title"><h1>${escapeHtml(title)}</h1></div>${logo || company ? `<div class="company">${logo ? `<img src="${escapeHtml(logo)}" alt="">` : ''}<div>${company}</div></div>` : ''}`;
}

/** A "Label:" band with its lines, as on the invoice's Bill To / Invoice Details blocks. */
export function sheetBlock(label: string, lines: Array<[string, string | number | null | undefined]>) {
  const shown = lines.filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== '');
  if (!shown.length) return '';
  return `<div class="label">${escapeHtml(label)}</div><div class="details">${shown.map(([name, value]) => `<p>${name ? `${escapeHtml(name)}: ` : ''}<b>${escapeHtml(value)}</b></p>`).join('')}</div>`;
}

export function sheetTable(headers: string[], rows: SheetRow[], right: number[] = [], footer: SheetRow[] = []) {
  if (!rows.length) return '<p class="empty">Nothing to show.</p>';
  const align = (index: number) => (right.includes(index) ? ' class="r"' : '');
  const row = (entry: SheetRow) => `<tr${entry.strong ? ' class="strong"' : ''}>${entry.cells.map((cell, index) => `<td${align(index)}>${escapeHtml(cell)}</td>`).join('')}</tr>`;
  return `<table><thead><tr>${headers.map((header, index) => `<th${align(index)}>${escapeHtml(header)}</th>`).join('')}</tr></thead><tbody>${rows.map(row).join('')}</tbody>${footer.length ? `<tfoot>${footer.map((entry) => row({ ...entry, strong: true })).join('')}</tfoot>` : ''}</table>`;
}

/** Wraps the body in the page frame and prints it. */
export function printSheetHtml(title: string, business: PrintBusiness, inner: string) {
  printHtml(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${sheetStyles(business)}</style></head><body>
    <div class="sheet">${sheetHeader(title, business)}${inner}</div>
    <footer>Printed on ${escapeHtml(new Date().toLocaleString('en-IN'))}</footer>
  </body></html>`);
}

export async function printSheet(sheet: Sheet) {
  const business = await loadPrintBusiness();
  printSheetHtml(sheet.title, business, [
    sheetBlock('Details', sheet.details ?? []),
    sheet.tiles?.length ? `<div class="tiles">${sheet.tiles.map((tile) => `<div class="tile"><span>${escapeHtml(tile.label)}</span><b>${escapeHtml(tile.value)}</b></div>`).join('')}</div>` : '',
    sheetTable(sheet.headers, sheet.rows, sheet.right, sheet.footer),
    sheet.note ? `<p class="note">${escapeHtml(sheet.note)}</p>` : '',
  ].join(''));
}

/** Prints a whole HTML document through a hidden frame, then removes the frame. */
export function printHtml(html: string) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  frame.onload = () => {
    const view = frame.contentWindow;
    if (!view) return;
    view.onafterprint = () => setTimeout(() => frame.remove(), 0);
    // Let the logo load before the print dialog opens.
    const images = Array.from(view.document.images).filter((image) => !image.complete);
    void Promise.all(images.map((image) => new Promise((done) => { image.onload = done; image.onerror = done; }))).then(() => {
      view.focus();
      view.print();
    });
    setTimeout(() => frame.remove(), 60_000);
  };
  frame.srcdoc = html;
  document.body.appendChild(frame);
}

const cellText = (cell: Element) => (cell.textContent ?? '').replace(/\s+/g, ' ').trim();

/**
 * Reads an on-screen table (the one next to `from`, e.g. the Print button that was clicked) into a sheet: its headings and rows
 * as text, without the actions column. Columns the screen right-aligns stay right-aligned.
 */
export function sheetFromTable(from: Element | null): Pick<Sheet, 'headers' | 'rows' | 'right' | 'footer'> | null {
  let scope: Element | null = from;
  let table: HTMLTableElement | null = null;
  // The nearest table on screen; hidden ones (legacy layouts kept in the page) are skipped.
  const shown = (element: Element) => element.getClientRects().length > 0;
  while (scope && !table) {
    table = scope instanceof HTMLTableElement ? scope : Array.from(scope.querySelectorAll('table')).find(shown) ?? null;
    scope = scope.parentElement;
  }
  if (!table) return null;
  const headCells = Array.from(table.tHead?.rows[table.tHead.rows.length - 1]?.cells ?? table.rows[0]?.cells ?? []);
  const keep = headCells.map((cell) => !/^(actions?|)$/i.test(cellText(cell)));
  const pick = (cells: HTMLCollectionOf<HTMLTableCellElement>) => Array.from(cells).filter((_, index) => keep[index] ?? true);
  const headers = pick(headCells as unknown as HTMLCollectionOf<HTMLTableCellElement>).map(cellText);
  const bodyRows = Array.from(table.tBodies).flatMap((body) => Array.from(body.rows)).filter((row) => row.cells.length > 1 || headCells.length <= 1);
  const read = (row: HTMLTableRowElement): SheetRow => ({ cells: pick(row.cells).map(cellText) });
  const sample = bodyRows[0] ? pick(bodyRows[0].cells) : [];
  const right = sample.map((cell, index) => (getComputedStyle(cell).textAlign === 'right' || getComputedStyle(cell).textAlign === 'end' ? index : -1)).filter((index) => index >= 0);
  return {
    headers,
    rows: bodyRows.map(read),
    right,
    footer: table.tFoot ? Array.from(table.tFoot.rows).map(read) : [],
  };
}

/** Prints the table next to `from` with the invoice header; falls back to the browser's print when there is no table. */
export async function printTableNear(from: Element | null, title: string, details: Sheet['details'] = []) {
  const table = sheetFromTable(from);
  if (!table) { window.print(); return; }
  await printSheet({ title, details, ...table });
}

/** How the page on screen prints its own transaction (an invoice, a document, a purchase order), when it shows one. */
let pagePrint: (() => void) | null = null;

/** A page that shows one transaction registers its own print here; returns the function that removes it again. */
export function registerPagePrint(print: () => void) {
  pagePrint = print;
  return () => {
    if (pagePrint === print) pagePrint = null;
  };
}

/**
 * The toolbar's Print. On a transaction page it prints that transaction, exactly like the page's own Print button
 * (called before any await, so a print preview tab still counts as opened by the click). Elsewhere it prints the
 * page's main table (the largest one on screen) under the page's heading with the invoice header; pages without a
 * table print as they are.
 */
export async function printCurrentPage() {
  if (pagePrint) {
    pagePrint();
    return;
  }
  const main = document.querySelector('main') ?? document.body;
  const tables = Array.from(main.querySelectorAll('table')).filter((table) => table.getClientRects().length > 0);
  const table = tables.sort((a, b) => b.rows.length - a.rows.length)[0];
  if (!table) { window.print(); return; }
  const heading = Array.from(main.querySelectorAll('h1, h2')).find((element) => element.getClientRects().length > 0 && cellText(element));
  await printTableNear(table, heading ? cellText(heading) : document.title);
}

