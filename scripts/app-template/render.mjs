import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const entries = object => Object.entries(object).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
const json = value => JSON.stringify(value, null, 2) + '\n';
const TEMPLATE = 'private-date-log-v1';
const ASSETS = {
  'routes/model.mjs': 'template/model.mjs',
  'routes/handlers.mjs': 'template/handlers.mjs',
  'routes/app.mjs': 'template/app.mjs',
  'routes/surface.mjs': 'template/surface.mjs',
  'tests/journey.test.mjs': 'template/journey.fixture.mjs',
  'routes/package-smoke.js': '../../hello-oshal/routes/package-smoke.js',
  'src-routes/package-smoke.ts': '../../hello-oshal/src-routes/package-smoke.ts',
};

export function validateSpec(input) {
  const keys = ['template', 'packageName', 'displayName', 'defaultIntervalDays'];
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== keys.length || Object.keys(input).some(key => !keys.includes(key)) ||
      input.template !== TEMPLATE || typeof input.packageName !== 'string' || input.packageName.length > 64 ||
      !/^private-[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(input.packageName) ||
      typeof input.displayName !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9 -]{0,59}$/.test(input.displayName) ||
      !Number.isInteger(input.defaultIntervalDays) || input.defaultIntervalDays < 1 || input.defaultIntervalDays > 365) {
    throw new Error('Only the closed private-date-log-v1 spec is accepted');
  }
  return Object.fromEntries(keys.map(key => [key, input[key]]));
}

function manifest(spec) {
  const n = spec.packageName;
  return `# CHANGE LOG
name: ${n}
displayName: ${spec.displayName}
description: A private plant list with watering dates, due plants, Add plant and Watered today. Reads and writes only the admitted person's own plant records.
version: 0.1.0
runtime: process
status: active
scope: person
lastingStorage: true
suite: ai-home
theme: light-blue
chatBot: oshal-assistant
rating:
  memoryMb: { low: 32, high: 128, basis: declared }
  features: []
access:
  supported: [deny, viewer, editor, admin]
  defaultTier: deny
uses: [app-dependencies, test-catalog, application-authorization, store.read, store.write]
authorization: { version: 1, catalog: authorization.yaml }
testing: { version: 1, catalog: tests/test-lab.yaml }
dependencies:
  required: { apps: [], tools: [], connectors: [] }
  optional: { apps: [], tools: [], connectors: [] }
smoke:
  - name: package-readiness
    method: GET
    path: /api/${n}/_smoke
    auth: service
    expect: { status: 200, jsonPointer: /package, rejectValues: [noop, stub, empty] }
    requiresAi: false
routes:
  - module: routes/package-smoke.js
    factory: createPackageSmokeRoutes
    mountPath: /api/${n}/_smoke
    auth: service
    requiresContext: true
    requiresAi: false
  - module: routes/app.mjs
    factory: createPlantRoutes
    mountPath: /api/${n}
    auth: oidc
    requiresAuth: true
    requiresContext: true
    requiresAi: false
ui:
  static:
    - toolName: ${n}
      label: ${spec.displayName}
      icon: codicon codicon-leaf
      iframeUrl: /api/${n}/app
      section: top
tools:
  - name: ${n}-list
    displayName: Read my plants and watering dates
    type: api
    category: home
    description: Read only my private plants, watering history and due state.
    executor: { executorType: api, apiEndpoint: "GET /api/${n}/plants" }
    defaultAuthMode: auto
    requiresApproval: false
    inputSchema: { type: object, additionalProperties: false, properties: {} }
  - name: ${n}-due
    displayName: Read my plants due for watering
    type: api
    category: home
    description: Read only my private plants whose last watering is unknown or due by today's UTC date.
    executor: { executorType: api, apiEndpoint: "GET /api/${n}/due" }
    defaultAuthMode: auto
    requiresApproval: false
    inputSchema: { type: object, additionalProperties: false, properties: {} }
  - name: ${n}-add
    displayName: Add a plant to my private list
    type: api
    category: home
    description: Add a named plant and days between watering to my own private list.
    executor: { executorType: api, apiEndpoint: "POST /api/${n}/plants" }
    defaultAuthMode: auto
    requiresApproval: false
    inputSchema:
      type: object
      additionalProperties: false
      properties:
        name: { type: string, minLength: 1, maxLength: 80 }
        intervalDays: { type: integer, minimum: 1, maximum: 365 }
        lastWateredOn: { type: string, pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" }
      required: [name]
  - name: ${n}-water
    displayName: Mark my plant Watered today
    type: api
    category: home
    description: Record today's UTC date once for an exact plant in my private list.
    executor: { executorType: api, apiEndpoint: "POST /api/${n}/water" }
    defaultAuthMode: auto
    requiresApproval: false
    inputSchema:
      type: object
      additionalProperties: false
      properties:
        plantId: { type: string, format: uuid }
      required: [plantId]
`;
}
function authorization(spec) {
  return `# CHANGE LOG
version: 1
resources:
  plant: { scopes: [own] }
permissions:
  app.open: { resource: plant, effect: read, minimumTier: viewer }
  plants.read: { resource: plant, effect: read, minimumTier: viewer }
  plants.edit: { resource: plant, effect: write, minimumTier: editor }
roles:
  gardener:
    tier: editor
    grants:
      - { permission: app.open, scope: own }
      - { permission: plants.read, scope: own }
      - { permission: plants.edit, scope: own }
bindings:
  http:
    - { id: root, method: GET, path: /, allOf: [app.open] }
    - { id: app, method: GET, path: /app, allOf: [app.open] }
    - { id: list, method: GET, path: /plants, allOf: [plants.read] }
    - { id: due, method: GET, path: /due, allOf: [plants.read] }
    - { id: add, method: POST, path: /plants, allOf: [plants.edit] }
    - { id: water, method: POST, path: /water, allOf: [plants.edit] }
  tools:
    - { id: ${spec.packageName}-list, allOf: [plants.read] }
    - { id: ${spec.packageName}-due, allOf: [plants.read] }
    - { id: ${spec.packageName}-add, allOf: [plants.edit] }
    - { id: ${spec.packageName}-water, allOf: [plants.edit] }
`;
}
function catalog() {
  return `# CHANGE LOG
version: 1
cases:
  - id: package-readiness
    name: Installed package readiness
    purpose: Read the existing metadata-only package smoke after a separately approved installation.
    level: integration
    runner: { kind: smoke, smoke: package-readiness }
    expected: [The installed package identity satisfies the manifest assertions.]
    prerequisites: []
    sideEffects: none
    isolation: { mode: none }
    limits: { timeoutMs: 15000 }
    installation: safe-smoke
  - id: plant-watering-source-journey
    name: Private Plant Watering source journey
    purpose: Exercise actual generated handlers with disposable file-backed admitted-store fixtures; this is not an installed isolation proof.
    level: integration
    runner:
      kind: node-test
      scope: package
      files: [tests/journey.test.mjs]
    regressionTests: [tests/journey.test.mjs]
    expected:
      - Add, Watered today, the due boundary and reopening retain the saved watering history.
      - Separate people and tenants cannot read or water the fixture owner's plant.
      - Caller-selected owners, non-person callers, malformed inputs and host failures stay closed.
      - The admitted source page offers the journey and builds records with text nodes.
    prerequisites: [runner:node-test]
    sideEffects: fixture-write
    isolation:
      mode: disposable
      cleanup: Each suite removes only its own mkdtemp fixture directory after all cases finish.
    limits: { timeoutMs: 30000, maxMemoryMb: 256 }
    installation: never
`;
}
function build(input) {
  const spec = validateSpec(input);
  const files = Object.fromEntries(entries(ASSETS).map(([target, source]) => [target, readFileSync(path.join(here, source), 'utf8')]));
  const templateDigest = hash(json({ renderer: hash(readFileSync(fileURLToPath(import.meta.url))),
    assets: Object.fromEntries(entries(files).map(([file, bytes]) => [file, hash(bytes)])) }));
  files['config.mjs'] = `// Held template configuration; contains no authority or source code supplied by a caller.\nexport default Object.freeze(${json(spec).trim()});\n`;
  files['oshal-app.yaml'] = manifest(spec);
  files['authorization.yaml'] = authorization(spec);
  files['tests/test-lab.yaml'] = catalog();
  files['README.md'] = `# ${spec.displayName}\n\nHeld source from the closed ${TEMPLATE} template. No package was installed, published or added to a catalog.\n\nThis fixed plant list records names, days between watering, optional initial watering date and append-only UTC watering dates. A missing last date is due; a known date is due on or after last date plus its interval. Watered today is idempotent for that plant and UTC date. Reopening queries the admitted host store; browser storage is unused. There is no delete, arbitrary source, provider or deployment operation.\n\nThe manifest requests only person-scoped store.read/store.write host capabilities and own plant permissions. The gardener role is a declaration; generating this folder assigns nobody a role. The normal operator source preview, approval, package install and role assignment remain required before use. The template does not provision them.\n\nRun source fixtures with \`node --test tests/journey.test.mjs\`. These execute real generated handlers using disposable file-backed stand-ins for separately admitted people and tenants. They do not establish installed kernel RLS, a live browser journey, installer acceptance or survival of a deployment. Those remain separate release checks. The installed metadata-only readiness case is registered but has not run merely because source fixtures pass.\n`;
  const fileHashes = Object.fromEntries(entries(files).map(([file, bytes]) => [file, hash(bytes)]));
  const body = { version: 1, state: 'held', template: TEMPLATE, spec, templateDigest, files: fileHashes };
  const receipt = { ...body, digest: hash(json(body)) };
  files['held-proposal.json'] = json(receipt);
  return { files, receipt };
}

/** Create a new private proposal directory. Never replace, install, publish or remove a path. */
export function renderHeldPackage(spec, output) {
  const built = build(spec);
  const absolute = path.resolve(output);
  const parent = realpathSync(path.dirname(absolute));
  const target = path.join(parent, path.basename(absolute));
  if (existsSync(target)) throw new Error('Held output already exists');
  mkdirSync(target, { mode: 0o700 });
  for (const [file, bytes] of entries(built.files)) {
    mkdirSync(path.dirname(path.join(target, file)), { recursive: true, mode: 0o700 });
    writeFileSync(path.join(target, file), bytes, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  }
  return built.receipt;
}

/** Compare the complete held directory with current trusted template bytes, not a self-signed receipt. */
export function verifyHeldPackage(output) {
  const target = path.resolve(output);
  if (!lstatSync(target).isDirectory() || lstatSync(target).isSymbolicLink()) throw new Error('Held source must be a directory');
  const marker = path.join(target, 'held-proposal.json');
  if (!lstatSync(marker).isFile() || lstatSync(marker).isSymbolicLink() || lstatSync(marker).size > 64 * 1024) {
    throw new Error('Held identity does not match');
  }
  const claimed = JSON.parse(readFileSync(marker, 'utf8'));
  const built = build(claimed.spec);
  const found = [];
  function walk(relative = '') {
    for (const name of readdirSync(path.join(target, relative))) {
      const file = relative ? `${relative}/${name}` : name;
      const stat = lstatSync(path.join(target, file));
      if (stat.isSymbolicLink()) throw new Error('Held source does not match: symlink');
      if (stat.isDirectory()) {
        if (!Object.keys(built.files).some(key => key.startsWith(`${file}/`))) throw new Error('Held source does not match: directory');
        walk(file);
      } else {
        if (!stat.isFile() || !(file in built.files) || stat.size > 128 * 1024 ||
            readFileSync(path.join(target, file), 'utf8') !== built.files[file]) throw new Error('Held source does not match: file');
        found.push(file);
      }
    }
  }
  walk();
  if (found.length !== Object.keys(built.files).length) throw new Error('Held source does not match: missing file');
  return built.receipt;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const args = process.argv.slice(2);
    if (args.length === 2 && args[0] === '--verify') console.log(json(verifyHeldPackage(args[1])).trim());
    else if (args.length === 4 && args[0] === '--spec' && args[2] === '--out') {
      const stat = lstatSync(args[1]);
      if (!stat.isFile() || stat.size > 4096) throw new Error('Spec must be a bounded JSON file');
      console.log(json(renderHeldPackage(JSON.parse(readFileSync(args[1], 'utf8')), args[3])).trim());
    } else throw new Error('Usage: render.mjs --spec spec.json --out NEW_DIRECTORY | --verify HELD_DIRECTORY');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
