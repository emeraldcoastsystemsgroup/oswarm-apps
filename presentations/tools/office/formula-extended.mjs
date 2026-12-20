
const DAY_MS = 86400000;
const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);
const MIN_SERIAL = 1;
const MAX_SERIAL = 2958465;

function valuesEqual(a, b) {
  if (typeof a === 'string' && typeof b === 'string') return a.toLowerCase() === b.toLowerCase();
  return a === b;
}

function compareOrdered(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  if (typeof a === 'string' && typeof b === 'string') {
    const la = a.toLowerCase(), lb = b.toLowerCase();
    return la < lb ? -1 : la > lb ? 1 : 0;
  }
  return null;
}

function isOneDim(arr) {
  if (!Array.isArray(arr)) return false;
  return (arr.rows ?? arr.length) === 1 || (arr.cols ?? 1) === 1;
}

function findXlookupIndex(needle, lookup, matchMode, searchMode) {
  const step = searchMode === -1 ? -1 : 1;
  const start = step === 1 ? 0 : lookup.length - 1;
  let best = -1, bestVal = null;
  for (let i = start; i >= 0 && i < lookup.length; i += step) {
    if (valuesEqual(lookup[i], needle)) return i;
    if (matchMode === 0) continue;
    const cmp = compareOrdered(lookup[i], needle);
    if (cmp === null) continue;
    if (matchMode === -1 && cmp < 0 && (best < 0 || compareOrdered(lookup[i], bestVal) > 0)) {
      best = i; bestVal = lookup[i];
    } else if (matchMode === 1 && cmp > 0 && (best < 0 || compareOrdered(lookup[i], bestVal) < 0)) {
      best = i; bestVal = lookup[i];
    }
  }
  return best;
}

function evalXlookup(node, evalArg, { scalar, numeric, error }) {
  if (node.args.length < 3 || node.args.length > 6) error('#VALUE!');
  const needle = scalar(evalArg(node.args[0]));
  const lookup = evalArg(node.args[1]);
  const ret = evalArg(node.args[2]);
  if (!isOneDim(lookup) || !isOneDim(ret) || lookup.length !== ret.length || !lookup.length) error('#VALUE!');
  const matchMode = node.args.length >= 5 ? Math.trunc(numeric(evalArg(node.args[4]))) : 0;
  const searchMode = node.args.length === 6 ? Math.trunc(numeric(evalArg(node.args[5]))) : 1;
  if (![-1, 0, 1].includes(matchMode) || ![-1, 1].includes(searchMode)) error('#VALUE!');
  const idx = findXlookupIndex(needle, lookup, matchMode, searchMode);
  if (idx >= 0) return ret[idx];
  if (node.args.length >= 4) return scalar(evalArg(node.args[3]));
  error('#N/A');
}

/** Evaluate lazy modern lookup and branching functions (IFNA, IFS, SWITCH, XLOOKUP). */
export function evalLazyExtended(node, evalArg, helpers) {
  const { scalar, error, isCalcError } = helpers;
  if (node.name === 'IFNA') {
    if (node.args.length !== 2) error('#VALUE!');
    try { return evalArg(node.args[0]); }
    catch (err) {
      if (isCalcError(err) && err.message === '#N/A') return evalArg(node.args[1]);
      throw err;
    }
  }
  if (node.name === 'IFS') {
    if (node.args.length < 2 || node.args.length % 2 !== 0) error('#VALUE!');
    for (let i = 0; i < node.args.length; i += 2) {
      if (scalar(evalArg(node.args[i]))) return evalArg(node.args[i + 1]);
    }
    error('#N/A');
  }
  if (node.name === 'SWITCH') {
    if (node.args.length < 3) error('#VALUE!');
    const target = scalar(evalArg(node.args[0]));
    const hasDefault = node.args.length % 2 === 0;
    const pairEnd = hasDefault ? node.args.length - 1 : node.args.length;
    for (let i = 1; i < pairEnd; i += 2) {
      if (valuesEqual(target, scalar(evalArg(node.args[i])))) return evalArg(node.args[i + 1]);
    }
    if (hasDefault) return evalArg(node.args[node.args.length - 1]);
    error('#N/A');
  }
  if (node.name === 'XLOOKUP') return evalXlookup(node, evalArg, helpers);
  return undefined;
}

function evalTvm(name, evaluated, { numeric, finite, error }) {
  if (evaluated.length < 3 || evaluated.length > 5) error('#VALUE!');
  const rate = numeric(evaluated[0].value);
  const nper = numeric(evaluated[1].value);
  const arg3 = numeric(evaluated[2].value);
  const arg4 = evaluated.length >= 4 ? numeric(evaluated[3].value) : 0;
  const type = evaluated.length === 5 ? (numeric(evaluated[4].value) ? 1 : 0) : 0;
  if (name === 'PMT') {
    if (nper === 0) error('#NUM!');
    if (rate === 0) return finite(-(arg3 + arg4) / nper);
    const pvif = (1 + rate) ** nper;
    if (pvif === 1) error('#DIV/0!');
    return finite(((rate / (pvif - 1)) * -(arg3 * pvif + arg4)) / (1 + rate * type));
  }
  if (name === 'PV') {
    if (rate === 0) return finite(-(arg3 * nper + arg4));
    const pvif = (1 + rate) ** nper;
    return finite(-((arg3 * (1 + rate * type) * (pvif - 1)) / rate + arg4) / pvif);
  }
  if (rate === 0) return finite(-(arg4 + arg3 * nper));
  const pvif = (1 + rate) ** nper;
  return finite(-(arg4 * pvif + (arg3 * (1 + rate * type) * (pvif - 1)) / rate));
}

function evalNpv(evaluated, { numeric, finite, error }) {
  if (evaluated.length < 2) error('#VALUE!');
  const rate = numeric(evaluated[0].value);
  if (rate === -1) error('#DIV/0!');
  if (rate < -1) error('#NUM!');
  const flows = [];
  for (let i = 1; i < evaluated.length; i += 1) {
    const val = evaluated[i].value;
    if (Array.isArray(val)) {
      for (const item of val) if (typeof item === 'number' && Number.isFinite(item)) flows.push(item);
    } else {
      flows.push(numeric(val));
    }
  }
  let total = 0;
  for (let i = 0; i < flows.length; i += 1) total += flows[i] / ((1 + rate) ** (i + 1));
  return finite(total);
}

function toSerialDate(raw, { scalar, error }) {
  const val = scalar(raw);
  if (typeof val === 'number' && Number.isFinite(val)) {
    const serial = Math.trunc(val);
    if (serial < MIN_SERIAL || serial > MAX_SERIAL) error('#NUM!');
    return serial;
  }
  if (typeof val === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(val.trim());
    if (!m) error('#VALUE!');
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    const utc = new Date(Date.UTC(y, mo - 1, d));
    if (utc.getUTCFullYear() !== y || utc.getUTCMonth() !== mo - 1 || utc.getUTCDate() !== d) error('#VALUE!');
    const serial = Math.round((utc.getTime() - EXCEL_EPOCH_MS) / DAY_MS);
    if (serial < MIN_SERIAL || serial > MAX_SERIAL) error('#NUM!');
    return serial;
  }
  error('#VALUE!');
}

function serialToParts(serial) {
  const dt = new Date(EXCEL_EPOCH_MS + serial * DAY_MS);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth(), d: dt.getUTCDate() };
}

function partsToSerial(y, m, d, error) {
  const serial = Math.round((Date.UTC(y, m, d) - EXCEL_EPOCH_MS) / DAY_MS);
  if (serial < MIN_SERIAL || serial > MAX_SERIAL) error('#NUM!');
  return serial;
}

function evalDatedif(startSerial, endSerial, unit, error) {
  if (startSerial > endSerial) error('#NUM!');
  const s = serialToParts(startSerial), e = serialToParts(endSerial);
  if (unit === 'D') return endSerial - startSerial;
  let years = e.y - s.y;
  if (e.m < s.m || (e.m === s.m && e.d < s.d)) years -= 1;
  if (unit === 'Y') return years;
  let months = (e.y - s.y) * 12 + (e.m - s.m) - (e.d < s.d ? 1 : 0);
  if (unit === 'M') return months;
  if (unit === 'YM') return months - years * 12;
  if (unit === 'MD') {
    if (e.d >= s.d) return e.d - s.d;
    const prevMonthLast = new Date(Date.UTC(e.y, e.m, 0)).getUTCDate();
    return prevMonthLast - s.d + e.d;
  }
  if (unit === 'YD') {
    const anchorY = (e.m > s.m || (e.m === s.m && e.d >= s.d)) ? e.y : e.y - 1;
    const anchor = partsToSerial(anchorY, s.m, Math.min(s.d, new Date(Date.UTC(anchorY, s.m + 1, 0)).getUTCDate()), error);
    return endSerial - anchor;
  }
  error('#NUM!');
}

function evalDateFunction(name, evaluated, helpers) {
  const { scalar, numeric, error } = helpers;
  if (name === 'DAYS') {
    if (evaluated.length !== 2) error('#VALUE!');
    return toSerialDate(evaluated[0].value, helpers) - toSerialDate(evaluated[1].value, helpers);
  }
  if (name === 'DATEDIF') {
    if (evaluated.length !== 3) error('#VALUE!');
    const start = toSerialDate(evaluated[0].value, helpers);
    const end = toSerialDate(evaluated[1].value, helpers);
    const unit = String(scalar(evaluated[2].value)).trim().toUpperCase();
    return evalDatedif(start, end, unit, error);
  }
  if (name === 'EDATE' || name === 'EOMONTH') {
    if (evaluated.length !== 2) error('#VALUE!');
    const start = serialToParts(toSerialDate(evaluated[0].value, helpers));
    const offset = Math.trunc(numeric(evaluated[1].value));
    const targetMonth = start.m + offset;
    const lastDay = new Date(Date.UTC(start.y, targetMonth + 1, 0)).getUTCDate();
    const day = name === 'EOMONTH' ? lastDay : Math.min(start.d, lastDay);
    return partsToSerial(start.y, targetMonth, day, error);
  }
  return undefined;
}

/** Evaluate eager financial (PMT, PV, FV, NPV) and date (DAYS, DATEDIF, EDATE, EOMONTH) functions. */
export function evalFinancialAndDate(name, evaluated, helpers) {
  if (name === 'PMT' || name === 'PV' || name === 'FV') return evalTvm(name, evaluated, helpers);
  if (name === 'NPV') return evalNpv(evaluated, helpers);
  return evalDateFunction(name, evaluated, helpers);
}
