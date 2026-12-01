/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Both approval-held edit tools and the Motion editor persona say the optional title renames the project and is omitted unless the person asked for a rename. An installed concierge handoff run proposed an ordinary edit whose title was an action heading, which POST /projects/{id}/operations saves as the project's new title (title: body.title ?? base.title).
 * 2 | maintainer@emeraldcoastsystemsgroup.com | 0.4.1 (RP-ALL-01): verify Motion Studio's editor foundation adapter does not inject a duplicate greyed Summarize planned chip above the kernel's live Concierge prompts.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Keep saved layer names and opacity keyframes discoverable through their existing readonly routes.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Return both selected layer facts in one exact native read.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as propertyRoutes from '../routes/properties.mjs';

const root = new URL('../', import.meta.url);
const manifest = readFileSync(new URL('oshal-app.yaml', root), 'utf8');
const persona = readFileSync(new URL('personas/motion-editor.yaml', root), 'utf8');
const RULE = /title renames the whole composition project: omit it unless the person asked to rename the project, and never use it to describe or label the edit\./;

/** One tool's declaration block, from its `- name:` line to the next tool. */
function tool(name) {
  const start = manifest.indexOf(`  - name: ${name}\n`);
  assert.ok(start >= 0, name);
  const next = manifest.indexOf('\n  - name: ', start + 1);
  return manifest.slice(start, next < 0 ? undefined : next);
}

test('every edit tool that accepts title says it renames the project and is omitted otherwise', () => {
  for (const name of ['motion-apply-edits', 'motion-apply-exact-edits']) {
    const block = tool(name);
    assert.match(block, /\n {8}title:\n/, `${name} still accepts title`);
    assert.match(block.replace(/\s+/g, ' '), RULE, name);
  }
});

test('the Motion editor persona carries the same rule', () => {
  assert.match(persona.replace(/\s+/g, ' '), RULE);
});

test('the operations route keeps the saved title when title is omitted', () => {
  const route = readFileSync(new URL('routes/application.mjs', root), 'utf8');
  assert.match(route, /title:body\.title\?\?base\.title/);
});

test('the motion editor foundation adapter does not inject a duplicate greyed RP-ALL-01 Summarize chip', () => {
  const adapter = readFileSync(new URL('tools/editor-foundation-adapter.mjs', root), 'utf8');
  assert.doesNotMatch(adapter, /backlog:\s*['"]RP-ALL-01['"]/);
  assert.doesNotMatch(adapter, /motion-prompts/);
});


test('one selected-layer property read answers ordinary layer and animation questions', () => {
  const names = tool('motion-inspect-project');
  const properties = tool('motion-read-properties');
  assert.match(names, /description:[\s\S]*?saved composition.*layer names/);
  assert.match(names, /GET\s+\/api\/motion-studio\/projects\/\{input.id\}\/inspection\//);
  assert.match(properties, /description:[\s\S]*?selected layer.*saved name and opacity keyframe count together/);
  assert.match(properties, /GET\s+\/api\/motion-studio\/projects\/\{input.id\}\/revisions\/\{input.revision\}\/properties\//);
  for (const read of [names, properties]) {
    assert.match(read, /defaultAuthMode: auto/);
    assert.match(read, /requiresApproval: false/);
  }
  const guidance = persona.replace(/\s+/g, ' ');
  assert.match(guidance, /For a selected layer with known composition and layer ids, call motion-read-properties first/);
  assert.match(guidance, /its returned layerName and opacityKeyframeCount/);
  assert.match(tool('motion-apply-exact-edits'), /requiresApproval: true/);
});


test('the selected saved layer and native opacity count share one revision-pinned read', () => {
  assert.equal(typeof propertyRoutes.scenePropertiesObservation, 'function');
  const layer = (id, name) => ({ id, name });
  const comp = (id, layers) => ({ id, kind: { type: 'Comp', layers } });
  const project = { id: '041403a4-f0af-4e3c-b9da-bde4ac7dfe59', title: 'Synthetic composition', revision: 11,
    assets: [], document: { items: { '1': comp(1, [layer(2, 'Unselected layer')]),
      '5': comp(5, [layer(2, 'Your caption')]) } } };
  const inspection = { layer: '2', compTimeTicks: '0', properties: [
    { prop: '29', path: 'transform/opacity', value: 20, keyCount: 2 },
    { prop: '30', path: 'transform/scale', value: [100, 100], keyCount: 6 }
  ] };
  const actual = propertyRoutes.scenePropertiesObservation(project, inspection, 5, 2);
  assert.equal(actual.project.revision, 11);
  assert.equal(actual.inspection.layerName, 'Your caption');
  assert.equal(actual.inspection.opacityKeyframeCount, 2);
  assert.deepEqual(actual.inspection.properties[0], { ...inspection.properties[0], valueComplete: true });
  const withoutOpacity = propertyRoutes.scenePropertiesObservation(project, { ...inspection, properties: [] }, 5, 2);
  assert.equal(withoutOpacity.inspection.opacityKeyframeCount, undefined);
  assert.throws(() => propertyRoutes.scenePropertiesObservation(project, inspection, 5, 3),
    { code: 'motion_invalid_properties_observation' });
});
