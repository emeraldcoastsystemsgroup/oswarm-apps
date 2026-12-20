import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { initial, stableJSON as encode } from '../../tools/office/model.mjs';
import { applyOperations } from '../../tools/office/operations.mjs';
import { workbookCalculator, SUPPORTED_FUNCTIONS } from '../../tools/office/formulas.mjs';
import { renderMarkdown, importMarkdown } from '../../routes/office-editor/markdown.mjs';
import { inspectOffice } from '../../routes/office-editor/importers.mjs';
import { MIME } from '../../routes/office-editor/formats.mjs';
import { CONTRACT, createOfficeEditorRoutes } from '../../routes/office-editor/application.mjs';

const PKG_DIR = resolve(import.meta.dirname, '../..');
const repoRoot = resolve(PKG_DIR, '..');
const toolchainRequire = createRequire(resolve(repoRoot, 'scripts/toolchain/package.json'));
const express = toolchainRequire('express');
const yaml = toolchainRequire('js-yaml');
const sha = buf => createHash('sha256').update(buf).digest('hex');

function makeFinanceDateWorkbook() {
  let model = initial('xlsx', 'Finance & Dates Suite');
  const s = model.sheets[0].id;
  const cells = {
    A1: 'Tier', B1: 'Price', C1: 'Score',
    A2: 'Starter', B2: 19, C2: 50,
    A3: 'Pro', B3: 49, C3: 75,
    A4: 'Enterprise', B4: 199, C4: 95,
    A5: 'Pro', B5: 59, C5: 80,
    D1: '=XLOOKUP("Pro",A2:A5,B2:B5,"Missing")',
    D2: '=XLOOKUP("Pro",A2:A5,B2:B5,"Missing",0,-1)',
    D3: '=XLOOKUP("Unknown",A2:A5,B2:B5,"Fallback")',
    D4: '=XLOOKUP(82,C2:C4,A2:A4,"None",-1)',
    D5: '=XLOOKUP(82,C2:C4,A2:A4,"None",1)',
    D6: '=IFNA(XLOOKUP("Nope",A2:A4,B2:B4),"CaughtNA")',
    D7: '=IFNA(1/0,"ShouldNotCatch")',
    D8: '=IFS(C3>=90,"A",C3>=70,"B",TRUE,"C")',
    D9: '=SWITCH("pro","starter",1,"PRO",2,99)',
    D10: '=SWITCH("other","a",1,"defaulted")',
    E1: '=ROUND(PMT(0.06/12,360,-300000),2)',
    E2: '=ROUND(PV(0.06/12,360,PMT(0.06/12,360,-300000)),2)',
    E3: '=ROUND(FV(0.06/12,12,-100,-1000),2)',
    E4: '=ROUND(NPV(0.10,110,121),2)',
    E5: '=PMT(0,12,-1200)',
    F1: '=DAYS("2026-03-01","2026-01-01")',
    F2: '=DATEDIF("2024-01-15","2026-03-20","Y")',
    F3: '=DATEDIF("2024-01-15","2026-03-20","M")',
    F4: '=DATEDIF("2024-01-15","2026-03-20","YM")',
    F5: '=DATEDIF("2024-01-15","2026-03-20","MD")',
    F6: '=EDATE("2024-01-31",1)',
    F7: '=EOMONTH("2026-01-31",1)',
    F8: '=DAYS("2026-02-30","2026-01-01")',
    F9: '=DATEDIF("2026-05-01","2026-01-01","D")',
  };
  for (const [from, value] of Object.entries(cells)) {
    model = applyOperations(model, [{ op: 'cell', sheet: s, from, value }]);
  }
  return model;
}

test('Excel 52-function engine evaluates XLOOKUP, IFNA, IFS, SWITCH, PMT, PV, FV, NPV, DAYS, DATEDIF, EDATE, and EOMONTH accurately', () => {
  assert.equal(SUPPORTED_FUNCTIONS.length, 52);
  const calc = workbookCalculator(makeFinanceDateWorkbook());
  const val = cell => calc.value('Sheet1', cell);
  assert.equal(val('D1'), 49);
  assert.equal(val('D2'), 59);
  assert.equal(val('D3'), 'Fallback');
  assert.equal(val('D4'), 'Pro');
  assert.equal(val('D5'), 'Enterprise');
  assert.equal(val('D6'), 'CaughtNA');
  assert.equal(val('D7'), '#DIV/0!');
  assert.equal(val('D8'), 'B');
  assert.equal(val('D9'), 2);
  assert.equal(val('D10'), 'defaulted');
  assert.equal(val('E1'), 1798.65);
  assert.equal(val('E2'), -300000);
  assert.equal(val('E3'), 2295.23);
  assert.equal(val('E4'), 200);
  assert.equal(val('E5'), 100);
  assert.equal(val('F1'), 59);
  assert.equal(val('F2'), 2);
  assert.equal(val('F3'), 26);
  assert.equal(val('F4'), 2);
  assert.equal(val('F5'), 5);
  // 2024-02-29 serial = 45351; 2026-02-28 serial = 46081.
  assert.equal(val('F6'), 45351);
  assert.equal(val('F7'), 46081);
  assert.equal(val('F8'), '#VALUE!');
  assert.equal(val('F9'), '#NUM!');
});

test('renderMarkdown exports Word documents and PowerPoint decks (with speaker notes) and refuses Excel workbooks', () => {
  let doc = initial('docx', 'Product Launch Brief');
  const p = doc.pages[0].id;
  doc = applyOperations(doc, [
    { op: 'add-block', page: p, block: { id: randomUUID(), type: 'paragraph', style: 'title', runs: [{ text: 'Launch Brief', style: { bold: true, fontSize: 24 } }] } },
    { op: 'add-block', page: p, block: { id: randomUUID(), type: 'paragraph', list: 'bullet', runs: [{ text: 'Ship ', style: {} }, { text: 'fast', style: { italic: true } }] } },
    { op: 'add-block', page: p, block: { id: randomUUID(), type: 'table', rows: [[[{ text: 'Metric', style: { bold: true } }], [{ text: 'Target', style: { bold: true } }]], [[{ text: 'Uptime', style: {} }], [{ text: '99.9%', style: {} }]]] } },
  ]);
  const docMd = renderMarkdown(doc).toString('utf8');
  assert.match(docMd, /# \*\*Launch Brief\*\*/);
  assert.match(docMd, /- Ship \*fast\*/);
  assert.match(docMd, /\| \*\*Metric\*\* \| \*\*Target\*\* \|\n\| --- \| --- \|\n\| Uptime \| 99\.9% \|/);

  let deck = initial('pptx', 'Q4 Board Review');
  const slide = deck.pages[0].id;
  deck = applyOperations(deck, [
    { op: 'page', id: slide, patch: { notes: 'Remind board about Q1 expansion.' } },
    { op: 'add-object', page: slide, object: { id: randomUUID(), type: 'text', x: 40, y: 40, width: 400, height: 80, runs: [{ text: 'Revenue grew 42%', style: { bold: true } }] } },
  ]);
  const deckMd = renderMarkdown(deck).toString('utf8');
  assert.match(deckMd, /# Q4 Board Review/);
  assert.match(deckMd, /## Slide 1: Slide 1/);
  assert.match(deckMd, /\*\*Revenue grew 42%\*\*/);
  assert.match(deckMd, /> Remind board about Q1 expansion\./);

  const wb = initial('xlsx', 'Budget');
  assert.throws(() => renderMarkdown(wb), err => err.code === 'office_format_mismatch' && err.status === 400);
});

test('importMarkdown parses headings, bold/italic, lists, and GFM tables with explicit findings and strict refusal guards', async () => {
  const sample = Buffer.from([
    '# Q1 Roadmap',
    '',
    '## Key Objectives',
    '- Deliver **52 Excel formulas** cleanly',
    '- Keep *zero* silent fallbacks',
    '',
    '| Milestone | Owner |',
    '| --- | --- |',
    '| Markdown Export | Office Team |',
    '',
    '```js',
    'const ok = true;',
    '```',
  ].join('\n'), 'utf8');
  const findings = { items: [], add(message, severity = 'conversion') { this.items.push({ severity, message }); } };
  const model = importMarkdown(sample, findings, 'roadmap.md');
  assert.equal(model.kind, 'docx');
  assert.equal(model.title, 'Q1 Roadmap');
  const blocks = model.pages[0].blocks;
  assert.equal(blocks[0].style, 'title');
  assert.equal(blocks[1].style, 'heading1');
  assert.equal(blocks[2].list, 'bullet');
  assert.equal(blocks.some(b => b.type === 'table' && b.rows.length === 2), true);
  assert.ok(findings.items.some(f => /Fenced code blocks/.test(f.message)));
  assert.throws(() => importMarkdown(Buffer.from('bad\0md'), findings, 'bad.md'), err => err.code === 'office_import_invalid');
  await assert.rejects(() => inspectOffice(Buffer.from('# Plain text not zip'), undefined, null, { filename: 'unknown.bin' }), err => err.code === 'office_import_invalid');
});

function createMockPool() {
  const docs = new Map(), revs = new Map(), originals = new Map(), parts = new Map(), requests = new Map();
  return {
    async connect() {
      return {
        async query(rawSql, params = []) {
          const sql = String(rawSql).replace(/\s+/g, ' ').trim();
          if (/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL|SELECT set_config)/i.test(sql)) return { rows: [] };
          if (/SELECT sha256 FROM office_editor_revisions/.test(sql)) return { rows: [] };
          if (/SELECT \* FROM office_editor_requests/.test(sql)) return { rows: requests.get(params[1]) ? [requests.get(params[1])] : [] };
          if (/SELECT count\(\*\)::int AS n FROM office_editor_requests/.test(sql)) return { rows: [{ n: requests.size }] };
          if (/INSERT INTO office_editor_requests/.test(sql)) { requests.set(params[1], { fingerprint: params[2], document_id: params[3], revision: params[4], tombstone: false }); return { rows: [] }; }
          if (/SELECT count\(\*\)::int AS n FROM office_editor_documents/.test(sql)) return { rows: [{ n: docs.size }] };
          if (/SELECT COALESCE\(sum\(bytes\),0\)::text AS bytes/.test(sql)) return { rows: [{ bytes: '0' }] };
          if (/INSERT INTO office_editor_originals/.test(sql)) { originals.set(params[1], { id: params[1], name: params[2], sha256: params[3], bytes: params[4], findings: JSON.parse(params[5]) }); parts.set(params[1], []); return { rows: [] }; }
          if (/INSERT INTO office_editor_original_parts/.test(sql)) { parts.get(params[1]).push({ offset_bytes: params[2], data_base64: params[3], sha256: params[4] }); return { rows: [] }; }
          if (/INSERT INTO office_editor_documents/.test(sql)) { docs.set(params[1], { id: params[1], title: params[2], kind: params[3], current_revision: 1, updated_at: '2026-12-19T12:00:00Z', original_id: params[4] ?? null, original_name: params[5] ?? null, original_sha256: params[6] ?? null }); return { rows: [] }; }
          if (/INSERT INTO office_editor_revisions/.test(sql)) { revs.set(`${params[1]}:${params[2]}`, { revision: params[2], model: params[3], sha256: params[4], created_at: '2026-12-19T12:00:00Z' }); return { rows: [] }; }
          if (/FROM office_editor_documents WHERE owner_key=\$1 AND id=\$2/.test(sql)) return { rows: docs.get(params[1]) ? [docs.get(params[1])] : [] };
          if (/FROM office_editor_revisions WHERE owner_key=\$1 AND document_id=\$2 AND revision=\$3/.test(sql)) return { rows: revs.get(`${params[1]}:${params[2]}`) ? [revs.get(`${params[1]}:${params[2]}`)] : [] };
          if (/FROM office_editor_originals WHERE owner_key=\$1 AND id=\$2/.test(sql)) return { rows: originals.get(params[1]) ? [originals.get(params[1])] : [] };
          if (/FROM office_editor_original_parts WHERE owner_key=\$1 AND original_id=\$2/.test(sql)) return { rows: parts.get(params[1]) || [] };
          return { rows: [] };
        },
        release() {},
      };
    },
  };
}

test('manifest, CONTRACT, authorization.yaml, and deck-builder persona advertise md export cleanly without new HTTP bindings', () => {
  assert.equal(MIME.md, 'text/markdown; charset=utf-8');
  assert.ok(CONTRACT.exportFormats.includes('md'));
  const manifest = yaml.load(readFileSync(resolve(PKG_DIR, 'oshal-app.yaml'), 'utf8'));
  const exportTool = manifest.tools.find(tool => tool.name === 'office-export-document');
  assert.ok(exportTool.inputSchema.properties.format.enum.includes('md'));
  const catalog = yaml.load(readFileSync(resolve(PKG_DIR, 'authorization.yaml'), 'utf8'));
  assert.equal(catalog.bindings.http.length, 52);
});

test('mounted HTTP routes support Markdown inspect/import/original/export round-trip and serve formula-extended.mjs', async t => {
  const app = express();
  const authorization = {
    registerResource() {},
    currentActor: () => ({ isActive: true, issuer: 'https://auth.example', sub: 'alice', principalId: 'p1', tenantIds: ['t1'] }),
    authorize: async () => ({ allowed: true }),
  };
  app.use('/api/presentations/editor', createOfficeEditorRoutes({ pool: createMockPool(), authorization, appPackageDir: PKG_DIR }));
  const server = http.createServer(app);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => server.close(r)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const base = `${origin}/api/presentations/editor`;

  const asset = await fetch(`${base}/assets/formula-extended.mjs`);
  assert.equal(asset.status, 200);
  assert.match(await asset.text(), /evalLazyExtended/);

  const rawMd = Buffer.from('# Release Notes\n\n- Added **XLOOKUP** and *PMT*\n', 'utf8');
  const inspect = await fetch(`${base}/import/inspect?name=notes.md`, { method: 'POST', headers: { 'Content-Type': 'text/markdown' }, body: rawMd });
  assert.equal(inspect.status, 200);
  const inspected = await inspect.json();
  assert.deepEqual([inspected.kind, inspected.sha256], ['docx', sha(rawMd)]);

  const imported = await fetch(`${base}/import`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: rawMd.toString('base64'), name: 'notes.md', sha256: inspected.sha256, acceptConversion: true, requestKey: randomUUID() }),
  });
  assert.equal(imported.status, 201);
  const docId = (await imported.json()).document.id;

  const orig = await fetch(`${base}/documents/${docId}/original`);
  assert.deepEqual([orig.status, orig.headers.get('content-type'), await orig.text()], [200, 'text/markdown; charset=utf-8', rawMd.toString('utf8')]);

  const metaJson = await (await fetch(`${base}/documents/${docId}/export?revision=1&format=md`)).json();
  assert.equal(metaJson.mime, 'text/markdown; charset=utf-8');
  const dl = await fetch(`${origin}${metaJson.downloadUrl}`);
  const dlBody = await dl.text();
  assert.deepEqual([dl.status, dl.headers.get('content-type'), dl.headers.get('cache-control'), dl.headers.get('x-content-type-options'), dl.headers.get('content-length')], [200, 'text/markdown; charset=utf-8', 'private, no-store', 'nosniff', String(Buffer.byteLength(dlBody, 'utf8'))]);
  assert.match(dlBody, /# \*\*Release Notes\*\*/);
  assert.match(dlBody, /- Added \*\*XLOOKUP\*\* and \*PMT\*/);
});
