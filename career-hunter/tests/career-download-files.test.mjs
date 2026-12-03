/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.34: the browser download routes over the real compiled handlers and a made-up person's store. Download my data answers the person's own data as an attachment the browser saves (a generic binary type, the file's name, never cached) and 404 for a person with no data; a résumé file is kept only when it is Word, PDF or RTF by its own first bytes, at most 8 MiB, and its SHA-256 is the one the page sent, and only its owner reads it back, for ten minutes; anything else is refused in words.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { after, test } from 'node:test';
import { createRequire } from 'node:module';
import { createRouter, loadCompiledModules } from './helpers/career-route-harness.mjs';

const require = createRequire(import.meta.url);
const files = require('../lib/career-download-files.js');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'career-download-files-'));
process.env.JOBHUNTER_STORE_ROOT = root;
const { modules } = loadCompiledModules({ downloads: 'routes/career-download-routes.js', store: 'routes/career-user-store.js' });
const router = createRouter();
modules.downloads.registerCareerDownloadRoutes(router);
after(() => fs.rmSync(root, { recursive: true, force: true }));

async function call(sub, method, pathname, body) {
  const found = router.find(method, pathname);
  assert.ok(found, `${method} ${pathname} is registered`);
  const out = { status: 200, headers: {}, body: null };
  const res = { status(c) { out.status = c; return res; }, setHeader(n, v) { out.headers[n.toLowerCase()] = v; return res; },
    json(v) { out.body = v; return res; }, send(v) { out.body = v; return res; } };
  await found.handler({ oidc: { user: { sub } }, body: body || {}, query: {}, params: found.params, headers: {} }, res);
  return out;
}
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');

test('Download my data answers the person\'s own data as a file the browser saves', async () => {
  const none = await call('nobody-yet', 'GET', '/master-record/download');
  assert.equal(none.status, 404);
  const { userDir } = modules.store.userPaths('avery');
  fs.mkdirSync(userDir, { recursive: true });
  fs.writeFileSync(path.join(userDir, 'career_db.json'), JSON.stringify({ profile: { name: 'Avery Fixture' },
    roles: [{ title: 'Platform Engineer', org: 'Example Systems', start: '2020-01', end: 'Present', deliverables: ['Delivered the recorded project.'] }] }));
  const out = await call('avery', 'GET', '/master-record/download');
  assert.equal(out.status, 200);
  assert.equal(out.headers['content-type'], 'application/octet-stream', 'a browser saves it rather than showing it in the frame');
  assert.match(out.headers['content-disposition'], /^attachment; filename="career-data-\d{4}-\d{2}-\d{2}\.md"$/);
  assert.equal(out.headers['cache-control'], 'private, no-store');
  assert.match(out.body.toString('utf8'), /Avery Fixture[\s\S]*Platform Engineer[\s\S]*Delivered the recorded project\./);
});

test('a résumé file is kept only as what it is, with the SHA-256 the page sent, and only its owner reads it back', async () => {
  const kept = await call('avery', 'POST', '/downloads', { name: 'Résumé — Avery.pdf', kind: 'pdf', base64: pdf.toString('base64'), sha256: sha(pdf) });
  assert.equal(kept.status, 200, JSON.stringify(kept.body));
  assert.match(kept.body.url, /^\/api\/career-hunter\/downloads\/[a-f0-9]{32}$/);
  assert.deepEqual([kept.body.name, kept.body.bytes, kept.body.sha256], ['Resume _ Avery.pdf', pdf.length, sha(pdf)]);
  const token = kept.body.url.split('/').pop();
  const back = await call('avery', 'GET', `/downloads/${token}`);
  assert.equal(back.status, 200);
  assert.deepEqual(back.body, pdf, 'the same bytes');
  assert.equal(back.headers['content-disposition'], 'attachment; filename="Resume _ Avery.pdf"');
  assert.equal((await call('blake', 'GET', `/downloads/${token}`)).status, 404, 'another person never reads it');
  assert.equal((await call('avery', 'GET', '/downloads/..%2Fcareer_db.json')).status, 404, 'only a kept file is ever read');
  for (const [body, why] of [
    [{ name: 'x.pdf', kind: 'pdf', base64: Buffer.from('<html>').toString('base64'), sha256: sha(Buffer.from('<html>')) }, /not a PDF file/],
    [{ name: 'x.exe', kind: 'exe', base64: pdf.toString('base64'), sha256: sha(pdf) }, /Only a Word, PDF, RTF or text file/],
    [{ name: 'x.pdf', kind: 'pdf', base64: pdf.toString('base64'), sha256: '0'.repeat(64) }, /changed on its way/],
    [{ name: 'x.pdf', kind: 'pdf', base64: 'A'.repeat(12 * 1024 * 1024), sha256: '0'.repeat(64) }, /larger than 8 MiB/],
  ]) {
    const refused = await call('avery', 'POST', '/downloads', body);
    assert.ok([400, 413].includes(refused.status), JSON.stringify(refused.body));
    assert.match(refused.body.error, why);
  }
});

test('a kept file is gone after ten minutes', () => {
  const dir = fs.mkdtempSync(path.join(root, 'expiry-')), now = Date.now();
  const kept = files.keep(fs, dir, { name: 'a', kind: 'pdf', base64: pdf.toString('base64'), sha256: sha(pdf) }, now);
  assert.ok(files.read(fs, dir, kept.token, now));
  const file = path.join(dir, files.FOLDER, `${kept.token}.pdf`), old = new Date(now - files.KEEP_MS - 1000);
  fs.utimesSync(file, old, old);
  assert.equal(files.read(fs, dir, kept.token, now), null);
  files.prune(fs, path.join(dir, files.FOLDER), now);
  assert.equal(fs.existsSync(file), false, 'and removed at the next keep');
});
