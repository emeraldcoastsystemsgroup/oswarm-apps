'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

function loadExpress() {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN,
    process.env.STORE_CI_TOOLCHAIN && path.join(process.env.STORE_CI_TOOLCHAIN, 'node_modules'),
    process.env.OSHAL_CORE_ROOT && path.join(process.env.OSHAL_CORE_ROOT, 'node_modules'),
    path.resolve(__dirname, '../../scripts/toolchain/node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    const candidate = path.join(root, 'express');
    if (fs.existsSync(candidate)) return require(candidate);
  }
  return require('express');
}

const express = loadExpress();
const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'express') return express;
  return originalLoad.call(this, request, parent, isMain);
};

const PKG_ROOT = path.resolve(__dirname, '..');
const loadForgeRoutes = () => import(pathToFileURL(path.join(PKG_ROOT, 'routes/forge-routes.mjs')).href);

async function startForgeServer({ authSub = 'person-alice' } = {}) {
  const { createBotForgeRoutes } = await loadForgeRoutes();
  const app = express();
  app.use((req, _res, next) => {
    if (authSub) {
      req.oidc = { isAuthenticated: () => true, user: { sub: authSub } };
    }
    next();
  });
  app.use('/api/codex-packer', createBotForgeRoutes({ appPackageDir: PKG_ROOT }));
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      resolve({
        baseUrl: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

test('csvCell, blueprintsToCsv, and parseBlueprintFilter neutralize spreadsheet formulas and validate filters', async () => {
  const { csvCell, blueprintsToCsv, parseBlueprintFilter, filterBlueprints, STARTER_BLUEPRINTS } = await loadForgeRoutes();
  assert.equal(csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(csvCell('+cmd'), "'+cmd");
  assert.equal(csvCell('-1+2'), "'-1+2");
  assert.equal(csvCell('@evil'), "'@evil");
  assert.equal(csvCell('\t=1'), "'\t=1");
  assert.equal(csvCell('quoted, "cell"\nnext'), '"quoted, ""cell"" next"');

  const csv = blueprintsToCsv([
    {
      id: '=bad-id',
      name: '+Bad Name',
      suite: 'ai-engineering',
      requireApproval: true,
      task: '=HYPERLINK("https://example.test","run")',
      ioContract: 'Input: text',
      guardrails: 'No secrets',
      permissionBoundary: 'Caller-scoped',
    },
  ]);
  assert.ok(csv.endsWith('\r\n'));
  const lines = csv.split('\r\n');
  assert.equal(lines[0], 'Blueprint ID,Name,Suite,Approval Gate,Task,Input & Output Contract,Guardrails,Permission Boundary');
  assert.ok(lines[1].startsWith("'=bad-id,'+Bad Name,ai-engineering,required,"));
  assert.ok(lines[1].includes('"\'=HYPERLINK(""https://example.test"",""run"")"'));

  assert.deepEqual(parseBlueprintFilter({}), { suite: 'all', approval: 'all', q: '' });
  assert.deepEqual(parseBlueprintFilter({ suite: 'AI-FINANCE', approval: 'REQUIRED', q: ' invoice ' }), {
    suite: 'ai-finance',
    approval: 'required',
    q: 'invoice',
  });
  assert.throws(() => parseBlueprintFilter({ owner: 'bob' }), /Unsupported filter parameter/);
  assert.throws(() => parseBlueprintFilter({ suite: 'unknown-suite' }), /Suite filter must be/);
  assert.throws(() => parseBlueprintFilter({ approval: 'auto' }), /Approval filter must be/);
  assert.throws(() => parseBlueprintFilter({ q: 'a'.repeat(81) }), /80 characters or fewer/);

  const matched = filterBlueprints(STARTER_BLUEPRINTS, { suite: 'ai-finance', approval: 'required', q: 'invoice' });
  assert.equal(matched.length, 1);
  assert.equal(matched[0].id, 'invoice-receipt-auditor');
});

test('GET/HEAD /blueprints/summary and /blueprints/export.{csv,json} enforce OIDC auth, override refusal, filter checks, and attachment headers', async () => {
  const unauth = await startForgeServer({ authSub: null });
  try {
    for (const p of ['/api/codex-packer/blueprints/summary', '/api/codex-packer/blueprints/export.csv', '/api/codex-packer/blueprints/export.json']) {
      const r = await fetch(`${unauth.baseUrl}${p}`);
      assert.equal(r.status, 401);
      assert.equal(r.headers.get('cache-control'), 'private, no-store');
      assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    }
  } finally {
    await unauth.close();
  }

  const srv = await startForgeServer({ authSub: 'person-alice' });
  try {
    const contractRes = await fetch(`${srv.baseUrl}/api/codex-packer/contract`);
    assert.equal(contractRes.status, 200);
    const contract = await contractRes.json();
    assert.equal(contract.version, '1.3.4');
    assert.equal(contract.endpoints.blueprintsExportCsv, '/api/codex-packer/blueprints/export.csv');
    assert.equal(contract.endpoints.blueprintsExportMd, '/api/codex-packer/blueprints/export.md');

    const override = await fetch(`${srv.baseUrl}/api/codex-packer/blueprints/summary`, {
      headers: { 'x-user-id': 'person-bob' },
    });
    assert.equal(override.status, 400);
    assert.equal((await override.json()).error, 'caller_override_refused');

    const badFilter = await fetch(`${srv.baseUrl}/api/codex-packer/blueprints/export.csv?unknown=1`);
    assert.equal(badFilter.status, 400);
    assert.equal((await badFilter.json()).error, 'bot_forge_invalid_filter');

    const summaryRes = await fetch(`${srv.baseUrl}/api/codex-packer/blueprints/summary?approval=required`);
    assert.equal(summaryRes.status, 200);
    assert.equal(summaryRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(summaryRes.headers.get('x-content-type-options'), 'nosniff');
    const summaryText = await summaryRes.text();
    const summary = JSON.parse(summaryText);
    assert.equal(summary.schema, 'bot-forge-blueprints-summary.v1');
    assert.equal(summary.totals.all, 6);
    assert.equal(summary.totals.matching, 3);
    assert.ok(summary.blueprints.every((b) => b.requireApproval === true));

    const summaryHead = await fetch(`${srv.baseUrl}/api/codex-packer/blueprints/summary?approval=required`, { method: 'HEAD' });
    assert.equal(summaryHead.status, 200);
    assert.equal(await summaryHead.text(), '');

    const csvRes = await fetch(`${srv.baseUrl}/api/codex-packer/blueprints/export.csv?suite=ai-engineering&approval=required`);
    assert.equal(csvRes.status, 200);
    assert.equal(csvRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(csvRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(csvRes.headers.get('content-disposition'), 'attachment; filename="bot-forge-blueprints.csv"');
    assert.match(csvRes.headers.get('content-type'), /^text\/csv; charset=utf-8/i);
    const csvText = await csvRes.text();
    assert.equal(Number(csvRes.headers.get('content-length')), Buffer.byteLength(csvText, 'utf8'));
    assert.ok(csvText.includes('release-change-digest'));
    assert.ok(!csvText.includes('meeting-action-extractor'));

    const csvHead = await fetch(`${srv.baseUrl}/api/codex-packer/blueprints/export.csv?suite=ai-engineering&approval=required`, { method: 'HEAD' });
    assert.equal(csvHead.status, 200);
    assert.equal(csvHead.headers.get('content-disposition'), 'attachment; filename="bot-forge-blueprints.csv"');
    assert.equal(csvHead.headers.get('content-length'), String(Buffer.byteLength(csvText, 'utf8')));
    assert.equal(await csvHead.text(), '');

    const jsonRes = await fetch(`${srv.baseUrl}/api/codex-packer/blueprints/export.json?q=transcript`);
    assert.equal(jsonRes.status, 200);
    assert.equal(jsonRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(jsonRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(jsonRes.headers.get('content-disposition'), 'attachment; filename="bot-forge-blueprints.json"');
    const jsonText = await jsonRes.text();
    const parsed = JSON.parse(jsonText);
    assert.equal(parsed.schema, 'bot-forge-blueprints.v1');
    assert.equal(parsed.blueprints.length, 1);
    assert.equal(parsed.blueprints[0].id, 'meeting-action-extractor');

    const jsonHead = await fetch(`${srv.baseUrl}/api/codex-packer/blueprints/export.json?q=transcript`, { method: 'HEAD' });
    assert.equal(jsonHead.status, 200);
    assert.equal(jsonHead.headers.get('content-length'), String(Buffer.byteLength(jsonText, 'utf8')));
    assert.equal(await jsonHead.text(), '');
  } finally {
    await srv.close();
  }
});

test('Bot Forge UI assets use pure DOM rendering with zero innerHTML and zero client blob URLs', () => {
  for (const rel of ['tools/forge.html', 'tools/forge.js']) {
    const raw = fs.readFileSync(path.join(PKG_ROOT, rel), 'utf8');
    const code = raw.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(code, /\b(?:innerHTML|outerHTML|insertAdjacentHTML|document\.write)\b/, `${rel} must not use innerHTML`);
    assert.doesNotMatch(code, /\bURL\.createObjectURL\b/, `${rel} must not use URL.createObjectURL`);
  }
  const html = fs.readFileSync(path.join(PKG_ROOT, 'tools/forge.html'), 'utf8');
  assert.match(html, /\/api\/codex-packer\/blueprints\/export\.csv/);
  assert.match(html, /\/api\/codex-packer\/blueprints\/export\.json/);
});
