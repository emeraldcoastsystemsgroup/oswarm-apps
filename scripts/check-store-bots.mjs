#!/usr/bin/env node
/**
 *
 * Usage: node scripts/check-store-bots.mjs [repositoryRoot]
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const RETIRED = [/\/app\/scripts\//, /node scripts\/oshal-/, /example\.com/i];

/** Concierge personas whose screen answers a person directly: each must answer in plain prose. */
export const CONCIERGES = [
  'audio/personas/audio-engineer.yaml',
  'create/personas/create-editor.yaml',
  'video/personas/video-editor.yaml',
  'cad-studio/personas/cad-studio-designer.yaml',
  'calendar/personas/calendar-concierge.yaml',
  'capability-ideator/personas/capability-ideator.yaml',
  'circuit-lab/personas/circuit-lab-engineer.yaml',
  'cloud/personas/cloud-ops-bot.yaml',
  'creative-studio/personas/story-editor.yaml',
  'design-studio/personas/design-partner.yaml',
  'email-summarizer/personas/email-summarizer.yaml',
  'embodied/personas/embodied-operator.yaml',
  'fantasy-football/personas/fantasy-quant.yaml',
  'feeds/personas/feeds-curator.yaml',
  'futures-research/personas/futures-research-concierge.yaml',
  'home/personas/home-bot.yaml',
  'lora/personas/lora-director.yaml',
  'motion-studio/personas/motion-editor.yaml',
  'ocean-lab/personas/ocean-lab-guide.yaml',
  'pdf-workbench/personas/pdf-editor.yaml',
  'phone-control/personas/device-concierge.yaml',
  'portrait-studio/personas/portrait-artist.yaml',
  'presentations/personas/deck-builder.yaml',
  'publishing-studio/personas/publishing-editor.yaml',
  'scan-to-print/personas/scan-to-print-operator.yaml',
  'scene-studio/personas/scene-studio-director.yaml',
  'spotify/personas/spotify-concierge.yaml',
  'storage/personas/storage-assistant.yaml',
  'switchboard/personas/email-summarizer.yaml',
  'venture-plan/personas/venture-strategist.yaml',
  'world/personas/world-analyst.yaml',
  'aero-lab/personas/aero-designer.yaml',
  'bake-off/personas/bake-off-analyst.yaml',
  'brand-graphics/personas/brand-graphics.yaml',
  'dnd/personas/dungeon-master.yaml',
  'marketing-engine/personas/campaign-director.yaml',
  'print-ingest/personas/print-ingest-bot.yaml',
  'sat-ops/personas/sat-operator.yaml',
  'social/personas/social-writer.yaml',
  'spaces/personas/spaces-operator.yaml',
  'sports-edge/personas/sports-quant.yaml',
  'trading/personas/trading-concierge.yaml',
  'career-hunter/personas/career-concierge.yaml',
  'travel/personas/travel-concierge.yaml',
  'video/personas/video-director.yaml',
  'vids/personas/vids-operator.yaml',
  'youtube-kids/personas/kid-lens-analyzer.yaml',
  'animatronics/personas/animatronics-director.yaml',
  'calling-assistant/personas/calling-operator.yaml',
  'codex-packer/personas/codex-packer.yaml',
  'drone-relay/personas/relay-designer.yaml',
  'eats/personas/eats-concierge.yaml',
  'identity/personas/identity-advisor.yaml',
  'little-monsters/personas/class-tutor.yaml',
  'person-model/personas/ambient-recall-concierge.yaml',
  'purchasing/personas/shopping-concierge.yaml',
  'rides/personas/rides-concierge.yaml',
  'movies/personas/movies-concierge.yaml',
  'intelligent-operations/personas/ops-concierge.yaml',
  'kalshi/personas/kalshi-quant.yaml',
  'intelligent-processing/personas/processing-concierge.yaml',
];

/**
 * Known violations owned by other lanes, each named exactly. A listed entry that no longer violates
 * is itself a failure, so fixing one forces its removal here.
 */
export const PENDING = new Set([
  // Route-called dedicated-node workers of their own package (rides answered "I'm having trouble reaching my assistant"
  // with "this bot requires an enrolled node" live on 2026-10-11). The kernel now answers a package's own node bot as a
  // plain completion without tools (oshal-kernel crates/oshald/src/package_bot_turn.rs tool_free), which these routes
  // ask for: Career's model identity requires career-hunter's node posture (is_career_bot) and its document-sized
  // prompts the 256 KiB own-node bound, and the finance brief is a plain commentary.
  'route career-hunter/routes/career-job-guide.js calls bot cb000000-0000-0000-0000-000000000001, which career-hunter is node-posture',
  'route career-hunter/routes/career-profile-studio-routes.js calls bot cb000000-0000-0000-0000-000000000001, which career-hunter is node-posture',
  'route career-hunter/routes/career-resume-studio-routes.js calls bot cb000000-0000-0000-0000-000000000001, which career-hunter is node-posture',
  'route career-hunter/routes/career-worker-rail.js calls bot cb000000-0000-0000-0000-000000000001, which career-hunter is node-posture',
  'route career-hunter/src-routes/career-job-guide.ts calls bot cb000000-0000-0000-0000-000000000001, which career-hunter is node-posture',
  'route career-hunter/src-routes/career-profile-studio-routes.ts calls bot cb000000-0000-0000-0000-000000000001, which career-hunter is node-posture',
  'route career-hunter/src-routes/career-resume-studio-routes.ts calls bot cb000000-0000-0000-0000-000000000001, which career-hunter is node-posture',
  'route career-hunter/src-routes/career-worker-rail.ts calls bot cb000000-0000-0000-0000-000000000001, which career-hunter is node-posture',
  'route finance/routes/finance-routes.js calls bot a0000000-0000-0000-0000-000000000044, which finance-analyst is node-posture',
  'route finance/src-routes/finance-routes.ts calls bot a0000000-0000-0000-0000-000000000044, which finance-analyst is node-posture',
  // Concierges still bound to the platform general-bot (payments and payroll each answered with no app data in the
  // 2026-10-11 sweep). Each needs a concierge of its own with read tools over its routes; neither declares any.
  'app payments binds its concierge to the platform general-bot, which holds none of its data',
  'app payroll binds its concierge to the platform general-bot, which holds none of its data',
]);

/** js-yaml from the gate's own toolchain (never the old platform checkout). */
function loadYaml(root) {
  const toolchain = path.resolve(process.env.STORE_CI_TOOLCHAIN || path.join(root, 'scripts', 'toolchain'));
  return createRequire(path.join(toolchain, 'package.json'))('js-yaml');
}

function packages(root) {
  return fs.readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(root, entry.name, 'oshal-app.yaml')))
    .map((entry) => entry.name).sort();
}

function sourceFiles(dir, extension) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((name) => name.endsWith(extension)).map((name) => path.join(dir, name));
}

/**
 * @description Every application's bot declarations, keyed by package name.
 * @param {string} root Repository root.
 * @param {object} yaml A js-yaml module.
 * @returns {Map<string, object>} name -> { bots, imports }.
 */
export function readManifests(root, yaml) {
  const manifests = new Map();
  for (const app of packages(root)) {
    const manifest = yaml.load(fs.readFileSync(path.join(root, app, 'oshal-app.yaml'), 'utf8')) || {};
    const deps = manifest.dependencies || {};
    const imports = ['required', 'optional'].flatMap((tier) => (deps[tier] && deps[tier].bots) || []);
    manifests.set(app, { bots: Array.isArray(manifest.bots) ? manifest.bots : [], imports });
  }
  return manifests;
}

/** The kernel's posture rule (crates/packages/src/legacy_contracts.rs bot_posture). */
export function posture(bot) {
  if (bot.posture) return String(bot.posture);
  if (bot.container) return bot.container === 'oshal-api' ? 'inline' : 'node';
  return bot.requiresOwnNode === true ? 'node' : 'inline';
}

/** Bot identities a route file names: agentId lines, AGENT or BOT constants, executeBotOrInline literals. */
export function routeBotSelectors(source) {
  const found = new Set();
  for (const line of source.split('\n')) {
    if (/agentId|AGENT|_BOT\b|BOT_|executeBotOrInline/.test(line) && !/^\s*(\*|\/\/)/.test(line)) {
      for (const id of line.match(UUID) || []) found.add(id.toLowerCase());
    }
  }
  for (const match of source.matchAll(/executeBotOrInline\)?\(\s*[^,]+,\s*[^,]+,\s*'([a-z][a-z0-9-]*)'/g)) found.add(match[1]);
  return found;
}

/** Whether a package's route may call this selector through the kernel's package bot turn. */
function routeCallable(app, selector, manifests) {
  const own = manifests.get(app);
  const matches = (bot) => bot.name === selector || String(bot.agentId || '').toLowerCase() === selector;
  const declared = own.bots.find(matches);
  if (declared) return posture(declared) === 'inline' ? null : `${declared.name} is ${posture(declared)}-posture`;
  for (const binding of own.imports) {
    const owner = manifests.get(binding.app);
    const bot = owner && owner.bots.find((item) => item.name === binding.name);
    if (bot && matches(bot)) return posture(bot) === 'inline' ? null : `imported ${binding.app}/${bot.name} is ${posture(bot)}-posture`;
  }
  return 'is neither declared nor imported by this package';
}

/**
 * @description Route-called bots the native kernel would refuse.
 * @param {string} root Repository root.
 * @param {Map<string, object>} manifests From readManifests.
 * @returns {string[]} One line per refused route bot.
 */
export function routeBotProblems(root, manifests) {
  const problems = [];
  for (const app of manifests.keys()) {
    const files = [...sourceFiles(path.join(root, app, 'routes'), '.js'), ...sourceFiles(path.join(root, app, 'src-routes'), '.ts')];
    for (const file of files) {
      for (const selector of routeBotSelectors(fs.readFileSync(file, 'utf8'))) {
        const why = routeCallable(app, selector, manifests);
        if (why) problems.push(`route ${path.relative(root, file)} calls bot ${selector}, which ${why}`);
      }
    }
  }
  return problems;
}

/**
 * @description Concierge bindings the native shell cannot answer from: a chatBot naming the platform general-bot, which
 *   holds none of the application's data, or a declared or imported chatBot that only an enrolled node can run.
 * @param {string} root Repository root.
 * @param {object} yaml A js-yaml module.
 * @param {Map<string, object>} manifests From readManifests.
 * @returns {string[]} One line per refused binding.
 */
export function conciergeBindingProblems(root, yaml, manifests) {
  const problems = [];
  for (const app of manifests.keys()) {
    const manifest = yaml.load(fs.readFileSync(path.join(root, app, 'oshal-app.yaml'), 'utf8')) || {};
    const chat = typeof manifest.chatBot === 'string' ? manifest.chatBot.trim() : '';
    if (!chat) continue;
    if (chat === 'general-bot') {
      problems.push(`app ${app} binds its concierge to the platform general-bot, which holds none of its data`);
      continue;
    }
    const why = routeCallable(app, chat, manifests);
    if (why && why !== 'is neither declared nor imported by this package') problems.push(`app ${app} concierge ${chat}: ${why}`);
  }
  return problems;
}

function personaText(yaml, file) {
  const persona = yaml.load(fs.readFileSync(file, 'utf8')) || {};
  return String(persona.perspective || persona.systemPrompt || '');
}

/**
 * @description Persona prompts that teach retired scripts or invented links, and concierges without a prose rule.
 * @param {string} root Repository root.
 * @param {object} yaml A js-yaml module.
 * @param {string[]} concierges Repository-relative concierge persona paths.
 * @returns {string[]} One line per problem.
 */
export function personaProblems(root, yaml, concierges = CONCIERGES) {
  const problems = [];
  for (const app of packages(root)) {
    for (const file of sourceFiles(path.join(root, app, 'personas'), '.yaml')) {
      const text = personaText(yaml, file);
      const rel = path.relative(root, file);
      for (const pattern of RETIRED) {
        if (pattern.test(text)) problems.push(`persona ${rel} teaches ${pattern.source.replace(/\\/g, '')}`);
      }
    }
  }
  for (const rel of concierges) problems.push(...conciergeProblems(root, yaml, rel));
  return problems;
}

/** Whether a package manifest declares a route-backed tool the kernel offers its bot. */
function declaresApiTools(root, yaml, app) {
  const file = path.join(root, app, 'oshal-app.yaml');
  const manifest = fs.existsSync(file) ? yaml.load(fs.readFileSync(file, 'utf8')) || {} : {};
  return (Array.isArray(manifest.tools) ? manifest.tools : []).some((tool) => tool && tool.executor && tool.executor.executorType === 'api');
}

/**
 * @description One concierge's answer rules: plain prose always, and the ```tool_call fence the kernel parses when its
 *   package offers route-backed tools (a bare "tool_call" label is shown to the person as the answer).
 * @param {string} root Repository root.
 * @param {object} yaml A js-yaml module.
 * @param {string} rel Repository-relative persona path; its first segment is the package.
 * @returns {string[]} One line per problem.
 */
function conciergeProblems(root, yaml, rel) {
  const file = path.join(root, rel);
  if (!fs.existsSync(file)) return [`concierge ${rel} is missing`];
  const text = personaText(yaml, file);
  const problems = [];
  if (!/plain prose/i.test(text)) problems.push(`concierge ${rel} has no plain-prose answer rule`);
  if (declaresApiTools(root, yaml, rel.split('/')[0]) && !text.includes('```tool_call')) {
    problems.push(`concierge ${rel} has route-backed tools but does not teach the \`\`\`tool_call fence`);
  }
  return problems;
}

/**
 * @description Problems after the named pending violations, plus every pending entry that no longer violates.
 * @param {string[]} problems All findings.
 * @param {Set<string>} pending Known violations owned elsewhere.
 * @returns {string[]} The failures this gate reports.
 */
export function unexpected(problems, pending = PENDING) {
  const stale = [...pending].filter((entry) => !problems.includes(entry)).map((entry) => `pending entry no longer violates; remove it: ${entry}`);
  return [...problems.filter((problem) => !pending.has(problem)), ...stale];
}

/** CLI entry: exit 1 on any unexpected problem. */
export function main(argv = process.argv.slice(2)) {
  const root = path.resolve(argv[0] || ROOT);
  const yaml = loadYaml(ROOT);
  const manifests = readManifests(root, yaml);
  const failures = unexpected([...routeBotProblems(root, manifests), ...conciergeBindingProblems(root, yaml, manifests), ...personaProblems(root, yaml)]);
  for (const failure of failures) console.error(`✗ ${failure}`);
  if (!failures.length) console.log(`Store bot contract verified for ${manifests.size} applications`);
  return failures.length ? 1 : 0;
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) process.exitCode = main();
