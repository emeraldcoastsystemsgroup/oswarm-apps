import { coordinates, address } from './model.mjs';
import { evalLookupAndExtended } from './formula-lookups.mjs';
import { evalLazyExtended, evalFinancialAndDate } from './formula-extended.mjs';

class CalculationError extends Error {}
const error = code => { throw new CalculationError(code); };

export const SUPPORTED_FUNCTIONS = Object.freeze([
  'SUM', 'AVERAGE', 'AVERAGEIF', 'MIN', 'MAX', 'MEDIAN',
  'COUNT', 'COUNTA', 'COUNTIF', 'COUNTIFS', 'SUMIF', 'SUMIFS',
  'VLOOKUP', 'HLOOKUP', 'INDEX', 'MATCH', 'XLOOKUP',
  'IF', 'IFERROR', 'IFNA', 'IFS', 'SWITCH', 'AND', 'OR', 'NOT',
  'ABS', 'ROUND', 'ROUNDUP', 'ROUNDDOWN', 'INT', 'MOD', 'SQRT', 'POWER',
  'PMT', 'PV', 'FV', 'NPV',
  'DAYS', 'DATEDIF', 'EDATE', 'EOMONTH',
  'LEN', 'LEFT', 'RIGHT', 'MID', 'TRIM', 'UPPER', 'LOWER', 'CONCAT', 'SUBSTITUTE', 'FIND', 'TEXTJOIN',
]);

const PRIORITIES = { '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '&': 2, '+': 3, '-': 3, '*': 4, '/': 4, '^': 5, ':': 7 };

function tokenize(source) {
  if (source.length > 32767) error('#VALUE!');
  const tokens = [];
  let at = 0;
  while (at < source.length) {
    const rest = source.slice(at);
    const ws = /^\s+/.exec(rest);
    if (ws) { at += ws[0].length; continue; }
    const m = /^(?:(?:'(?:[^']|'')+'|[A-Za-z_][A-Za-z0-9_]*)!)?\$?[A-Za-z]{1,3}\$?[1-9]\d{0,3}|^\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|^\.\d+(?:[eE][+-]?\d+)?|^"(?:[^"]|"")*"|^[A-Za-z_][A-Za-z0-9_.]*|^(?:<=|>=|<>|[+\-*/^&%=<>:(),])/.exec(rest);
    if (!m) error('#VALUE!');
    tokens.push(m[0]);
    at += m[0].length;
    if (tokens.length > 1024) error('#VALUE!');
  }
  return tokens;
}

function parse(source) {
  const tokens = tokenize(source);
  let at = 0, depth = 0;
  function parseAtom() {
    const token = tokens[at++];
    if (token === '+' || token === '-') return { type: 'unary', operator: token, value: expression(6) };
    if (token === '(') { const inner = expression(); if (tokens[at++] !== ')') error('#VALUE!'); return inner; }
    if (token?.startsWith('"')) return { type: 'literal', value: token.slice(1, -1).replaceAll('""', '"') };
    if (token && /^\d|^\.\d/.test(token)) return { type: 'literal', value: Number(token) };
    if (token && tokens[at] === '(') {
      at++;
      const args = [];
      if (tokens[at] !== ')') {
        for (;;) { args.push(expression()); if (tokens[at] !== ',') break; at++; }
      }
      if (tokens[at++] !== ')') error('#VALUE!');
      return { type: 'call', name: token.toUpperCase(), args };
    }
    if (token && /^(TRUE|FALSE)$/i.test(token)) return { type: 'literal', value: token.toUpperCase() === 'TRUE' };
    if (token && /\d$/.test(token)) return { type: 'ref', value: token };
    error('#NAME?');
  }
  function expression(min = 0) {
    if (++depth > 100) error('#VALUE!');
    let left = parseAtom();
    for (;;) {
      const op = tokens[at];
      if (op === '%') { at++; left = { type: 'binary', operator: '/', left, right: { type: 'literal', value: 100 } }; continue; }
      const pri = PRIORITIES[op];
      if (pri === undefined || pri < min) break;
      at++;
      left = { type: op === ':' ? 'range' : 'binary', operator: op, left, right: expression(pri + (op === '^' ? 0 : 1)) };
    }
    depth--;
    return left;
  }
  const value = expression();
  if (at !== tokens.length) error('#VALUE!');
  return value;
}

const scalar = value => { if (Array.isArray(value)) error('#VALUE!'); return value; };
const finite = value => { if (!Number.isFinite(value)) error('#NUM!'); return value; };

function numeric(value) {
  value = scalar(value);
  if (value === '' || value === null) return 0;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value);
  error('#VALUE!');
}

function ref(value, fallback) {
  const index = value.lastIndexOf('!');
  let sheet = index < 0 ? fallback : value.slice(0, index);
  const cell = index < 0 ? value : value.slice(index + 1);
  if (sheet.startsWith("'")) sheet = sheet.slice(1, -1).replaceAll("''", "'");
  return { sheet, cell: cell.replaceAll('$', '').toUpperCase() };
}

function matchesCriteria(value, rawCriteria) {
  const crit = scalar(rawCriteria);
  if (typeof crit === 'string') {
    const m = /^(<=|>=|<>|<|>|=)(.*)$/.exec(crit);
    if (m) {
      const [, op, rhsRaw] = m;
      const numRhs = rhsRaw.trim() !== '' && Number.isFinite(Number(rhsRaw)) ? Number(rhsRaw) : null;
      if (numRhs !== null && typeof value === 'number') {
        return { '=': value === numRhs, '<>': value !== numRhs, '<': value < numRhs, '>': value > numRhs, '<=': value <= numRhs, '>=': value >= numRhs }[op];
      }
      const a = String(value ?? '').toLowerCase(), b = rhsRaw.toLowerCase();
      return { '=': a === b, '<>': a !== b, '<': a < b, '>': a > b, '<=': a <= b, '>=': a >= b }[op];
    }
    if (crit.trim() !== '' && Number.isFinite(Number(crit)) && typeof value === 'number') return value === Number(crit);
    return String(value ?? '').toLowerCase() === crit.toLowerCase();
  }
  return value === crit;
}

function roundWithMode(value, digits, mode) {
  const d = Math.trunc(digits);
  if (d > 308) return value;
  if (d < -308) return 0;
  const scale = 10 ** d;
  if (Math.abs(value) > Number.MAX_VALUE / scale) return value;
  const abs = Math.abs(value) * scale;
  const rounded = mode === 'up' ? Math.ceil(abs - 1e-12) : mode === 'down' ? Math.floor(abs + 1e-12) : Math.round((Math.abs(value) + Number.EPSILON) * scale);
  return finite(Math.sign(value) * rounded / scale);
}

function evalMathFunction(name, values) {
  if (name === 'ABS') { if (values.length !== 1) error('#VALUE!'); return Math.abs(numeric(values[0])); }
  if (name === 'INT') { if (values.length !== 1) error('#VALUE!'); return Math.floor(numeric(values[0])); }
  if (name === 'SQRT') { if (values.length !== 1) error('#VALUE!'); const v = numeric(values[0]); if (v < 0) error('#NUM!'); return finite(Math.sqrt(v)); }
  if (name === 'MOD') {
    if (values.length !== 2) error('#VALUE!');
    const n = numeric(values[0]), d = numeric(values[1]);
    if (d === 0) error('#DIV/0!');
    return finite(n - d * Math.floor(n / d));
  }
  if (name === 'POWER') { if (values.length !== 2) error('#VALUE!'); return finite(numeric(values[0]) ** numeric(values[1])); }
  if (name === 'ROUND' || name === 'ROUNDUP' || name === 'ROUNDDOWN') {
    if (values.length !== 2) error('#VALUE!');
    const mode = name === 'ROUNDUP' ? 'up' : name === 'ROUNDDOWN' ? 'down' : 'nearest';
    return roundWithMode(numeric(values[0]), numeric(values[1]), mode);
  }
  return undefined;
}

function evalTextFunction(name, values) {
  if (name === 'LEN') { if (values.length !== 1) error('#VALUE!'); return String(scalar(values[0])).length; }
  if (name === 'TRIM') { if (values.length !== 1) error('#VALUE!'); return String(scalar(values[0])).trim().replace(/\s+/g, ' '); }
  if (name === 'UPPER') { if (values.length !== 1) error('#VALUE!'); return String(scalar(values[0])).toUpperCase(); }
  if (name === 'LOWER') { if (values.length !== 1) error('#VALUE!'); return String(scalar(values[0])).toLowerCase(); }
  if (name === 'CONCAT') return values.map(v => String(v ?? '')).join('');
  if (name === 'LEFT' || name === 'RIGHT') {
    if (values.length < 1 || values.length > 2) error('#VALUE!');
    const text = String(scalar(values[0])), n = values.length === 2 ? Math.trunc(numeric(values[1])) : 1;
    if (n < 0) error('#VALUE!');
    return name === 'LEFT' ? text.slice(0, n) : (n === 0 ? '' : text.slice(-n));
  }
  if (name === 'MID') {
    if (values.length !== 3) error('#VALUE!');
    const text = String(scalar(values[0])), start = Math.trunc(numeric(values[1])), count = Math.trunc(numeric(values[2]));
    if (start < 1 || count < 0) error('#VALUE!');
    return text.slice(start - 1, start - 1 + count);
  }
  return undefined;
}

function evalConditionalAggregate(name, evaluated) {
  if (name === 'COUNTIF') {
    if (evaluated.length !== 2) error('#VALUE!');
    const list = Array.isArray(evaluated[0].value) ? evaluated[0].value : [evaluated[0].value];
    return list.filter(v => matchesCriteria(v, evaluated[1].value)).length;
  }
  if (name === 'SUMIF') {
    if (evaluated.length < 2 || evaluated.length > 3) error('#VALUE!');
    const range = Array.isArray(evaluated[0].value) ? evaluated[0].value : [evaluated[0].value];
    const sumRange = evaluated.length === 3
      ? (Array.isArray(evaluated[2].value) ? evaluated[2].value : [evaluated[2].value])
      : range;
    let total = 0;
    for (let i = 0; i < range.length; i += 1) {
      if (matchesCriteria(range[i], evaluated[1].value) && typeof sumRange[i] === 'number') total += sumRange[i];
    }
    return finite(total);
  }
  return undefined;
}

function evalAggregateAndLogic(name, evaluated, values) {
  const numbers = evaluated.flatMap(({ arg, value }) => {
    if (Array.isArray(value)) return value.filter(item => typeof item === 'number');
    if (typeof value === 'number') return [value];
    if (arg.type === 'ref') return [];
    if (typeof value === 'boolean') return [Number(value)];
    if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return [Number(value)];
    if (['SUM', 'AVERAGE', 'MIN', 'MAX', 'MEDIAN'].includes(name) && typeof value === 'string') error('#VALUE!');
    return [];
  });
  switch (name) {
    case 'SUM': return finite(numbers.reduce((s, v) => s + v, 0));
    case 'AVERAGE': if (!numbers.length) error('#DIV/0!'); return finite(numbers.reduce((s, v) => s + v, 0) / numbers.length);
    case 'MIN': return numbers.length ? Math.min(...numbers) : 0;
    case 'MAX': return numbers.length ? Math.max(...numbers) : 0;
    case 'MEDIAN': {
      if (!numbers.length) error('#NUM!');
      const sorted = [...numbers].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      return sorted.length % 2 ? sorted[mid] : finite((sorted[mid - 1] + sorted[mid]) / 2);
    }
    case 'COUNT': return numbers.length;
    case 'COUNTA': return values.filter(v => v !== '').length;
    case 'AND': return values.every(Boolean);
    case 'OR': return values.some(Boolean);
    case 'NOT': if (values.length !== 1) error('#VALUE!'); return !values[0];
    default: error('#NAME?');
  }
}

function evalBinary(operator, left, right) {
  if (operator === '&') return String(left) + String(right);
  if (['=', '<>', '<', '>', '<=', '>='].includes(operator)) {
    const a = typeof left === 'string' ? left.toLowerCase() : left;
    const b = typeof right === 'string' ? right.toLowerCase() : right;
    return { '=': a === b, '<>': a !== b, '<': a < b, '>': a > b, '<=': a <= b, '>=': a >= b }[operator];
  }
  const a = numeric(left), b = numeric(right);
  if (operator === '/' && b === 0) error('#DIV/0!');
  return finite({ '+': () => a + b, '-': () => a - b, '*': () => a * b, '/': () => a / b, '^': () => a ** b }[operator]());
}

function evalRangeNode(node, current, readCell) {
  if (node.left.type !== 'ref' || node.right.type !== 'ref') error('#REF!');
  const a = ref(node.left.value, current), b = ref(node.right.value, a.sheet);
  if (a.sheet.toLowerCase() !== b.sheet.toLowerCase()) error('#REF!');
  let from, to;
  try { from = coordinates(a.cell); to = coordinates(b.cell); } catch { error('#REF!'); }
  if (from.row > to.row || from.column > to.column || (to.row - from.row + 1) * (to.column - from.column + 1) > 20000) error('#REF!');
  const values = [];
  for (let r = from.row; r <= to.row; r += 1) {
    for (let c = from.column; c <= to.column; c += 1) values.push(readCell(a.sheet, address(r, c)));
  }
  values.rows = to.row - from.row + 1;
  values.cols = to.column - from.column + 1;
  return values;
}

function evalAstNode(node, current, readCell, tick) {
  tick();
  if (node.type === 'literal') return node.value;
  if (node.type === 'ref') { const r = ref(node.value, current); return readCell(r.sheet, r.cell); }
  if (node.type === 'unary') return (node.operator === '-' ? -1 : 1) * numeric(evalAstNode(node.value, current, readCell, tick));
  if (node.type === 'range') return evalRangeNode(node, current, readCell);
  if (node.type === 'binary') {
    const l = scalar(evalAstNode(node.left, current, readCell, tick));
    const r = scalar(evalAstNode(node.right, current, readCell, tick));
    return evalBinary(node.operator, l, r);
  }
  if (node.name === 'IF') {
    if (node.args.length < 2 || node.args.length > 3) error('#VALUE!');
    const cond = evalAstNode(node.args[0], current, readCell, tick);
    return evalAstNode(cond ? node.args[1] : node.args[2] ?? { type: 'literal', value: false }, current, readCell, tick);
  }
  if (node.name === 'IFERROR') {
    if (node.args.length !== 2) error('#VALUE!');
    try { return evalAstNode(node.args[0], current, readCell, tick); }
    catch (err) { if (err instanceof CalculationError) return evalAstNode(node.args[1], current, readCell, tick); throw err; }
  }
  const evalArg = arg => evalAstNode(arg, current, readCell, tick);
  const lazyExt = evalLazyExtended(node, evalArg, { scalar, numeric, error, isCalcError: err => err instanceof CalculationError });
  if (lazyExt !== undefined) return lazyExt;
  const evaluated = node.args.map(arg => ({ arg, value: evalArg(arg) }));
  const values = evaluated.flatMap(({ value }) => (Array.isArray(value) ? value : [value]));
  const cond = evalConditionalAggregate(node.name, evaluated);
  if (cond !== undefined) return cond;
  const extended = evalLookupAndExtended(node.name, evaluated, { scalar, numeric, finite, matchesCriteria, error });
  if (extended !== undefined) return extended;
  const finDate = evalFinancialAndDate(node.name, evaluated, { scalar, numeric, finite, error });
  if (finDate !== undefined) return finDate;
  const math = evalMathFunction(node.name, values);
  if (math !== undefined) return math;
  const text = evalTextFunction(node.name, values);
  if (text !== undefined) return text;
  return evalAggregateAndLogic(node.name, evaluated, values);
}

export function workbookCalculator(model) {
  const cache = new Map(), visiting = new Set();
  let steps = 0;
  const sheets = new Map(model.sheets.map(sheet => [sheet.name.toLowerCase(), sheet]));
  const tick = () => { if (++steps > 100000) error('#VALUE!'); };

  function readCell(sheetName, key) {
    const sheet = sheets.get(sheetName.toLowerCase());
    if (!sheet) error('#REF!');
    try {
      const at = coordinates(key);
      if (at.row >= sheet.rowCount || at.column >= sheet.columnCount) error('#REF!');
    } catch { error('#REF!'); }
    const identity = `${sheet.id}!${key}`;
    if (cache.has(identity)) return cache.get(identity);
    if (visiting.has(identity)) error('#CYCLE!');
    const value = sheet.cells[key]?.value ?? '';
    if (typeof value !== 'string' || !value.startsWith('=')) return value;
    visiting.add(identity);
    try {
      const out = evalAstNode(parse(value.slice(1)), sheet.name, readCell, tick);
      cache.set(identity, out);
      return out;
    } finally { visiting.delete(identity); }
  }

  const result = (sheetName, key) => {
    steps = 0;
    try { return { value: readCell(sheetName, key), error: null }; }
    catch (failure) { return { value: null, error: failure instanceof CalculationError ? failure.message : '#VALUE!' }; }
  };
  return { result, value(sheetName, key) { const out = result(sheetName, key); return out.error ?? out.value; }, supported: [...SUPPORTED_FUNCTIONS] };
}

export function displayValue(value, format = 'general') {
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value !== 'number') return String(value);
  if (format === 'currency') return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
  if (format === 'percent') return new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 2 }).format(value);
  if (format === 'number') return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value);
  if (format === 'date') {
    const date = new Date(Date.UTC(1899, 11, 30) + value * 86400000);
    return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : '#NUM!';
  }
  return String(value);
}
