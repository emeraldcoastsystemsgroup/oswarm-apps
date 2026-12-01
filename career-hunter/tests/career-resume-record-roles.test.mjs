/** CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Production Career 1.79.3, 2026-11-28 (documents written by Generate again): one résumé gave two early jobs an "Early career" line dated 2000 to 2002 where the record holds 2000 to 2001 and 2001 to 2002, another listed one job twice. Run the record-roles contract (tests/career-resume-record-roles-contract.py, a made-up person through the real generate_for, the reviewer's revision and the packet writer) and refuse any failed check or a run that lost its cases.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PYTHON = process.env.CAREER_PYTHON || 'python3';

test('a written résumé shows each recorded job once, with its recorded title, employer and dates, or the writer refuses it (Python contract)', () => {
  const run = spawnSync(PYTHON, [fileURLToPath(new URL('./career-resume-record-roles-contract.py', import.meta.url))], {
    encoding: 'utf8',
    timeout: 180000,
  });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  const summary = JSON.parse(run.stdout.trim().split('\n').pop());
  assert.deepEqual(summary.failed, [], JSON.stringify(summary));
  assert.ok(summary.checks >= 41, `expected >= 41 checks, got ${summary.checks}`);
});
