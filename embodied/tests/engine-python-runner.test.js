'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const PKG_DIR = path.resolve(__dirname, '..');
const ENGINE_DIR = path.join(PKG_DIR, 'engine');
const TESTS_DIR = path.join(ENGINE_DIR, 'tests');
const { engineBuildHash } = require('../routes/engine/physics/build-hash');

function listEngineSuites() {
  return fs.readdirSync(TESTS_DIR)
    .filter((name) => name.startsWith('test_') && name.endsWith('.py'))
    .sort();
}

test('zero engine/tests/test_*.py suites import pytest and every suite has a stdlib __main__ runner', () => {
  const suites = listEngineSuites();
  assert.ok(suites.length >= 15, `expected at least 15 Python engine suites, got ${suites.length}`);
  for (const name of suites) {
    const src = fs.readFileSync(path.join(TESTS_DIR, name), 'utf8');
    assert.doesNotMatch(src, /^\s*(?:import|from)\s+pytest\b/m, `${name} must not import pytest`);
    assert.match(src, /if __name__ == ["']__main__["']:/, `${name} must carry a self-running __main__ block`);
  }
});

test('engine/tests/run_all.py compiles cleanly and discovers all Python engine suites', () => {
  const runnerPath = path.join(TESTS_DIR, 'run_all.py');
  assert.ok(fs.existsSync(runnerPath), 'engine/tests/run_all.py must exist');
  const script = [
    'import importlib.util, json, py_compile, sys',
    'runner = sys.argv[1]',
    'tests_dir = sys.argv[2]',
    'py_compile.compile(runner, doraise=True)',
    'spec = importlib.util.spec_from_file_location("run_all", runner)',
    'mod = importlib.util.module_from_spec(spec)',
    'spec.loader.exec_module(mod)',
    'suites = mod.discover_suites([])',
    'for name in suites: py_compile.compile(f"{tests_dir}/{name}", doraise=True)',
    'print(json.dumps(suites))',
  ].join('\n');
  const res = spawnSync('python3', ['-c', script, runnerPath, TESTS_DIR], { encoding: 'utf8' });
  assert.equal(res.status, 0, `python3 syntax/discovery failed: ${res.stderr}`);
  const discovered = JSON.parse(res.stdout.trim());
  assert.deepEqual(discovered, listEngineSuites());
});

test('test-lab.yaml engine-plant-python names run_all.py (never pytest) and keeps committed buildHash intact', () => {
  const yaml = fs.readFileSync(path.join(PKG_DIR, 'tests', 'test-lab.yaml'), 'utf8');
  const start = yaml.indexOf('- id: engine-plant-python');
  const end = yaml.indexOf('- id: engine-node', start);
  assert.ok(start > 0 && end > start, 'engine-plant-python block present');
  const block = yaml.slice(start, end);
  assert.match(block, /engine\/tests\/run_all\.py/, 'engine-plant-python must list engine/tests/run_all.py');
  assert.doesNotMatch(block, /python -m pytest/, 'engine-plant-python must no longer name unrunnable pytest');

  const certPath = path.join(ENGINE_DIR, 'policies', 'hexapod-walk-ppo-shape-seed1.certificate.json');
  const cert = JSON.parse(fs.readFileSync(certPath, 'utf8'));
  assert.equal(
    engineBuildHash(ENGINE_DIR),
    cert.buildHash,
    'B25 test runner changes must leave ENGINE_RUNTIME_FILES and certified gait buildHash untouched',
  );
});
