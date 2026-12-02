/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Prove embedded Blob download patterns fail and authenticated links or preview object URLs pass.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Cover assignment variants and prove the exact baseline can only shrink against Store main.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { baselineGrowthProblems, browserDownloadProblems, browserDownloadSites, scanBrowserDownloadSites } from './check-browser-downloads.mjs';

test('the previous Publishing and Office handlers are rejected', () => {
  const publishing = browserDownloadSites('publishing-studio/tools/workbench.mjs', `
    async function download(kind) {
      const view = viewSnapshot(), blob = await request('/content?format=' + kind, {blob:true});
      if (!sameView(view) || hasDraft()) return;
      const url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url;
      a.download = 'saved-revision.' + kind;
      a.click();
      status('Downloaded saved revision');
    }
  `);
  const office = browserDownloadSites('presentations/tools/office/files.mjs', `
    function download(blob, name) {
      const url = URL.createObjectURL(blob), link = document.createElement('a');
      link.href = url;
      link.download = name;
      link.click();
    }
    async function exportDocument() {
      const blob = await api('/documents/a/revisions/2/content?format=docx', {bytes:true});
      download(blob, 'Example.docx');
    }
  `);
  assert.deepEqual([...publishing, ...office].map(site => site.line), [7, 5]);
  assert.equal(browserDownloadProblems([...publishing, ...office], []).length, 2);
});

test('finds anchor builders, literal links and generated HTML, and preserves file lines', () => {
  const html = [
    '<p>Result</p>',
    '<!-- <a href="blob:comment" download>ignored</a> -->',
    '<a download="literal" href="blob:example">Download</a>',
    '<script>',
    "const url = URL.createObjectURL(new Blob(['example']));",
    "const link = document.createElement('a');",
    "link['href'] = url;",
    "link.setAttribute('download', 'using-attribute');",
    "out.innerHTML = '<a href=\"' + url + '\" download>Export</a>';",
    "el('a', { href: url, download: 'builder' });",
    '</script>',
  ].join('\n');
  assert.deepEqual(browserDownloadSites('app/tools/page.html', html).map(site => site.line), [3, 8, 9, 10]);
});

test('accepts a protected download beside preview object URLs, and detects Blob saveAs', () => {
  const valid = `
    async function downloadExport(receipt) {
      const link = document.createElement('a');
      const preview = new Image();
      preview.src = URL.createObjectURL(image);
      link.href = receipt.contentUrl;
      link.download = receipt.filename;
      link.click();
    }
  `;
  assert.deepEqual(browserDownloadSites('app/tools/download.mjs', valid), []);
  assert.equal(browserDownloadSites('app/tools/download.mjs', 'saveAs(new Blob([bytes]), name);').length, 1);
});

test('an approved exception is exact and expires when the acknowledged download changes', () => {
  const site = { path: 'app/tools/recorder.mjs', line: 17, code: "link.download = 'recovery'" };
  const exception = { ...site, reason: 'A local unsaved recording must remain available.', evidence: 'Browser recovery case' };
  assert.deepEqual(browserDownloadProblems([site], [exception]), []);
  assert.match(browserDownloadProblems([site], [{ ...exception, reason: '' }])[0], /requires an exact path/);
  assert.match(browserDownloadProblems([site], [{ ...exception, code: "link.download = 'old'" }])[0], /ambiguous or stale/);
  assert.match(browserDownloadProblems([site, site], [exception])[0], /ambiguous or stale/);
});

test('classic and module controls reject fresh offenders across the observed download shapes', () => {
  const examples = [
    "const data = response.blob(); const a = document.createElement('a'); a.href = URL.createObjectURL(await data); a.download = 'packet.txt';",
    "const link = document.createElement('a'), alias = link; alias.setAttribute('href', URL.createObjectURL(blob)); link.setAttribute('download', 'file.md');",
    "const url = URL.createObjectURL(new Blob(['safe test data'])); const options = { href: url, download: name }; createAnchor(options);",
    "const report = await response.blob(); saveAs(report, 'report.json');",
    "const downloadUrl = window.URL.createObjectURL(blob); const a = document.createElement('a'); a['href'] = downloadUrl; a['download'] = 'new.csv';",
    "const url=URL.createObjectURL(blob); const row = `<a href='${url}' download>Export</a>`;",
  ];
  for (const [index, source] of examples.entries()) {
    const path = `example/tools/new-download-${index}.mjs`;
    const sites = browserDownloadSites(path, source);
    assert.equal(sites.length, 1, source);
    assert.match(browserDownloadProblems(sites, [])[0], /browser download uses an object URL/, source);
  }
});

test('a package route that serves a full HTML page cannot hide a download inside its inline script', () => {
  const page = [
    'const title = "Example";',
    'const page = `<!doctype html>',
    '<h1>${title}</h1>',
    '<script>',
    "const a = document.createElement('a');",
    'a.href = URL.createObjectURL(blob);',
    'a.download = "screen.json";',
    '</script></html>`;',
  ].join('\n');
  const sites = browserDownloadSites('sample/src-routes/page.ts', page);
  assert.deepEqual(sites.map(site => site.line), [7]);
  assert.match(browserDownloadProblems(sites, [])[0], /screen\.json/);
});

test('fixing a known browser download requires removing its exact baseline row', () => {
  const known = { path: 'example/tools/download.mjs', line: 3, code: "file.download = 'record.json'" };
  const newSite = { ...known, code: "file.download = 'new.json'" };
  assert.deepEqual(browserDownloadProblems([known], [], [known]), []);
  assert.match(browserDownloadProblems([], [], [known])[0], /stale browser download baseline entry/);
  assert.match(browserDownloadProblems([known, newSite], [], [known])[0], /new\.json/);
  assert.match(browserDownloadProblems([known, known], [], [known])[0], /ambiguous/);
  assert.match(browserDownloadProblems([known], [{...known, reason: 'Reviewed', evidence: 'Recorded fixture'}], [known])[0], /duplicate/);
  assert.deepEqual(browserDownloadProblems([], [], []), []);
});

function storeHistory(t) {
  const root = mkdtempSync(join(tmpdir(), 'store-browser-download-check-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  function git(...args) {
    return execFileSync('git', args, {cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']});
  }
  function commitMain() {
    git('add', '.');
    git('-c', 'user.name=Store Test', '-c', 'user.email=store-test@example.invalid',
      '-c', 'commit.gpgSign=false', '-c', 'core.hooksPath=/dev/null', 'commit', '-m', 'Update fixture main');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  }
  git('init', '-q');
  mkdirSync(join(root, 'scripts'));
  const write = (name, value) => writeFileSync(join(root, 'scripts', name), JSON.stringify(value));
  return {root, write, commitMain};
}

test('main permits the initial landing, then allows removals and rejects additions to either allowance list', t => {
  const fixture = storeHistory(t);
  const existing = {path: 'example/a.js', code: "a.download = 'old.json'"};
  const newSite = {path: 'example/b.js', code: "a.download = 'new.json'"};
  const reviewed = {path: 'example/reviewed.js', code: 'a.download = name', reason: 'Fixture', evidence: 'Fixture'};
  assert.match(baselineGrowthProblems(fixture.root, [existing], [])[0], /Fetch origin main/);
  fixture.write('unrelated.json', []);
  fixture.commitMain();
  assert.deepEqual(baselineGrowthProblems(fixture.root, [existing], [reviewed]), []);
  fixture.write('check-browser-downloads.mjs', null);
  fixture.write('browser-download-baseline.json', [existing]);
  fixture.write('browser-download-exceptions.json', [reviewed]);
  fixture.commitMain();
  assert.deepEqual(baselineGrowthProblems(fixture.root, [existing], [reviewed]), []);
  assert.deepEqual(baselineGrowthProblems(fixture.root, [], []), []);
  assert.match(baselineGrowthProblems(fixture.root, [existing, newSite], [reviewed])[0], /baseline\.json: cannot add/);
  assert.match(baselineGrowthProblems(fixture.root, [], [{...existing, reason: 'Move', evidence: 'Fixture'}])[0], /exceptions\.json: cannot add/);
});

test('the package scan catches an untracked new control and clears only the repaired baseline entry', t => {
  const fixture = storeHistory(t);
  const tools = join(fixture.root, 'sample', 'tools');
  mkdirSync(tools, {recursive: true});
  writeFileSync(join(tools, '..', 'oshal-app.yaml'), 'name: sample\n');
  const blobDownload = "const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;";
  const original = join(tools, 'record.mjs');
  writeFileSync(original, blobDownload);
  const [known] = scanBrowserDownloadSites(fixture.root);
  assert.equal(known?.path, 'sample/tools/record.mjs');
  fixture.write('check-browser-downloads.mjs', null);
  fixture.write('browser-download-baseline.json', [{path: known.path, code: known.code}]);
  fixture.write('browser-download-exceptions.json', []);
  fixture.commitMain();

  const untracked = join(tools, 'fresh.mjs');
  writeFileSync(untracked, blobDownload);
  assert.match(browserDownloadProblems(scanBrowserDownloadSites(fixture.root), [], [known])[0], /sample\/tools\/fresh\.mjs:1/);
  writeFileSync(untracked, "const audio = new Audio(URL.createObjectURL(blob));");
  writeFileSync(original, "const a = document.createElement('a'); a.href = '/api/sample/record'; a.download = name;");
  assert.match(browserDownloadProblems(scanBrowserDownloadSites(fixture.root), [], [known])[0], /stale/);
  assert.deepEqual(browserDownloadProblems(scanBrowserDownloadSites(fixture.root), [], []), []);
  assert.deepEqual(baselineGrowthProblems(fixture.root, [], []), []);
});
