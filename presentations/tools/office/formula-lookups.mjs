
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

function asRangeArray(value) {
  return Array.isArray(value) ? value : [value];
}

function evalVlookup(evaluated, { scalar, numeric, error }) {
  if (evaluated.length < 3 || evaluated.length > 4) error('#VALUE!');
  const needle = scalar(evaluated[0].value), table = evaluated[1].value;
  if (!Array.isArray(table)) error('#VALUE!');
  const rows = table.rows ?? table.length, cols = table.cols ?? 1;
  const colIdx = Math.trunc(numeric(evaluated[2].value));
  if (colIdx < 1) error('#VALUE!');
  if (colIdx > cols) error('#REF!');
  const approx = evaluated.length < 4 ? true : Boolean(scalar(evaluated[3].value));
  if (!approx) {
    for (let r = 0; r < rows; r += 1) {
      if (valuesEqual(table[r * cols], needle)) return table[r * cols + colIdx - 1];
    }
    error('#N/A');
  }
  let best = -1;
  for (let r = 0; r < rows; r += 1) {
    const cmp = compareOrdered(table[r * cols], needle);
    if (cmp === null) continue;
    if (cmp <= 0) best = r;
    else break;
  }
  if (best < 0) error('#N/A');
  return table[best * cols + colIdx - 1];
}

function evalHlookup(evaluated, { scalar, numeric, error }) {
  if (evaluated.length < 3 || evaluated.length > 4) error('#VALUE!');
  const needle = scalar(evaluated[0].value), table = evaluated[1].value;
  if (!Array.isArray(table)) error('#VALUE!');
  const rows = table.rows ?? 1, cols = table.cols ?? table.length;
  const rowIdx = Math.trunc(numeric(evaluated[2].value));
  if (rowIdx < 1) error('#VALUE!');
  if (rowIdx > rows) error('#REF!');
  const approx = evaluated.length < 4 ? true : Boolean(scalar(evaluated[3].value));
  if (!approx) {
    for (let c = 0; c < cols; c += 1) {
      if (valuesEqual(table[c], needle)) return table[(rowIdx - 1) * cols + c];
    }
    error('#N/A');
  }
  let best = -1;
  for (let c = 0; c < cols; c += 1) {
    const cmp = compareOrdered(table[c], needle);
    if (cmp === null) continue;
    if (cmp <= 0) best = c;
    else break;
  }
  if (best < 0) error('#N/A');
  return table[(rowIdx - 1) * cols + best];
}

function evalIndex(evaluated, { numeric, error }) {
  if (evaluated.length < 2 || evaluated.length > 3) error('#VALUE!');
  const table = evaluated[0].value;
  if (!Array.isArray(table)) error('#VALUE!');
  const rows = table.rows ?? table.length, cols = table.cols ?? 1;
  const rowNum = Math.trunc(numeric(evaluated[1].value));
  if (evaluated.length === 2 && rows === 1 && cols > 1) {
    if (rowNum < 1) error('#VALUE!');
    if (rowNum > cols) error('#REF!');
    return table[rowNum - 1];
  }
  const colNum = evaluated.length === 3 ? Math.trunc(numeric(evaluated[2].value)) : 1;
  if (rowNum < 1 || colNum < 1) error('#VALUE!');
  if (rowNum > rows || colNum > cols) error('#REF!');
  return table[(rowNum - 1) * cols + (colNum - 1)];
}

function evalMatch(evaluated, { scalar, numeric, error }) {
  if (evaluated.length < 2 || evaluated.length > 3) error('#VALUE!');
  const needle = scalar(evaluated[0].value), arr = evaluated[1].value;
  if (!Array.isArray(arr) || ((arr.rows ?? arr.length) > 1 && (arr.cols ?? 1) > 1)) error('#N/A');
  const mode = evaluated.length < 3 ? 1 : Math.trunc(numeric(evaluated[2].value));
  if (mode === 0) {
    for (let i = 0; i < arr.length; i += 1) if (valuesEqual(arr[i], needle)) return i + 1;
    error('#N/A');
  }
  let best = -1;
  for (let i = 0; i < arr.length; i += 1) {
    const cmp = compareOrdered(arr[i], needle);
    if (cmp === null) continue;
    if (mode > 0) { if (cmp <= 0) best = i; else break; }
    else { if (cmp >= 0) best = i; else break; }
  }
  if (best < 0) error('#N/A');
  return best + 1;
}

function evalMultiCriteria(name, evaluated, { finite, matchesCriteria, error }) {
  if (name === 'AVERAGEIF') {
    if (evaluated.length < 2 || evaluated.length > 3) error('#VALUE!');
    const range = asRangeArray(evaluated[0].value);
    const avgRange = evaluated.length === 3 ? asRangeArray(evaluated[2].value) : range;
    let total = 0, count = 0;
    for (let i = 0; i < range.length; i += 1) {
      if (matchesCriteria(range[i], evaluated[1].value) && typeof avgRange[i] === 'number') {
        total += avgRange[i];
        count += 1;
      }
    }
    if (!count) error('#DIV/0!');
    return finite(total / count);
  }
  if (name === 'SUMIFS') {
    if (evaluated.length < 3 || evaluated.length % 2 !== 1) error('#VALUE!');
    const sumRange = asRangeArray(evaluated[0].value);
    const pairs = [];
    for (let k = 1; k < evaluated.length; k += 2) {
      const critRange = asRangeArray(evaluated[k].value);
      if (critRange.length !== sumRange.length) error('#VALUE!');
      pairs.push([critRange, evaluated[k + 1].value]);
    }
    let total = 0;
    for (let i = 0; i < sumRange.length; i += 1) {
      if (typeof sumRange[i] === 'number' && pairs.every(([r, c]) => matchesCriteria(r[i], c))) total += sumRange[i];
    }
    return finite(total);
  }
  if (name === 'COUNTIFS') {
    if (evaluated.length < 2 || evaluated.length % 2 !== 0) error('#VALUE!');
    const pairs = [];
    const expectedLen = asRangeArray(evaluated[0].value).length;
    for (let k = 0; k < evaluated.length; k += 2) {
      const critRange = asRangeArray(evaluated[k].value);
      if (critRange.length !== expectedLen) error('#VALUE!');
      pairs.push([critRange, evaluated[k + 1].value]);
    }
    let count = 0;
    for (let i = 0; i < expectedLen; i += 1) {
      if (pairs.every(([r, c]) => matchesCriteria(r[i], c))) count += 1;
    }
    return count;
  }
  return undefined;
}

function evalSubstitute(evaluated, { scalar, numeric, error }) {
  if (evaluated.length < 3 || evaluated.length > 4) error('#VALUE!');
  const text = String(scalar(evaluated[0].value) ?? '');
  const oldStr = String(scalar(evaluated[1].value) ?? '');
  const newStr = String(scalar(evaluated[2].value) ?? '');
  if (!oldStr) return text;
  if (evaluated.length === 3) return text.replaceAll(oldStr, newStr);
  const instance = Math.trunc(numeric(evaluated[3].value));
  if (instance < 1) error('#VALUE!');
  let seen = 0, pos = 0;
  while (pos <= text.length) {
    const hit = text.indexOf(oldStr, pos);
    if (hit < 0) return text;
    seen += 1;
    if (seen === instance) return text.slice(0, hit) + newStr + text.slice(hit + oldStr.length);
    pos = hit + oldStr.length;
  }
  return text;
}

function evalFind(evaluated, { scalar, numeric, error }) {
  if (evaluated.length < 2 || evaluated.length > 3) error('#VALUE!');
  const needle = String(scalar(evaluated[0].value) ?? '');
  const within = String(scalar(evaluated[1].value) ?? '');
  const start = evaluated.length === 3 ? Math.trunc(numeric(evaluated[2].value)) : 1;
  if (start < 1 || start > within.length + 1) error('#VALUE!');
  const idx = within.indexOf(needle, start - 1);
  if (idx < 0) error('#VALUE!');
  return idx + 1;
}

function evalTextJoin(evaluated, { scalar, error }) {
  if (evaluated.length < 3) error('#VALUE!');
  const delimiter = String(scalar(evaluated[0].value) ?? '');
  const ignoreEmpty = Boolean(scalar(evaluated[1].value));
  const parts = [];
  for (let i = 2; i < evaluated.length; i += 1) {
    const items = asRangeArray(evaluated[i].value);
    for (const item of items) {
      const str = String(item ?? '');
      if (ignoreEmpty && str === '') continue;
      parts.push(str);
    }
  }
  const joined = parts.join(delimiter);
  if (joined.length > 32767) error('#VALUE!');
  return joined;
}

export function evalLookupAndExtended(name, evaluated, helpers) {
  if (name === 'VLOOKUP') return evalVlookup(evaluated, helpers);
  if (name === 'HLOOKUP') return evalHlookup(evaluated, helpers);
  if (name === 'INDEX') return evalIndex(evaluated, helpers);
  if (name === 'MATCH') return evalMatch(evaluated, helpers);
  if (name === 'SUBSTITUTE') return evalSubstitute(evaluated, helpers);
  if (name === 'FIND') return evalFind(evaluated, helpers);
  if (name === 'TEXTJOIN') return evalTextJoin(evaluated, helpers);
  return evalMultiCriteria(name, evaluated, helpers);
}
