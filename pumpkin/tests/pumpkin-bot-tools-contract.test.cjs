'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const toolchainRoot = process.env.STORE_CI_TOOLCHAIN
  ? path.join(process.env.STORE_CI_TOOLCHAIN, 'node_modules')
  : path.resolve(__dirname, '../../scripts/toolchain/node_modules');
const yaml = require(fs.existsSync(path.join(toolchainRoot, 'js-yaml')) ? path.join(toolchainRoot, 'js-yaml') : 'js-yaml');

const PKG = path.resolve(__dirname, '..');

function loadManifest() {
  return yaml.load(fs.readFileSync(path.join(PKG, 'oshal-app.yaml'), 'utf8'));
}

function loadPersona() {
  return yaml.load(fs.readFileSync(path.join(PKG, 'personas/pumpkin-bot.yaml'), 'utf8'));
}

test('pumpkin declares inline pumpkin-bot as chatBot with valid api tool schemas', () => {
  const manifest = loadManifest();
  assert.equal(manifest.chatBot, 'pumpkin-bot');
  const bot = (manifest.bots || []).find((b) => b.name === 'pumpkin-bot');
  assert.ok(bot, 'pumpkin-bot declared');
  assert.equal(bot.posture, 'inline');
  const expected = ['pumpkin-rooms', 'pumpkin-read-look', 'pumpkin-speak', 'pumpkin-stop'];
  assert.deepEqual((manifest.tools || []).map((t) => t.name), expected);
  for (const tool of manifest.tools) {
    assert.equal(tool.executor?.executorType, 'api');
    assert.match(String(tool.executor?.apiEndpoint || ''), /^(GET|POST) \/api\/pumpkin\//);
    assert.equal(tool.inputSchema?.type, 'object', `${tool.name} declares an object inputSchema`);
  }
});

test('pumpkin-bot persona teaches ```tool_call using "tool" (never "name") for declared tools', () => {
  const manifest = loadManifest();
  const toolNames = new Set((manifest.tools || []).map((t) => t.name));
  const prompt = String(loadPersona().perspective || '');
  for (const name of toolNames) {
    assert.match(prompt, new RegExp(`\\b${name}\\b`), `persona names ${name}`);
  }
  const blocks = [...prompt.matchAll(/```tool_call\s*\n([\s\S]*?)\n\s*```/g)];
  assert.ok(blocks.length >= 1, 'persona includes at least one ```tool_call example');
  for (const [, raw] of blocks) {
    const parsed = JSON.parse(raw.trim());
    assert.equal(parsed.name, undefined, 'tool_call fence must use "tool", not "name"');
    assert.equal(typeof parsed.tool, 'string', 'tool_call fence must set "tool"');
    assert.ok(toolNames.has(parsed.tool), `tool_call example references declared tool: ${parsed.tool}`);
  }
});


test('named Pumpkin looks are read through the existing owner-scoped route', () => {
  const look = loadManifest().tools.find(tool => tool.name === 'pumpkin-read-look');
  assert.ok(look, 'ordinary saved-look questions have a declared data read');
  assert.equal(look.executor.apiEndpoint, 'GET /api/pumpkin/presets/{input.name}');
  assert.equal(look.defaultAuthMode, 'auto');
  assert.equal(look.requiresApproval, false);
  assert.deepEqual(look.inputSchema.required, ['name']);
  assert.equal(look.inputSchema.additionalProperties, false);
  assert.match(loadPersona().perspective, /If the operator asks about a named saved look, use pumpkin-read-look/);
  const routes = fs.readFileSync(path.join(PKG, 'routes/pumpkin-routes.js'), 'utf8');
  assert.match(routes, /router\.get\('\/presets\/:name', withSub\(async \(req, res, sub\) =>/);
  const service = fs.readFileSync(path.join(PKG, 'routes/pumpkin-engine-preset-service.js'), 'utf8');
  assert.match(service, /SELECT config FROM pumpkin_presets WHERE user_sub = \$1 AND name = \$2/);
});
