/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Guard ordinary PDF edit wording and keep saved changes on the held-operation route.
 */
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const manifest = readFileSync(new URL('../oshal-app.yaml', import.meta.url), 'utf8');
const persona = readFileSync(new URL('../personas/pdf-editor.yaml', import.meta.url), 'utf8').replace(/\s+/g, ' ');
function tool(name) {
  const marker = `\n  - name: ${name}\n`;
  const start = manifest.indexOf(marker);
  assert.ok(start >= 0);
  const end = manifest.indexOf('\n  - name:', start + marker.length);
  return manifest.slice(start, end < 0 ? undefined : end);
}

test('ordinary PDF changes identify the existing current contract', () => {
  const contract = tool('pdf-editing-contract');
  const description = contract.split('description:')[1].split('executor:')[0].replace(/\s+/g, ' ');
  assert.match(description, /sticky note, annotation, text, form field or page change/);
  assert.match(description, /fresh request key/);
  assert.match(contract, /apiEndpoint: GET \/api\/pdf-workbench\/editing-contract/);
  assert.match(contract, /defaultAuthMode: auto/);
  assert.match(contract, /requiresApproval: false/);
  assert.match(persona, /For a request to add a sticky note or change a PDF, start with pdf-editing-contract/);
});

test('a real saved proposal keeps its exact owner revision, key and approval requirements', () => {
  const write = tool('pdf-apply-operations');
  assert.match(write, /baseRevision:/);
  assert.match(write, /requestKey:/);
  assert.match(write, /requiresApproval: true/);
  assert.match(write, /defaultAuthMode: ask/);
  assert.match(persona, /then wait for its result and the controller's approval/);
});
