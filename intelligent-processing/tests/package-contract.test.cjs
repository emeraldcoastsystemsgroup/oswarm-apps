/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Native-port contract: the package declares something runnable (the platform left only an inert declaration that opened nothing). Every workflow phase and the concierge name a bot this package declares or imports, every declared bot is inline with a persona file inside the package that answers in plain prose and teaches no shell, CLI script, workspace path or platform HTTP call, and no screen points at a platform-only route.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | The only route a ported package may declare is the store's canonical service-authenticated readiness route, byte-identical to the reviewed brand-graphics module; any other route module (a platform TypeScript port) is still refused.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | The queue screen: the tile opens the package's own asset page, which loads its model and calls only the kernel's GET /api/tickets and POST /api/v1/tickets; the model (run as shipped in a VM context) keeps only this queue's tickets, counts a repeating alert once with its newest ticket and status, separates open, waiting and all, and files with this queue's kind.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Regression (UX audit 2026-11-05, F): the application opens on its own queue screen. ribbon.defaultView named the framework `tickets` view, so opening the application showed the global Tickets list of every application; defaultView must name a tile this package declares.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | 1.1.0 (concierge audit T15): the front-desk concierge reads this queue through one native route, so the package declares exactly two routes, the canonical readiness route and the queue read (routes/processing-queue.js, compiled from src-routes/processing-queue.ts; its behaviour is tests/processing-queue-route.test.cjs), and exactly one tool, the route-backed GET processing-queue over that read. A platform TypeScript port and a CLI executor tool are still refused.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Cover held, admitted and refused Native alert starts.
 */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const store = path.resolve(root, '..');
const toolchain = path.resolve(process.env.STORE_CI_TOOLCHAIN || path.join(store, 'scripts', 'toolchain'));
const yaml = createRequire(path.join(toolchain, 'package.json'))('js-yaml');
const manifest = yaml.load(fs.readFileSync(path.join(root, 'oshal-app.yaml'), 'utf8'));
/** Platform screens and routes with no native route (they answered 404 on the native kernel). */
const PLATFORM_ONLY = ['/api/forge', '/api/security', '/intelligent-processing', '/system-health', '/alert-pipeline-admin',
  '/api/jarvis/ambient/person', '/task-explorer', '/queue-dashboard', '/mesh-dashboard', '/ops-dashboard', '/health-dashboard', '/rag-center'];
const own = (manifest.bots || []).map(bot => bot.name);
const imported = ['required', 'optional'].flatMap(tier => (manifest.dependencies?.[tier]?.bots || []));

test('the package declares something runnable: a concierge or a workflow, each bound to a declared or imported bot', () => {
  const phases = manifest.workflow?.phases || [];
  assert.ok(manifest.chatBot || phases.length, 'an inert declaration opens nothing');
  for (const phase of phases) {
    if (phase.action === 'complete') continue;
    assert.ok(own.includes(phase.bot) || imported.some(bot => bot.name === phase.bot), `phase ${phase.name} bot ${phase.bot}`);
  }
  if (manifest.chatBot) assert.ok(own.includes(manifest.chatBot) || imported.some(bot => bot.name === manifest.chatBot));
  for (const binding of imported) assert.ok(manifest.dependencies.required.apps.includes(binding.app), binding.app);
  const readiness = { module: 'routes/package-smoke.js', factory: 'createPackageSmokeRoutes',
    mountPath: `/api/${manifest.name}/_smoke`, auth: 'service', requiresContext: true, requiresAi: false };
  const queue = { module: 'routes/processing-queue.js', factory: 'createProcessingQueueRoutes',
    mountPath: `/api/${manifest.name}/queue`, auth: 'oidc', requiresAuth: true, requiresContext: true, requiresAi: false };
  assert.deepEqual(manifest.routes, [readiness, queue], 'only the canonical readiness route and the native queue read are declared');
  for (const file of ['routes/package-smoke.js', 'src-routes/package-smoke.ts']) {
    assert.equal(fs.readFileSync(path.join(root, file), 'utf8'), fs.readFileSync(path.join(store, 'brand-graphics', file), 'utf8'), file);
  }
  assert.deepEqual(fs.readdirSync(path.join(root, 'routes')).sort(), ['package-smoke.js', 'processing-queue.js'], 'no other route module ships');
  assert.deepEqual(fs.readdirSync(path.join(root, 'src-routes')).sort(), ['package-smoke.ts', 'processing-queue.ts'], 'no platform TypeScript port ships');
  assert.deepEqual((manifest.tools || []).map(tool => [tool.name, tool.executor?.executorType, tool.executor?.apiEndpoint]),
    [['processing-queue', 'api', `GET /api/${manifest.name}/queue`]], 'no CLI executor tool is declared, only the route-backed queue read');
});

test('declared bots are inline, own a persona inside the package and answer in plain prose without platform tooling', () => {
  for (const bot of manifest.bots || []) {
    assert.equal(bot.container, undefined, bot.name);
    assert.equal(bot.requiresOwnNode, undefined, bot.name);
    assert.ok(!['rca-specialist', 'queue-bot', 'general-bot'].includes(bot.name), `${bot.name} is a kernel or platform name`);
    const file = path.resolve(root, bot.persona);
    assert.ok(file.startsWith(root + path.sep) && fs.existsSync(file), bot.persona);
    const persona = yaml.load(fs.readFileSync(file, 'utf8'));
    assert.equal(persona.agent_id, bot.agentId);
    assert.match(persona.perspective, /plain prose/i);
    assert.doesNotMatch(persona.perspective, /curl |\/app\/|workspace-shared|oshal-local-api|node scripts\/|CLINE_WORKSPACE/);
  }
});

test('no screen points at a platform-only route', () => {
  for (const tile of manifest.ui?.static || []) {
    assert.ok(!PLATFORM_ONLY.some(prefix => tile.iframeUrl.startsWith(prefix)), tile.iframeUrl);
  }
});

test('the queue screen is this package\'s own asset page and talks only to the kernel ticket routes', () => {
  const tile = (manifest.ui?.static || []).find(entry => entry.toolName === 'intelligent-processing-queue');
  assert.equal(tile?.iframeUrl, '/apps/intelligent-processing/ui/index.html');
  const page = fs.readFileSync(path.join(root, 'ui', 'index.html'), 'utf8');
  assert.match(page, /<script src="queue-model\.js"><\/script>/);
  const calls = [...page.matchAll(/fetch\('([^']+)'/g)].map(match => match[1]).sort();
  assert.deepEqual(calls, ['/api/tickets', '/api/v1/tickets']);
});

test('the queue model counts each alert once, by its newest ticket, and files on this queue', () => {
  const context = {};
  vm.runInNewContext(fs.readFileSync(path.join(root, 'ui', 'queue-model.js'), 'utf8'), context);
  const Q = context.IntelligentProcessingQueue;
  const tickets = [
    { id: 'a1', kind: 'intelligent-processing', title: 'API 5xx  rate', status: 'done', createdAt: 1000 },
    { id: 'a2', kind: 'intelligent-processing', title: 'api 5xx rate', status: 'awaiting_approval', createdAt: 3000 },
    { id: 'b1', ticketType: 'intelligent-processing', title: 'Disk full', status: 'queued', createdAt: 2000 },
    { id: 'x1', kind: 'build', title: 'Disk full', status: 'queued', createdAt: 9000 },
  ];
  const all = Q.rows(tickets, 'all');
  assert.equal(all.length, 2, 'one row per alert, other queues left out');
  assert.equal(all[0].ticketId, 'a2');
  assert.equal(all[0].count, 2);
  assert.equal(all[0].open, 1);
  assert.equal(all[0].status, 'awaiting_approval');
  assert.deepEqual(Array.from(Q.rows(tickets, 'attention'), row => row.ticketId), ['a2']);
  assert.deepEqual(Array.from(Q.rows([tickets[0]], 'open')), [], 'a done ticket is not open');
  assert.equal(Q.filing('  ', 'text', true), null);
  assert.equal(JSON.stringify(Q.filing(' Disk full ', '', false)), JSON.stringify({ kind: 'intelligent-processing', title: 'Disk full', start: false }));
});

test('the application opens on its own queue screen, never the framework Tickets list', () => {
  const tools = (manifest.ui?.static || []).map(tile => tile.toolName);
  assert.equal(manifest.ribbon?.defaultView, 'intelligent-processing-queue');
  assert.ok(tools.includes(manifest.ribbon.defaultView), 'defaultView names a declared tile');
  assert.notEqual(manifest.ribbon.defaultView, 'tickets');
});


test('filing feedback distinguishes a held ticket, queued dispatch, and refusal', () => {
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(root, 'ui', 'queue-model.js'), 'utf8'), context);
  const { filingNotice } = context.IntelligentProcessingQueue;
  const refused = filingNotice(true, { start: { status: 'refused', detail: 'Worker access is unavailable' } });
  assert.equal(refused.error, true);
  assert.match(refused.message, /filed.*did not start.*worker access is unavailable/i);
  assert.match(filingNotice(true, { start: { status: 'refused', refused: 'deny_tier' } }).message, /Intelligent Operations Reader/);
  assert.match(filingNotice(false, {}).message, /waits in the queue/);
  assert.match(filingNotice(true, { start: { status: 'queued' } }).message, /Investigation queued/);
  assert.match(filingNotice(true, { start: { status: 'awaiting_approval' } }).message, /waiting for approval/);
  assert.equal(filingNotice(true, {}).error, true);
});
