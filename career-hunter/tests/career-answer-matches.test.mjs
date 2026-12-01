/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.15, answers reused by meaning: run the judging engine's contract (tests/career-answer-matches-contract.py: a made-up person's store, fixture inference through enrich.complete), and prove the launcher maps answers-match to jobhunter.answer_matches.run with the request in CH_ANSWER_MATCHES. Red on 1.80.13: there was no such engine command.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import Module from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), packageRoot = path.resolve(here, '..');

test('Career’s specialist judges whether two questions are the same, and only a strict same or not is kept', () => {
  const out = execFileSync(process.env.JOBHUNTER_PYTHON || 'python3', [path.join(here, 'career-answer-matches-contract.py')], { encoding: 'utf8', timeout: 60000 });
  const result = JSON.parse(out.trim().split('\n').at(-1));
  assert.deepEqual(result.failed, []);
  assert.equal(result.checks, 14);
});

test('the launcher maps answers-match to jobhunter.answer_matches.run with the request in CH_ANSWER_MATCHES', () => {
  const binPath = path.join(packageRoot, 'bin/oshal-jobhunter.js'), cli = new Module(binPath);
  cli.filename = binPath; cli.paths = Module._nodeModulePaths(path.dirname(binPath));
  cli._compile(fs.readFileSync(binPath, 'utf8') + '\nmodule.exports.mapping=engineRuns;', binPath);
  const runs = cli.exports.mapping('answers-match', []);
  assert.equal(runs.length, 1);
  assert.equal(runs[0][0], '-c');
  assert.match(runs[0][1], /from jobhunter\.answer_matches import run\n/);
  assert.match(runs[0][1], /run\(os\.environ\.get\("CH_ANSWER_MATCHES",""\)\)/);
});
