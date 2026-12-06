/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.78.0 (the coordinator, 2026-11-27: a Career release must not make every person's documents be written again): lib/career-documents-turn.js staleWhy on made-up packets in a temporary folder. Proved: documents written today by an earlier Career (1.77.6, no documents revision recorded) stay fresh under this Career, so a plain Career version bump makes nothing stale; a bump of the documents revision makes a packet that records an older revision, or none, stale, and one that records the current revision stays fresh; a cover letter dated an earlier day than today in the letter's zone is stale, read from the letter itself, else from when the documents were last written, and a letter written late in the evening is still today in that zone; the revision is the engine's own constant, read from a packet's first bytes or its whole record.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Documents revision 2: the plain-version-bump packets record the current documents revision, so they still prove that a Career version alone makes nothing stale once the revision has moved past 1 (a packet that records none is revision 1, and the revision-bump case proves it stale after a bump).
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Verify both career-documents-turn.js letterDay/staleWhy and career-company-sent.js decoratePreparedDate accept legacy zero-padded ("December 04, 2026"), new unpadded ("December 4, 2026"), and two-digit ("December 14, 2026") cover letter dates.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | 1.81.3: verify earlier-day cover letters of the current documents_revision stay fresh (staleWhy === ''), cover_stale_day is always false, and decoratePreparedDate preserves resume_generated_at while setting cover_date to today on unsubmitted jobs.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadCompiledModules } from './helpers/career-route-harness.mjs';

let root, turn, companySent, n = 0;
const ENGINE = Number(/^DOCUMENTS_REVISION\s*=\s*(\d+)/m.exec(fs.readFileSync(new URL('../engine/jobhunter/documents_revision.py', import.meta.url), 'utf8'))[1]);
const zone = process.env.CAREER_TIME_ZONE;
before(() => {
  delete process.env.CAREER_TIME_ZONE;
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'career-documents-turn-'));
  ({ modules: { turn, companySent } } = loadCompiledModules({
    turn: 'lib/career-documents-turn.js',
    companySent: 'lib/career-company-sent.js',
  }));
});
after(() => { if (zone !== undefined) process.env.CAREER_TIME_ZONE = zone; fs.rmSync(root, { recursive: true, force: true }); });

/** The day a letter shows for an instant in Central time ("December 4, 2026"), as the engine's _today writes it. */
const letterDate = (ms) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(ms));
/** A made-up packet folder: its application.json and, when given, its letter dated `dated` (ms or literal date string). */
function packet(record, dated) {
  const folder = path.join(root, 'packet-' + (++n)); fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'application.json'), JSON.stringify({ posting_id: n, ...record }, null, 2));
  if (dated !== undefined) {
    const words = typeof dated === 'string' ? dated : letterDate(dated);
    fs.writeFileSync(path.join(folder, 'CoverLetter.html'), `<html><body><p class="date">${words}</p><p>Dear Hiring Manager,</p><p>I run offices.</p></body></html>`);
  }
  return folder;
}
const NOW = Date.now(), DAY = 24 * 3600 * 1000;
const stale = (folder, extra = {}) => turn.staleWhy({ row: {}, folder, receipt: null, now: NOW, ...extra });

test('the documents revision is the engine\'s own constant, recorded on every generation', () => {
  assert.equal(turn.documentsRevision(), ENGINE);
  assert.ok(Number.isSafeInteger(ENGINE) && ENGINE >= 1);
  assert.equal(turn.packetRevision(packet({ career_version: '1.78.0', documents_revision: 3 })), 3, 'read from the first bytes');
  assert.equal(turn.packetRevision(packet({ career_version: '1.78.0', job_context: { description: 'x'.repeat(9000) }, documents_revision: 4 })), 4, 'or from the whole record');
  assert.equal(turn.packetRevision(packet({ career_version: '1.77.6' })), 1, 'a packet made before revisions were recorded counts as 1');
  assert.equal(turn.packetRevision(null), 1);
});

test('a plain Career version bump makes nothing stale: documents written today by Career 1.77.6 stay fresh under this Career', () => {
  const today = packet({ career_version: '1.77.6', documents_revision: ENGINE }, NOW);
  assert.equal(stale(today), '', 'an earlier Career version alone never asks for new documents');
  assert.equal(stale(today, { row: { generated_at: new Date(NOW).toISOString() }, receipt: { phase: 'ready', completedAt: new Date(NOW).toISOString() } }), '');
  assert.equal(stale(packet({ career_version: '1.0.0', documents_revision: ENGINE }, NOW)), '', 'however old the version');
  assert.equal(stale(packet({ documents_revision: ENGINE }, NOW)), '', 'or none recorded');
});

test('a documents revision bump makes older packets stale, and a packet of the current revision stays fresh', () => {
  const before = packet({ career_version: '1.77.6' }, NOW), older = packet({ career_version: '1.78.0', documents_revision: ENGINE }, NOW);
  assert.equal(stale(before, { current: ENGINE + 1 }), 'revision', 'a packet that records no revision, after a bump');
  assert.equal(stale(older, { current: ENGINE + 1 }), 'revision', 'a packet of the revision before the bump');
  assert.equal(stale(packet({ career_version: '1.78.0', documents_revision: ENGINE + 1 }, NOW), { current: ENGINE + 1 }), '', 'written under the new revision');
  assert.equal(stale(older), '', 'without a bump, the current revision is fresh');
  assert.match(turn.staleWords('revision'), /^Its documents were written before Career changed how it writes them\. Career is writing them again now/);
});

test('a cover letter dated an earlier day of the current documents revision stays fresh without triggering regeneration', () => {
  assert.equal(stale(packet({ documents_revision: ENGINE }, NOW - 2 * DAY)), '', 'an earlier-day cover letter never forces résumé regeneration');
  assert.equal(stale(packet({ documents_revision: ENGINE }, NOW), { row: { generated_at: new Date(NOW - 3 * DAY).toISOString() } }), '');
  const plain = packet({ documents_revision: ENGINE });
  assert.equal(stale(plain, { row: { generated_at: new Date(NOW - 2 * DAY).toISOString() } }), '', 'earlier generated_at stays ready');
  assert.equal(stale(plain, { row: { generated_at: new Date(NOW - 2 * DAY).toISOString() }, receipt: { phase: 'ready', completedAt: new Date(NOW).toISOString() } }), '');
  assert.equal(stale(plain), '');
  const evening = Date.parse('2026-11-28T04:30:00Z');
  assert.equal(turn.staleWhy({ row: {}, folder: packet({ documents_revision: ENGINE }, Date.parse('2026-11-27T15:00:00Z')), receipt: null, now: evening }), '');
  assert.equal(turn.staleWhy({ row: {}, folder: packet({ documents_revision: ENGINE }, Date.parse('2026-11-26T15:00:00Z')), receipt: null, now: evening }), '');
  assert.equal(turn.letterDay(packet({}, 'November 07, 2026')), '2026-11-07', 'a zero-padded day ("November 07, 2026") is read');
});

test('letterDay and decoratePreparedDate parse padded/unpadded dates, preserve resume_generated_at, and set cover_date to today on unsubmitted jobs', () => {
  const padded = packet({ documents_revision: ENGINE }, 'December 04, 2026');
  const unpadded = packet({ documents_revision: ENGINE }, 'December 4, 2026');
  const twoDigit = packet({ documents_revision: ENGINE }, 'December 14, 2026');
  assert.equal(turn.letterDay(padded), '2026-12-04', 'legacy zero-padded single-digit day parses cleanly');
  assert.equal(turn.letterDay(unpadded), '2026-12-04', 'new unpadded single-digit day parses cleanly');
  assert.equal(turn.letterDay(twoDigit), '2026-12-14', 'two-digit day parses cleanly');

  const dec4Noon = Date.parse('2026-12-04T18:00:00Z');
  const dec5Noon = Date.parse('2026-12-05T18:00:00Z');
  assert.equal(turn.staleWhy({ row: {}, folder: padded, receipt: null, now: dec4Noon }), '');
  assert.equal(turn.staleWhy({ row: {}, folder: unpadded, receipt: null, now: dec4Noon }), '');
  assert.equal(turn.staleWhy({ row: {}, folder: padded, receipt: null, now: dec5Noon }), '');
  assert.equal(turn.staleWhy({ row: {}, folder: unpadded, receipt: null, now: dec5Noon }), '');

  const baseJob = (folder, status = 'generated') => ({ id: 901, status, has_resume: true, has_cover: true, resume_path: path.join(folder, 'Resume_ATS.pdf'), generated_at: '2026-12-04T16:00:00Z' });
  const prepPaddedToday = companySent.decoratePreparedDate(baseJob(padded), { userDir: root, nowMs: dec4Noon });
  const prepUnpaddedToday = companySent.decoratePreparedDate(baseJob(unpadded), { userDir: root, nowMs: dec4Noon });
  assert.deepEqual([prepPaddedToday.resume_generated_at, prepPaddedToday.cover_date, prepPaddedToday.cover_stale_day], ['2026-12-04T16:00:00.000Z', '2026-12-04', false]);
  assert.deepEqual([prepUnpaddedToday.resume_generated_at, prepUnpaddedToday.cover_date, prepUnpaddedToday.cover_stale_day], ['2026-12-04T16:00:00.000Z', '2026-12-04', false]);

  const prepPaddedNext = companySent.decoratePreparedDate(baseJob(padded), { userDir: root, nowMs: dec5Noon });
  const prepUnpaddedNext = companySent.decoratePreparedDate(baseJob(unpadded), { userDir: root, nowMs: dec5Noon });
  assert.deepEqual([prepPaddedNext.resume_generated_at, prepPaddedNext.cover_date, prepPaddedNext.cover_stale_day], ['2026-12-04T16:00:00.000Z', '2026-12-05', false]);
  assert.deepEqual([prepUnpaddedNext.resume_generated_at, prepUnpaddedNext.cover_date, prepUnpaddedNext.cover_stale_day], ['2026-12-04T16:00:00.000Z', '2026-12-05', false]);

  const prepApplied = companySent.decoratePreparedDate(baseJob(unpadded, 'applied'), { userDir: root, nowMs: dec5Noon });
  assert.deepEqual([prepApplied.resume_generated_at, prepApplied.cover_date, prepApplied.cover_stale_day], ['2026-12-04T16:00:00.000Z', '2026-12-04', false]);

  const prepTwoDigit = companySent.decoratePreparedDate(baseJob(twoDigit), { userDir: root, nowMs: Date.parse('2026-12-14T18:00:00Z') });
  assert.deepEqual([prepTwoDigit.cover_date, prepTwoDigit.cover_stale_day], ['2026-12-14', false]);
});
