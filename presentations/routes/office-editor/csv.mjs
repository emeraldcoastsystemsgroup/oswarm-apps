import { address, cellStyle, coordinates, fail, initial, LIMITS, validate } from '../../tools/office/model.mjs';
import { workbookCalculator } from '../../tools/office/formulas.mjs';

const FORMULA_TRIGGER = /^[=+\-@\t\r]/;
const CLEAN_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;
const UTF8_STRICT = new TextDecoder('utf-8', { fatal: true });

/** Resolve the requested sheet by id or case-insensitive name, defaulting to the first sheet. */
export function selectWorkbookSheet(model, sheetSelector) {
  if (sheetSelector === undefined || sheetSelector === null || String(sheetSelector).trim() === '') {
    return model.sheets[0];
  }
  const needle = String(sheetSelector).trim();
  const byId = model.sheets.find(sheet => sheet.id === needle);
  if (byId) return byId;
  const lower = needle.toLowerCase();
  const byName = model.sheets.find(sheet => sheet.name.toLowerCase() === lower);
  if (byName) return byName;
  fail('office_sheet_missing', 'The requested worksheet does not exist in this workbook.', 400);
}

/** Escape one CSV field according to RFC-4180 and neutralize spreadsheet formula triggers in text values. */
export function formatCsvCell(value, isFormulaError = false) {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  let text = String(value);
  if (!isFormulaError && FORMULA_TRIGGER.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

/** Determine the tight 0-based bounding rectangle of populated cells on one sheet. */
function populatedBounds(sheet) {
  let maxRow = -1, maxCol = -1;
  for (const [key, cell] of Object.entries(sheet.cells)) {
    if (cell === undefined || cell === null || cell.value === '' || cell.value === undefined) continue;
    const pos = coordinates(key);
    if (pos.row > maxRow) maxRow = pos.row;
    if (pos.column > maxCol) maxCol = pos.column;
  }
  return { maxRow, maxCol };
}

/**
 * Render one validated Excel workbook sheet as UTF-8 RFC-4180 CSV with evaluated formula values.
 * Refuses Word (.docx) and PowerPoint (.pptx) models explicitly.
 */
export function renderCsv(input, sheetSelector) {
  const model = validate(input);
  if (model.kind !== 'xlsx') {
    fail('office_format_mismatch', 'CSV export is available for Excel workbooks (.xlsx) only.', 400);
  }
  const sheet = selectWorkbookSheet(model, sheetSelector);
  const { maxRow, maxCol } = populatedBounds(sheet);
  if (maxRow < 0 || maxCol < 0) return Buffer.from('\n', 'utf8');
  const calc = workbookCalculator(model);
  const lines = [];
  for (let r = 0; r <= maxRow; r += 1) {
    const rowCells = [];
    for (let c = 0; c <= maxCol; c += 1) {
      const key = address(r, c);
      const raw = sheet.cells[key];
      if (!raw || raw.value === '' || raw.value === undefined) { rowCells.push(''); continue; }
      const evaluated = calc.result(sheet.name, key);
      rowCells.push(evaluated.error !== null ? formatCsvCell(evaluated.error, true) : formatCsvCell(evaluated.value, false));
    }
    lines.push(rowCells.join(','));
  }
  return Buffer.from(`${lines.join('\r\n')}\r\n`, 'utf8');
}

/** Parse RFC-4180 CSV text supporting quoted commas, doubled quotes, and embedded line breaks. */
export function parseCsvText(rawText) {
  const text = rawText.startsWith('\uFEFF') ? rawText.slice(1) : rawText;
  const rows = [];
  let row = [], field = '', inQuotes = false, i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQuotes = false; i += 1; continue;
      }
      field += ch; i += 1; continue;
    }
    if (ch === '"' && field === '') { inQuotes = true; i += 1; continue; }
    if (ch === ',') { row.push(field); field = ''; i += 1; continue; }
    if (ch === '\r' || ch === '\n') {
      row.push(field); field = ''; rows.push(row); row = [];
      i += (ch === '\r' && text[i + 1] === '\n') ? 2 : 1;
      continue;
    }
    field += ch; i += 1;
  }
  if (inQuotes) fail('office_import_invalid', 'This CSV file contains an unclosed quoted field.');
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
  while (rows.length > 0 && rows.at(-1).every(cell => cell === '')) rows.pop();
  return rows;
}

function parseCsvScalar(raw) {
  if (raw === '') return { value: '', neutralizedFormula: false };
  const trimmed = raw.trim();
  if (trimmed.startsWith('=')) return { value: `'${raw}`, neutralizedFormula: true };
  if (/^(true|false)$/i.test(trimmed)) return { value: trimmed.toUpperCase() === 'TRUE', neutralizedFormula: false };
  if (trimmed.length <= 24 && CLEAN_NUMBER.test(trimmed)) {
    const num = Number(trimmed);
    if (Number.isFinite(num)) return { value: num, neutralizedFormula: false };
  }
  return { value: raw, neutralizedFormula: false };
}

function titleFromCsvFilename(filename) {
  const base = String(filename || '').split(/[\\/]/).pop() || '';
  const stem = base.replace(/\.csv$/i, '').replace(/[_]+/g, ' ').replace(/[^\p{L}\p{N} .\-()]/gu, '').trim();
  return (stem || 'Imported CSV workbook').slice(0, 120);
}

/**
 * Convert validated UTF-8 RFC-4180 CSV bytes into an editable single-sheet Excel workbook model.
 * Neutralizes external cells starting with '=' to literal text and records explicit conversion findings.
 */
export function importCsv(bytes, findings, filename = '') {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 10485760) {
    fail('office_import_limit', 'Office imports accept 1–10 MiB.');
  }
  if (bytes.includes(0)) fail('office_import_invalid', 'CSV imports require valid UTF-8 text without binary bytes.');
  let decoded;
  try { decoded = UTF8_STRICT.decode(bytes); }
  catch { fail('office_import_invalid', 'CSV imports require valid UTF-8 text.'); }
  const rows = parseCsvText(decoded);
  if (!rows.length) fail('office_import_invalid', 'This CSV file contains no tabular rows.');
  const maxCols = rows.reduce((best, r) => Math.max(best, r.length), 0);
  if (rows.length > LIMITS.rows || maxCols > LIMITS.columns) {
    fail('office_import_limit', `CSV imports support up to ${LIMITS.rows} rows and ${LIMITS.columns} columns.`);
  }
  const model = initial('xlsx', titleFromCsvFilename(filename));
  const sheet = model.sheets[0];
  sheet.rowCount = Math.max(30, rows.length);
  sheet.columnCount = Math.max(12, maxCols);
  const headerLikely = rows.length > 1 && rows[0].some(c => c.trim() !== '')
    && rows[0].every(c => c.trim() === '' || !CLEAN_NUMBER.test(c.trim()));
  let neutralizedCount = 0;
  for (let r = 0; r < rows.length; r += 1) {
    for (let c = 0; c < rows[r].length; c += 1) {
      const parsed = parseCsvScalar(rows[r][c]);
      if (parsed.neutralizedFormula) neutralizedCount += 1;
      if (parsed.value === '') continue;
      sheet.cells[address(r, c)] = {
        value: parsed.value,
        style: cellStyle({ bold: headerLikely && r === 0, align: typeof parsed.value === 'number' ? 'right' : 'left' }),
      };
    }
  }
  findings.add(`Imported ${rows.length} CSV row(s) across ${maxCols} column(s) into an editable single-sheet Excel workbook; the exact original CSV file is retained separately.`);
  if (neutralizedCount > 0) {
    findings.add(`${neutralizedCount} CSV cell(s) starting with "=" were imported as literal text for safety; re-enter formulas explicitly if needed.`);
  }
  return validate(model);
}
