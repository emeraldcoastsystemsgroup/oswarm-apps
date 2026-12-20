import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire, default as Module } from 'node:module';
import { resolve } from 'node:path';
import {
  parseSourceExportQuery,
  summarizeSourceProjects,
  formatCsvField,
  formatSourceProjectsCsv,
  formatSourceProjectsMarkdown,
  formatSourceProjectsJson,
} from '../routes/source-export.mjs';
import { validate, KIND } from '../routes/source-model.mjs';
import { digest, encoded, ownerKey } from '../routes/vendor/source-project-store.mjs';

const toolchain = process.env.STORE_CI_TOOLCHAIN || resolve(new URL('../../scripts/toolchain', import.meta.url).pathname);
process.env.NODE_PATH = [resolve(toolchain, 'node_modules'), process.env.NODE_PATH].filter(Boolean).join(':');
Module._initPaths();
const express = createRequire(resolve(toolchain, 'package.json'))('express');
const { createSourceProjectRoutes } = await import('../routes/source-projects.mjs');

const ALICE = { issuer: 'https://auth.example.invalid', sub: 'alice', principalId: 'p-alice', tenantIds: ['t-1'], isActive: true };
const BOB = { issuer: 'https://auth.example.invalid', sub: 'bob', principalId: 'p-bob', tenantIds: ['t-1'], isActive: true };
const ID_A1 = '11111111-1111-4111-8111-111111111111';
const ID_A2 = '22222222-2222-4222-8222-222222222222';
const ID_B1 = '33333333-3333-4333-8333-333333333333';
const S1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const S2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const S3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

function makeStoredProject(actor, id, rawModel, updatedAt) {
  const owner = ownerKey({ issuer: actor.issuer, sub: actor.sub, principalId: actor.principalId, tenant: actor.tenantIds[0] });
  const model = validate({ version: 1, kind: KIND, sourceUrl: '', mode: 'episode', ...rawModel });
  return {
    owner,
    project: { id, owner_key: owner, title: model.title, current_revision: 2, updated_at: updatedAt },
    revision: { project_id: id, revision: 2, owner_key: owner, model: encoded(model), sha256: digest(encoded(model)) },
  };
}

function makeMockPool(records) {
  return {
    async connect() {
      return {
        async query(sql, params = []) {
          const text = String(sql).trim();
          if (/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL|SELECT set_config)/i.test(text)) return { rows: [] };
          if (/FROM story_source_projects WHERE owner_key=\$1 ORDER BY/i.test(text)) {
            return { rows: records.filter(r => r.owner === params[0]).map(r => r.project) };
          }
          if (/FROM story_source_projects WHERE owner_key=\$1 AND id=\$2/i.test(text)) {
            const match = records.find(r => r.owner === params[0] && r.project.id === params[1]);
            return { rows: match ? [match.project] : [] };
          }
          if (/FROM story_source_revisions WHERE owner_key=\$1 AND project_id=\$2 AND revision=\$3/i.test(text)) {
            const match = records.find(r => r.owner === params[0] && r.project.id === params[1] && r.revision.revision === Number(params[2]));
            return { rows: match ? [match.revision] : [] };
          }
          throw new Error(`Unexpected SQL in source-export test: ${text}`);
        },
        release() {},
      };
    },
  };
}

async function startFixture(t, records, { actorRef, allowedRef }) {
  const ctx = {
    pool: makeMockPool(records),
    intent: async name => {
      assert.equal(name, 'auth.application');
      const actor = actorRef.current;
      return {
        app: 'creative-studio',
        principal: { id: actor.principalId, issuer: actor.issuer, subject: actor.sub, tenant: actor.tenantIds[0], state: 'active' },
      };
    },
    authorization: {
      registerResource() {},
      currentActor: () => actorRef.current,
      authorize: async () => ({ allowed: allowedRef.current }),
    },
  };
  const app = express();
  app.use('/api/creative-studio', createSourceProjectRoutes(ctx));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(done => server.once('listening', done));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(done => server.close(done));
  });
  return `http://127.0.0.1:${server.address().port}/api/creative-studio`;
}

test('parseSourceExportQuery validates allowlisted keys and rejects unknown or malformed parameters', () => {
  assert.deepEqual(parseSourceExportQuery({}), { aspectRatio: '', q: '', limit: 64 });
  assert.deepEqual(parseSourceExportQuery({ aspectRatio: '9:16', q: '  lantern  ', limit: '5' }), { aspectRatio: '9:16', q: 'lantern', limit: 5 });
  for (const bad of [
    { tenantId: 'other' },
    { ownerKey: 'spoof' },
    { scope: 'all' },
    { aspectRatio: '21:9' },
    { q: 'x'.repeat(129) },
    { limit: '0' },
    { limit: '65' },
    { limit: '1.5' },
  ]) {
    assert.throws(() => parseSourceExportQuery(bad), { status: 400, code: 'source_invalid_query' });
  }
});

test('summarizeSourceProjects and CSV/Markdown/JSON formatters compute accurate counts and neutralize CSV formulas', () => {
  const hydrated = [
    {
      id: ID_A1, title: '=HYPERLINK("https://evil.invalid","Click")', revision: 2, updatedAt: '2026-12-19T10:00:00Z',
      model: {
        title: '=HYPERLINK("https://evil.invalid","Click")', notes: 'Two word', aspectRatio: '9:16',
        scenes: [{ id: S1, title: '+Intro', text: '@SUM(A1:A2), "quoted"', duration: 10, trimIn: 2, trimOut: 8 }],
      },
    },
    {
      id: ID_A2, title: 'Moonlight Walk', revision: 1, updatedAt: '2026-12-18T10:00:00Z',
      model: { title: 'Moonlight Walk', notes: 'Quiet night', aspectRatio: '16:9', scenes: [] },
    },
  ];
  const summary = summarizeSourceProjects(hydrated, { aspectRatio: '9:16', q: 'intro', limit: 10 });
  assert.equal(summary.totalProjects, 2);
  assert.equal(summary.filteredProjects, 1);
  assert.equal(summary.totalScenes, 1);
  assert.equal(summary.totalDurationSeconds, 6);
  assert.equal(summary.countsByAspectRatio['9:16'], 1);
  assert.equal(summary.countsByAspectRatio['16:9'], 1);

  assert.equal(formatCsvField('=1+1'), "'=1+1");
  assert.equal(formatCsvField('+cmd'), "'+cmd");
  assert.equal(formatCsvField('-cmd'), "'-cmd");
  assert.equal(formatCsvField('@cmd'), "'@cmd");

  const csv = formatSourceProjectsCsv(summary);
  assert.ok(csv.startsWith('project_id,title,revision,aspect_ratio,scene_count,total_duration_seconds,scene_index,scene_title,scene_duration_seconds,scene_text\r\n'));
  assert.ok(csv.includes(`"'=HYPERLINK(""https://evil.invalid"",""Click"")"`));
  assert.ok(csv.includes("'+Intro"));
  assert.ok(csv.includes(`"'@SUM(A1:A2), ""quoted"""`));

  const md = formatSourceProjectsMarkdown(summary);
  assert.ok(md.includes('# Creative Studio Storyboard Summary'));
  assert.ok(md.includes('Active filter: aspectRatio=9:16, q=intro'));
  assert.ok(md.includes('+Intro (6s)'));

  const json = JSON.parse(formatSourceProjectsJson(summary));
  assert.equal(json.filteredProjects, 1);
  assert.equal(json.projects[0].owner_key, undefined);
});

async function assertExportAttachment(base, ext, expectedMime) {
  const url = `${base}/source-projects/export.${ext}?aspectRatio=9:16`;
  const headRes = await fetch(url, { method: 'HEAD' });
  const getRes = await fetch(url);
  assert.equal(headRes.status, 200);
  assert.equal(getRes.status, 200);
  assert.equal(await headRes.text(), '');
  const body = await getRes.text();
  const byteLen = String(Buffer.byteLength(body, 'utf8'));
  for (const res of [headRes, getRes]) {
    assert.equal(res.headers.get('content-type'), expectedMime);
    assert.equal(res.headers.get('content-disposition'), `attachment; filename="creative-studio-projects.${ext}"`);
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('content-length'), byteLen);
  }
  assert.equal(body.includes('Bob Private Secret'), false);
  assert.equal(body.includes('Forest Lantern'), false, 'aspectRatio=9:16 excludes 16:9 project');
  if (ext === 'csv') assert.ok(body.includes("'=Formula Title"), 'CSV formula title neutralized');
  if (ext === 'md') assert.ok(body.includes('# Creative Studio Storyboard Summary'));
  if (ext === 'json') assert.equal(JSON.parse(body).filteredProjects, 1);
}

test('mounted GET /source-projects/summary and GET/HEAD /export.{json,csv,md} enforce owner isolation, headers, Content-Length, and 400/403 refusals', async t => {
  const records = [
    makeStoredProject(ALICE, ID_A1, {
      title: '=Formula Title', notes: 'Solar launch brief', aspectRatio: '9:16',
      scenes: [{ id: S1, title: 'Opening hook', text: '+SUM(1,2) narration', duration: 9 }],
    }, '2026-12-19T12:00:00Z'),
    makeStoredProject(ALICE, ID_A2, {
      title: 'Forest Lantern', notes: 'Classic fable arc', aspectRatio: '16:9',
      scenes: [
        { id: S2, title: 'Path', text: 'Into the pines', duration: 6 },
        { id: S3, title: 'Clearing', text: 'Lantern glows', duration: 7 },
      ],
    }, '2026-12-19T11:00:00Z'),
    makeStoredProject(BOB, ID_B1, {
      title: 'Bob Private Secret', notes: 'Must never leak to Alice', aspectRatio: '16:9',
      scenes: [{ id: S1, title: 'Private', text: 'Secret scene', duration: 5 }],
    }, '2026-12-19T13:00:00Z'),
  ];
  const base = await startFixture(t, records, { actorRef: { current: ALICE }, allowedRef: { current: true } });
  const sumRes = await fetch(`${base}/source-projects/summary`);
  assert.equal(sumRes.status, 200);
  assert.equal(sumRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(sumRes.headers.get('x-content-type-options'), 'nosniff');
  const sum = await sumRes.json();
  assert.deepEqual([sum.ok, sum.totalProjects, sum.filteredProjects, sum.totalScenes, sum.totalDurationSeconds], [true, 2, 2, 3, 22]);
  assert.equal(JSON.stringify(sum).includes('Bob Private Secret'), false);
  for (const [ext, mime] of [['json', 'application/json; charset=utf-8'], ['csv', 'text/csv; charset=utf-8'], ['md', 'text/markdown; charset=utf-8']]) {
    await assertExportAttachment(base, ext, mime);
  }
  assert.equal((await fetch(`${base}/source-projects/summary?ownerKey=spoof`)).status, 400);
  assert.equal((await fetch(`${base}/source-projects/export.csv?tenant=other`)).status, 400);
  assert.equal((await fetch(`${base}/source-projects/export.json?aspectRatio=invalid`)).status, 400);
});

test('mounted summary and GET/HEAD export routes refuse unauthorized callers with 403', async t => {
  const base = await startFixture(t, [], { actorRef: { current: ALICE }, allowedRef: { current: false } });
  assert.equal((await fetch(`${base}/source-projects/summary`)).status, 403);
  assert.equal((await fetch(`${base}/source-projects/export.csv`)).status, 403);
  assert.equal((await fetch(`${base}/source-projects/export.md`, { method: 'HEAD' })).status, 403);
});
