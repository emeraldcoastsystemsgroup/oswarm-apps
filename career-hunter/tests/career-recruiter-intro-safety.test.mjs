/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Review 1309: clearance status stays as recorded and the real
 * résumé-check route never reads a LinkedIn address, even with a public reader; only the person's confirmation
 * approves it. Synthetic per-person files and a recording reader; no browser, provider or external request.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | A search area different from the recorded residence is presented
 * only as a search preference, never as where the person lives.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { createRequire } from 'node:module';
import { createRouter, loadCompiledModules } from './helpers/career-route-harness.mjs';

const require = createRequire(import.meta.url);
const intro = require('../lib/career-recruiter-intro.js');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'career-intro-safety-'));
const previousRoot = process.env.JOBHUNTER_STORE_ROOT;
process.env.JOBHUNTER_STORE_ROOT = root;
const { modules } = loadCompiledModules({ outreach: 'routes/career-recruiter-outreach-routes.js', store: 'routes/career-user-store.js' });
const sub = 'invented-safety-seeker';
const { userDir } = modules.store.userPaths(sub);
fs.mkdirSync(userDir, { recursive: true });
fs.writeFileSync(path.join(userDir, 'career_db.json'), JSON.stringify({ profile: { name: 'Taylor Fixture' },
  roles: [{ org: 'Example Systems', title: 'Engineer', start: '2020-01', end: 'Present' }] }));
const reads = [];
const router = createRouter();
modules.outreach.registerCareerRecruiterOutreachRoutes(router, { web: { read: async ({ url }) => {
  reads.push(url);
  return { status: 200, title: 'Taylor Fixture', content: 'Engineer at Example Systems' };
} } });
after(() => {
  fs.rmSync(root, { recursive: true, force: true });
  if (previousRoot === undefined) delete process.env.JOBHUNTER_STORE_ROOT;
  else process.env.JOBHUNTER_STORE_ROOT = previousRoot;
});

/** Exercise the shipped registered check with only the external page reader replaced. */
async function check(body = {}) {
  const route = router.find('POST', '/recruiter-outreach/check');
  const result = { code: 200, body: null };
  const response = { status(code) { result.code = code; return response; }, json(value) { result.body = value; return response; } };
  await route.handler({ oidc: { user: { sub } }, body, params: route.params, headers: {} }, response);
  return result;
}

/** Keep each synthetic link as the person's own setting and start with no saved check. */
function setLink(resumeLink) {
  reads.length = 0;
  fs.writeFileSync(path.join(userDir, 'recruiter-outreach.json'), JSON.stringify({ version: 1, resumeLink }));
}

test('a clearance note never adds an active status absent from the record', () => {
  for (const [value, expected] of [['DoD Secret', 'DoD relevant certifications'], ['Active DoD Secret', 'Active DoD relevant certifications'],
    ['Current Secret', 'Current relevant certifications'], ['Expired Secret', '']]) {
    assert.equal(intro.clearanceOf({ profile: { clearance: value } }, []), expected, value);
  }
  assert.equal(intro.clearanceOf({}, [{ text: 'Security clearance', value: 'Secret' }]), 'relevant certifications');
});

test('a search area is never stated as the person’s residence', () => {
  const careerDb = { profile: { name: 'Taylor Fixture', location: 'Madison, WI',
    web_presence: { resume: 'https://resume.example.test/taylor' } },
  roles: [{ org: 'Example Systems', title: 'Engineer', start: '2020-01', end: 'Present' }] };
  const facts = intro.factsOf({ careerDb, saved: [], area: { near: 'Destin, FL', includeRemote: false },
    travel: 'None', resumeLink: '', now: Date.parse('2026-12-02T12:00:00Z') });
  const result = intro.writeNote(facts, { contact_name: 'Alex Fixture' });
  assert.equal(result.ok, true);
  assert.match(result.note, /Looking near Destin, FL\./);
  assert.doesNotMatch(result.note, /I(?:'m| am) in/);
  assert.ok(!result.note.includes('Madison'), 'the note does not add a second, unsought place');
});

test('LinkedIn résumé links require the person and never call an available reader', async () => {
  for (const link of ['https://linkedin.com/in/taylor', 'https://www.linkedin.com/in/taylor',
    'https://m.linkedin.com/pub/taylor/1/2/3', 'https://WWW.LINKEDIN.COM./posts/taylor']) {
    setLink(link);
    const unconfirmed = await check();
    assert.equal(unconfirmed.code, 409, link);
    assert.equal(unconfirmed.body.manual, true, link);
    assert.match(unconfirmed.body.error, /LinkedIn/);
    assert.deepEqual(reads, [], 'no page read before the person confirms');
    const confirmed = await check({ confirm: true });
    assert.equal(confirmed.body.check.state, 'ok');
    assert.equal(confirmed.body.check.by, 'you');
    assert.deepEqual(reads, [], 'confirmation records the person’s word without reading the page');
  }
});

test('another host still uses its public reader, including a LinkedIn lookalike hostname', async () => {
  for (const link of ['https://resume.example.test/taylor', 'https://linkedin.com.example.test/taylor']) {
    setLink(link);
    const response = await check();
    assert.equal(response.code, 200);
    assert.equal(response.body.check.by, 'career');
    assert.deepEqual(reads, [link]);
  }
});
