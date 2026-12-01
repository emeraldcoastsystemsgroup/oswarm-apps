/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Publish the shared human/agent runtime contract and the actual pinned command registry.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Preserve complete bounded agent observations with a compact registry index and exact per-command schema retrieval.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Preserve exact native numeric text and original authority across the updated transport.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Include actual human effect schemas and bounded source agent lookup instructions.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Describe automatic inspector saves and native editable document refresh shared by human and concierge editing.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Include the executable native whole-text command and controller-held approval semantics without changing validation.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Return a fresh transient contract edit key without changing saved source or retry semantics.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | RP-MOT-01 & RP-MOT-02: document bounded video/audio footage assets, audio/levels keyframes and composition/layer motion blur controls.
 * 9 | maintainer@emeraldcoastsystemsgroup.com | 0.4.4 (CREATE-TOOL-MOTION-STUDIO-05): document motion-preview bounded visual frame inspection in the agent contract.
 * 10 | maintainer@emeraldcoastsystemsgroup.com | Report the shared render deadline in the installed contract.
 */
import { RENDER_LIMITS } from './render-export.mjs';
import { randomUUID } from 'node:crypto';
import { stringifyNative } from '../tools/native-json.mjs';
import { LIMITS, MotionError } from './project-store.mjs';
import { motionEngine } from './engine-client.mjs';
import { effectRegistry } from './effects.mjs';
import { fontInventory } from './text.mjs';

const AGENT_RESPONSE_BYTES = 60 * 1024;
function contract(ctx, engine) {
  return {
    requestKey: randomUUID(),
    requestKeyRule: 'Copy requestKey unchanged from the just-read editing contract response for this new edit; never invent it. Read a fresh contract for each new intent; retry an uncertain result with the identical key and body.',
    schemaVersion: 1, format: 'effectcraft-native-project', limits: LIMITS, engine,
    documentHandoff: 'The editor automatically saves retained inspector fields before assistant reads and refreshes the same native composition on return. Use CURRENT DOCUMENT identity, revision and selection; read actual owned data first. Preserve native layers/effects/keyframes; never substitute a flattened image. Historical views stay read-only. Never ask for Save or Reload.',
    nativeApproval: { tool: 'motion-apply-exact-edits', instruction: 'Invoke this offered tool to prepare the real controller card, then wait for approval. It does not approve its own proposal. Prose or Markdown cannot create a card.' },
    textReplacement: {
      instruction: 'Read actual saved text first. Copy id/baseRevision, compId and exact decimal STRING layer/compTimeTicks. Omit range to replace the whole text; partial ranges use Unicode scalar counts. Only attributes.text changes; omit title unless asked to rename the project. Example IDs are illustrative; copy the top-level requestKey unchanged and use response=receipt.',
      example: { id: '11111111-1111-4111-8111-111111111111', baseRevision: 2, requestKey: '22222222-2222-4222-8222-222222222222', response: 'receipt', compId: '1', commandsJson: '[{"command":"text.patchAt","params":{"layer":"2","compTimeTicks":"0","attributes":{"text":"Updated native title"}}}]' }
    },
    operations: {
      create: { title: 'string', width: 'integer', height: 'integer', frameRate: 'number', duration: 'seconds', requestKey: 'uuid' },
      apply: { id: 'uuid', baseRevision: 'integer', requestKey: 'uuid', commands: '1..32 real catalog commands', comp: 'optional composition selector' },
      preview: { document: 'native object', comp: 'optional', time: 'seconds', max_side: '1..4096', transparent: 'boolean' }
    },
    runtimeStorage: {
      model: ctx.pool?.storageModel || 'postgresql',
      nativeEncodedAssetPageBytes: ctx.pool?.storageModel === 'kernel-scoped-documents' ? 4194304 : null,
      nativeAssetAdmission: 'Normalized photos are bounded at 4 MiB each, decoded video/audio clips at 64 MiB each, and 64 assets/256 MiB per owner. Native lasting storage keeps bytes outside bounded row pages.',
      aggregateGrowth: 'Controlled native source fixtures cover 64 large durable photos, bounded video/audio clips and 1000 private revision bodies.'
    },
    motionBlur: 'Enable composition motion blur with comp.setSwitch {switch:"motionBlur",value:true}, tune shutter via comp.settings {shutterAngle,shutterPhase,motionBlurSamples}, and enable per-layer blur with layer.setSwitch {layers,switch:"motionBlur",value:true}.',
    mediaAndAudio: 'Import owned video or audio assets with asset.import {assetId,name}; trim with layer.timing {layers,start,in,out}; mute/unmute audio with layer.setSwitch {layers,switch:"audio",value}; animate dB gain via prop.set/prop.addKey on path "audio/levels".',
    sourceAssets: 'Only owned rows; no filesystem URLs. Exported native JSON preserves source references; Portable bundle transfers preserve recipient-owned photos; protected MP4 render jobs mix active composition audio and render motion blur as previewed.'
  };
}
function completeObservation(value) {
  if (Buffer.byteLength(stringifyNative(value)) > AGENT_RESPONSE_BYTES) throw new MotionError(413, 'motion_agent_observation_limit');
  return value;
}
export async function editingContract(ctx) {
  const engine = await motionEngine(ctx, { op: 'catalog' });
  const registry = await effectRegistry(ctx);
  const fonts = await fontInventory(ctx);
  return contract(ctx, { ...engine, effects: registry.effects, effectStamp: registry.stamp, fonts: fonts.families, fontStamp: fonts.stamp });
}
export async function agentContract(ctx) {
  const engine = await motionEngine(ctx, { op: 'catalog' });
  const commands = engine.commands.map(({ id, label, schema }) => ({ id, label, hasSchema: !!schema }));
  return completeObservation({
    ...contract(ctx, { ...engine, commands }),
    commandCount: commands.length, commandIndexComplete: true,
    schemaLookup: '/api/motion-studio/command-schema/{command}',
    fontIndex: '/api/motion-studio/font-index/start/0',
    maskInspection: 'Immutable revision/decimal comp/layer/mask/tick observations; motion-read-mask pages64vertices and64feather points with exact native interpolation.',
    effectIndex: '/api/motion-studio/effect-index/start/0', effectSchemaLookup: '/api/motion-studio/effect-schema/{effect}',
    portableBundles: { archiveBytes: 276824064, humanChunkBytes: 1048576, agentChunkBytes: 8192, tools: ['motion-export-bundle', 'motion-begin-bundle-import', 'motion-append-bundle-chunk', 'motion-import-bundle', 'motion-import-transfer-status', 'motion-export-transfer-status', 'motion-cancel-bundle-import', 'motion-cancel-bundle-export'], humanUpload: 'Import bundle or Upload for agent in the Motion editor; use the actual returned transfer id.', download: 'Agent-prepared openUrl opens protected verified download controls. Staging is not a completed file or installed acceptance.' },
    renderJobs: { outputBytes: 276824064, deadlineSeconds: RENDER_LIMITS.deadlineMs / 1000, tools: ['motion-start-render', 'motion-render-status', 'motion-cancel-render', 'motion-read-render-chunk'], source: 'Immutable owner project/revision/compId/documentSha256', publication: 'Only ready has a complete SHA256/bytes/contentUrl. Partial progress cannot be downloaded. Original export/read grants are freshly checked inside the signed engine continuation and all download requests.' },
    fullAgentValueEdits: 'motion-begin-value-upload seals owned project/revision/comp/layer/effect/prop/tick and whole UTF8 byte SHA256/length; append canonical8192-byte chunks under16KiB arguments, inspect exact received offsets, then finish once atomically. All writes ask under read/change; status auto retains real mutating grant classification. Every disk read/write rechecks original active principal/source/grants. Retry same id/key after uncertain replies; cancel staging only.',
    effectStringEdits: 'properties.patchAt supports mutually exclusive value or textPatch {start,end,text}; exact UTF16 bounds cannot split surrogate pairs. Existing approval-held exact edits support small edits to large strings. Protected human multipart effect-values saves a full native batch in one revision; full oversized agent replacements use approved bounded value-upload staging.',
    effectPropertiesInspection: 'motion-read-effect-properties marks incomplete large values for motion-read-effect-value exact bounded chunks; the human full binding retains original native capacity. Read one actual effect instance at exact composition ticks before expressions. properties.patchAt with effect seals changed targets to that same-layer instance and preserves native key semantics.',
    propertiesInspection: 'motion-read-properties returns actual transform/camera/light/audio values before expressions at exact decimal composition ticks. properties.patchAt uses sealed decimal target properties and changed-only original native setters.',
    previewInspection: 'motion-preview returns one bounded revision-pinned PNG frame (dataUrl, sha256, bytes, width, height) under 60 KiB so the concierge can visually verify saved edits before reporting completion.',
    agentInputBytes: 16384, agentObservationBytes: AGENT_RESPONSE_BYTES,
    instructions: 'For whole-text replacement the included textReplacement example is the complete existing native command shape. For other commands fetch the exact command schema before constructing parameters. The manual editing contract retains the complete registry schemas. Large document observations require bounded inspection; never infer truncated data.'
  });
}
export async function commandSchema(ctx, command) {
  if (typeof command !== 'string' || command.length > 128 || !/^[a-z][a-zA-Z0-9._-]*$/.test(command)) throw new MotionError(400, 'motion_invalid_command');
  const engine = await motionEngine(ctx, { op: 'catalog', filter: command });
  const found = engine.commands.find(entry => entry.id === command);
  if (!found) throw new MotionError(404, 'motion_command_not_found');
  return completeObservation({
    schemaVersion: 1, upstream: engine.upstream,
    ticksPerSecond: engine.ticksPerSecond, command: found
  });
}
