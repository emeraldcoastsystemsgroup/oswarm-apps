import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { startApplicationFixture, chromium } from './application-fixture.mjs';
import { parseNative, stringifyNative, readProject } from '../tools/native-json.mjs';
import { commandParams } from '../tools/command-params.mjs';
import {
  BLEND_MODES, TRACK_MATTE_KINDS, TEXT_PRESETS, LAYER_STYLES,
  buildBlendModeCommand, buildTrackMatteCommand, buildTextPresetCommand,
  buildMarkerCommand, buildLayerStyleAddCommand, buildNullLayerCommand,
  activeLayerStyles, matteDocToParam,
} from '../tools/layer-controls.mjs';

const PHONE = { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const DESKTOP = { viewport: { width: 1440, height: 900 } };
const field = (name, value, type = 'native') => ({ name, value, dataset: { type } });

async function callApi(origin, path, { user = 'alice', method = 'GET', body, status = 200 } = {}) {
  const response = await fetch(origin + '/api/motion-studio' + path, {
    method,
    headers: { 'x-fixture-user': user, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? stringifyNative(body) : undefined,
  });
  const text = await response.text();
  assert.equal(response.status, status, `${method} ${path} -> ${response.status}: ${text}`);
  return parseNative(text);
}

async function readSaved(origin, id) {
  return readProject((await callApi(origin, '/projects/' + id)).project);
}

function firstComp(project) {
  return Object.values(project.document.items).find(item => item.kind.type === 'Comp');
}

async function waitRev(page, rev) {
  await page.locator('#revision').filter({ hasText: 'revision ' + rev }).waitFor({ timeout: 30000 });
  await page.locator('#status').filter({ hasText: 'Saved' }).waitFor({ timeout: 30000 });
}

test('pure named-control builders validate choices and map native document shapes', () => {
  assert.equal(BLEND_MODES.length, 38);
  assert.equal(TRACK_MATTE_KINDS.length, 4);
  assert.equal(TEXT_PRESETS.length, 8);
  assert.equal(LAYER_STYLES.length, 9);
  assert.equal(matteDocToParam('AlphaInverted'), 'alphaInverted');
  assert.deepEqual(buildBlendModeCommand(4, 'Multiply'), { command: 'layer.setBlendMode', params: { layers: [4], mode: 'Multiply' } });
  assert.deepEqual(buildTrackMatteCommand(4, 27, 'lumaInverted'), { command: 'layer.setTrackMatte', params: { layer: 4, matte: 27, kind: 'lumaInverted' } });
  assert.deepEqual(buildTrackMatteCommand(4, null), { command: 'layer.setTrackMatte', params: { layer: 4, matte: null } });
  assert.deepEqual(buildTextPresetCommand(27, 'typewriter'), { command: 'layer.applyTextPreset', params: { layer: 27, preset: 'typewriter' } });
  assert.deepEqual(buildMarkerCommand({ scope: 'comp', time: 1.5, comment: 'Beat 1' }), { command: 'comp.addMarker', params: { time: 1.5, comment: 'Beat 1' } });
  assert.deepEqual(buildMarkerCommand({ scope: 'layer', layerId: 4, time: 0.5, comment: 'Cue A' }), { command: 'layer.addMarker', params: { layers: [4], time: 0.5, comment: 'Cue A' } });
  assert.deepEqual(buildLayerStyleAddCommand(4, 'dropShadow'), { command: 'layer.style.add', params: { layers: [4], style: 'dropShadow' } });
  assert.deepEqual(buildNullLayerCommand('Rig'), { command: 'layer.newNull', params: { name: 'Rig' } });
  assert.throws(() => buildBlendModeCommand(4, 'BogusMode'), /blend mode/i);
  assert.throws(() => buildTrackMatteCommand(4, 27, 'bogus'), /track matte/i);
  assert.throws(() => buildTextPresetCommand(27, 'bogus'), /preset/i);
  assert.throws(() => buildLayerStyleAddCommand(4, 'bogus'), /layer style/i);
  assert.throws(() => buildMarkerCommand({ scope: 'layer', layerId: null, time: 0, comment: 'x' }), /Select a layer/i);
});

test('CREATE-TOOL-MOTION-STUDIO-06: generic form commandParams executes shape.newPath, puppet.addPin, roto.stroke and layer.style.dropShadow through the real operations route', async t => {
  const fixture = await startApplicationFixture();
  t.after(() => fixture.close());
  const created = await callApi(fixture.origin, '/projects', {
    method: 'POST',
    body: { title: 'Form Types Route Proof', width: 320, height: 180, frameRate: 30, duration: 5, requestKey: randomUUID() },
  });
  const projectId = created.project.id;
  const compId = firstComp(readProject(created.project)).id;

  const r2 = await callApi(fixture.origin, `/projects/${projectId}/operations`, {
    method: 'POST',
    body: {
      baseRevision: 1, requestKey: randomUUID(), compId: String(compId),
      commands: [{ command: 'layer.newSolid', params: { name: 'Base Solid', color: '#ff3366', width: 120, height: 120 } }],
    },
  });
  const solidId = firstComp(readProject(r2.project)).kind.layers[0].id;

  const formSteps = [
    ['shape.newPath', [field('name', 'Form Triangle'), field('vertices', '[[20,20],[140,20],[80,120]]'), field('closed', 'true'), field('fill', '#22cc88')]],
    ['puppet.addPin', [field('layer', String(solidId)), field('position', '[60,60]')]],
    ['roto.stroke', [field('layer', String(solidId)), field('points', '[[20,20],[80,80]]'), field('radius', '12')]],
    ['layer.style.dropShadow', [field('layers', `[${solidId}]`)]],
  ];

  let rev = 2;
  for (const [command, formFields] of formSteps) {
    const params = commandParams(formFields);
    const res = await callApi(fixture.origin, `/projects/${projectId}/operations`, {
      method: 'POST',
      body: {
        baseRevision: rev, requestKey: randomUUID(), compId: String(compId),
        commandsJson: stringifyNative([{ command, params }]),
      },
    });
    rev += 1;
    assert.equal(res.project.revision, rev, `${command} saved revision ${rev}`);
  }

  const finalProject = await readSaved(fixture.origin, projectId);
  const layers = firstComp(finalProject).kind.layers;
  assert.ok(layers.some(l => l.name === 'Form Triangle'), 'shape.newPath persisted shape layer');
  const solid = layers.find(l => l.id === solidId);
  const effects = solid.props.children.find(c => c.match === 'effects')?.children ?? [];
  assert.ok(effects.length >= 2, 'puppet.addPin and roto.stroke added native effect groups');
  assert.ok(activeLayerStyles(solid).some(s => s.match === 'dropShadow'), 'layer.style.dropShadow added Drop Shadow');
});

async function runNamedControlsFlow(t, fixture, browser, contextOptions, label) {
  const touch = Boolean(contextOptions.hasTouch);
  const context = await browser.newContext(contextOptions);
  t.after(() => context.close());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  t.after(() => assert.deepEqual(errors, [], `${label}: zero pageErrors`));
  page.setDefaultTimeout(30000);
  const press = loc => touch ? loc.tap() : loc.click();

  await page.goto(fixture.origin + '/api/motion-studio/app');
  await page.locator('.ef-shell').waitFor();
  await page.locator('#status').filter({ hasText: 'Ready' }).waitFor();

  // Start a compact 320x180 composition for fast renders.
  await page.evaluate(() => {
    const form = document.getElementById('new');
    form.elements.title.value = 'Named Controls Comp';
    form.elements.width.value = '320';
    form.elements.height.value = '180';
    form.elements.frameRate.value = '30';
    form.elements.duration.value = '5';
  });

  // 1) Null object via + Add menu (no typed box!).
  await press(page.getByRole('button', { name: 'Add layer', exact: true }));
  await press(page.getByRole('menuitem', { name: 'Null object', exact: true }));
  await waitRev(page, 2);
  const projectId = await page.locator('#projects').inputValue();
  let saved = await readSaved(fixture.origin, projectId);
  assert.equal(firstComp(saved).kind.layers[0].source.type, 'Null', `${label}: Null object created from + Add`);

  // 2) Text layer + Text animation preset via labelled dropdown.
  await press(page.locator('.motion-tool[data-tool="add"]'));
  await press(page.getByRole('menuitem', { name: 'Text', exact: true }));
  await waitRev(page, 3);
  if (touch) {
    await press(page.locator('.motion-tool[data-tool="properties"]'));
    await page.locator('dialog[open] .ef-inspector').waitFor();
  }
  const propScope = touch ? page.locator('dialog[open]') : page.locator('.ef-inspector');
  await propScope.locator('details.motion-more-layer > summary').evaluate(el => { el.closest('details').open = true; });
  await propScope.locator('#textPanel').evaluate(el => { el.closest('details').open = true; });
  await propScope.locator('#textPresetKind').selectOption('typewriter');
  await press(propScope.locator('#textPresetForm button[type="submit"]'));
  await waitRev(page, 4);
  if (touch) {
    await press(page.locator('dialog[open] .ds-layer-done'));
    await page.locator('dialog[open]').waitFor({ state: 'detached' });
  }
  saved = await readSaved(fixture.origin, projectId);
  const textLayer = firstComp(saved).kind.layers.find(l => l.source.type === 'Text');
  const textAnimators = textLayer.props.children.find(c => c.match === 'text')?.children?.find(c => c.match === 'animators')?.children ?? [];
  assert.ok(textAnimators.length >= 1, `${label}: text preset added animator`);

  // 3) Solid layer -> Blend mode + Track matte via labelled selects in Properties inspector.
  await press(page.locator('.motion-tool[data-tool="add"]'));
  await press(page.getByRole('menuitem', { name: 'Solid', exact: true }));
  await waitRev(page, 5);
  if (touch) {
    await press(page.locator('.motion-tool[data-tool="properties"]'));
    await page.locator('dialog[open] .ef-inspector').waitFor();
  }
  const blendSelect = propScope.locator('[data-editor-property="blendMode"]');
  await blendSelect.selectOption('Multiply');
  await waitRev(page, 6);
  const matteSelect = propScope.locator('[data-editor-property="matteLayer"]');
  await matteSelect.selectOption(String(textLayer.id));
  await waitRev(page, 7);
  const matteKindSelect = propScope.locator('[data-editor-property="matteKind"]');
  await matteKindSelect.selectOption('alphaInverted');
  await waitRev(page, 8);
  saved = await readSaved(fixture.origin, projectId);
  const solidLayer = firstComp(saved).kind.layers.find(l => l.source.type === 'Solid');
  assert.equal(solidLayer.blend_mode, 'Multiply', `${label}: blend mode saved`);
  assert.deepEqual(solidLayer.track_matte, { kind: 'AlphaInverted', layer: textLayer.id }, `${label}: track matte saved`);

  // 4) Layer styles: add Drop Shadow, toggle off, then remove via labelled controls.
  await propScope.locator('details.motion-more-layer > summary').evaluate(el => { el.closest('details').open = true; });
  await propScope.locator('#layerStylesPanel').evaluate(el => { el.closest('details').open = true; });
  await propScope.locator('#layerStyleKind').selectOption('dropShadow');
  await press(propScope.locator('#addLayerStyle button[type="submit"]'));
  await waitRev(page, 9);
  saved = await readSaved(fixture.origin, projectId);
  let styles = activeLayerStyles(firstComp(saved).kind.layers.find(l => l.id === solidLayer.id));
  assert.equal(styles.some(s => s.match === 'dropShadow' && s.enabled === true), true, `${label}: Drop Shadow added`);
  const toggleBox = propScope.locator('#layerStyleList input[data-toggle-style="dropShadow"]');
  await toggleBox.uncheck();
  await waitRev(page, 10);
  saved = await readSaved(fixture.origin, projectId);
  styles = activeLayerStyles(firstComp(saved).kind.layers.find(l => l.id === solidLayer.id));
  assert.equal(styles.find(s => s.match === 'dropShadow')?.enabled, false, `${label}: Drop Shadow toggled off`);
  await press(propScope.locator('#layerStyleList button[data-remove-style="dropShadow"]'));
  await waitRev(page, 11);
  saved = await readSaved(fixture.origin, projectId);
  assert.equal(activeLayerStyles(firstComp(saved).kind.layers.find(l => l.id === solidLayer.id)).length, 0, `${label}: Drop Shadow removed`);

  // 5) Markers: add composition marker + layer marker, jump to marker, clear layer markers.
  if (touch) {
    await press(page.locator('dialog[open] .ds-layer-done'));
    await page.locator('dialog[open]').waitFor({ state: 'detached' });
  }
  await page.evaluate(() => {
    const t = document.getElementById('time');
    t.value = '1';
    t.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.locator('#timeLabel').filter({ hasText: '1.00 s' }).waitFor();
  await press(page.locator('.motion-tool[data-tool="more"]'));
  await press(page.getByRole('menuitem', { name: 'Markers…', exact: true }));
  const markerDialog = page.locator('dialog[open]');
  await markerDialog.locator('#addMarker').waitFor();
  await markerDialog.locator('#addMarker select[name="scope"]').selectOption('comp');
  await markerDialog.locator('#addMarker input[name="comment"]').fill('Beat 1');
  await press(markerDialog.locator('#addMarker button[type="submit"]'));
  await waitRev(page, 12);
  await markerDialog.locator('#addMarker select[name="scope"]').selectOption('layer');
  await markerDialog.locator('#addMarker input[name="comment"]').fill('Cue A');
  await press(markerDialog.locator('#addMarker button[type="submit"]'));
  await waitRev(page, 13);
  saved = await readSaved(fixture.origin, projectId);
  assert.equal(firstComp(saved).kind.markers.some(m => m.comment === 'Beat 1'), true, `${label}: comp marker saved`);
  assert.equal(firstComp(saved).kind.layers.find(l => l.id === solidLayer.id).markers.some(m => m.comment === 'Cue A'), true, `${label}: layer marker saved`);
  assert.equal(await markerDialog.locator('#markerList .motion-marker-row').count(), 2);

  if (touch) {
    const heights = await markerDialog.locator('#addMarker select, #addMarker input, #addMarker button, #clearLayerMarkers').evaluateAll(
      els => els.map(el => Math.round(el.getBoundingClientRect().height))
    );
    assert.ok(heights.every(h => h >= 44), `${label}: phone marker targets >= 44px: ${JSON.stringify(heights)}`);
  }

  await press(markerDialog.locator('#clearLayerMarkers'));
  await waitRev(page, 14);
  saved = await readSaved(fixture.origin, projectId);
  assert.equal(firstComp(saved).kind.layers.find(l => l.id === solidLayer.id).markers.length, 0, `${label}: layer markers cleared`);
  await press(markerDialog.locator('.ds-layer-done'));
  await markerDialog.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${label}: zero horizontal overflow`);
}

test('CREATE-TOOL-MOTION-STUDIO-07: desktop (1440x900) named controls for null layers, text presets, blend mode, track matte, layer styles and markers', { timeout: 180000 }, async t => {
  const fixture = await startApplicationFixture();
  const browser = await chromium.launch({ headless: true });
  t.after(async () => { await browser.close(); await fixture.close(); });
  await runNamedControlsFlow(t, fixture, browser, DESKTOP, 'desktop 1440x900');
});

test('CREATE-TOOL-MOTION-STUDIO-07: phone (412x915 touch) named controls for null layers, text presets, blend mode, track matte, layer styles and markers', { timeout: 180000 }, async t => {
  const fixture = await startApplicationFixture();
  const browser = await chromium.launch({ headless: true });
  t.after(async () => { await browser.close(); await fixture.close(); });
  await runNamedControlsFlow(t, fixture, browser, PHONE, 'phone 412x915');
});
