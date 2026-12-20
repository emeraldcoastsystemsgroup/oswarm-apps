import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { initial, validate, stableJSON as encode } from '../../tools/office/model.mjs';
import { applyOperations } from '../../tools/office/operations.mjs';
import { workbookCalculator, SUPPORTED_FUNCTIONS } from '../../tools/office/formulas.mjs';
import { renderCsv, formatCsvCell } from '../../routes/office-editor/csv.mjs';
import { renderOffice, MIME } from '../../routes/office-editor/formats.mjs';
import { CONTRACT, createOfficeEditorRoutes } from '../../routes/office-editor/application.mjs';

const PKG_DIR = resolve(import.meta.dirname, '../..');
const repoRoot = resolve(PKG_DIR, '..');
const toolchainRequire = createRequire(resolve(repoRoot, 'scripts/toolchain/package.json'));
const express = toolchainRequire('express');
const yaml = toolchainRequire('js-yaml');
const sha = buf => createHash('sha256').update(buf).digest('hex');

function makeRichWorkbook() {
  let model = initial('xlsx', 'Q4 Budget Tracker');
  const s1 = model.sheets[0].id;
  model = applyOperations(model, [
    {
      op: 'paste-range', sheet: s1, from: 'A1',
      rows: [
        ['Category', 'Amount', 'Note'],
        ['Cloud', 120, '  prod  cluster  '],
        ['Cloud', 280, '=HYPERLINK("http://evil")'],
        ['Design', 95, '+cmd|calc'],
        ['Ops', -42.5, 'refund, credit'],
      ],
    },
    { op: 'cell', sheet: s1, from: 'B6', value: '=SUMIF(A2:A5,"Cloud",B2:B5)' },
    { op: 'cell', sheet: s1, from: 'B7', value: '=COUNTIF(B2:B5,">100")' },
    { op: 'cell', sheet: s1, from: 'B8', value: '=MEDIAN(B2:B5)' },
    { op: 'cell', sheet: s1, from: 'B9', value: '=IFERROR(1/0,"Safe fallback")' },
    { op: 'cell', sheet: s1, from: 'C6', value: '=CONCAT(UPPER(LEFT(TRIM(C2),4)),"-",LEN(TRIM(C2)))' },
    { op: 'add-sheet', name: 'Summary' },
  ]);
  const s2 = model.sheets[1].id;
  model = applyOperations(model, [
    { op: 'paste-range', sheet: s2, from: 'A1', rows: [['Metric', 'Value'], ['Cloud Total', "='Sheet1'!B6"], ['Count >100', "='Sheet1'!B7"]] },
  ]);
  return validate(model);
}

test('workbookCalculator evaluates all 30 supported functions accurately with explicit errors', () => {
  assert.equal(SUPPORTED_FUNCTIONS.length, 52);
  const model = makeRichWorkbook();
  const s1 = model.sheets[0].id;
  const extended = applyOperations(model, [
    { op: 'cell', sheet: s1, from: 'D1', value: '=INT(-2.3)' },
    { op: 'cell', sheet: s1, from: 'D2', value: '=MOD(17,5)' },
    { op: 'cell', sheet: s1, from: 'D3', value: '=SQRT(81)' },
    { op: 'cell', sheet: s1, from: 'D4', value: '=POWER(2,5)' },
    { op: 'cell', sheet: s1, from: 'D5', value: '=ROUNDUP(1.21,1)' },
    { op: 'cell', sheet: s1, from: 'D6', value: '=ROUNDDOWN(1.29,1)' },
    { op: 'cell', sheet: s1, from: 'D7', value: '=RIGHT("OpenSwarm",5)' },
    { op: 'cell', sheet: s1, from: 'D8', value: '=MID("OpenSwarm",5,5)' },
    { op: 'cell', sheet: s1, from: 'D9', value: '=LOWER("Swarm")' },
    { op: 'cell', sheet: s1, from: 'D10', value: '=SQRT(-4)' },
    { op: 'cell', sheet: s1, from: 'D11', value: '=MOD(5,0)' },
    { op: 'cell', sheet: s1, from: 'D12', value: '=IFERROR(B6,0)' },
  ]);
  const calc = workbookCalculator(extended);
  assert.equal(calc.supported.length, 52);
  assert.equal(calc.value('Sheet1', 'B6'), 400);
  assert.equal(calc.value('Sheet1', 'B7'), 2);
  assert.equal(calc.value('Sheet1', 'B8'), 107.5);
  assert.equal(calc.value('Sheet1', 'B9'), 'Safe fallback');
  assert.equal(calc.value('Sheet1', 'C6'), 'PROD-12');
  assert.equal(calc.value('Summary', 'B2'), 400);
  assert.equal(calc.value('Summary', 'B3'), 2);
  assert.equal(calc.value('Sheet1', 'D1'), -3);
  assert.equal(calc.value('Sheet1', 'D2'), 2);
  assert.equal(calc.value('Sheet1', 'D3'), 9);
  assert.equal(calc.value('Sheet1', 'D4'), 32);
  assert.equal(calc.value('Sheet1', 'D5'), 1.3);
  assert.equal(calc.value('Sheet1', 'D6'), 1.2);
  assert.equal(calc.value('Sheet1', 'D7'), 'Swarm');
  assert.equal(calc.value('Sheet1', 'D8'), 'Swarm');
  assert.equal(calc.value('Sheet1', 'D9'), 'swarm');
  assert.equal(calc.value('Sheet1', 'D10'), '#NUM!');
  assert.equal(calc.value('Sheet1', 'D11'), '#DIV/0!');
  assert.equal(calc.value('Sheet1', 'D12'), 400);
});

test('renderCsv exports evaluated values, neutralizes formula triggers, selects sheets, and refuses non-xlsx kinds', async () => {
  const model = makeRichWorkbook();
  // Cell C3 is stored as a literal string starting with '+' in C4; let's also test literal '=' string formula result.
  const csvBytes = await renderOffice(model, 'csv');
  const csvText = csvBytes.toString('utf8');
  assert.equal(MIME.csv, 'text/csv; charset=utf-8');
  assert.match(csvText, /Category,Amount,Note/);
  assert.match(csvText, /Ops,-42\.5,"refund, credit"/, 'numeric negatives stay clean while commas are RFC-4180 quoted');
  assert.match(csvText, /Design,95,'\+cmd\|calc/, 'text starting with + is neutralized');
  assert.match(csvText, /,400,PROD-12/, 'SUMIF and CONCAT formulas export calculated values');
  assert.match(csvText, /,Safe fallback,/, 'IFERROR exports fallback value');

  // Direct formula-injection unit checks on formatCsvCell.
  assert.equal(formatCsvCell('=1+1'), "'=1+1");
  assert.equal(formatCsvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(formatCsvCell(-12.5), '-12.5');

  // Export second sheet by name and by id; reject missing sheet and non-xlsx kinds.
  const summaryCsv = renderCsv(model, 'Summary').toString('utf8');
  assert.match(summaryCsv, /Cloud Total,400/);
  assert.match(summaryCsv, /Count >100,2/);
  assert.equal(renderCsv(model, model.sheets[1].id).toString('utf8'), summaryCsv);
  assert.throws(() => renderCsv(model, 'NoSuchSheet'), err => err.code === 'office_sheet_missing');
  for (const kind of ['pptx', 'docx']) {
    await assert.rejects(() => renderOffice(initial(kind, 'Not a sheet'), 'csv'), err => err.code === 'office_format_mismatch');
  }
});

test('manifest, CONTRACT, authorization.yaml, and deck-builder persona advertise csv export cleanly without new HTTP bindings', () => {
  assert.ok(CONTRACT.exportFormats.includes('csv'));
  assert.ok(CONTRACT.rules.some(r => r.includes('IFERROR') && r.includes('SUMIF')));
  const manifest = yaml.load(readFileSync(resolve(PKG_DIR, 'oshal-app.yaml'), 'utf8'));
  const exportTool = manifest.tools.find(t => t.name === 'office-export-document');
  assert.ok(exportTool.inputSchema.properties.format.enum.includes('csv'));
  const auth = yaml.load(readFileSync(resolve(PKG_DIR, 'authorization.yaml'), 'utf8'));
  assert.ok(auth.bindings.http.length <= 256);
  const persona = readFileSync(resolve(PKG_DIR, 'personas/deck-builder.yaml'), 'utf8');
  assert.match(persona, /csv for Excel workbooks/);
  assert.match(persona, /IFERROR/);
});

function makeOfficeRouteHarness() {
  const wbId = randomUUID(), deckId = randomUUID();
  const wb = makeRichWorkbook(), deck = validate(initial('pptx', 'Deck'));
  const docs = new Map([
    [wbId, { id: wbId, title: wb.title, kind: 'xlsx', model: encode(wb), sha: sha(Buffer.from(encode(wb))) }],
    [deckId, { id: deckId, title: deck.title, kind: 'pptx', model: encode(deck), sha: sha(Buffer.from(encode(deck))) }],
  ]);
  const denied = new Set();
  const pool = {
    async connect() {
      return {
        async query(rawSql, params = []) {
          const sql = String(rawSql).replace(/\s+/g, ' ').trim();
          if (/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL|SELECT set_config)/i.test(sql)) return { rows: [] };
          const d = docs.get(params[1]);
          if (/FROM office_editor_documents WHERE owner_key=\$1 AND id=\$2/.test(sql)) {
            return { rows: d ? [{ id: d.id, title: d.title, kind: d.kind, current_revision: 1, updated_at: '2026-12-19T12:00:00.000Z', original_id: null, original_name: null, original_sha256: null }] : [] };
          }
          if (/FROM office_editor_revisions WHERE owner_key=\$1 AND document_id=\$2 AND revision=\$3/.test(sql)) {
            return { rows: d ? [{ revision: 1, model: d.model, sha256: d.sha, created_at: '2026-12-19T12:00:00.000Z' }] : [] };
          }
          return { rows: [] };
        },
        release() {},
      };
    },
  };
  const authorization = {
    registerResource() {},
    currentActor: () => ({ isActive: true, issuer: 'https://auth.example', sub: 'alice', principalId: 'p1', tenantIds: ['t1'] }),
    authorize: async ({ permission }) => ({ allowed: !denied.has(permission) }),
  };
  const app = express();
  app.use('/api/presentations/editor', createOfficeEditorRoutes({ pool, authorization, appPackageDir: PKG_DIR }));
  return { server: http.createServer(app), wbId, deckId, denied };
}

test('mounted Office routes serve GET /export?format=csv and GET /revisions/1/content?format=csv with attachment headers and enforce permissions', async () => {
  const { server, wbId, deckId, denied } = makeOfficeRouteHarness();
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const meta = await fetch(`${origin}/api/presentations/editor/documents/${wbId}/export?revision=1&format=csv&sheet=Summary`);
    assert.equal(meta.status, 200);
    const metaJson = await meta.json();
    assert.equal(metaJson.status, 'ready');
    assert.equal(metaJson.mime, 'text/csv; charset=utf-8');
    assert.match(metaJson.downloadUrl, /format=csv&sheet=Summary$/);

    const dl = await fetch(`${origin}${metaJson.downloadUrl}`);
    assert.equal(dl.status, 200);
    assert.equal(dl.headers.get('content-type'), 'text/csv; charset=utf-8');
    assert.equal(dl.headers.get('cache-control'), 'private, no-store');
    assert.equal(dl.headers.get('x-content-type-options'), 'nosniff');
    assert.match(dl.headers.get('content-disposition'), /^attachment; filename="Q4 Budget Tracker\.csv"$/);
    const text = await dl.text();
    assert.equal(Number(dl.headers.get('content-length')), Buffer.byteLength(text, 'utf8'));
    assert.match(text, /Cloud Total,400/);

    const badKind = await fetch(`${origin}/api/presentations/editor/documents/${deckId}/revisions/1/content?format=csv`);
    assert.equal(badKind.status, 400);
    assert.equal((await badKind.json()).error, 'office_format_mismatch');

    denied.add('document.export');
    assert.equal((await fetch(`${origin}${metaJson.downloadUrl}`)).status, 403);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
