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
import { parseCsvText, importCsv } from '../../routes/office-editor/csv.mjs';
import { inspectOffice } from '../../routes/office-editor/importers.mjs';
import { CONTRACT, createOfficeEditorRoutes } from '../../routes/office-editor/application.mjs';

const PKG_DIR = resolve(import.meta.dirname, '../..');
const repoRoot = resolve(PKG_DIR, '..');
const toolchainRequire = createRequire(resolve(repoRoot, 'scripts/toolchain/package.json'));
const express = toolchainRequire('express');
const yaml = toolchainRequire('js-yaml');
const sha = buf => createHash('sha256').update(buf).digest('hex');

function makeLookupWorkbook() {
  let model = initial('xlsx', 'Lookup & Criteria Suite');
  const s1 = model.sheets[0].id;
  model = applyOperations(model, [
    {
      op: 'paste-range', sheet: s1, from: 'A1',
      rows: [
        ['SKU', 'Region', 'Amount', 'Status', 'TierCut', 'TierName'],
        ['A-100', 'North', 120, 'Open', 0, 'Starter'],
        ['B-200', 'North', 280, 'Won', 100, 'Growth'],
        ['C-300', 'South', 200, 'Won', 250, 'Scale'],
        ['D-400', 'North', 400, 'Won', 500, 'Enterprise'],
      ],
    },
    {
      op: 'paste-range', sheet: s1, from: 'H1',
      rows: [
        ['Q1', 'Q2', 'Q3', 'Q4'],
        [10, 25, 40, 60],
        [100, 250, 400, 600],
      ],
    },
    { op: 'paste-range', sheet: s1, from: 'H5', rows: [[500], [300], [100]] },
    { op: 'paste-range', sheet: s1, from: 'A7', rows: [['Alpha', '', 'Gamma']] },
    { op: 'cell', sheet: s1, from: 'A9', value: '=VLOOKUP("b-200",A2:D5,3,FALSE)' },
    { op: 'cell', sheet: s1, from: 'A10', value: '=VLOOKUP(275,E2:F5,2,TRUE)' },
    { op: 'cell', sheet: s1, from: 'A11', value: '=VLOOKUP("MISSING",A2:D5,2,FALSE)' },
    { op: 'cell', sheet: s1, from: 'A12', value: '=VLOOKUP("A-100",A2:D5,9,FALSE)' },
    { op: 'cell', sheet: s1, from: 'B9', value: '=HLOOKUP("q3",H1:K3,3,FALSE)' },
    { op: 'cell', sheet: s1, from: 'B10', value: '=HLOOKUP("Q5",H1:K3,2,FALSE)' },
    { op: 'cell', sheet: s1, from: 'C9', value: '=INDEX(A2:D5,3,2)' },
    { op: 'cell', sheet: s1, from: 'C10', value: '=INDEX(H1:K1,4)' },
    { op: 'cell', sheet: s1, from: 'C11', value: '=INDEX(A2:D5,9,1)' },
    { op: 'cell', sheet: s1, from: 'D9', value: '=MATCH("C-300",A2:A5,0)' },
    { op: 'cell', sheet: s1, from: 'D10', value: '=MATCH(260,E2:E5,1)' },
    { op: 'cell', sheet: s1, from: 'D11', value: '=MATCH(350,H5:H7,-1)' },
    { op: 'cell', sheet: s1, from: 'D12', value: '=INDEX(C2:C5,MATCH("D-400",A2:A5,0))' },
    { op: 'cell', sheet: s1, from: 'E9', value: '=AVERAGEIF(B2:B5,"North",C2:C5)' },
    { op: 'cell', sheet: s1, from: 'E10', value: '=AVERAGEIF(B2:B5,"West",C2:C5)' },
    { op: 'cell', sheet: s1, from: 'F9', value: '=SUMIFS(C2:C5,B2:B5,"North",D2:D5,"Won")' },
    { op: 'cell', sheet: s1, from: 'F10', value: '=COUNTIFS(B2:B5,"North",C2:C5,">=200")' },
    { op: 'cell', sheet: s1, from: 'F11', value: '=SUMIFS(C2:C5,B2:B4,"North")' },
    { op: 'cell', sheet: s1, from: 'G9', value: '=SUBSTITUTE("a-b-a-b","b","X")' },
    { op: 'cell', sheet: s1, from: 'G10', value: '=SUBSTITUTE("a-b-a-b","b","X",2)' },
    { op: 'cell', sheet: s1, from: 'G11', value: '=FIND("Swarm","OpenSwarm")' },
    { op: 'cell', sheet: s1, from: 'G12', value: '=FIND("swarm","OpenSwarm")' },
    { op: 'cell', sheet: s1, from: 'H9', value: '=TEXTJOIN(" | ",TRUE,A7:C7)' },
    { op: 'cell', sheet: s1, from: 'H10', value: '=TEXTJOIN("-",FALSE,A7:C7)' },
  ]);
  return validate(model);
}

test('workbookCalculator evaluates all 40 supported functions including lookups, multi-criteria aggregates, and text helpers', () => {
  assert.equal(SUPPORTED_FUNCTIONS.length, 52);
  const calc = workbookCalculator(makeLookupWorkbook());
  assert.equal(calc.supported.length, 52);
  assert.equal(calc.value('Sheet1', 'A9'), 280);
  assert.equal(calc.value('Sheet1', 'A10'), 'Scale');
  assert.equal(calc.value('Sheet1', 'A11'), '#N/A');
  assert.equal(calc.value('Sheet1', 'A12'), '#REF!');
  assert.equal(calc.value('Sheet1', 'B9'), 400);
  assert.equal(calc.value('Sheet1', 'B10'), '#N/A');
  assert.equal(calc.value('Sheet1', 'C9'), 'South');
  assert.equal(calc.value('Sheet1', 'C10'), 'Q4');
  assert.equal(calc.value('Sheet1', 'C11'), '#REF!');
  assert.equal(calc.value('Sheet1', 'D9'), 3);
  assert.equal(calc.value('Sheet1', 'D10'), 3);
  assert.equal(calc.value('Sheet1', 'D11'), 1);
  assert.equal(calc.value('Sheet1', 'D12'), 400);
  assert.equal(Math.round(calc.value('Sheet1', 'E9') * 100) / 100, 266.67);
  assert.equal(calc.value('Sheet1', 'E10'), '#DIV/0!');
  assert.equal(calc.value('Sheet1', 'F9'), 680);
  assert.equal(calc.value('Sheet1', 'F10'), 2);
  assert.equal(calc.value('Sheet1', 'F11'), '#VALUE!');
  assert.equal(calc.value('Sheet1', 'G9'), 'a-X-a-X');
  assert.equal(calc.value('Sheet1', 'G10'), 'a-b-a-X');
  assert.equal(calc.value('Sheet1', 'G11'), 5);
  assert.equal(calc.value('Sheet1', 'G12'), '#VALUE!');
  assert.equal(calc.value('Sheet1', 'H9'), 'Alpha | Gamma');
  assert.equal(calc.value('Sheet1', 'H10'), 'Alpha--Gamma');
});

test('parseCsvText and importCsv parse RFC-4180 safely, neutralize leading-equals formulas, and enforce strict boundaries', async () => {
  const sample = '\uFEFFName,Zip,Amount,Active,Note\r\n"Acme, Inc.",02138,150.5,TRUE,"Line 1\nLine ""2"""\r\nBeta,10001,-25,FALSE,=CMD|\'calc\'!A0\r\n';
  const rows = parseCsvText(sample);
  assert.equal(rows.length, 3);
  assert.equal(rows[1][0], 'Acme, Inc.');
  assert.equal(rows[1][4], 'Line 1\nLine "2"');

  const bytes = Buffer.from(sample, 'utf8');
  const inspected = await inspectOffice(bytes, undefined, null, { filename: 'Q4_Pipeline.csv' });
  assert.equal(inspected.kind, 'xlsx');
  assert.equal(inspected.requiresConversion, true);
  assert.equal(inspected.model.title, 'Q4 Pipeline');
  const cells = inspected.model.sheets[0].cells;
  assert.equal(cells.A1.style.bold, true);
  assert.equal(cells.B2.value, '02138', 'leading-zero postal code stays text');
  assert.equal(cells.C2.value, 150.5);
  assert.equal(cells.C2.style.align, 'right');
  assert.equal(cells.D2.value, true);
  assert.equal(cells.D3.value, false);
  assert.equal(cells.E3.value, "'=CMD|'calc'!A0", 'external formula trigger is neutralized to literal text');
  assert.ok(inspected.findings.some(f => f.message.includes('starting with "="')));

  // Non-CSV bytes without .csv filename or text/csv Content-Type MUST still be refused as invalid ZIP/OOXML.
  await assert.rejects(() => inspectOffice(bytes), err => err.code === 'office_import_invalid');

  // NUL bytes, unclosed quotes, and >1000 rows are explicitly rejected.
  const dummyFindings = { add() {} };
  assert.throws(() => importCsv(Buffer.from('a,b\x00c\n', 'utf8'), dummyFindings, 'bad.csv'), err => err.code === 'office_import_invalid');
  assert.throws(() => importCsv(Buffer.from('"unclosed,1\n', 'utf8'), dummyFindings, 'bad.csv'), err => err.code === 'office_import_invalid');
  const tooManyRows = Buffer.from(Array.from({ length: 1005 }, (_, i) => `R${i},${i}`).join('\n'), 'utf8');
  assert.throws(() => importCsv(tooManyRows, dummyFindings, 'big.csv'), err => err.code === 'office_import_limit');
});

function makeImportHarness() {
  const docs = new Map(), revs = new Map(), originals = new Map(), parts = new Map(), requests = new Map();
  const denied = new Set();
  const pool = {
    async connect() {
      return {
        async query(rawSql, params = []) {
          const sql = String(rawSql).replace(/\s+/g, ' ').trim();
          if (/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL|SELECT set_config)/i.test(sql)) return { rows: [] };
          if (/SELECT sha256 FROM office_editor_revisions/.test(sql)) return { rows: [] };
          if (/SELECT \* FROM office_editor_requests WHERE owner_key=\$1 AND request_key=\$2/.test(sql)) {
            const hit = requests.get(params[1]);
            return { rows: hit ? [hit] : [] };
          }
          if (/SELECT count\(\*\)::int AS n FROM office_editor_requests/.test(sql)) return { rows: [{ n: requests.size }] };
          if (/INSERT INTO office_editor_requests/.test(sql)) {
            requests.set(params[1], { fingerprint: params[2], document_id: params[3], revision: params[4], tombstone: false });
            return { rows: [] };
          }
          if (/SELECT count\(\*\)::int AS n FROM office_editor_documents/.test(sql)) return { rows: [{ n: docs.size }] };
          if (/SELECT COALESCE\(sum\(bytes\),0\)::text AS bytes FROM office_editor_(revisions|originals)/i.test(sql)) return { rows: [{ bytes: '0' }] };
          if (/INSERT INTO office_editor_originals/.test(sql)) {
            originals.set(params[1], { id: params[1], name: params[2], sha256: params[3], bytes: params[4], findings: JSON.parse(params[5]) });
            parts.set(params[1], []);
            return { rows: [] };
          }
          if (/INSERT INTO office_editor_original_parts/.test(sql)) {
            parts.get(params[1]).push({ offset_bytes: params[2], data_base64: params[3], sha256: params[4] });
            return { rows: [] };
          }
          if (/INSERT INTO office_editor_documents/.test(sql)) {
            docs.set(params[1], { id: params[1], title: params[2], kind: params[3], current_revision: 1, updated_at: '2026-12-19T12:00:00.000Z', original_id: params[4], original_name: params[5], original_sha256: params[6] });
            return { rows: [] };
          }
          if (/INSERT INTO office_editor_revisions/.test(sql)) {
            revs.set(`${params[1]}:${params[2]}`, { revision: params[2], model: params[3], sha256: params[4], created_at: '2026-12-19T12:00:00.000Z' });
            return { rows: [] };
          }
          if (/FROM office_editor_documents WHERE owner_key=\$1 AND id=\$2/.test(sql)) {
            const d = docs.get(params[1]); return { rows: d ? [d] : [] };
          }
          if (/FROM office_editor_revisions WHERE owner_key=\$1 AND document_id=\$2 AND revision=\$3/.test(sql)) {
            const r = revs.get(`${params[1]}:${params[2]}`); return { rows: r ? [r] : [] };
          }
          if (/SELECT \* FROM office_editor_originals WHERE owner_key=\$1 AND id=\$2/.test(sql)) {
            const o = originals.get(params[1]); return { rows: o ? [o] : [] };
          }
          if (/FROM office_editor_original_parts WHERE owner_key=\$1 AND original_id=\$2/.test(sql)) {
            return { rows: parts.get(params[1]) ?? [] };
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
  return { server: http.createServer(app), denied };
}

test('mounted HTTP /import/inspect, /import, /original, /assets/formula-lookups.mjs, CONTRACT, and authorization.yaml behave cleanly', async () => {
  const { server, denied } = makeImportHarness();
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const asset = await fetch(`${origin}/api/presentations/editor/assets/formula-lookups.mjs`);
    assert.equal(asset.status, 200);
    assert.match(await asset.text(), /evalLookupAndExtended/);

    const csv = Buffer.from('Region,Units,Price\nNorth,4,25\nSouth,3,40\n', 'utf8');
    const insp = await fetch(`${origin}/api/presentations/editor/import/inspect?name=Sales_Q4.csv`, {
      method: 'POST', headers: { 'Content-Type': 'text/csv' }, body: csv,
    });
    assert.equal(insp.status, 200);
    const inspJson = await insp.json();
    assert.equal(inspJson.kind, 'xlsx');
    assert.equal(inspJson.requiresConversion, true);
    assert.equal(inspJson.sha256, sha(csv));

    const imp = await fetch(`${origin}/api/presentations/editor/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        data: csv.toString('base64'),
        name: 'Sales_Q4.csv',
        sha256: inspJson.sha256,
        acceptConversion: true,
        requestKey: randomUUID(),
      }),
    });
    assert.equal(imp.status, 201);
    const { document } = await imp.json();
    assert.equal(document.title, 'Sales Q4');
    assert.equal(document.kind, 'xlsx');

    const orig = await fetch(`${origin}/api/presentations/editor/documents/${document.id}/original`);
    assert.equal(orig.status, 200);
    assert.equal(orig.headers.get('content-type'), 'text/csv; charset=utf-8');
    assert.equal(await orig.text(), csv.toString('utf8'));

    denied.add('document.create');
    const deniedImp = await fetch(`${origin}/api/presentations/editor/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: csv.toString('base64'), name: 'Sales_Q4.csv', sha256: inspJson.sha256, acceptConversion: true, requestKey: randomUUID() }),
    });
    assert.equal(deniedImp.status, 403);

    assert.ok(CONTRACT.rules.some(r => r.includes('VLOOKUP') && r.includes('TEXTJOIN')));
    const auth = yaml.load(readFileSync(resolve(PKG_DIR, 'authorization.yaml'), 'utf8'));
    assert.ok(auth.bindings.http.length <= 256);
    const persona = readFileSync(resolve(PKG_DIR, 'personas/deck-builder.yaml'), 'utf8');
    assert.match(persona, /VLOOKUP/);
    assert.match(persona, /RFC-4180 CSV imports/);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
