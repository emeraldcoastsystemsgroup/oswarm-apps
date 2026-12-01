/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.15 (the quality plan of 2026-11-30, item 1: Samsara's job stopped on three questions, the owner answered one of them, and every refresh put the job back for that one, so it stopped on the same three again). A job goes back in Fill in several only when every question it stopped on settles. Over Career's real routes on made-up people's real stores, the kernel's ticket port stood in as a work record per ticket. Proved: an answer to one of a job's two questions puts nothing back and says what it still waits on, and the answer to the other puts it back; a job that also waits on a box of one block of its form's history section (the kernel's id for it is the block's, not its words') is never put back by a refresh, even when its other question settles from the record and a saved answer shares the box's words (Samsara's Education "Start date year", answered January 2027 by its words). Red on 1.80.13, which put each of these jobs back.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { applyHarness } from './helpers/career-apply-fixture.mjs';

const require = createRequire(import.meta.url);
const uuid = (head, n) => head + '-0000-0000-0000-' + String(n).padStart(12, '0');
const LICENCE = 'Do you hold a current forklift operator licence?', OSHA = 'Have you completed the OSHA 30 safety course?';
const COUNTRY = 'What country are you based in?', START_YEAR = 'Start date year';
let h, cardOf, answersLib;
const works = [], rows = new Map();
before(async () => {
  h = await applyHarness();
  ({ cardId: cardOf } = require('../lib/career-apply-sync.js')); answersLib = require('../lib/career-apply-answers.js');
  let tickets = 0;
  h.port.createTicket = async (input) => { h.port.created.push(input); return { ticketId: uuid('a5000000', ++tickets) }; };
  h.port.startTicket = async (ticketId, input) => {
    const id = uuid('b5000000', works.length + 1), task = JSON.parse(Buffer.from(input.files[0].bytes).toString('utf8'));
    works.push({ id, ticketId, task }); rows.set(id, { id, ticketId, state: 'queued', executor: 'orbit-apply-v1' });
    return { envelope: { id } };
  };
  h.port.getTicketWork = async (ticketId) => [...rows.values()].filter((row) => row.ticketId === ticketId).map(({ ticketId: _t, ...row }) => ({ ...row }));
  h.engineAsync = () => ({ started: false });
});
after(async () => { await h?.stop(); });

const workOf = (runId) => works.filter((work) => work.task.intentId === runId).at(-1);
/** A run that paused on questions nobody answered: [[words, card id]], each card as the kernel's record names it. */
async function pausedOn(sub, postingId, cards) {
  const review = await h.call('GET', '/apply-review/' + postingId, null, sub);
  const runId = (await h.call('POST', '/apply-runs', { postingId, packetDigest: review.body.packetDigest, approved: true }, sub)).body.run.id;
  assert.equal((await h.call('POST', `/apply-runs/${runId}/bind`, {}, sub)).code, 200);
  assert.equal((await h.call('POST', `/apply-runs/${runId}/start`, {}, sub)).code, 200);
  const work = workOf(runId);rows.set(work.id, { ...rows.get(work.id), state: 'completed' });
  h.port.accepted.set(work.id, { version: 2, intentId: runId, attempt: 1, requestDigest: work.task.requestDigest, outcome: 'paused',
    data: { reason: 'Paused: Career waited for you. Nothing was submitted.', changes: [], pictures: [], uploads: [], handBacks: [],
      questions: cards(runId).map(([text, card]) => ({ text, answer: null, from: '', keep: false, card })) } });
  assert.equal((await h.call('POST', `/apply-runs/${runId}/sync`, {}, sub)).body.run.status, 'paused');
  return runId;
}
/** A card the kernel derives from the question's own words and field kind. */
const byWords = (runId, text, kind = 'select') => cardOf(runId, answersLib.questionId(text, kind));

test('an answer to one of a job’s two questions puts nothing back and says what it still waits on; the answer to the other puts it back', async () => {
  const fay = h.person('fay-two-questions');
  await pausedOn(fay.sub, 7, (runId) => [[LICENCE, byWords(runId, LICENCE)], [OSHA, byWords(runId, OSHA)]]);
  const listed = (await h.call('GET', '/answers-to-review', null, fay.sub)).body, key = (text) => listed.plain.find((item) => item.text === text).key;
  const first = await h.call('POST', '/answers-to-review/approve', { key: key(LICENCE), value: 'No', how: 'own' }, fay.sub);
  assert.equal(first.code, 200, JSON.stringify(first.body));
  assert.deepEqual(first.body.back, [], 'not put back while it waits on another question (1.80.13 put it back)');
  const held = first.body.refused.find((item) => item.postingId === 7);
  assert.equal(held?.code, 'questions_waiting', JSON.stringify(first.body.refused));
  assert.match(held.why, /OSHA 30/, 'it names the question it still waits on');
  const second = await h.call('POST', '/answers-to-review/approve', { key: key(OSHA), value: 'Yes', how: 'own' }, fay.sub);
  assert.deepEqual([second.code, second.body.back], [200, [7]], 'every question answered: it goes back');
});

test('a job that waits on a box of a block of its form’s history section is never put back, though its other question settles and a saved answer shares the box’s words', async () => {
  const gil = h.person('gil-block-box');
  // An answer the person once kept for another form's "Start date year", by its words (the owner's "January 2027").
  answersLib.keep(gil.dir, [{ id: 'apply-' + 'f'.repeat(32), questionId: answersLib.questionId(START_YEAR, 'prompt'), question: START_YEAR, value: 'January 2027', answeredAt: '2026-11-28T09:00:00Z' }]);
  // The kernel scopes a block's box id to its block: the card is not the one its words give.
  await pausedOn(gil.sub, 7, (runId) => [[COUNTRY, byWords(runId, COUNTRY)], [START_YEAR, cardOf(runId, 'question:' + '5'.repeat(64))]]);
  for (let round = 0; round < 2; round += 1) {
    const refreshed = await h.call('POST', '/answers-to-review/refresh', {}, gil.sub);
    assert.equal(refreshed.code, 200, JSON.stringify(refreshed.body));
    assert.deepEqual(refreshed.body.back, [], 'only the form can answer a block’s box by its place (1.80.13 put the job back each refresh)');
  }
  const automatic = (await h.call('GET', '/answers-to-review', null, gil.sub)).body.automatic.map((item) => item.text);
  assert.ok(automatic.includes(COUNTRY), 'the question the record settles is still shown answered from the record');
});
