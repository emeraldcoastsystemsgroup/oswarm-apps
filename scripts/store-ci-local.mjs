#!/usr/bin/env node
/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ                 | AUTHOR                                      | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Run every store-ci job against the working tree so the release gate stops costing billed Actions minutes. This repository is PRIVATE, so every `pull_request:` run is billed; store-ci fired 217 times in the first sixteen days of September alone, at ~18.9 billed minutes each. The trigger is now workflow_dispatch-only and THIS is the gate. It does not re-implement the workflow: it PARSES .github/workflows/store-ci.yml and refuses to run when a job, step or glob it cannot account for appears there, so the local gate cannot silently drift away from the cloud one it replaces.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Carry store-ci's new trading job: a Vitest `run:` policy entry, and OSHAL_FRAMEWORK as a capability resolved from a checkout that has Vitest. The trading package's 17 spec files had never run in any gate - `grep -rn "trading" .github/workflows/` returned nothing and the framework-coupled config lists only lora and vids - so the package that places real orders with the operator's money was the one package this mirror could not see. Vitest is not node:test, so the TAP zero-test rule below cannot grade it; scripts/run-trading-specs.mjs refuses a zero-test run itself and this grades its exit code.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Make a skip reach the EXIT CODE, and offer the kernel checkout to every suite. Entry 1 printed "a skipped check is not a green one" and then exited 0, so on any layout without a sibling ../oshal checkout — which is every fresh clone — the little-monsters SECURITY suite, kalshi and career-hunter were all skipped and the run still reported success to the hook and to `$?`. A check that did not run now fails the run; `--allow-skips` is the deliberate opt-out and still names every skip. Also export OSHAL_CORE_DIR wherever a kernel checkout resolves: the two real-Multer resume cases skip on a runner that has none, so a workstation can now run two cases store-ci itself cannot. STORE_CI_LOCAL_ROOT lets the guard spec drive this over a fixture store.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Carry store-ci's new service-activations job: one `check` policy entry for scripts/check-service-activations.mjs. The gate REFUSES to run when it meets a command it has no policy for, so the entry is what keeps the ADR-157 declaration check from being a job this mirror cannot see.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Carry store-ci's new connector-declaration check: one `check` policy entry for scripts/check-connector-declarations.mjs. The gate REFUSES to run when it meets a command it has no policy for, so without this entry the check that keeps every package's connector allow-list DECLARED would be a step this mirror cannot see - and an undeclared package hands its users the entire provider catalog.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Carry store-ci's new forced-row-security check: one `check` policy entry for scripts/check-forced-rls.mjs. The gate REFUSES to run when it meets a command it has no policy for, so without this entry the job that refuses a migration enabling row security without FORCEing it would be a step this mirror cannot see - and PostgreSQL exempts the table OWNER, which is the role the api connects as, so an unforced table carries a policy that never once executes.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Carry store-ci's whole-tree concierge-coverage check. The local gate refuses commands it has no policy for, so this entry keeps the surface-without-right-rail contract present in the on-box pre-push gate as well as workflow_dispatch.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Carry store-ci's medium-property drift check (ADR-160 S5a): one `check` policy entry for scripts/check-medium-properties.mjs. The gate REFUSES to run when it meets a command it has no policy for, so without this entry the job that keeps three labs' copies of seawater and air one answer would be a step this mirror cannot see.
 * 9 | maintainer@emeraldcoastsystemsgroup.com | Carry store-ci's new Career loader-driver step: one `provision` policy entry and the CAREER_LOADER_NODE_PATH capability, resolved to a local node_modules that holds BOTH pg and better-sqlite3. Without the entry the gate would refuse the whole workflow at the new install command; without the capability the career-hunter step could not hand the cutover contracts their loader drivers.
 * 10 | maintainer@emeraldcoastsystemsgroup.com | Carry store-ci's ADR-160 contract check: one `check` policy entry for scripts/check-adr160-contract.mjs. The gate REFUSES to run when it meets a command it has no policy for, so without this entry the cross-lab vehicle-record, stage and medium-shape guard would be a step this mirror cannot see.
 * 11 | maintainer@emeraldcoastsystemsgroup.com | Carry store-ci's new test-catalogs job: one `check` policy entry for scripts/check-test-catalogs.mjs, which runs the framework's own catalog loader over every package. Its framework checkout is the existing OSHAL_FRAMEWORK capability (the job provisions it with the same `npm ci --prefix framework` as trading), so a workstation without one reports the check SKIPPED, never green. This is the push-time half of the fix for embodied 0.17.0, which the kernel refused at install for one expected line over 500 characters while every check in this gate passed.
 * 12 | maintainer@emeraldcoastsystemsgroup.com | Carry store-ci's new app-scopes job: one `check` policy entry for scripts/check-app-scopes.mjs, which calls the framework's own app-scope contract over every package. Its framework checkout is the existing OSHAL_FRAMEWORK capability, so a workstation without one reports the check SKIPPED, never green. dev-workspace-index 0.2.0's `scope: deployment` passed this whole gate and was refused by the kernel database mid-install on 2026-09-28.
 * 13 | maintainer@emeraldcoastsystemsgroup.com | Carry store-ci's rating-ledger step: one `check` policy entry for `node scripts/ai-usage-ledger.mjs --check` with an optional `--allow-unrated`, so the local gate runs it instead of refusing an unknown command.
 * 14 | maintainer@emeraldcoastsystemsgroup.com | Drop --allow-unrated from ai-usage-ledger check policy now that all 67 store packages are rated.
 * 15 | maintainer@emeraldcoastsystemsgroup.com | Run the bot dependency gate beside the framework scope checks so canonical ownership errors block every push.
 * 16 | maintainer@emeraldcoastsystemsgroup.com | Mirror the explicit Presentations Chromium prerequisite and require the real Career engine pins and python alias rather than grading --version as provisioned dependencies.
 * 17 | maintainer@emeraldcoastsystemsgroup.com | The gate owns its toolchain. Every capability used to resolve out of OSHAL_ROOT / OSHAL_CORE_DIR or a sibling ../oshal checkout, so on the operator's box each push borrowed TypeScript, Vitest, Playwright, Express, Multer, pg and better-sqlite3 from the old TypeScript platform (oshal/src), which nothing may depend on. They now come from scripts/toolchain only (package.json + package-lock.json pinning the versions that checkout resolved; install with `npm ci --prefix scripts/toolchain`, or name another node_modules root with STORE_CI_TOOLCHAIN). The sibling auto-detection is gone and the inherited OSHAL_ROOT / OSHAL_FRAMEWORK / OSHAL_CORE_DIR / OSHAL_CORE_ROOT / KALSHI_BROWSER_DEPS / CAREER_LOADER_NODE_PATH / NODE_PATH are dropped from every child, so no suite can reach that checkout through the environment either. Checks that need the platform's SOURCE rather than its node_modules (its catalog, scope and dependency loaders, the trading specs' @/ tree, the Presentations renderer, the fantasy-leagues skill) report SKIPPED with the legacy dependency named; the three framework-job steps that read only node_modules run on the toolchain.
 * 18 | maintainer@emeraldcoastsystemsgroup.com | Carry store-ci's store-bots job: a `check` policy entry for scripts/check-store-bots.mjs and a `provision` entry for its `npm ci --prefix scripts/toolchain`, whose STORE_TOOLCHAIN_YAML capability is the gate toolchain's own js-yaml (reported SKIPPED with the install command when absent, never green).
 * 19 | maintainer@emeraldcoastsystemsgroup.com | A hung suite can no longer hold a push. The checks themselves take about four minutes, but with OSHAL_TEST_SEARCH unset four Operations suites open their database pool, fail to start the engine and never close the pool, so `node --test` waited without limit: 15,214 s and 8,377 s on two pushes, ended only when the fixture database went away, and a plain spawn timeout would have left the per-file runners behind as orphans holding fixture connections. A step whose workflow env names a service address (OSHAL_TEST_POSTGRES, OSHAL_TEST_SEARCH) now FAILS in seconds, before its suite starts, when that variable is unset here or nothing answers at the address, naming the value store-ci uses. Every check runs as the leader of its own process group with a deadline (STORE_CI_CHECK_DEADLINE_SECONDS, default 900): past it, or after the command exits, the whole group is stopped, and an interrupted gate passes the stop on.
 * 20 | maintainer@emeraldcoastsystemsgroup.com | A check that can never run here again stops blocking a push (Roger, 2026-11-03, "1 yes"): LEGACY steps test the retired TypeScript platform this gate no longer resolves and the Embodied live suites need a running engine, so every push had to pass --allow-skips, and that flag also accepted a real missing prerequisite. They are still printed on every run and still say they did not run. Any other skip, such as Career's Python, still exits non-zero.
 * 21 | maintainer@emeraldcoastsystemsgroup.com | Show failed TAP diagnostics from the middle of long suites and optionally retain complete failed-check output privately without changing any verdict.
 * 22 | maintainer@emeraldcoastsystemsgroup.com | OSHAL_KERNEL_PLATFORM: a suite that renders the kernel's shared UI (Career's concierge panel uses the shared assistant) gets the kernel's `platform` folder from STORE_CI_KERNEL_PLATFORM, an explicit read-only path the operator sets (an export of the commit production runs). It is never found by looking around, and without it such a step stays a named skip, which fails the gate.
 * 23 | maintainer@emeraldcoastsystemsgroup.com | Scoped by default (Roger, 2026-11-14: "we ran the full suite today, we dont need to do it every time"). A change to one package waited for every package's suites, 12 to 15 minutes, and unrelated one-test timeouts under load failed the gate four times in one night. A run now does the publish wall, the structural rules and the suites of the packages the change touches or reaches (scripts/store-ci-scope.mjs decides; anything it cannot place runs everything), says before it starts what it runs and what it leaves to the scheduled full run, and ends on a line that says scoped: the full-pass line is printed by a full run only. --full runs every job, --plan prints the plan and runs nothing, --base measures from another commit, --retry-from reruns the jobs that failed in a first run on the same tree plus the publish wall, and STORE_CI_RESULT_FILE receives the result for the hook, store-push and the scheduled full run. An argument this runner does not know is refused, so a mistyped --full cannot quietly run less.
 * 24 | maintainer@emeraldcoastsystemsgroup.com | Require sharp + express + multer in the pinned toolchain for scan-to-print's HTTP route suite (tests/routes.core.test.js, BACKLOG B6), so a clone whose toolchain predates sharp fails closed naming npm ci --prefix scripts/toolchain rather than with a raw MODULE_NOT_FOUND.
 * 25 | maintainer@emeraldcoastsystemsgroup.com | Carry the test-catalogs job's strict YAML step: one `check` policy entry for scripts/check-test-catalog-yaml.mjs, which needs no framework checkout (libyaml through python3's PyYAML, js-yaml from this toolchain), so unlike the framework loader step beside it it runs here instead of reporting SKIPPED. Twelve catalogs the kernel could not parse passed this gate on 2026-11-19 and 2026-11-20.
 * 26 | maintainer@emeraldcoastsystemsgroup.com | Cap node:test concurrency (default 4, STORE_CI_BROWSER_CONCURRENCY) for steps whose matched test files include more than that many Playwright/Chromium browser files. On a 20-core ARM64 host, default concurrency 19 launches up to 18 browser files at once (~111 Chromium processes on trading's native suite), triggering rare (~0.05-0.1%) headless-Chromium first-wait stalls; capping multi-browser steps cuts peak Chromium processes by ~73% without retrying or weakening any assertion, while leaving non-browser suites and explicit --test-concurrency flags untouched.
 */

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, globSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decideScope, headCommit, treeFingerprint } from './store-ci-scope.mjs';
import {
  acceptRetry, buildResult, planLines, rerunFlags, scopeCounts, scopedTail, writeResult,
} from './store-ci-report.mjs';

// CHANGE LOG: maintainer@emeraldcoastsystemsgroup.com | Isolate fixture Git commands from inherited pre-push repository locations.

// STORE_CI_LOCAL_ROOT exists so the guard spec can drive this runner over a small fixture store
// instead of the real 45-check one. Nothing else sets it.
const ROOT = process.env.STORE_CI_LOCAL_ROOT
  ? resolve(process.env.STORE_CI_LOCAL_ROOT)
  : resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WORKFLOW = join(ROOT, '.github', 'workflows', 'store-ci.yml');
const ALLOW_SKIPS = process.argv.includes('--allow-skips');
// Every job, whatever changed: what the coordinator and the scheduled run ask for. Without it a run is
// scoped to the change whenever the change can be read and placed (scripts/store-ci-scope.mjs).
const FULL = process.argv.includes('--full');
// Print the plan and stop: nothing runs.
const PLAN_ONLY = process.argv.includes('--plan');
const FLAGS = ['--allow-skips', '--full', '--plan'];
const VALUED = ['--base', '--retry-from'];

// A suite that leaves a handle open (a database pool, a server, a timer) never exits, and
// `node --test` waits on it without limit. Past this many seconds a check is hung, not slow: it is
// stopped with every process it started and graded FAIL.
const DEADLINE_SECONDS = Number(process.env.STORE_CI_CHECK_DEADLINE_SECONDS) > 0
  ? Number(process.env.STORE_CI_CHECK_DEADLINE_SECONDS)
  : 900;

// Cap node:test file concurrency for steps with many Playwright/Chromium browser test files so
// a 20-core host does not burst 18+ concurrent headless Chromium trees (~110+ OS processes) at once.
const BROWSER_CONCURRENCY = Number.isInteger(Number(process.env.STORE_CI_BROWSER_CONCURRENCY))
  && Number(process.env.STORE_CI_BROWSER_CONCURRENCY) > 0
  ? Number(process.env.STORE_CI_BROWSER_CONCURRENCY)
  : 4;
const BROWSER_TEST_MARKER = /\bplaywright\b|\bchromium\b/;
const MAX_INSPECT_BYTES = 512 * 1024;

// Step env keys whose workflow value is the address of a service container store-ci starts beside
// the job. Locally the operator supplies the same address; the suites refuse any other.
const SERVICE_ENV = ['OSHAL_TEST_POSTGRES', 'OSHAL_TEST_SEARCH'];
const DEFAULT_PORTS = { 'postgresql:': 5432, 'postgres:': 5432, 'http:': 80, 'https:': 443 };
const TCP_PROBE = "const s=require('node:net').connect({host:process.argv[1],port:Number(process.argv[2])});"
  + "s.setTimeout(3000,()=>process.exit(1));s.on('connect',()=>process.exit(0));s.on('error',()=>process.exit(1));";

// The check running now, so an interrupted gate takes its whole process group down with it.
let running = null;

// The gate's own pinned dev toolchain. Resolved against ROOT (not this file) so the guard spec's
// fixture store, which has none, still proves the missing-prerequisite path. STORE_CI_TOOLCHAIN is
// the one override: any directory whose node_modules carries the pinned set.
const TOOLCHAIN = resolve(process.env.STORE_CI_TOOLCHAIN || join(ROOT, 'scripts', 'toolchain'));
const INSTALL = process.env.STORE_CI_TOOLCHAIN
  ? `STORE_CI_TOOLCHAIN=${TOOLCHAIN} has no such module`
  : 'the gate toolchain is not installed - run: npm ci --prefix scripts/toolchain';

// Variables that used to point this gate, and the suites it runs, at the old TypeScript platform
// checkout (oshal/src). They are dropped from every child: the gate sets the ones a step needs from
// the toolchain, and a suite that wants more than node_modules must report its skip, not find the
// legacy tree through an inherited variable.
const LEGACY_ENV = [
  'OSHAL_ROOT', 'OSHAL_FRAMEWORK', 'OSHAL_FRAMEWORK_ROOT', 'OSHAL_CORE_DIR', 'OSHAL_CORE_ROOT',
  'KALSHI_BROWSER_DEPS', 'CAREER_LOADER_NODE_PATH', 'NODE_PATH',
];

/**
 * @description Read a valued argument, as `--name value` or `--name=value`.
 * @param {string} name The argument's name.
 * @returns {string} Its value, or '' when it was not given.
 */
function argument(name) {
  const args = process.argv.slice(2);
  const at = args.indexOf(name);
  if (at >= 0) return args[at + 1] ?? '';
  return args.find((arg) => arg.startsWith(`${name}=`))?.slice(name.length + 1) ?? '';
}

/**
 * @description Refuse an argument this runner does not know. A mistyped --full would otherwise run a
 *   scoped gate for someone who asked for the whole suite.
 * @returns {string} The first unknown argument, or ''.
 */
function unknownArgument() {
  const args = process.argv.slice(2);
  return args.find((arg, index) => !FLAGS.includes(arg) && !VALUED.includes(arg)
    && !VALUED.some((name) => arg.startsWith(`${name}=`)) && !VALUED.includes(args[index - 1])) ?? '';
}

/**
 * @description Read a YAML block scalar (`|` or `>`) that begins on the line after `index`.
 * @param {string[]} lines Every line of the workflow.
 * @param {number} index Index of the line carrying the `run:` key.
 * @param {number} indent Column of the key that owns the block.
 * @param {string} style The block indicator, `|` or `>`.
 * @returns {string} The block joined with newlines (literal) or spaces (folded).
 */
function blockScalar(lines, index, indent, style) {
  const body = [];
  for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
    const line = lines[cursor];
    if (line.trim() && (line.match(/^ */)?.[0].length ?? 0) <= indent) break;
    if (line.trim()) body.push(line.trim());
  }
  return style.startsWith('>') ? body.join(' ') : body.join('\n');
}

/**
 * @description Collect the lines belonging to one `- ` sequence item at a known indent.
 * @param {string[]} lines Every line of the workflow.
 * @param {number} start Index of the `- ` line.
 * @param {number} indent Column of the dash.
 * @returns {number} Index one past the last line of the item.
 */
function itemEnd(lines, start, indent) {
  for (let cursor = start + 1; cursor < lines.length; cursor += 1) {
    if (!lines[cursor].trim()) continue;
    const column = lines[cursor].match(/^ */)?.[0].length ?? 0;
    if (column <= indent) return cursor;
  }
  return lines.length;
}

/**
 * @description Parse one workflow step into the fields the local runner needs.
 * @param {string[]} lines Every line of the workflow.
 * @param {number} start Index of the step's `- ` line.
 * @param {number} end Index one past the step's last line.
 * @param {number} indent Column of the step's dash.
 * @returns {{name:string,uses:string,run:string,workingDirectory:string,env:string[],envValues:Record<string,string>,nodeVersion:string}} The step.
 */
function parseStep(lines, start, end, indent) {
  const step = { name: '', uses: '', run: '', workingDirectory: '', env: [], envValues: {}, nodeVersion: '' };
  for (let cursor = start; cursor < end; cursor += 1) {
    const text = lines[cursor].replace(/^(\s*)-\s+/, (_m, pad) => `${pad}  `);
    const pair = /^(\s*)([A-Za-z-]+):\s*(.*?)\s*$/.exec(text);
    if (!pair) continue;
    const [, pad, key, rawValue] = pair;
    const value = rawValue.replace(/\s+#.*$/, '').trim();
    if (key === 'name' && pad.length === indent + 2 && !step.name) step.name = value;
    else if (key === 'uses') step.uses = value;
    else if (key === 'working-directory') step.workingDirectory = value;
    else if (key === 'node-version') step.nodeVersion = value.replace(/['"]/g, '');
    else if (key === 'run') {
      step.run = /^[>|][+-]?$/.test(value) ? blockScalar(lines, cursor, pad.length, value) : value;
    } else if (key === 'env' && value === '') {
      for (let scan = cursor + 1; scan < end; scan += 1) {
        const inner = /^(\s*)([A-Za-z_][A-Za-z0-9_]*):\s*(\S.*?)\s*$/.exec(lines[scan]);
        if (!inner || inner[1].length <= pad.length) break;
        step.env.push(inner[2]);
        step.envValues[inner[2]] = inner[3].replace(/^(['"])(.*)\1$/, '$2');
      }
    }
  }
  return step;
}

/**
 * @description Parse `.github/workflows/store-ci.yml` into its jobs, in file order.
 * @param {string} source The workflow text.
 * @returns {Array<{id:string,name:string,needs:string[],steps:object[]}>} Jobs in declaration order.
 */
function parseJobs(source) {
  const lines = source.split(/\r?\n/);
  const jobsAt = lines.findIndex((line) => /^jobs:\s*$/.test(line));
  if (jobsAt < 0) throw new Error(`${WORKFLOW}: no jobs: block`);
  const jobs = [];
  for (let index = jobsAt + 1; index < lines.length; index += 1) {
    const header = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(lines[index]);
    if (!header) continue;
    const end = itemEnd(lines, index, 2);
    const body = lines.slice(index, end);
    const needsLine = body.find((line) => /^ {4}needs:\s*/.test(line));
    const needs = needsLine
      ? (/\[([^\]]*)\]/.exec(needsLine)?.[1] ?? '').split(',').map((n) => n.trim()).filter(Boolean)
      : [];
    const stepsAt = body.findIndex((line) => /^ {4}steps:\s*$/.test(line));
    if (stepsAt < 0) throw new Error(`${WORKFLOW}: job ${header[1]} declares no steps`);
    const steps = [];
    for (let cursor = stepsAt + 1; cursor < body.length; cursor += 1) {
      const dash = /^( {6})-\s+\S/.exec(body[cursor]);
      if (!dash) continue;
      const stop = itemEnd(body, cursor, 6);
      steps.push(parseStep(body, cursor, stop, 6));
      cursor = stop - 1;
    }
    jobs.push({ id: header[1], name: body[1]?.replace(/^ {4}name:\s*/, '').trim() || header[1], needs, steps });
    index = end - 1;
  }
  return jobs;
}

/**
 * @description The reviewed policy for every non-test `run:` command store-ci executes.
 *   Anything a step runs that is not matched here stops the runner: an unmapped command is a
 *   job this gate would otherwise skip in silence, which is the whole failure mode it exists
 *   to prevent.
 */
const POLICY = [
  { match: /^node\s+scripts\/security\/check-store-test-discovery\.mjs$/, kind: 'check' },
  { match: /^node\s+scripts\/check-catalog\.mjs$/, kind: 'check' },
  { match: /^node\s+scripts\/check-engine-container-pattern\.mjs$/, kind: 'check' },
  { match: /^node\s+scripts\/check-service-activations\.mjs$/, kind: 'check' },
  { match: /^node\s+scripts\/check-connector-declarations\.mjs$/, kind: 'check' },
  { match: /^node\s+scripts\/check-concierge-coverage\.mjs$/, kind: 'check' },
  { match: /^node\s+scripts\/check-browser-downloads\.mjs$/, kind: 'check' },
  { match: /^node\s+scripts\/check-forced-rls\.mjs$/, kind: 'check' },
  { match: /^node\s+scripts\/check-medium-properties\.mjs$/, kind: 'check' },
  { match: /^node\s+scripts\/check-adr160-contract\.mjs$/, kind: 'check' },
  { match: /^node\s+scripts\/check-test-catalogs\.mjs$/, kind: 'check' },
  { match: /^node\s+scripts\/check-test-catalog-yaml\.mjs$/, kind: 'check' },
  { match: /^node\s+scripts\/check-app-scopes\.mjs$/, kind: 'check' },
  { match: /^node\s+scripts\/check-bot-dependencies\.mjs$/, kind: 'check' },
  { match: /^node\s+scripts\/check-store-bots\.mjs$/, kind: 'check' },
  { match: /^node\s+scripts\/ai-usage-ledger\.mjs\s+--check$/, kind: 'check' },
  { match: /^node\s+scripts\/check-store-separation\.mjs\s+\.$/, kind: 'check' },
  { match: /^node\s+scripts\/check-no-public-secret-fallback\.mjs\s+\.$/, kind: 'check' },
  { match: /^node\s+--test\s+/, kind: 'test' },
  { match: /^npm\s+test$/, kind: 'test' },
  // The trading specs are Vitest, not node:test, and they resolve @/ out of a framework checkout,
  // so the workflow calls one script rather than typing a binary path a workstation cannot have.
  // The script is graded on its EXIT CODE alone here, which is why it refuses a zero-test run
  // itself instead of leaving that to the TAP reader below.
  { match: /^node\s+scripts\/run-trading-specs\.mjs$/, kind: 'test' },
  { match: /^npm\s+install\b[\s\S]*\btypescript@/, kind: 'provision', capability: 'OSHAL_ROOT' },
  { match: /^npm\s+install\b[\s\S]*\bbetter-sqlite3@/, kind: 'provision', capability: 'CAREER_LOADER_NODE_PATH' },
  { match: /^npm\s+ci\b[\s\S]*--prefix\s+framework$/, kind: 'provision', capability: 'OSHAL_FRAMEWORK' },
  { match: /^mkdir[\s\S]*playwright[\s\S]*install --with-deps chromium$/, kind: 'provision', capability: 'KALSHI_BROWSER_DEPS' },
  { match: /^node framework\/node_modules\/playwright\/cli\.js install --with-deps chromium$/, kind: 'provision', capability: 'OSHAL_FRAMEWORK' },
  { match: /^node scripts\/toolchain\/node_modules\/playwright\/cli\.js install --with-deps chromium$/, kind: 'provision', capability: 'STORE_TOOLCHAIN_BROWSER' },
  { match: /^python\s+-m\s+pip\s+install\b/, kind: 'provision', capability: 'CAREER_PYTHON' },
  { match: /^npm\s+ci\b[\s\S]*--prefix\s+scripts\/toolchain$/, kind: 'provision', capability: 'STORE_TOOLCHAIN_YAML' },
];

/**
 * @description Classify one step's command against the reviewed policy.
 * @param {object} step A parsed workflow step.
 * @param {string} jobId The owning job id, for the refusal message.
 * @returns {{kind:string,capability?:string}} The matched policy entry.
 */
function classify(step, jobId) {
  const entry = POLICY.find(({ match }) => match.test(step.run));
  if (!entry) {
    throw new Error(
      `${WORKFLOW}: job ${jobId} runs a command this local gate has no policy for:\n    ${step.run}\n`
      + '  Add it to POLICY in scripts/store-ci-local.mjs. A command nobody mapped is a check '
      + 'nobody runs.',
    );
  }
  return entry;
}

/**
 * @description Steps whose job checks out the framework (the OSHAL_FRAMEWORK capability) but which
 *   read only node_modules from it, never its source. Locally the gate toolchain supplies those
 *   modules, so these run; every other step of a framework job is reported SKIPPED. Each entry names
 *   the modules it reads, and its declared framework variables are pointed at the toolchain.
 */
const TOOLCHAIN_SUFFICES = [
  { workingDirectory: 'trading', match: /^node\s+--test\s+"tests\/\*native\*\.test\.js"$/, modules: ['express', 'playwright', 'js-yaml'] },
  { workingDirectory: '', match: /^node\s+--test\s+scripts\/run-trading-specs\.test\.mjs$/, modules: ['vitest'] },
  { workingDirectory: 'futures-research', match: /^node\s+--test\s+"tests\/\*\.test\.cjs"$/, modules: ['express', 'js-yaml'] },
  { workingDirectory: 'intelligent-sports', match: /^node\s+--test\s+tests\/toolbar\.test\.cjs$/, modules: ['js-yaml'] },
];

/**
 * @description Why a step that needs the framework's SOURCE cannot run here. Matched on the command
 *   and working directory; the last entry is the fallback for a framework step nobody described.
 */
const LEGACY_REASONS = [
  { match: /check-test-catalogs/, what: 'its scripts/oshal-test-catalog.js loader and js-yaml' },
  { match: /check-app-scopes/, what: 'its scripts/oshal-app-scope.js contract and js-yaml' },
  { match: /check-bot-dependencies/, what: 'its scripts/oshal-app-dependencies.js contract and swarm-apps/*.yaml' },
  { match: /run-trading-specs\.mjs$/, what: 'its src/ tree: the trading specs import @/features/trading, @/app/* and src-routes/*.ts' },
  { match: /^presentations\b/, what: 'its src/features/presentation-generation renderer, compiled by the suites' },
  { match: /^fantasy-football\b/, what: 'its src/features/fantasy-leagues skill, compiled by the suites' },
  { match: /./, what: 'its source tree' },
];

/**
 * @description Skip reasons that no prerequisite on this machine can supply: the retired TypeScript
 *   platform's own tests, and the live Embodied suites that need a running physics engine. These are
 *   reported on every run and never block a push. Everything else that did not run still blocks.
 */
const NOT_REQUIRED = [/^LEGACY:/, /^EMBODIED_(PYTHON|ENGINE_ADDR) not set/];

/**
 * @description Whether everything this result did not run is on the not-required list.
 * @param {{reasons?:string[]}} result A check's outcome.
 * @returns {boolean} True when no required check went unrun.
 */
function onlyNotRequired(result) {
  const reasons = result.reasons ?? [];
  return reasons.length > 0 && reasons.every((reason) => NOT_REQUIRED.some((shape) => shape.test(reason)));
}

/**
 * @description The SKIPPED reason for a step that needs the legacy TypeScript platform's source.
 * @param {object} step A parsed workflow step.
 * @returns {string} The reason, naming the legacy dependency.
 */
function legacyReason(step) {
  const key = `${step.workingDirectory ? `${step.workingDirectory} ` : ''}${step.run}`;
  const { what } = LEGACY_REASONS.find(({ match }) => match.test(key));
  return `LEGACY: needs the old TypeScript platform checkout (oshal/src) - ${what}. The native kernel `
    + 'does not run that code and this gate no longer resolves it.';
}

/**
 * @description Find the gate toolchain when it carries a module a capability needs.
 * @param {string} moduleName The node module the capability needs.
 * @returns {string} The toolchain root holding node_modules/<moduleName>, or '' when absent.
 */
function findModuleRoot(moduleName) {
  return existsSync(join(TOOLCHAIN, 'node_modules', moduleName, 'package.json')) ? TOOLCHAIN : '';
}

/** Verify the same Python alias and exact engine dependencies the cloud install provides. */
function careerPythonCapability() {
  const requirements = join(ROOT, 'career-hunter', 'engine', 'requirements.txt');
  if (!existsSync(requirements)) return '';
  const probe = spawnSync('python', ['-c', [
    'import importlib.metadata as m, pathlib, sys',
    'pins = [line.split("#", 1)[0].strip() for line in pathlib.Path(sys.argv[1]).read_text().splitlines()]',
    'for pin in filter(None, pins):',
    '    name, version = pin.split("==", 1)',
    '    assert m.version(name) == version, name + " does not match the engine pin"',
    'print(sys.executable)',
  ].join('\n'), requirements], {encoding: 'utf8', timeout: 10_000});
  return !probe.error && probe.status === 0 ? probe.stdout.trim() : '';
}

/**
 * @description Resolve locally what the cloud runner provisions with an install step.
 * @returns {Record<string,{value:string,reason:string}>} Capability name to its local resolution.
 */
function resolveCapabilities() {
  const typescriptRoot = findModuleRoot('typescript');
  const pgRoot = findModuleRoot('pg');
  const loaderRoot = pgRoot && pgRoot === findModuleRoot('better-sqlite3') ? pgRoot : '';
  const browserRoot = findModuleRoot('playwright') && findModuleRoot('express') ? findModuleRoot('playwright') : '';
  const python = careerPythonCapability();
  return {
    OSHAL_ROOT: {
      value: typescriptRoot,
      reason: `no TypeScript compiler found — ${INSTALL}`,
    },
    // Not declared by any workflow step: the cloud runner installs no Multer, so the two
    // real-Multer cases skip THERE. The toolchain carries it, so exporting it lets this gate
    // run two cases store-ci cannot.
    OSHAL_CORE_DIR: {
      value: findModuleRoot('multer'),
      reason: `no Multer — ${INSTALL}`,
    },
    // The kernel's platform source (its shared UI), for suites that render a shared kernel surface. Only from the
    // operator's explicit STORE_CI_KERNEL_PLATFORM, an export of the commit production runs; never searched for.
    OSHAL_KERNEL_PLATFORM: {
      value: kernelPlatform(),
      reason: 'no kernel platform source - set STORE_CI_KERNEL_PLATFORM to a read-only export of the kernel\'s platform folder (it must hold src/shared/ui)',
    },
    // store-ci checks the old TypeScript platform out for these jobs and its suites read that
    // checkout's SOURCE, not only its node_modules. This gate never resolves it: such a step is a
    // SKIP naming the legacy dependency (legacyReason), which is non-zero without --allow-skips.
    // The steps that need only node_modules are listed in TOOLCHAIN_SUFFICES and run.
    OSHAL_FRAMEWORK: {
      value: '',
      reason: 'LEGACY: needs the old TypeScript platform checkout (oshal/src), which this gate no longer resolves',
    },
    KALSHI_BROWSER_DEPS: {
      value: browserRoot,
      reason: `no playwright + express — ${INSTALL} (Chromium: node scripts/toolchain/node_modules/playwright/cli.js install chromium)`,
    },
    // The store bot contract reads manifests and personas with the gate toolchain's own js-yaml.
    STORE_TOOLCHAIN_YAML: {
      value: findModuleRoot('js-yaml'),
      reason: `no js-yaml — ${INSTALL}`,
    },
    STORE_TOOLCHAIN_BROWSER: {
      value: browserRoot,
      reason: `no playwright + express — ${INSTALL}; install Chromium with the toolchain Playwright CLI`,
    },
    CAREER_PYTHON: {
      value: python,
      reason: 'Career requires python on PATH with exact engine/requirements.txt pins; activate a disposable venv installed from that file',
    },
    // The Career cutover contracts run the real SQLite -> PostgreSQL loader, which needs both
    // database drivers from ONE node_modules (store-ci installs them into their own prefix).
    CAREER_LOADER_NODE_PATH: {
      value: loaderRoot ? join(loaderRoot, 'node_modules') : '',
      reason: `no pg + better-sqlite3 — ${INSTALL}`,
    },
  };
}

/**
 * @description Split a workflow command into argv without a shell, so no quoting is re-interpreted.
 * @param {string} command The command exactly as store-ci declares it.
 * @returns {string[]} The argv tokens, quotes stripped.
 */
function tokenize(command) {
  return [...command.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
}

/**
 * @description Read node:test's TAP summary and every skip reason it reported.
 * @param {string} output Combined stdout/stderr of a `node --test --test-reporter=tap` run.
 * @returns {{pass:number,fail:number,skipped:number,reasons:string[]}|null} Counts, or null if not TAP.
 */
function tapSummary(output) {
  const lines = output.split(/\r?\n/);
  const read = (key) => {
    const hit = lines.find((line) => new RegExp(`^# ${key} (\\d+)$`).test(line));
    return hit ? Number(/(\d+)$/.exec(hit)[1]) : null;
  };
  const pass = read('pass');
  if (pass === null) return null;
  const reasons = [...new Set(lines
    .filter((line) => /# SKIP/.test(line))
    .map((line) => line.replace(/^.*?#\s*SKIP\s*/, '').trim())
    .filter(Boolean))];
  return { pass, fail: read('fail') ?? 0, skipped: read('skipped') ?? 0, reasons };
}

/**
 * @description Find the host and port a service variable names, in URL or libpq keyword form.
 * @param {string} value The variable's value.
 * @returns {{host:string,port:number}|null} The address, or null when it names none.
 */
function serviceAddress(value) {
  if (URL.canParse(value)) {
    const url = new URL(value);
    const port = Number(url.port) || DEFAULT_PORTS[url.protocol];
    return url.hostname && port ? { host: url.hostname.replace(/^\[|\]$/g, ''), port } : null;
  }
  const host = /(?:^|\s)host=(\S+)/.exec(value)?.[1];
  const port = Number(/(?:^|\s)port=(\d+)/.exec(value)?.[1]);
  return host && port ? { host, port } : null;
}

/**
 * @description Refuse a check before it starts when a service address its workflow step names is
 *   not supplied here or nothing answers at it. Such a suite does not fail on its own: it opens
 *   what it can, waits on what it cannot, and holds the push until the deadline.
 * @param {Array<{key:string,value:string}>} services The service addresses the step declares.
 * @returns {string} Why the check cannot run, or '' when every address answers.
 */
function serviceGap(services) {
  for (const { key, value } of services) {
    const local = process.env[key];
    if (!local) {
      return `${key} is unset. store-ci gives this step ${key}=${value}, a disposable service it starts `
        + 'beside the job: start the local one and export the same value.';
    }
    const address = serviceAddress(local);
    if (!address) return `${key} names no host and port`;
    const probe = spawnSync(process.execPath, ['-e', TCP_PROBE, address.host, String(address.port)], { timeout: 5000 });
    if (probe.status !== 0) {
      return `nothing answers at ${address.host}:${address.port}, the disposable service ${key} names: start it.`;
    }
  }
  return '';
}

/**
 * @description Stop a check and every process it started. On POSIX the check leads its own process
 *   group, so a per-file test runner it spawned cannot outlive it and keep a fixture connection open.
 * @param {import('node:child_process').ChildProcess} child The check's process.
 * @returns {void}
 */
function stopCheck(child) {
  if (!child.pid) return;
  if (process.platform === 'win32') { child.kill('SIGKILL'); return; }
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
}

/**
 * @description Run one check's command to completion or to the deadline, whichever comes first.
 * @param {object} check The planned check.
 * @param {string[]} args The argv after `node`, when the command is a node command.
 * @param {object} options Spawn options (cwd, env).
 * @returns {Promise<{status:number|null,output:string,error:Error|null,timedOut:boolean}>} What happened.
 */
function runProcess(check, args, options) {
  const spawnOptions = { ...options, detached: process.platform !== 'win32' };
  // `npm` is a .cmd shim on Windows, which Node refuses to spawn directly; the command is a
  // fixed, policy-matched literal, so handing that one to the shell introduces no injection.
  const child = args
    ? spawn(process.execPath, args, spawnOptions)
    : spawn(check.command, { ...spawnOptions, shell: true });
  running = child;
  const stdout = [];
  const stderr = [];
  child.stdout.on('data', (bytes) => stdout.push(bytes));
  child.stderr.on('data', (bytes) => stderr.push(bytes));
  return new Promise((settle) => {
    let timedOut = false;
    let status = null;
    let failure = null;
    const timer = setTimeout(() => { timedOut = true; stopCheck(child); }, DEADLINE_SECONDS * 1000);
    child.on('error', (error) => {
      failure = error;
      if (child.pid) return;
      clearTimeout(timer);
      running = null;
      settle({ status: null, output: '', error, timedOut: false });
    });
    // Whatever the command left running once it exits is a leak: stopping the group also releases
    // the output pipes a stray grandchild would otherwise hold open.
    child.on('exit', (code) => { status = code; stopCheck(child); });
    child.on('close', () => {
      clearTimeout(timer);
      running = null;
      const output = `${Buffer.concat(stdout).toString('utf8')}${Buffer.concat(stderr).toString('utf8')}`;
      settle({ status, output, error: failure, timedOut });
    });
  });
}

/**
 * @description Count matched test files in a `node --test` invocation that drive Playwright/Chromium.
 * @param {string} cwd The check's working directory.
 * @param {string[]} args Arguments passed to `node` (starting with `--test`).
 * @returns {number} Matched browser test file count.
 */
function countBrowserTestFiles(cwd, args) {
  const matched = new Set();
  for (let index = args.indexOf('--test') + 1; index < args.length; index += 1) {
    const token = args[index];
    if (token.startsWith('-')) continue;
    let hits = [];
    try { hits = globSync(token, { cwd }); } catch { hits = []; }
    for (const rel of hits) matched.add(join(cwd, rel));
  }
  let browsers = 0;
  for (const file of matched) {
    try {
      const info = statSync(file);
      if (!info.isFile() || info.size > MAX_INSPECT_BYTES) continue;
      if (BROWSER_TEST_MARKER.test(readFileSync(file, 'utf8'))) browsers += 1;
    } catch { /* unreadable path — let node --test report it */ }
  }
  return browsers;
}

/**
 * @description Return a `--test-concurrency=<N>` flag when a `node --test` step runs more browser
 *   test files than BROWSER_CONCURRENCY and does not already declare its own concurrency cap.
 * @param {string} cwd The check's working directory.
 * @param {string[]} args Arguments passed to `node`.
 * @returns {string} Flag to inject, or '' when no cap applies.
 */
function browserConcurrencyFlag(cwd, args) {
  if (args.some((arg) => arg === '--test-concurrency' || arg.startsWith('--test-concurrency='))) return '';
  return countBrowserTestFiles(cwd, args) > BROWSER_CONCURRENCY ? `--test-concurrency=${BROWSER_CONCURRENCY}` : '';
}

/**
 * @description Execute one mirrored check and grade it the way store-ci would.
 * @param {object} check The planned check.
 * @returns {Promise<{status:string,detail:string,seconds:number}>} The graded outcome.
 */
async function runCheck(check) {
  const isTap = /^node\s+--test\s+/.test(check.command);
  const argv = tokenize(check.command);
  const useNode = argv[0] === 'node';
  const args = argv.slice(1);
  const cwd = join(ROOT, check.workingDirectory || '.');
  if (isTap) {
    const cap = browserConcurrencyFlag(cwd, args);
    const inject = cap ? ['--test-reporter=tap', cap] : ['--test-reporter=tap'];
    args.splice(args.indexOf('--test') + 1, 0, ...inject);
  }
  const started = Date.now();
  // NODE_TEST_CONTEXT must never reach a child: a `node --test` process that inherits it reports
  // its results to the PARENT runner and exits 0 even when cases fail. Every verdict below is read
  // from an exit code, so inheriting it would turn this whole gate into a vacuous pass whenever it
  // is itself invoked from a test — which is exactly how its own guard spec runs it.
  const { NODE_TEST_CONTEXT: _drop, ...cleanEnv } = process.env;
  // A pre-push hook exports its repository location. A fixture's `git -C` cannot
  // override GIT_DIR: carrying it into tests writes fixture commits into this repo.
  for (const key of [
    'GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE', 'GIT_PREFIX',
    'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_NAMESPACE',
    'GIT_SHALLOW_FILE', 'GIT_CEILING_DIRECTORIES',
  ]) delete cleanEnv[key];
  for (const key of LEGACY_ENV) delete cleanEnv[key];
  const options = { cwd, env: { ...cleanEnv, ...check.env } };
  const result = await runProcess(check, useNode ? args : null, options);
  const seconds = (Date.now() - started) / 1000;
  const { output } = result;
  if (result.timedOut) {
    return { status: 'FAIL', detail: `no verdict after ${DEADLINE_SECONDS}s: stopped with every process it started. `
      + 'A suite that leaves a database pool, server or timer open never exits; check the services its step names.', seconds, output };
  }
  if (result.error) return { status: 'FAIL', detail: result.error.message, seconds, output };
  const tap = isTap ? tapSummary(output) : null;
  if (isTap && !tap) {
    return { status: 'FAIL', detail: 'no TAP summary — the runner produced no verdict', seconds, output };
  }
  if (tap && tap.pass === 0 && tap.fail === 0) {
    return { status: 'FAIL', detail: 'ZERO tests ran — a glob that matches nothing exits 0', seconds, output };
  }
  if (result.status !== 0) {
    return { status: 'FAIL', detail: tap ? `${tap.fail} failing of ${tap.pass + tap.fail}` : `exit ${result.status}`, seconds, output };
  }
  if (tap?.skipped) {
    return { status: 'PARTIAL', detail: `${tap.pass} passed, ${tap.skipped} SKIPPED: ${tap.reasons.join(' | ')}`, reasons: tap.reasons, seconds, output };
  }
  return { status: 'PASS', detail: tap ? `${tap.pass} tests` : 'ok', seconds, output };
}

/**
 * @description Work out what one step needs, the environment it gets, and why it cannot run.
 * @param {object} step A parsed workflow step.
 * @param {string[]} required Capabilities the step's job provisioned before it.
 * @param {Record<string,{value:string,reason:string}>} capabilities Locally resolved capabilities.
 * @returns {{env:Record<string,string>,skipReason:string}} The child environment and skip reason ('' when runnable).
 */
/**
 * @description The kernel's platform folder the operator named, if it holds the shared UI.
 * @returns {string} The folder, or '' when it is not set or holds no src/shared/ui.
 */
function kernelPlatform() {
  const named = process.env.STORE_CI_KERNEL_PLATFORM || '';
  return named && existsSync(join(named, 'src', 'shared', 'ui')) ? resolve(named) : '';
}

function resolveStep(step, required, capabilities) {
  const envNeeds = step.env.filter((key) => key in capabilities || key === 'CAREER_TEST_POSTGRES_ADMIN_URL');
  const needed = new Set([...required, ...envNeeds]);
  const env = {};
  let toolchainGap = '';
  const suffices = TOOLCHAIN_SUFFICES.find((s) => s.workingDirectory === step.workingDirectory && s.match.test(step.run));
  if (needed.has('OSHAL_FRAMEWORK') && suffices) {
    // Only node_modules are read, so the toolchain stands in for the framework checkout.
    needed.delete('OSHAL_FRAMEWORK');
    const absent = suffices.modules.filter((name) => !findModuleRoot(name));
    if (absent.length) toolchainGap = `no ${absent.join(' + ')} — ${INSTALL}`;
    for (const key of step.env.filter((k) => k === 'OSHAL_FRAMEWORK' || k === 'OSHAL_CORE_ROOT')) env[key] = TOOLCHAIN;
  }
  if (step.workingDirectory === 'scan-to-print' && /\broutes\.core\.test\.js\b/.test(step.run)) {
    const absent = ['express', 'multer', 'sharp'].filter((name) => !findModuleRoot(name));
    if (absent.length) toolchainGap = `no ${absent.join(' + ')} — ${INSTALL}`;
  }
  const missing = [...needed].filter((key) => capabilities[key] && !capabilities[key].value);
  for (const key of needed) {
    if (capabilities[key]?.value) env[key] = capabilities[key].value;
  }
  // Always offered, never required: a suite that can use Multer from the toolchain should, and one
  // that cannot simply ignores it. It is deliberately not part of `missing`.
  if (capabilities.OSHAL_CORE_DIR.value) env.OSHAL_CORE_DIR = capabilities.OSHAL_CORE_DIR.value;
  if (missing.includes('OSHAL_FRAMEWORK')) return { env, skipReason: legacyReason(step) };
  return { env, skipReason: missing.length ? capabilities[missing[0]].reason : toolchainGap };
}

/**
 * @description Turn the parsed workflow into the ordered list of checks to run locally.
 * @param {Array<object>} jobs The parsed jobs.
 * @param {Record<string,{value:string,reason:string}>} capabilities Locally resolved capabilities.
 * @returns {Array<object>} Checks in workflow order, each already marked runnable or skipped.
 */
function plan(jobs, capabilities) {
  const seen = new Set();
  const checks = [];
  for (const job of jobs) {
    for (const need of job.needs) {
      if (!seen.has(need)) throw new Error(`${WORKFLOW}: job ${job.id} needs ${need}, which is not declared earlier`);
    }
    seen.add(job.id);
    const required = [];
    for (const step of job.steps.filter((s) => s.run)) {
      const entry = classify(step, job.id);
      if (entry.kind === 'provision') { required.push(entry.capability); continue; }
      const { env, skipReason } = resolveStep(step, required, capabilities);
      checks.push({
        job: job.id,
        jobName: job.name,
        label: step.name || step.run,
        command: step.run,
        workingDirectory: step.workingDirectory,
        needs: job.needs,
        env,
        envKeys: step.env,
        services: SERVICE_ENV.filter((key) => step.env.includes(key))
          .map((key) => ({ key, value: step.envValues[key] })),
        skipReason,
      });
    }
  }
  return checks;
}

/** @description Show bounded failed-test diagnostics even when passing cases surround them. */
function failedTapEvidence(output) {
  const lines = output.split(/\r?\n/);
  const selected = [];
  for (let index = 0; index < lines.length && selected.length < 160; index += 1) {
    if (!/^\s*not ok \d+(?:\s+-|$)/.test(lines[index])) continue;
    const limit = Math.min(lines.length, index + 60, index + 160 - selected.length);
    for (let cursor = index; cursor < limit; cursor += 1) {
      selected.push(lines[cursor]);
      if (cursor > index && /^\s*\.\.\.\s*$/.test(lines[cursor])) break;
    }
  }
  return selected;
}

/**
 * @description Print what this run mirrors, the runtime, the toolchain and the plan.
 * @param {object} run The run: jobs, checks, capabilities, scope, counts, declared node versions.
 * @returns {void}
 */
function printHeader({ jobs, checks, capabilities, scope, counts, declared }) {
  const workflow = WORKFLOW.replace(ROOT, '.');
  console.log(scope.mode === 'full'
    ? `store-ci-local — ${checks.length} checks mirroring all ${jobs.length} store-ci jobs (${workflow})`
    : `store-ci-local — SCOPED: ${counts.runChecks} of ${checks.length} checks, in ${counts.run.length} of ${jobs.length} store-ci jobs (${workflow})`);
  console.log(`node ${process.versions.node} (store-ci declares ${[...new Set(declared)].sort().join(', ')})`);
  console.log(`toolchain ${TOOLCHAIN}${capabilities.OSHAL_ROOT.value ? '' : ` — ${INSTALL}`}`);
  const inherited = LEGACY_ENV.filter((key) => process.env[key]);
  if (inherited.length) {
    console.log(`ignoring inherited ${inherited.join(', ')}: no suite here resolves the old platform checkout`);
  }
  for (const line of planLines(scope, checks)) console.log(line);
}

/**
 * @description Run the checks this run selected, in workflow order, and grade each.
 * @param {object[]} checks The whole plan.
 * @param {boolean[]} runNow Whether each check runs in this process.
 * @param {object[]} places Each check's place (always, or a package's).
 * @returns {Promise<object[]>} The graded results of the checks that were selected.
 */
async function runChecks(checks, runNow, places) {
  const results = [];
  const failedJobs = new Set();
  for (const [index, check] of checks.entries()) {
    if (!runNow[index]) continue;
    const blockedBy = check.needs.find((need) => failedJobs.has(need));
    const where = check.workingDirectory ? `${check.workingDirectory}/` : '';
    const title = `${check.job} · ${where}${check.label}`.slice(0, 96);
    let outcome;
    const gap = blockedBy || check.skipReason ? '' : serviceGap(check.services);
    if (blockedBy) {
      outcome = { status: 'BLOCKED', detail: `store-ci gate '${blockedBy}' failed; this job would not have run`, seconds: 0 };
    } else if (check.skipReason) {
      outcome = { status: 'SKIPPED', detail: check.skipReason, reasons: [check.skipReason], seconds: 0 };
    } else if (gap) {
      outcome = { status: 'FAIL', detail: gap, seconds: 0, environment: true };
    } else {
      // Live feedback only on a terminal; piped into a log the carriage return would leave the
      // half-written progress line sitting beside the verdict it was meant to be overwritten by.
      if (process.stdout.isTTY) process.stdout.write(`${`  ..    ${title}`.padEnd(118)}\r`);
      outcome = await runCheck(check);
    }
    if (outcome.status === 'FAIL') failedJobs.add(check.job);
    results.push({ ...check, ...outcome, title, place: places[index].kind });
    const time = outcome.seconds ? ` (${outcome.seconds.toFixed(1)}s)` : '';
    const verdict = `${outcome.status.padEnd(8)}${title}${time}`;
    console.log(process.stdout.isTTY ? verdict.padEnd(118) : verdict);
    if (outcome.status !== 'PASS') console.log(`          ${outcome.detail}`);
  }
  return results;
}

/**
 * @description Print one failed check: its detail, the private evidence file, and bounded output.
 * @param {object} r The failed result.
 * @param {number} index Its position among the failures.
 * @param {string} failureLogDir Where full output is kept, or ''.
 * @returns {void}
 */
function printFailure(r, index, failureLogDir) {
  console.log(`  FAILED   ${r.title}\n           ${r.detail}`);
  if (failureLogDir) {
    const outputPath = join(failureLogDir, `check-${String(index + 1).padStart(3, '0')}.log`);
    writeFileSync(outputPath, r.output ?? '', { mode: 0o600, flag: 'wx' });
    console.log(`           Full failed-check output: ${outputPath}`);
  }
  const diagnostic = failedTapEvidence(r.output ?? '');
  if (diagnostic.length) {
    console.log('           Failed TAP diagnostics (bounded):');
    for (const line of diagnostic) console.log(`           ! ${line}`);
  }
  // Preserve both startup context and the final TAP summary alongside failed-test diagnostics.
  const lines = (r.output ?? '').split(/\r?\n/).filter(Boolean);
  for (const line of lines.slice(0, 12)) console.log(`           | ${line}`);
  if (lines.length > 24) {
    console.log(`           | … ${lines.length - 24} lines omitted …`);
    for (const line of lines.slice(-12)) console.log(`           | ${line}`);
  }
}

/**
 * @description Print the summary and everything that did not pass cleanly.
 * @param {object[]} results The graded results.
 * @param {string} failureLogDir Where full failed output is kept, or ''.
 * @returns {{failures:object[],skipped:object[],partial:object[]}} The results that decide the verdict.
 */
function printSummary(results, failureLogDir) {
  const failures = results.filter((r) => r.status === 'FAIL');
  const blocked = results.filter((r) => r.status === 'BLOCKED');
  const skipped = results.filter((r) => r.status === 'SKIPPED');
  const partial = results.filter((r) => r.status === 'PARTIAL');
  console.log('');
  console.log(`summary: ${results.filter((r) => r.status === 'PASS').length} passed, ${failures.length} failed, `
    + `${partial.length} partial, ${skipped.length} skipped, ${blocked.length} blocked`);
  for (const r of partial) console.log(`  PARTIAL  ${r.title}\n           ${r.detail}`);
  for (const r of skipped) console.log(`  SKIPPED  ${r.title}\n           ${r.detail}`);
  for (const r of blocked) console.log(`  BLOCKED  ${r.title}\n           ${r.detail}`);
  if (failures.length && failureLogDir) mkdirSync(failureLogDir, { mode: 0o700 });
  for (const [index, r] of failures.entries()) printFailure(r, index, failureLogDir);
  return { failures, skipped, partial };
}

/**
 * @description Print the verdict and return it with the line it ended on. A scoped run names itself on
 *   every one of these lines; the full-pass lines are reachable from a full run only.
 * @param {object} graded failures, skipped, partial and the required checks that did not run.
 * @param {{scoped:boolean,tail:string,rerun:string}} how Whether the run was scoped, its closing words, and the rerun note.
 * @returns {{verdict:string,summary:string}} 'failed', 'incomplete' or 'passed', and the last line.
 */
function conclude({ failures, skipped, partial, unrun }, { scoped, tail, rerun }) {
  const say = (line) => { console.log(line); return line.trim(); };
  if (failures.length) {
    return { verdict: 'failed', summary: say(scoped ? `\nstore-ci-local SCOPED FAILED — do not push. It was ${tail}` : '\nstore-ci-local FAILED — do not push.') };
  }
  // A skip is not a pass. The exit code is what a hook and a human reading `$?` act on, so a check
  // that did not run has to be visible THERE and not only in the text above it. `--allow-skips`
  // is the deliberate opt-out for a workstation that cannot supply a prerequisite.
  if (unrun.length && !ALLOW_SKIPS) {
    console.log(`\nstore-ci-local ${scoped ? 'SCOPED ' : ''}INCOMPLETE — ${unrun.length} required check(s) did not run or ran with skipped cases:`);
    for (const title of unrun) console.log(`  ${title}`);
    return { verdict: 'incomplete', summary: say(`Supply the prerequisite, or re-run with --allow-skips to accept them deliberately.${scoped ? ` It was ${tail}` : ''}`) };
  }
  const notRun = skipped.length + partial.length;
  const accepted = 'The skips above did NOT run; nothing here proves them.';
  const retired = `${notRun} check(s) above did not fully run because they test the retired platform or need a running engine; nothing here proves those.`;
  if (scoped) {
    if (unrun.length || notRun) console.log(`\n${unrun.length ? `Passed with --allow-skips. ${accepted}` : retired}`);
    return { verdict: 'passed', summary: say(`${unrun.length || notRun ? '' : '\n'}store-ci-local SCOPED PASSED${rerun} — ${tail}`) };
  }
  if (unrun.length) return { verdict: 'passed', summary: say(`\nstore-ci-local PASSED${rerun} with --allow-skips. ${accepted}`) };
  if (notRun) return { verdict: 'passed', summary: say(`\nstore-ci-local PASSED${rerun}. ${retired}`) };
  return { verdict: 'passed', summary: say(`\nstore-ci-local PASSED${rerun}.`) };
}

/**
 * @description Decide whether this is a rerun of a first run's failed jobs, and say so.
 * @param {object} scope The decided scope.
 * @param {object[]} checks The plan.
 * @param {string} plan This plan's key.
 * @param {string} tree This tree's fingerprint.
 * @returns {{jobs:string[],prior:object}|null} The accepted rerun, or null when the whole plan runs.
 */
function rerunOf(scope, checks, plan, tree) {
  const file = argument('--retry-from');
  if (!file) return null;
  const retry = acceptRetry(file, scope, plan, tree);
  if (retry.refused) {
    console.log(`retry: not used — ${retry.refused}; the whole ${scope.mode === 'full' ? 'suite' : 'scoped plan'} runs`);
    return null;
  }
  const again = rerunFlags(checks, scope.run, retry.jobs).filter(Boolean).length;
  console.log(`retry: rerunning the ${retry.jobs.length} job(s) that failed in the first run on this same tree (${retry.jobs.join(', ')}), `
    + `and the publish wall; the first run's other ${scope.run.filter(Boolean).length - again} check(s) passed and are not run again`);
  return retry;
}

/** @description Run the store-ci checks this change needs against the working tree and report one verdict. */
async function main() {
  const failureLogDir = process.env.STORE_CI_FAILURE_LOG_DIR || '';
  if (failureLogDir && !isAbsolute(failureLogDir)) throw new Error('STORE_CI_FAILURE_LOG_DIR must be an absolute fresh directory');
  if (unknownArgument()) throw new Error(`store-ci-local: unknown argument ${unknownArgument()} (known: ${[...FLAGS, ...VALUED].join(', ')})`);
  const started = Date.now();
  const jobs = parseJobs(readFileSync(WORKFLOW, 'utf8'));
  const declared = jobs.flatMap((job) => job.steps.map((s) => s.nodeVersion).filter(Boolean));
  const capabilities = resolveCapabilities();
  const checks = plan(jobs, capabilities);

  // The drift guard. Every job store-ci declares has to produce at least one local check: a job
  // that contributes none is a gate that quietly stopped existing the moment the trigger changed.
  const covered = new Set(checks.map((check) => check.job));
  const uncovered = jobs.filter((job) => !covered.has(job.id)).map((job) => job.id);
  if (uncovered.length) {
    throw new Error(`${WORKFLOW}: ${uncovered.length} job(s) produce no local check: ${uncovered.join(', ')}`);
  }

  const scope = decideScope(ROOT, checks, { full: FULL, base: argument('--base') || process.env.STORE_CI_SCOPE_BASE || '' });
  const counts = scopeCounts(checks, scope.run);
  const tree = treeFingerprint(ROOT);
  const planKey = `${scope.mode}:${checks.filter((_c, index) => scope.run[index]).map((check) => `${check.job}|${check.workingDirectory}|${check.command}`).join('\n')}`;
  const facts = { scope, counts, tree, head: headCommit(ROOT), plan: createHash('sha256').update(planKey).digest('hex') };
  const finish = (verdict, summary, more = {}) => {
    writeResult(process.env.STORE_CI_RESULT_FILE || '', buildResult({ ...facts, verdict, summary, seconds: (Date.now() - started) / 1000, ...more }));
    if (verdict !== 'passed' && verdict !== 'planned') process.exitCode = 1;
  };
  printHeader({ jobs, checks, capabilities, scope, counts, declared });
  if (PLAN_ONLY) { finish('planned', 'plan only: nothing ran'); return; }
  if (Number(process.versions.node.split('.')[0]) < Math.max(...declared.map(Number))) {
    const refusal = `REFUSED: store-ci runs some jobs on node ${Math.max(...declared.map(Number))}; this is node ${process.versions.node.split('.')[0]}. `
      + 'Running them on an older runtime would prove something the release does not.';
    console.error(refusal);
    finish('refused', refusal);
    return;
  }
  const retry = rerunOf(scope, checks, facts.plan, tree);
  console.log('');

  const runNow = retry ? rerunFlags(checks, scope.run, retry.jobs) : scope.run;
  const results = await runChecks(checks, runNow, scope.placement.places);
  const graded = printSummary(results, failureLogDir);
  // What the first run left unrun still counts on a rerun, for the jobs this rerun did not run again.
  const carried = retry ? (retry.prior.unrun ?? []).filter((title) => !retry.jobs.includes(title.split(' · ')[0])) : [];
  const unrun = [...carried, ...[...graded.skipped, ...graded.partial].filter((r) => !onlyNotRequired(r)).map((r) => r.title)];
  const { verdict, summary } = conclude({ ...graded, unrun }, {
    scoped: scope.mode === 'scoped',
    tail: scopedTail(scope, counts),
    rerun: retry ? ` on the rerun of ${retry.jobs.length} failed job(s)` : '',
  });
  finish(verdict, summary, { results, unrun, retry });
}

// A check leads its own process group, so the terminal's Ctrl-C reaches only this runner: pass the
// stop on, or the check would carry on as an orphan holding its fixture connections.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    if (running) stopCheck(running);
    process.exit(128 + ({ SIGHUP: 1, SIGINT: 2, SIGTERM: 15 })[signal]);
  });
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
