import { initial, validate, uid, style, paragraph, fail, LIMITS } from '../../tools/office/model.mjs';

const MAX_MD_BYTES = 2 * 1024 * 1024;
const MAX_TABLE_ROWS = 100;
const MAX_TABLE_COLS = 30;

function formatRunsMarkdown(runs) {
  const out = [];
  for (const run of Array.isArray(runs) ? runs : []) {
    const text = String(run?.text ?? '');
    if (!text) continue;
    const bold = Boolean(run?.style?.bold);
    const italic = Boolean(run?.style?.italic);
    const trimmed = text.trim();
    if (!trimmed) { out.push(text); continue; }
    const lead = text.slice(0, text.indexOf(trimmed));
    const trail = text.slice(text.indexOf(trimmed) + trimmed.length);
    const wrapped = bold && italic ? `***${trimmed}***` : bold ? `**${trimmed}**` : italic ? `*${trimmed}*` : trimmed;
    out.push(`${lead}${wrapped}${trail}`);
  }
  return out.join('');
}

function escapePipeCell(runs) {
  return formatRunsMarkdown(runs).replace(/\r?\n/g, ' ').replaceAll('|', '\\|').trim();
}

function renderMarkdownTable(rows) {
  if (!Array.isArray(rows) || !rows.length) return [];
  const colCount = Math.max(1, ...rows.map(r => (Array.isArray(r) ? r.length : 0)));
  const normalizeRow = row => Array.from({ length: colCount }, (_, c) => escapePipeCell(row?.[c] ?? []));
  const header = `| ${normalizeRow(rows[0]).join(' | ')} |`;
  const sep = `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`;
  const body = rows.slice(1).map(r => `| ${normalizeRow(r).join(' | ')} |`);
  return [header, sep, ...body, ''];
}

function renderWordMarkdown(model) {
  const lines = [];
  for (const page of model.pages ?? []) {
    let numbered = 0;
    for (const block of page.blocks ?? []) {
      if (block.type === 'table') {
        numbered = 0;
        lines.push(...renderMarkdownTable(block.rows));
        continue;
      }
      if (block.type === 'image') {
        numbered = 0;
        lines.push('![Embedded image](embedded-image)', '');
        continue;
      }
      const text = formatRunsMarkdown(block.runs).trim();
      if (!text) continue;
      if (block.list === 'number') {
        numbered += 1;
        lines.push(`${numbered}. ${text}`);
        continue;
      }
      numbered = 0;
      if (block.list === 'bullet') { lines.push(`- ${text}`); continue; }
      const prefix = block.style === 'title' ? '# ' : block.style === 'heading1' ? '## ' : block.style === 'heading2' ? '### ' : '';
      lines.push(`${prefix}${text}`, '');
    }
  }
  if (!lines.length) lines.push(`# ${model.title}`, '');
  return Buffer.from(`${lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`, 'utf8');
}

function renderDeckMarkdown(model) {
  const lines = [`# ${model.title}`, ''];
  for (const [index, page] of (model.pages ?? []).entries()) {
    lines.push(`## Slide ${index + 1}: ${page.name || `Slide ${index + 1}`}`, '');
    for (const obj of page.objects ?? []) {
      if (obj.type === 'text') {
        const text = formatRunsMarkdown(obj.runs).trim();
        if (text) lines.push(text, '');
      } else if (obj.type === 'table') {
        lines.push(...renderMarkdownTable(obj.rows));
      } else if (obj.type === 'image') {
        lines.push('![Slide image](embedded-image)', '');
      }
    }
    const notes = String(page.notes ?? '').trim();
    if (notes) {
      for (const noteLine of notes.split(/\r?\n/)) {
        lines.push(`> ${noteLine}`);
      }
      lines.push('');
    }
  }
  return Buffer.from(`${lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`, 'utf8');
}

/** Render a validated Word or PowerPoint document as UTF-8 Markdown while refusing Excel workbooks. */
export function renderMarkdown(model) {
  const valid = validate(model);
  if (valid.kind === 'xlsx') {
    fail('office_format_mismatch', 'Markdown export is available for Word documents and PowerPoint presentations only; export workbooks as CSV or XLSX.', 400);
  }
  return valid.kind === 'docx' ? renderWordMarkdown(valid) : renderDeckMarkdown(valid);
}

function parseInlineRuns(text, baseStyle) {
  const runs = [];
  const token = /(\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let last = 0, match;
  while ((match = token.exec(text)) !== null) {
    if (match.index > last) runs.push({ text: text.slice(last, match.index), style: style(baseStyle) });
    const raw = match[0];
    if (raw.startsWith('***')) runs.push({ text: raw.slice(3, -3), style: style({ ...baseStyle, bold: true, italic: true }) });
    else if (raw.startsWith('**')) runs.push({ text: raw.slice(2, -2), style: style({ ...baseStyle, bold: true }) });
    else runs.push({ text: raw.slice(1, -1), style: style({ ...baseStyle, italic: true }) });
    last = token.lastIndex;
  }
  if (last < text.length) runs.push({ text: text.slice(last), style: style(baseStyle) });
  return runs.length ? runs : [{ text: '', style: style(baseStyle) }];
}

function splitPipeRow(line) {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split(/(?<!\\)\|/).map(cell => cell.replaceAll('\\|', '|').trim());
}

function isTableSeparator(line) {
  const cells = splitPipeRow(line);
  return cells.length > 0 && cells.every(cell => /^:?-{3,}:?$/.test(cell));
}

function titleFromFilename(filename) {
  const base = String(filename || '').split(/[\\/]/).pop() || '';
  const stem = base.replace(/\.(?:md|markdown)$/i, '').trim();
  return stem ? stem.slice(0, 120) : 'Imported Markdown';
}

function makeStyledParagraph(text, kind, list = 'none') {
  const base = kind === 'title' ? { fontSize: 24, bold: true }
    : kind === 'heading1' ? { fontSize: 18, bold: true }
    : kind === 'heading2' ? { fontSize: 14, bold: true }
    : { fontSize: 12 };
  const blk = paragraph('');
  blk.style = kind;
  blk.list = list;
  blk.runs = parseInlineRuns(text, base);
  return blk;
}

function parseMarkdownTable(rawLines, startIndex) {
  const tableRows = [splitPipeRow(rawLines[startIndex].trim())];
  let i = startIndex + 2;
  while (i < rawLines.length && rawLines[i].trim().includes('|') && tableRows.length < MAX_TABLE_ROWS) {
    tableRows.push(splitPipeRow(rawLines[i]));
    i += 1;
  }
  const cols = Math.min(MAX_TABLE_COLS, Math.max(1, ...tableRows.map(r => r.length)));
  const block = {
    id: uid(),
    type: 'table',
    rows: tableRows.map((row, rIdx) => Array.from({ length: cols }, (_, c) => parseInlineRuns(row[c] ?? '', { fontSize: 11, bold: rIdx === 0 }))),
  };
  return { block, nextIndex: i };
}

function parseMarkdownBlocks(rawLines, findings) {
  const blocks = [];
  let inFence = false, i = 0;
  while (i < rawLines.length && blocks.length < LIMITS.blocks) {
    const line = rawLines[i];
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      findings.add('Fenced code blocks are imported as plain editable paragraphs; the exact original Markdown remains retained.');
      i += 1; continue;
    }
    if (inFence) {
      if (line.trim()) blocks.push(makeStyledParagraph(line, 'normal'));
      i += 1; continue;
    }
    const trimmed = line.trim();
    if (!trimmed) { i += 1; continue; }
    if (/<[a-z][^>]*>/i.test(trimmed)) findings.add('Inline HTML tags in Markdown are preserved as plain text in the editable document.');
    if (/!\[[^\]]*\]\([^)]+\)/.test(trimmed)) findings.add('External Markdown image links are kept as plain text; embedded images are not fetched automatically.', 'loss');
    if (trimmed.includes('|') && i + 1 < rawLines.length && isTableSeparator(rawLines[i + 1])) {
      const parsed = parseMarkdownTable(rawLines, i);
      blocks.push(parsed.block);
      i = parsed.nextIndex;
      continue;
    }
    const heading = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (heading) {
      const level = heading[1].length;
      blocks.push(makeStyledParagraph(heading[2].trim(), level === 1 ? 'title' : level === 2 ? 'heading1' : 'heading2'));
      i += 1; continue;
    }
    const bullet = /^[-*+]\s+(.+)$/.exec(trimmed);
    if (bullet) { blocks.push(makeStyledParagraph(bullet[1].trim(), 'normal', 'bullet')); i += 1; continue; }
    const ordered = /^\d+\.\s+(.+)$/.exec(trimmed);
    if (ordered) { blocks.push(makeStyledParagraph(ordered[1].trim(), 'normal', 'number')); i += 1; continue; }
    const quote = /^>\s?(.*)$/.exec(trimmed);
    blocks.push(makeStyledParagraph(quote ? quote[1].trim() : trimmed, 'normal'));
    i += 1;
  }
  return blocks;
}

/** Import bounded UTF-8 Markdown bytes into a validated editable Word document with explicit findings. */
export function importMarkdown(bytes, findings, filename = '') {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_MD_BYTES) {
    fail('office_import_limit', 'Markdown imports accept 1 byte to 2 MiB.');
  }
  if (bytes.includes(0)) fail('office_import_invalid', 'Choose a valid UTF-8 Markdown (.md) file.');
  const text = bytes.toString('utf8').replace(/^\uFEFF/, '');
  const rawLines = text.split(/\r?\n/);
  const blocks = parseMarkdownBlocks(rawLines, findings);
  const firstHeading = blocks.find(b => b.type === 'paragraph' && b.style === 'title');
  const titleText = firstHeading ? firstHeading.runs.map(r => r.text).join('').trim().slice(0, 120) : titleFromFilename(filename);
  const model = initial('docx', titleText || 'Imported Markdown');
  model.pages = [{ id: uid(), name: 'Page 1', background: '#ffffff', blocks: blocks.length ? blocks : [paragraph('')] }];
  findings.add('Markdown was converted into an editable Word document; the exact original .md file is retained separately.');
  return validate(model);
}
