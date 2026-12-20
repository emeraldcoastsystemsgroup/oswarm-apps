/**
 *
 * Reads the actual package files; js-yaml from the store's pinned gate toolchain. No network, no database.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(new URL('../../scripts/toolchain/package.json', import.meta.url));
const yaml = require('js-yaml');
const read = (rel) => yaml.load(readFileSync(new URL(rel, import.meta.url), 'utf8'));
const manifest = read('../oshal-app.yaml');
const catalog = read('../authorization.yaml');
const member = read('../../studio-experience/oshal-app.yaml').experience.roleTemplates.find((t) => t.id === 'member');
const MEMBER_ROLES = member.members.filter((m) => m.app === 'create').map((m) => m.role);
const MOUNT = '/api/create';

/** The kernel's non-HTTP lookup: a binding id equal to the bot name, else to its agent id. */
function botPermissions(bot) {
  const bound = (id) => (catalog.bindings.bots || []).find((b) => b.id === id);
  return (bound(bot.name) || bound(bot.agentId))?.allOf;
}
/** Whether named roles hold one permission (any grant of it, as the kernel's candidate search). */
const holds = (roles, permission) => roles.some((r) => catalog.roles[r]?.grants.some((g) => g.permission === permission));
const admitted = (roles, allOf) => Array.isArray(allOf) && allOf.every((p) => holds(roles, p));
/** The HTTP binding a concrete request path selects, with :params matching one non-empty segment. */
function httpBinding(method, path) {
  const actual = path.split('/');
  return catalog.bindings.http.find((b) => b.method === method && b.path.split('/').length === actual.length
    && b.path.split('/').every((part, i) => part === actual[i] || (part.startsWith(':') && actual[i] !== '')));
}

test('the Create concierge turn is bound, admitted for a workspace member and spends nothing', () => {
  const concierge = manifest.bots.find((bot) => bot.name === manifest.chatBot);
  assert.equal(concierge.agentId, '992feff6-bda5-4d30-a075-22fd6f4aa9ee');
  const allOf = botPermissions(concierge);
  assert.ok(allOf, 'create-editor has an explicit bots binding');
  assert.ok(admitted(MEMBER_ROLES, allOf), `member roles ${MEMBER_ROLES} admit the turn`);
  for (const name of allOf) assert.equal(catalog.permissions[name].effect, 'read', `${name} is a read, not a spend`);
  assert.ok(!admitted(['viewer'], allOf), 'a viewer-only person cannot read owned projects through the concierge');
});

test('every bot the package declares is bound, and an undeclared bot is still refused', () => {
  for (const bot of manifest.bots) assert.ok(botPermissions(bot), `${bot.name} is bound`);
  assert.equal(botPermissions({ name: 'other-bot', agentId: '00000000-0000-4000-8000-000000000000' }), undefined);
  assert.ok(!admitted(MEMBER_ROLES, undefined), 'no binding is never admission');
});

test('each route-backed tool carries exactly the permissions of the route it calls', () => {
  const tools = manifest.tools.filter((tool) => tool.executor?.executorType === 'api');
  assert.ok(tools.some(tool => tool.name === 'create-generate-image'), 'the picture tool is route-backed');
  for (const tool of tools) {
    const [method, endpoint] = tool.executor.apiEndpoint.split(' ');
    assert.ok(endpoint.startsWith(MOUNT + '/'), tool.name);
    const route = httpBinding(method, endpoint.slice(MOUNT.length).replace(/\{input\.[^}]+\}/g, 'x'));
    const bound = (catalog.bindings.tools || []).find((b) => b.id === tool.name);
    assert.ok(route && bound, `${tool.name} has a route binding and a tools binding`);
    assert.deepEqual(bound.allOf, route.allOf, `${tool.name} matches ${route.id}`);
  }
  assert.equal(catalog.bindings.tools.length, tools.length, 'no tools binding names an undeclared tool');
});

test('an owner deletes their own projects; nothing grants a reach beyond their own rows', () => {
  const route = httpBinding('DELETE', '/projects/x');
  assert.equal(route.id, 'delete-project');
  assert.ok(admitted(MEMBER_ROLES, route.allOf), 'a workspace member deletes what they own');
  for (const role of ['creator', 'editor']) assert.ok(holds([role], 'project.delete'), `${role} holds project.delete`);
  for (const role of ['viewer', 'reader', 'exporter', 'generator']) {
    assert.ok(!admitted([role], route.allOf), `${role} alone cannot delete`);
  }
  assert.deepEqual(catalog.resources.projects.scopes, ['own']);
  for (const [name, role] of Object.entries(catalog.roles)) {
    for (const grant of role.grants) assert.equal(grant.scope, 'own', `${name} ${grant.permission} stays own-scoped`);
  }
});

test('every concrete HTTP route in create/routes/*.js resolves unambiguously to an authorization.yaml binding', () => {
  const routesDir = new URL('../routes/', import.meta.url);
  const literalRe = /router\.(get|post|put|patch|delete)\(\s*['"]([^'"]+)['"]\s*,/g;
  for (const file of readdirSync(routesDir).filter((f) => f.endsWith('.js'))) {
    const src = readFileSync(new URL(file, routesDir), 'utf8');
    let match;
    while ((match = literalRe.exec(src))) {
      const method = match[1].toUpperCase();
      const sample = match[2].replaceAll(/:[a-zA-Z0-9_]+/g, 'sample');
      const matches = catalog.bindings.http.filter((b) => {
        const parts = b.path.split('/');
        const actual = sample.split('/');
        return b.method === method && parts.length === actual.length
          && parts.every((part, i) => part === actual[i] || (part.startsWith(':') && actual[i] !== ''));
      });
      assert.equal(matches.length, 1, `${file}: ${method} ${match[2]} must have exactly 1 HTTP binding (got ${matches.length})`);
    }
  }
  for (const [method, sample, toolName, viewerAllowed] of [
    ['GET', '/templates', 'create-list-templates', true],
    ['POST', '/templates/social-square/projects', 'create-from-template', false],
    ['POST', '/projects/sample/resize-formats', 'create-resize-formats', false],
    ['GET', '/project-assets', 'create-list-images', false],
    ['POST', '/projects/sample/place-image', 'create-place-image', false],
    ['POST', '/projects/sample/copy', 'create-save-copy', false],
    ['DELETE', '/projects/sample', 'create-delete-project', false],
    ['POST', '/projects/import', 'create-import-project', false],
    ['GET', '/projects/sample/export-svg', 'create-export-svg', false],
    ['POST', '/projects/sample/remove-background', 'create-remove-background', false],
    ['POST', '/projects/sample/select-region', 'create-select-region', false],
    ['POST', '/projects/sample/export-image', 'create-export-image', false],
    ['GET', '/projects/sample/export-image', 'create-export-image', false],
    ['POST', '/projects/sample/retouch', 'create-retouch-image', false],
    ['POST', '/projects/sample/transform-layer', 'create-transform-layer', false],
    ['GET', '/projects/sample/active-region', 'create-read-region', false],
    ['POST', '/projects/sample/mask-region', 'create-mask-region', false],
    ['GET', '/fonts', 'create-list-fonts', false],
    ['GET', '/region-edit-provider', 'create-region-edit-provider', false],
    ['POST', '/projects/sample/region-edits', 'create-propose-region-edit', false],
    ['GET', '/projects/sample/region-edits/sample', 'create-read-region-edit', false],
    ['POST', '/projects/sample/region-edits/sample/accept', 'create-accept-region-edit', false],
    ['POST', '/projects/sample/region-edits/sample/reject', 'create-reject-region-edit', false],
    ['POST', '/projects/sample/region-edits/sample/cancel', 'create-cancel-region-edit', false],
    ['POST', '/projects/sample/expand-canvas', 'create-expand-canvas', false],
    ['GET', '/stock', 'create-search-stock', true],
    ['POST', '/projects/sample/place-stock', 'create-place-stock', false],
    ['POST', '/projects/sample/visual-inspect', 'create-inspect-visual', false],
  ]) {
    const route = httpBinding(method, sample);
    const tool = catalog.bindings.tools.find((t) => t.id === toolName);
    assert.ok(route && tool, `${method} ${sample} and ${toolName} are bound`);
    assert.deepEqual(tool.allOf, route.allOf);
    assert.ok(admitted(MEMBER_ROLES, route.allOf), `member admitted for ${method} ${sample}`);
    assert.equal(admitted(['viewer'], route.allOf), viewerAllowed, `viewer admission for ${method} ${sample}`);
  }
});
