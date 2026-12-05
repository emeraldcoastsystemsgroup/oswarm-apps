/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ                 | AUTHOR                                      | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Guard Jarvis inside Little Monsters. A student pressed the corner button expecting Jarvis, reached the textbook Tutor (the package's floating ui.assistant, with the Jarvis orb hidden by the page frame), and real Jarvis answered "This application cannot add a new class" because the package declared no tools. Pins: the six route-backed tools, a tool binding per tool equal to the HTTP binding of the route it calls, writes held for approval, every tool admitted to the student role, no floating assistant, a page frame that never hides the orb, and routing words that reach the tutor.
 *
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Lecture tools (lm-my-lectures, lm-lecture-notes, lm-make-flashcards, lm-make-quiz, lm-lecture-summary-pdf): generation tools are automatic POSTs, so approval is pinned per tool rather than by method, and a literal route segment (/lectures/recent) matches its parameter binding.
 *
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Book tools (lm-my-books, lm-book-chapter): reads bound to app.open + study.read like the material file they read.
 *
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Read to Me tools (lm-read-to-me-tapes, lm-read-to-me-create, lm-read-to-me-bookmark, lm-read-to-me-watches, lm-read-to-me-watch-save).
 *
 * Dependency-free node:test over the shipped manifest, authorization catalog and page frame.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');
const yaml = require(require.resolve('js-yaml', { paths: [path.resolve(PKG, '../scripts/toolchain')] }));
const manifest = yaml.load(fs.readFileSync(path.join(PKG, 'oshal-app.yaml'), 'utf8'));
const catalog = yaml.load(fs.readFileSync(path.join(PKG, 'authorization.yaml'), 'utf8'));
const MOUNT = '/api/education';
const TOOLS = [
  'lm-test-prep-topics','lm-test-prep-start','lm-test-prep-answers','lm-test-prep-create-training',
  'lm-test-prep-my-training','lm-test-prep-training-content','lm-test-prep-save-training','lm-test-prep-save-plan',
  'lm-test-prep-progress','lm-my-classes', 'lm-add-class', 'lm-my-schedule', 'lm-my-assignments', 'lm-add-reminder', 'lm-remove-reminder',
  'lm-my-lectures', 'lm-lecture-notes', 'lm-make-flashcards', 'lm-make-quiz', 'lm-lecture-summary-pdf',
  'lm-my-books', 'lm-book-chapter',
  'lm-read-to-me-tapes', 'lm-read-to-me-create', 'lm-read-to-me-bookmark', 'lm-read-to-me-watches', 'lm-read-to-me-watch-save'];
const WRITES = new Set(['lm-add-class', 'lm-add-reminder', 'lm-remove-reminder']);
/** Automatic study-material generation for the person's own classes (like AI Office decks). */
const GENERATES = new Set(['lm-make-flashcards', 'lm-make-quiz', 'lm-lecture-summary-pdf',
  'lm-test-prep-start','lm-test-prep-create-training','lm-test-prep-save-training','lm-test-prep-save-plan',
  'lm-read-to-me-create', 'lm-read-to-me-bookmark', 'lm-read-to-me-watch-save']);

/** @description The declared tool by name. @param {string} name @returns {object} */
function tool(name) {
  const found = (manifest.tools || []).find(entry => entry.name === name);
  assert.ok(found, `${name} is declared`);
  return found;
}

/** @description The catalog's HTTP binding for a tool's endpoint, with {input.x} as :x. @param {object} declared @returns {object} */
function httpBinding(declared) {
  const [method, url] = declared.executor.apiEndpoint.split(' ');
  assert.ok(url.startsWith(`${MOUNT}/`), `${declared.name} calls inside this package's mount`);
  const route = url.slice(MOUNT.length).replace(/\{input\.([A-Za-z]+)\}/g, (_, field) => `:${field}`);
  const matches = (pattern, path) => {
    const a = pattern.split('/'), b = path.split('/');
    return a.length === b.length && a.every((seg, i) => seg.startsWith(':') || seg === b[i]);
  };
  const exact = catalog.bindings.http.find(entry => entry.method === method && entry.path === route);
  const found = exact || catalog.bindings.http.find(entry => entry.method === method && matches(entry.path, route));
  assert.ok(found, `${method} ${route} is bound`);
  return found;
}

test('the student tools are declared and each has exactly one tool binding', () => {
  assert.deepEqual((manifest.tools || []).map(entry => entry.name).sort(), [...TOOLS].sort());
  const bound = catalog.bindings.tools.map(entry => entry.id);
  assert.deepEqual([...bound].sort(), [...TOOLS].sort());
  assert.equal(new Set(bound).size, bound.length);
});

test('each tool binding asks exactly what the route it calls asks', () => {
  for (const name of TOOLS) {
    const bound = catalog.bindings.tools.find(entry => entry.id === name);
    assert.deepEqual([...bound.allOf].sort(), [...httpBinding(tool(name)).allOf].sort(), name);
  }
});

test('writes are held for approval, generation runs on request, and reads resolve to read permissions only', () => {
  for (const name of TOOLS) {
    const declared = tool(name);
    assert.equal(declared.requiresApproval, WRITES.has(name), `${name} approval`);
    assert.equal(declared.executor.apiEndpoint.startsWith('GET '), !WRITES.has(name) && !GENERATES.has(name), `${name} method`);
    if (WRITES.has(name) || GENERATES.has(name)) continue;
    for (const permission of httpBinding(declared).allOf) {
      assert.equal(catalog.permissions[permission].effect, 'read', `${name} reads with ${permission}`);
    }
  }
});

test('a student holds every permission each tool needs', () => {
  const held = new Set(catalog.roles.student.grants.map(grant => grant.permission));
  for (const entry of catalog.bindings.tools) {
    for (const permission of entry.allOf) assert.ok(held.has(permission), `${entry.id} needs ${permission}`);
  }
});

test('add-reminder takes a calendar item the route accepts', () => {
  const schema = tool('lm-add-reminder').inputSchema;
  assert.deepEqual(schema.required, ['title', 'eventDate', 'eventType']);
  assert.deepEqual(schema.properties.eventType.enum, ['reminder', 'study-session', 'assignment', 'quiz', 'test', 'custom']);
  assert.equal(schema.properties.classId.format, 'uuid');
  assert.equal(tool('lm-remove-reminder').inputSchema.properties.eventId.format, 'uuid');
  assert.deepEqual(tool('lm-add-class').inputSchema.required, ['name', 'subject']);
});

test('the corner button is Jarvis: no floating assistant, and the page frame never hides the orb', () => {
  assert.equal(manifest.ui.assistant, undefined);
  const frame = fs.readFileSync(path.join(PKG, 'tools', 'lm-mascot.js'), 'utf8');
  assert.doesNotMatch(frame, /#jarvisOrbFab|#jarvisOrbPanel/);
});

test('class and school-schedule requests reach the tutor that holds the tools', () => {
  assert.equal(manifest.chatBot, 'class-tutor');
  const tutor = manifest.bots.find(bot => bot.name === 'class-tutor');
  for (const phrase of ['add a class', 'new class', 'my classes', 'my assignments', 'assignments due', 'school calendar', 'little monsters']) {
    assert.ok(tutor.routingKeywords.includes(phrase), phrase);
  }
  const persona = fs.readFileSync(path.join(PKG, 'personas', 'class-tutor.yaml'), 'utf8');
  for (const name of TOOLS) assert.match(persona, new RegExp(name), `persona names ${name}`);
  // Generic schedule words would take other applications' requests ("What is on my team schedule this week?").
  for (const phrase of tutor.routingKeywords) assert.doesNotMatch(phrase, /\b(week|schedule)\b/, phrase);
});
