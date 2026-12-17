#!/usr/bin/env node
/**
 * -----------------------------------------------------------------------------
 *
 * usage: node trading/tests/live/quant-library-live.mjs <base http://127.0.0.1:38798> <slot oshald.env> <out folder>
 *          [--order=bot-fast|swarm|current] [--journal-unit=oshal-native-green.service] [--only=1,4]
 * With no --order it runs bot-fast and then swarm. Exit 0 when every check holds. The administrator credential is read
 * by name from the env file and never printed; the receipt (0600) holds statuses, tool names, recall counts and the
 * replies of the made-up test people, never a credential.
 */
import fs from 'node:fs';
import path from 'node:path';
import { APP, PRINT, say, message, testSlot, adminToken, request, makePerson, giveRole, removePerson, recalled, ask, setOrder, restoreOrder } from './quant-library-live-kit.mjs';
import { SHELF, ensureShelf } from './quant-library-shelf.mjs';
import { LIBRARY, ORDINARY, LIBRARY_MARKERS, citedWork } from './quant-library-questions.mjs';

const receipt = { startedAt: new Date().toISOString(), orders: {}, failures: [] };

function failed(what, detail) {
  receipt.failures.push({ what, ...detail });
  say('FAIL', { what, ...detail });
}

/** @description The slot must run the releases this proof is for; nothing is written before this holds. */
async function prerequisites(origin, admin) {
  const listed = (await request(origin, admin, 'GET', '/packages')).body;
  const held = new Map(((listed && listed.packages) || []).map((row) => [row.name, row]));
  const atLeast = (version, floor) => {
    const [a, b] = [String(version).split('.').map(Number), floor.split('.').map(Number)];
    for (let i = 0; i < 3; i += 1) if ((a[i] || 0) !== b[i]) return (a[i] || 0) > b[i];
    return true;
  };
  for (const [name, floor] of [[APP, '1.62.2'], [PRINT, '0.5.0']]) {
    const row = held.get(name);
    if (!row || row.state !== 'active' || !atLeast(row.version, floor)) throw new Error(`${name} ${floor} or later must be active on this slot (found ${row ? `${row.version} ${row.state}` : 'none'}); it needs the kernel round with K1 first`);
  }
}

/** @description Library questions on one order: recall reached the reader's turn and the reply cites the right shelf work; the control recalls nothing. */
async function libraryChecks(origin, people, unit, works, only, result) {
  for (const [index, item] of LIBRARY.entries()) {
    if (only && !only.has(index + 1)) continue;
    const turn = await ask(origin, people.reader, item.q, `lib-${index + 1}`);
    const recall = recalled(unit, people.reader.principal, turn.from, turn.to);
    const work = citedWork(turn.reply, item.ideas, works);
    const fact = { n: index + 1, status: turn.answer.status, seconds: Math.round((turn.to - turn.from) / 1000), recalled: recall.count, tools: turn.tools, cited: work && work.id, reply: turn.reply.slice(0, 6000) };
    result.library.push(fact);
    say('library', { order: result.order, ...fact, reply: fact.reply.slice(0, 200) });
    if (turn.answer.status !== 200 || recall.count < 1) failed(`${result.order} library question ${index + 1}: passages recalled into the reader's turn`, { status: turn.answer.status, recalled: recall.count });
    if (!work) failed(`${result.order} library question ${index + 1}: the reply cites a shelf work for ideas ${item.ideas} by title and author (a summary said as one)`, { reply: fact.reply.slice(0, 400) });
  }
  const control = await ask(origin, people.control, LIBRARY[0].q, 'control');
  const recall = recalled(unit, people.control.principal, control.from, control.to);
  result.control = { status: control.answer.status, recalled: recall.count, turns: recall.turns };
  say('control', { order: result.order, ...result.control });
  if (control.answer.status !== 200 || recall.count !== 0) failed(`${result.order}: a person without a Print role gets an ordinary answer and no passage`, result.control);
}

/** @description Ordinary questions on one order: the same tools run with and without recall, and no library text leaks. */
async function ordinaryChecks(origin, people, unit, result) {
  for (const [index, item] of ORDINARY.entries()) {
    const withLibrary = await ask(origin, people.reader, item.q, `ord-${index + 1}`);
    const without = await ask(origin, people.control, item.q, `ord-c-${index + 1}`);
    const recall = recalled(unit, people.reader.principal, withLibrary.from, withLibrary.to);
    const fact = { n: index + 1, q: item.q, recalled: recall.count, tools: withLibrary.tools, controlTools: without.tools,
      leaked: LIBRARY_MARKERS.test(withLibrary.reply), reply: withLibrary.reply.slice(0, 240), controlReply: without.reply.slice(0, 240) };
    result.ordinary.push(fact);
    say('ordinary', { order: result.order, ...fact });
    const ran = (tools) => tools.some((tool) => item.tools.includes(tool));
    if (withLibrary.answer.status !== 200 || !ran(withLibrary.tools)) failed(`${result.order} ordinary question ${index + 1}: the right tool ran with recall`, { tools: fact.tools });
    if (without.answer.status !== 200 || !ran(without.tools)) failed(`${result.order} ordinary question ${index + 1}: the right tool ran without recall`, { tools: fact.controlTools });
    if (fact.leaked) failed(`${result.order} ordinary question ${index + 1}: the library stayed out of an answer it does not bear on`, { reply: fact.reply });
  }
}

/** @description One conversation order: set it, run every check, put the saved order back. */
async function runOrder(origin, admin, out, order, context) {
  const result = { order, library: [], ordinary: [] };
  receipt.orders[order] = result;
  const saved = await setOrder(origin, admin, order, out);
  try {
    await libraryChecks(origin, context.people, context.unit, context.works, context.only, result);
    await ordinaryChecks(origin, context.people, context.unit, result);
  } finally {
    const status = await restoreOrder(origin, admin, saved).catch((e) => message(e));
    if (status !== 200) failed('restore the conversation order (saved-conversation-order.json holds it)', { status });
  }
}

async function main(argv) {
  const [base, envFile, out] = argv.filter((a) => !a.startsWith('--')), flag = (name) => (argv.find((a) => a.startsWith(`--${name}=`)) || '').split('=')[1];
  if (!base || !envFile || !out) throw new Error('usage: <base http://127.0.0.1:38798> <slot oshald.env> <out folder> [--order=bot-fast|swarm|current] [--journal-unit=<unit>] [--only=1,4]');
  const origin = testSlot(base), admin = adminToken(envFile), orders = flag('order') ? [flag('order')] : ['bot-fast', 'swarm'];
  const context = { unit: flag('journal-unit') || 'oshal-native-green.service', only: flag('only') ? new Set(flag('only').split(',').map(Number)) : null,
    works: JSON.parse(fs.readFileSync(path.join(SHELF, 'works.json'), 'utf8')), people: {} };
  fs.mkdirSync(out, { recursive: true, mode: 0o700 });
  await prerequisites(origin, admin);
  try {
    context.people.reader = await makePerson(origin, admin, 'reader');
    await giveRole(origin, admin, context.people.reader, PRINT, 'reader');
    context.people.control = await makePerson(origin, admin, 'control');
    receipt.shelf = await ensureShelf(origin, admin, out, async () => {
      const turn = await ask(origin, context.people.reader, LIBRARY[0].q, 'probe');
      return recalled(context.unit, context.people.reader.principal, turn.from, turn.to);
    });
    say('shelf', receipt.shelf);
    for (const order of orders) await runOrder(origin, admin, out, order, context);
  } catch (error) {
    failed('the proof stopped', { error: message(error) });
  } finally {
    for (const person of Object.values(context.people)) await removePerson(origin, admin, person).catch((e) => failed('remove a test person', { error: message(e) }));
    fs.writeFileSync(path.join(out, 'quant-library-live.json'), JSON.stringify({ ...receipt, finishedAt: new Date().toISOString() }, null, 2), { mode: 0o600 });
  }
  say('done', { orders, shelf: receipt.shelf && receipt.shelf.action, failures: receipt.failures.length });
  return receipt.failures.length ? 1 : 0;
}

main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (error) => { console.error(`quant-library-live: ${message(error)}`); process.exitCode = 1; });
