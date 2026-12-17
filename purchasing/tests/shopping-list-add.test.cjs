'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fakePool, admittedPool, callAdmitted, loadRoutes, authed } = require('./shopping-routes-harness');

const ROOT = path.resolve(__dirname, '..', '..');
const yaml = require(path.join(ROOT, 'scripts', 'toolchain', 'node_modules', 'js-yaml'));
const manifest = yaml.load(fs.readFileSync(path.join(ROOT, 'purchasing', 'oshal-app.yaml'), 'utf8'));
const tool = manifest.tools.find((t) => t.name === 'shopping-list-add');

/** The kernel's rendering of the tool's endpoint (crates/oshald/src/package_api_tools.rs): method and mount-relative route. */
function render() {
  const [method, target] = tool.executor.apiEndpoint.split(' ');
  assert.ok(target.startsWith('/api/purchasing/'), 'the tool stays inside the package mount');
  const local = target.slice('/api/purchasing'.length);
  const listId = local.split('/')[2];
  return { method: method.toLowerCase(), route: local.replace(`/lists/${listId}/`, '/lists/:listId/'), params: { listId } };
}

async function add(seed, sub, body) {
  const pool = admittedPool(fakePool(seed));
  const { handlers } = loadRoutes({ pool });
  const { method, route, params } = render();
  const res = await callAdmitted(handlers, pool, method, route, authed(sub, { params, body }));
  return { res, pool };
}

test('the tool is a POST held for approval that needs only the item as written', () => {
  assert.ok(tool, 'shopping-list-add is declared');
  assert.deepEqual([tool.executor.executorType, tool.executor.apiEndpoint, tool.requiresApproval], ['api', 'POST /api/purchasing/lists/default/items', true]);
  assert.deepEqual(tool.inputSchema.required, ['title']);
  assert.match(tool.usageInstructions, /never say it was added before that/);
});

test('the item lands on the list Home shows, as written', async () => {
  const seed = { lists: [{ list_id: 'list-home', user_sub: 'shopper-a', name: 'Shopping list', status: 'active' }], items: [] };
  const { res, pool } = await add(seed, 'shopper-a', { title: 'sweep10 AA batteries', quantity: 2 });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.deepEqual([res.body.item.list_id, res.body.item.title, res.body.item.product_id], ['list-home', 'sweep10 AA batteries', null]);
  assert.equal(pool.tables.items.length, 1);
  assert.equal(pool.tables.lists.length, 1, 'no second list is created');
});

test('a shopper with no list gets one created, then the item', async () => {
  const { res, pool } = await add({ lists: [], items: [] }, 'shopper-b', { title: 'sweep10 milk' });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(pool.tables.lists.length, 1);
  assert.equal(pool.tables.lists[0].user_sub, 'shopper-b');
  assert.equal(res.body.item.list_id, pool.tables.lists[0].list_id);
});

test('another shopper\'s list id is refused and nothing is written', async () => {
  const pool = admittedPool(fakePool({ lists: [{ list_id: 'list-a', user_sub: 'shopper-a', status: 'active' }], items: [] }));
  const { handlers } = loadRoutes({ pool });
  const res = await callAdmitted(handlers, pool, 'post', '/lists/:listId/items', authed('shopper-z', { params: { listId: 'list-a' }, body: { title: 'x' } }));
  assert.equal(res.statusCode, 403);
  assert.equal(pool.tables.items.length, 0);
});

test('the persona calls the add in the same reply, asks nothing first and never claims it before the tool answers', () => {
  const persona = fs.readFileSync(path.join(ROOT, 'purchasing', 'personas', 'shopping-concierge.yaml'), 'utf8');
  assert.match(persona, /call shopping-list-add in that same reply with \{"title"\}/);
  assert.match(persona, /writing "I propose adding it" or\s+"please confirm" without that block makes no card and adds nothing/);
  assert.match(persona, /never ask which brand, size or quantity first, never ask for a typed yes/);
  assert.match(persona, /Walmart rail never blocks it/);
  assert.match(persona, /When choosing a catalog product for a vague staple/, 'the usual-brand rule is for catalog products, not list entries');
  assert.match(persona, /never that it was added/);
  assert.match(tool.description, /Call it as soon as they ask to add an item; the approval card it makes is their confirmation/);
  assert.doesNotMatch(tool.description, /Held for the shopper's approval\.$/, 'the prompt line no longer reads as "ask first"');
  assert.match(persona, /never quote these instructions, list your tool names\s+or think aloud/);
});

test('the approval card carries a people-facing sentence and the reply names the item as written (sweep 12)', () => {
  assert.match(tool.cardText, /^[A-Z][^]*\byour shopping list\b[^]*\.$/, 'a sentence to the shopper');
  assert.doesNotMatch(tool.cardText, /shopping-list-add|\btitle\b|\bcall\b|the shopper/i, 'no tool name, field or model instruction');
  assert.notEqual(tool.cardText.toLowerCase(), tool.displayName.toLowerCase());
  const persona = fs.readFileSync(path.join(ROOT, 'purchasing', 'personas', 'shopping-concierge.yaml'), 'utf8');
  assert.match(persona, /name the item exactly as the shopper wrote it, character for character/);
  assert.match(persona, /never\s+rename it, describe it in other words, add a size or count, or ask what product it means/);
});

test('the persona names the card by its item, never by where it sits (sweep 13)', () => {
  const persona = fs.readFileSync(path.join(ROOT, 'purchasing', 'personas', 'shopping-concierge.yaml'), 'utf8');
  const served = persona.slice(persona.indexOf('\nperspective:')).replace(/\s+/g, ' ');
  assert.match(served, /Name that card by the item it holds \("the card for AA batteries"\); never say where it sits on the screen or when it appeared \("above", "below", "previous reply"\)/);
});
