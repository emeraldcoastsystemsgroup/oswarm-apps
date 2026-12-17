'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.resolve(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const yaml = require(path.join(TOOLCHAIN, 'js-yaml'));
const { validateStudyPackage, StudyPackageInvalid } = require(path.join(PKG, 'routes', 'education-study-package-validate.js'));

const FIXTURE = path.join(__dirname, 'fixtures', 'study-package-small.cjs');
const fixture = () => JSON.parse(JSON.stringify(require(FIXTURE)));

/** The problems a refused package reports. */
function problems(pkg) {
  try { validateStudyPackage(pkg); } catch (err) { assert.ok(err instanceof StudyPackageInvalid, String(err)); return err.problems; }
  assert.fail('the package was accepted');
}

test('the fixture package is accepted and normalized', () => {
  const pkg = validateStudyPackage(fixture(), Buffer.byteLength(JSON.stringify(fixture())));
  assert.equal(pkg.class.audience, 'adult');
  assert.equal(pkg.topics.length, 2);
  assert.equal(pkg.topics[0].drills[0].check.kind, 'js-tests');
  assert.equal(pkg.downloads[0].bytes.toString(), 'double(n) returns n * 2\n');
  assert.equal(pkg.schedule[0].startsAt, '2027-01-14T15:00:00.000Z');
});

test('each contract break is refused with its path', () => {
  const cases = [
    [p => { p.version = 2; }, 'version'],
    [p => { p.topics[0].sources[0].url = 'http://example.com/docs'; }, 'topics[0].sources[0].url'],
    [p => { p.topics[0].sources[0].url = 'javascript:alert(1)'; }, 'topics[0].sources[0].url'],
    [p => { p.topics[1].drills[0].language = 'cobol'; }, 'topics[1].drills[0].language'],
    [p => { p.topics[1].drills[0].check = { kind: 'js-tests', code: 'assert(true)' }; }, 'topics[1].drills[0].check.kind'],
    [p => { p.topics[0].drills[0].check = { kind: 'shell', code: 'ls' }; }, 'topics[0].drills[0].check.kind'],
    [p => { p.topics[0].notes = 'x'.repeat(40 * 1024 + 1); }, 'topics[0].notes'],
    [p => { p.topics[0].quiz[0].answer = 4; }, 'topics[0].quiz[0].answer'],
    [p => { p.topics[0].extra = true; }, 'topics[0].extra'],
    [p => { p.downloads[0].contentBase64 = 'not base64!'; }, 'downloads[0].contentBase64'],
    [p => { p.downloads[0].name = '../evil.sh'; }, 'downloads[0].name'],
    [p => { p.downloads[0].mediaType = 'text/html'; }, 'downloads[0].mediaType'],
    [p => { p.downloads[0].contentBase64 = Buffer.alloc(4 * 1024 * 1024 + 1).toString('base64'); }, 'downloads[0].contentBase64'],
    [p => { p.schedule[0].startsAt = 'tomorrow'; }, 'schedule[0].startsAt'],
    [p => { p.class.audience = 'kids'; }, 'class.audience'],
    [p => { p.source.ref = ''; }, 'source.ref'],
    [p => { p.topics = []; }, 'topics'],
    [p => { p.topics[1].id = 'js-basics'; }, 'topics[1].id'],
    [p => { p.topics[0].notes += '\nSSN 123-45-6789'; }, 'topics[0].notes'],
  ];
  for (const [change, path] of cases) {
    const pkg = fixture();
    change(pkg);
    assert.ok(problems(pkg).some(p => p.path === path), `${path} was not reported`);
  }
});

test('a whole package over 6 MiB is refused before it is read further', () => {
  try { validateStudyPackage(fixture(), 6 * 1024 * 1024 + 1); assert.fail('accepted'); }
  catch (err) { assert.ok(err.problems.some(p => p.message.includes('6 MiB'))); }
});

test('an absent audience stays unknown so a resend keeps the class\'s own', () => {
  const pkg = fixture();
  delete pkg.class.audience;
  assert.equal(validateStudyPackage(pkg).class.audience, null);
});

test('a merged resend keeps the class\'s topics in place and appends new ones', () => {
  const { mergedTopicOrder } = require(path.join(PKG, 'routes', 'education-study-package-records.js'));
  assert.deepEqual(mergedTopicOrder(['core', 'cloud', 'sdks'], ['cloud', 'pricing']), ['core', 'cloud', 'sdks', 'pricing']);
  assert.deepEqual(mergedTopicOrder([], ['a', 'b']), ['a', 'b']);
});

test('a line break inside a one-line field is read as a space', () => {
  const pkg = fixture();
  pkg.topics[0].sources[0].title = 'MDN:\n  Functions';
  assert.equal(validateStudyPackage(pkg).topics[0].sources[0].title, 'MDN: Functions');
});

function manifest() { return yaml.load(fs.readFileSync(path.join(PKG, 'oshal-app.yaml'), 'utf8')); }
function catalog() { return yaml.load(fs.readFileSync(path.join(PKG, 'authorization.yaml'), 'utf8')); }

test('every study-package route, tool and the action are bound with their route permissions', () => {
  const http = catalog().bindings.http;
  const binding = (method, p) => http.find(b => b.method === method && b.path === p);
  const routes = [
    ['POST', '/study-packages/import'], ['GET', '/study-packages/progress'], ['GET', '/study-packages/class'],
    ['POST', '/study-packages/topics/:topicId/quiz'], ['POST', '/study-packages/topics/:topicId/studied'],
    ['GET', '/study-packages/drills'], ['GET', '/study-packages/drills/:drillId'], ['POST', '/study-packages/drills/:drillId/done'],
    ['GET', '/study-packages/downloads/:downloadId'], ['GET', '/study-packages/notes-pdf'], ['GET', '/code-drills.js'],
  ];
  for (const [method, p] of routes) assert.ok(binding(method, p), `${method} ${p} is unbound`);
  const source = fs.readFileSync(path.join(PKG, 'src-routes', 'education-study-package-routes.ts'), 'utf8');
  for (const [, p] of routes.filter(r => r[1].startsWith('/study-packages'))) assert.ok(source.includes(`'${p}'`), `${p} is not a route`);
  const tools = Object.fromEntries(catalog().bindings.tools.map(t => [t.id, t.allOf]));
  for (const tool of manifest().tools.filter(t => /^lm-(code-drill|study-package)/.test(t.name))) {
    const [method, endpoint] = tool.executor.apiEndpoint.split(' ');
    const relative = endpoint.replace('/api/education', '').replace(/\{input\.(\w+)\}/g, ':$1');
    assert.deepEqual(tools[tool.name], binding(method, relative).allOf, `${tool.name} differs from ${method} ${relative}`);
  }
  assert.equal(manifest().tools.filter(t => /^lm-(code-drill|study-package)/.test(t.name)).length, 4);
  const action = manifest().artifacts.accepts.find(a => a.id === 'study-package-import');
  assert.equal(action.mode, 'post');
  // The kernel lists a post action only when its endpoint is under /api/<application name>/ (artifact_catalog own_path).
  assert.equal(action.endpoint, '/api/little-monsters/study-packages/import');
  assert.ok(action.endpoint.startsWith(`/api/${manifest().name}/`));
  const mount = manifest().routes.find(r => r.mountPath === '/api/little-monsters/study-packages');
  assert.equal(mount.factory, 'createLittleMonstersStudyPackageRoutes');
  assert.match(fs.readFileSync(path.join(PKG, mount.module), 'utf8'), /exports\.createLittleMonstersStudyPackageRoutes = /);
  assert.deepEqual(binding('POST', action.endpoint).allOf, binding('POST', '/study-packages/import').allOf);
  assert.deepEqual(catalog().bindings.artifactActions.find(a => a.id === 'study-package-import').allOf, binding('POST', '/study-packages/import').allOf);
});

test('migration 045 is installed and its tables are owner-scoped', () => {
  assert.ok(manifest().migrations.includes('migrations/045-study-packages.sql'));
  const sql = fs.readFileSync(path.join(PKG, 'migrations', '045-study-packages.sql'), 'utf8');
  assert.doesNotMatch(sql, /\bDO\s+\$\$|CREATE\s+(OR\s+REPLACE\s+)?FUNCTION|TRIGGER/i, 'the native kernel applies this file: plain declarations only');
  const policy = JSON.parse(fs.readFileSync(path.join(PKG, 'storage', 'relationships.json'), 'utf8'));
  for (const table of ['lm_study_packages', 'lm_study_topics', 'lm_study_drills', 'lm_study_downloads', 'lm_study_events']) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS ${table} `));
    for (const verb of ['read', 'insert', 'update', 'delete']) {
      assert.match(policy.tables[table][verb], /^r\.student_id=\$3->>'student_id' AND r\.tenant_id=\$3->>'tenant_id'/, `${table} ${verb}`);
    }
  }
  const uninstall = fs.readFileSync(path.join(PKG, 'migrations', 'uninstall.sql'), 'utf8');
  for (const table of ['lm_study_packages', 'lm_study_topics', 'lm_study_drills', 'lm_study_downloads', 'lm_study_events']) assert.match(uninstall, new RegExp(table));
});

function codeDrills() {
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(PKG, 'tools', 'code-drills.js'), 'utf8'), { window, self: {}, URL, Blob: class {}, Worker: class {} });
  return window.LMCodeDrills;
}

test('the Code drills line diff keeps shared lines and marks the rest on each side', () => {
  const { lineDiff, diffHtml } = codeDrills();
  const ops = lineDiff('function double(n) {\n  return n + n;\n}', 'function double(n) {\n  return n * 2;\n}');
  assert.equal(ops.map(o => o.type).join(','), 'same,mine,model,same');
  const html = diffHtml(ops);
  assert.match(html, /<td class="cd-mine"><span class="cd-sr">Only in yours: <\/span> {2}return n \+ n;<\/td><td class="cd-model">/);
  assert.doesNotMatch(diffHtml(lineDiff('<script>', '</script>')), /<script>/);
});
