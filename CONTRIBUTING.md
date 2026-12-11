# Contributing to the store repo

## Maintained source and public catalog

Applications are developed in a private source repository. `oswarm-apps` is its
public native export, with its own sanitized snapshot history. Open issues or
propose patches in the catalog. Maintainers bring accepted changes into the
private source before exporting again. A change made
only in the exported copy can be replaced by the next snapshot.

Maintainers work on a source branch, run the unchanged required gate, push, review
and merge through the source PR path, then use `scripts/publish-store.sh` to cut
from merged `origin/main`. Publication runs as a local scheduled host job, with
GitHub Actions disabled. Never push private source history into the catalog
repository or change repository visibility to publish a catalog. The publisher's
sanitization, commercial-package refusal and secret/identifier scans remain
mandatory. Internal captures, generated documents and unreviewed binary/data
assets are also refused or excluded by the native export policy. See the
[Git and catalog strategy](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/git-and-catalog-strategy.md).

The gate instructions below describe the maintained source's delivery process.
Its complete maintainer validation can require explicit private shared-UI fixture
exports; that is separate from authoring or running an application on a public
binary server. External authors can begin with [NATIVE-APPLICATIONS.md](NATIVE-APPLICATIONS.md),
the public example's source tests and the distribution's disposable acceptance
test. Do not waive a missing prerequisite and report it as a passed check.

## Turn the gate on — once per clone

```bash
git config core.hooksPath .githooks
```

**Nothing is enforced until you run that.** Git only runs hooks from a path the clone has been told
to use, and this is not set by default. `.githooks/pre-push` is the **only gate this repository
has**: GitHub Actions is switched off for this private repository (owner, 2026-12-03: nothing GitHub
charges for), there is no root `package.json`, and required status checks are not available on this
plan. `scripts/store-push.sh` sets the same line itself before it pushes. One command, once, per clone.

**Never push or commit with `--no-verify`.** It skips every hook, and with Actions off nothing else
checks the change.

## A commit never puts a file back to an older version by accident

The same setting turns on `.githooks/commit-msg`, the revert guard. It refuses a commit or a merge
that puts a file back to an **older committed version of itself**. A checkout that fell behind
`main` produces exactly that: it keeps older copies of files, and they look like local edits. The
refusal names each path, the commit that version came from and the commit that replaced it.

- Keep the newer file: `git restore --source=HEAD --staged --worktree -- <path>`, or leave it out of
  the commit with `git restore --staged -- <path>`. In a merge, `git checkout HEAD -- <path>` keeps
  this branch's file; `git merge --abort` abandons the merge.
- Go back on purpose: put `[allow-revert]` in the commit message, or run once with
  `OSHAL_ALLOW_REVERT=1 git commit ...`. `git revert`'s own `Revert "..."` messages pass as they are.
- New files, deletions, renames and mode-only changes are never refused.
- `--no-verify` would skip this hook with the others; it is never used (see above).

`node --test scripts/revert-guard.test.mjs` proves it with real git in a throwaway repository.

## Land a branch with one command

Commit only the paths you own (`git add <paths> && git commit -m "..." -- <paths>`) on a branch, then:

```bash
bash scripts/store-push.sh "<pull request title>" "<pull request body>"
```

It refuses to run on `main`, sets `core.hooksPath .githooks`, asks the gate for its plan, and starts
only the test services that plan names and that are down (`scripts/store-gate-services.sh`: the
Operations PostgreSQL and OpenSearch, Career's disposable PostgreSQL), exporting their settings.
It then pushes, so `.githooks/pre-push` runs the scoped gate. When that push fails it pushes once more
with `STORE_CI_RETRY_FROM`, which reruns only the jobs that failed. On a pass it opens the pull request
if none is open and merges it with `gh pr merge --merge --admin`. On exit it stops only the services
it started.

- `OSHAL_STORE_CI_FULL=1 bash scripts/store-push.sh ...` runs every store-ci job instead of the scoped
  set.
- **`STORE_CI_KERNEL_PLATFORM`** must name a read-only export of the kernel's `platform` folder at the
  commit Production runs (it must hold `src/shared/ui`). The browser guards that render the kernel's
  shared UI (every step in `.github/workflows/store-ci.yml` that names `OSHAL_KERNEL_PLATFORM`, among
  them the Vids, Travel and Aero Lab guards and the Create concierge guard) get it as
  `OSHAL_KERNEL_PLATFORM`. The gate never searches for it; without it those steps are `SKIPPED`,
  which fails the push (`kernelPlatform()` in `scripts/store-ci-local.mjs`).
- **A version raise changes four places in the same commit:** the `version:` in the package's
  `oshal-app.yaml`, its entry in `marketplace.json`, `version` in `audits/<app>.json` (whose
  `sourceSha` must also equal the entry's `audit.sourceSha`), and the README apps table, regenerated
  with `node scripts/gen-readme-apps-table.mjs`. `scripts/check-catalog.mjs` (the `catalog-parity`
  job, which runs on every push) refuses any of them out of step; the installer refuses a package
  whose audit record does not match its catalog version.

## Run the CI locally before you push

```bash
bash scripts/store-ci-local.sh
```

`.githooks/pre-push` runs this for you. Run it by hand whenever you want the answer sooner.

### Scoped by default, the whole suite on a schedule

A push does not run every package's suites. The gate (`scripts/store-ci-scope.mjs` decides) runs:

- **always**: the publish wall (attribution and house identifiers, the public snapshot cut) and every
  structural rule: the jobs in `ALWAYS_JOBS` (test discovery, catalog parity with its mutation tests,
  role-template coverage, concierge coverage, dependency declarations and group concierge, service
  activations, engine container pattern, forced row security, app scopes, test catalogs, store bots,
  Home summaries, the ADR-160 contracts, this gate's own contracts), and any step a package job runs
  from the root through a `scripts/` check (repository separation, for example);
- **the changed packages**: every job with a step inside a package folder the change touches (measured
  from the merge base with `origin/main` to the working tree, uncommitted and untracked files
  included). A catalog or audit change counts for the package its entry names;
- **what they reach**: packages that require a changed package (through the whole chain), packages
  that optionally use it (one hop), and packages whose tests read it by path (one hop).

**Anything it cannot place runs everything**: a change under `scripts/`, `.github/` or `.githooks/`, a
root file other than `marketplace.json` and Markdown, a folder that is not a package, an unreadable
dependency declaration, no `origin/main`, or a store-ci job that is neither in a package folder nor in
`ALWAYS_JOBS`. It may run more than it had to, never less.

Before it starts it prints what runs and what it leaves to the scheduled run. **Its last line says
`SCOPED`** with the counts. For career-hunter 1.61.3 (`a4e560cd`, measured 2026-11-14) it was
`store-ci-local SCOPED PASSED — scoped, not the full suite: 21 of 61 jobs run (74 of 139 checks), 40 left to the scheduled full run; changed packages: career-hunter.`,
in 192 s of gate time against about 656 s of check time for the whole suite.
`store-ci-local PASSED.` is printed by a full run only. The hook's own last line repeats the mode:
`✓ store CI gate passed (scoped: 21 of 61 jobs, 74 of 139 checks; 40 jobs left to the scheduled full run)`
or `✓ store CI gate passed (full suite: 139 of 139 checks)`.

```bash
bash scripts/store-ci-local.sh --plan            # print the plan, run nothing
bash scripts/store-ci-local.sh --full            # every job, whatever changed
bash scripts/store-ci-local.sh --base <commit>   # measure the change from another commit
OSHAL_STORE_CI_FULL=1 git push ...               # the hook runs every job
OSHAL_STORE_CI_FULL=1 bash scripts/store-push.sh "<title>" "<body>"
```

`scripts/store-push.sh` asks for the plan first and starts only the test services it names. When the
first push fails it tries once more with `STORE_CI_RETRY_FROM`, which reruns only the jobs that failed,
plus the publish wall, and only when the tree is unchanged and every failure was a package suite that
ran and went red. A structural failure, a missing service or a changed tree runs the whole plan again.
The hook still reads `OSHAL_STORE_CI_LOCAL=0`, which skips the store CI gate; it is never set for a
push, because a push that skips the gate lands unchecked.

The browser download check runs in every scope. Fetch `origin/main` before running the gate. It rejects
new package download controls that save through a Blob or object URL, a path that can silently lose the
file in the cockpit. Use the normal signed-in transfer and verify that a file actually arrives.
Remove the exact fixed occurrence from `scripts/browser-download-baseline.json` in the same change.
The check compares paths and expressions with `origin/main` and rejects additions or entries with no
matching code. The separate exception file records reviewed browser behavior and its evidence.
The native export pins these JSON files by SHA-256 in `scripts/security/native-catalog-assets.json`.
Refresh the exact digest when a reviewed inventory or allowance file changes.
Preview-only object URLs and ordinary protected attachments are outside the check.

### The scheduled full run

`bash scripts/store-full-run.sh` runs every store-ci job on a clean checkout of `origin/main` (it
fetches first; your working tree is never tested), under `flock /tmp/oshal-coordination-heavy.lock`,
starts every test service, reruns failed package jobs once, and exits non-zero when the suite is red.
It writes `~/.local/state/oshal-store-gate/full-runs/<UTC stamp>-<commit>.json` (the gate's result:
verdict, every failed test, the first run's failures) beside the `.log`, and copies the newest to
`latest.json`. Exit 75 means the lock stayed busy for four hours and nothing ran.

The systemd user units are in `scripts/systemd/` (daily at 09:30 UTC). To install, once, on the gate
machine:

```bash
git clone https://github.com/emeraldcoastsystemsgroup/oswarm-apps.git ~/oshal-work/store-full-run
git -C ~/oshal-work/store-full-run config core.hooksPath .githooks
mkdir -p ~/.config/oshal-store-gate ~/.config/systemd/user
cp ~/oshal-work/store-full-run/scripts/systemd/full-run.env.example ~/.config/oshal-store-gate/full-run.env
#   edit full-run.env: USER, and the core-<sha8> / kernel-platform-<sha8> exports a push uses
ln -sf ~/oshal-work/store-full-run/scripts/systemd/oshal-store-full-run.service ~/.config/systemd/user/
ln -sf ~/oshal-work/store-full-run/scripts/systemd/oshal-store-full-run.timer ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now oshal-store-full-run.timer
systemctl --user list-timers oshal-store-full-run.timer      # the next run
systemctl --user start oshal-store-full-run.service          # one run now
journalctl --user -u oshal-store-full-run.service -n 20      # its last lines
```

The run uses that clone's `scripts/store-full-run.sh` as committed there; `git -C ~/oshal-work/store-full-run pull --ff-only`
picks up a newer one (the run itself always tests `origin/main`).

**This is the gate.** Standing rule (owner, 2026-12-03): nothing GitHub charges for. This
repository is private, so a run on GitHub's runners is billed; GitHub Actions is switched off for it
(`gh api repos/<owner>/oswarm-apps/actions/permissions` answers `"enabled":false`). Never start
a GitHub Actions run (`gh workflow run`, the Actions page) and never add a `push`, `pull_request` or
`schedule` trigger. The files under `.github/workflows/` cannot run; they stay because the local gate
reads them. Build and test here; GitHub receives the branch, the pull request and the merge.

The script runs the **checks `.github/workflows/store-ci.yml` declares, in the same order**, against
your working tree. It needs no cloud and no secrets.

It does not restate the workflow — it **parses** `.github/workflows/store-ci.yml` and derives the
command, working directory and glob for every job. Three properties follow, and they are the reason
to trust it:

- **It cannot silently drift.** A job, command or glob it has no policy for is a hard refusal, not a
  quiet skip. If you add a job to `store-ci.yml`, the script stops until you map it.
- **It reproduces the `needs:` gate.** `test-discovery` and `catalog-parity` gate every package job.
  When one of them fails, the package checks report **BLOCKED** — they are never reported green just
  because they did not run.
- **It never re-types a glob.** The house contract is **one glob per package** (`tests/*.test.js`
  matches zero files in a `.cjs` or `.mjs` package, and `node --test` would then exit 0 having run
  nothing). The globs come from the workflow, the first check to run is
  `scripts/security/check-store-test-discovery.mjs` which proves each one resolves to a non-empty
  file set, and any suite whose TAP summary shows **zero tests** is failed outright.

### Reading the verdicts

| verdict | meaning | exit code |
|---|---|---|
| `PASS` | ran, everything green | 0 |
| `PARTIAL` | ran and passed, but the suite **skipped** cases — the reason is printed | **non-zero** |
| `SKIPPED` | **did not run**: a prerequisite is missing | **non-zero** |
| `BLOCKED` | a `needs:` gate failed, so the job's checks did not run | non-zero |
| `FAIL` | red. Do not push | non-zero |

**A skip is not a pass, and the exit code says so.** A hook and a human both read `$?`, not the
prose above it. Two kinds never block and are always printed: `LEGACY` checks, which test the retired
TypeScript platform, and the live Embodied suites, which need a running engine. Those prove nothing on
this gate. `bash scripts/store-push.sh "<title>" "<body>"` starts the test services the plan needs;
the toolchain below and `STORE_CI_KERNEL_PLATFORM` are yours to supply. Any other skip is a missing
prerequisite: supply it and run again.

`--allow-skips` (and `OSHAL_STORE_CI_ALLOW_SKIPS=1`, which makes the hook pass it) exits 0 while
still naming everything that did not run. It is for reading a by-hand run on a machine that lacks a
prerequisite, never for a push; `scripts/store-push.sh` does not use it.
`scripts/store-ci-local.test.mjs` pins both halves of this contract.

Failed TAP assertions are printed even when they occur in the middle of a long suite. To retain
complete failed-check output, set `STORE_CI_FAILURE_LOG_DIR` to an absolute directory whose parent
exists and which does not exist yet. On Linux the gate creates it with mode 0700 and writes mode
0600 files; an existing directory is refused so earlier evidence cannot be overwritten. The flag
only retains evidence and never changes a verdict or accepts a skip.

### Prerequisites, and what you lose without them

- **The gate's own toolchain** — `scripts/toolchain` pins TypeScript, Vitest, Playwright, Express,
  Multer, pg, better-sqlite3 and js-yaml in its own `package.json` + `package-lock.json`
  (`node_modules` is gitignored). Install it once, plus Chromium for the browser contracts:

  ```bash
  npm ci --prefix scripts/toolchain
  node scripts/toolchain/node_modules/playwright/cli.js install chromium
  ```

  Without it the checks that need it (`little-monsters`, `career-hunter`, `kalshi`, the
  trading-gate self-test, `futures-research`, the intelligent-sports guard) report `SKIPPED`, never
  `PASS` — including the **little-monsters security suite**. `STORE_CI_TOOLCHAIN` may name another
  directory whose `node_modules` holds the same set. With Multer installed the two real-Multer
  resume cases run too.
- **No old-platform checkout.** The gate never resolves the old TypeScript platform (`oshal/src`), and
  it drops an inherited `OSHAL_ROOT`, `OSHAL_FRAMEWORK`, `OSHAL_CORE_DIR`, `OSHAL_CORE_ROOT`,
  `KALSHI_BROWSER_DEPS`, `CAREER_LOADER_NODE_PATH` or `NODE_PATH` before any suite runs. A check
  that needs that platform's *source* — its test-catalog, app-scope and dependency loaders, the
  trading specs' `@/` tree, the Presentations renderer, the fantasy-leagues skill, the experience
  role-closure cases — reports `SKIPPED` with a `LEGACY:` reason naming what it needs.
- **Career engine Python pins** — activate an isolated venv installed from the package's exact
  requirements. The contracts execute `python`; a machine with only `python3`, or an interpreter
  without those dependencies, cannot run them. The local gate verifies the installed versions:

  ```bash
  python3 -m venv /tmp/career-contract-venv
  source /tmp/career-contract-venv/bin/activate
  python -m pip install -r career-hunter/engine/requirements.txt
  ```

  Keep this environment separate from the deployed engine and use only disposable fixture data.
- **Presentations framework and Chromium** — the guide/artifact contracts compile the old platform's
  renderer source, so on this gate the whole Presentations job is a `LEGACY` skip.
- **A disposable PostgreSQL** for the Career storage contract (`CAREER_TEST_POSTGRES_ADMIN_URL`).
  `scripts/store-push.sh` starts one when the plan needs it (container `store-career-postgres`,
  `pgvector/pgvector:pg16` on `127.0.0.1:55469`) and exports the URL. To run the gate by hand, spin up
  a throwaway on a port outside the live range 55432–55438:

  ```bash
  docker run -d --rm --name career-contract-pg -p 55460:5432 \
    -e POSTGRES_PASSWORD=career-contract-ci pgvector/pgvector:pg16
  export CAREER_TEST_POSTGRES_ADMIN_URL=postgresql://postgres:career-contract-ci@127.0.0.1:55460/postgres
  # when you are done:  docker rm -f career-contract-pg
  ```

  **Never point that variable at `oshal-local-db`** (`:55433`) or any database you care about — the
  contract creates and drops databases.

### Operations detection fixtures

The Operations suite requires two explicit disposable services: PostgreSQL on `127.0.0.1:35689`
(`OSHAL_TEST_POSTGRES`) and OpenSearch on `http://127.0.0.1:35690` (`OSHAL_TEST_SEARCH`). It
creates and drops test databases and owner-specific rule indexes. Never use an application database
or production search cluster. `scripts/store-push.sh` starts both when the plan needs them
(`scripts/store-gate-services.sh` creates the OpenSearch 3.3.2 container `operations-contract-search`
when it is missing). The local ARM64 deployment and test-service boundaries are documented in
[the engine guide](intelligent-operations/engine/README.md).
The tests fail if either prerequisite is absent rather than substituting synthetic search results.

### Every skip is a real loss

No cloud run exists to cover what this gate skips: a check this gate does not run is not run
anywhere. The skips that never block are the `LEGACY:` checks and the live Embodied suites
(`EMBODIED_PYTHON` / `EMBODIED_ENGINE_ADDR`); Career's symlink cases are `catch (EPERM/EACCES)`
clauses, so they run on Linux and skip only on Windows.

## Work identifies the LANE, never a model

Standing operator directive: **no model attribution anywhere** — not in a file, not in a commit
message, not in a PR body, not in a `COLLABORATE.md` entry. Identify the lane doing the work
(`LANE B`, `@game-show-backlog`, `trading lane`), never the model running it.

Two gates enforce it here. Both fail closed.

| where | what it reads | what it refuses |
|---|---|---|
| `.githooks/pre-push` | the commit messages **this push publishes** | a `*-by:` trailer naming the vendor or the model, the vendor no-reply address, a "generated with" tool footer |
| the tree guard (`scripts/check-no-model-attribution.test.mjs`), run by `.githooks/pre-push` and by the gate's `attribution` job on every push | every tracked text file | the shapes above, plus a Change Log AUTHOR column naming a model, plus a `COLLABORATE.md` entry whose byline names one |

### Turn the hook on — once per clone

```bash
git config core.hooksPath .githooks
```

The hook is not automatic: git only runs hooks from a path the clone has been told to use. Without
this line you have no push-time gate at all.

### What is *not* attribution

The guard matches the **shape** of an attribution, never the bare identifier, because the identifier
is legitimate product vocabulary throughout this repo and gating on it would flag correct content
until somebody switched the gate off:

- `claude-code` is a real `harnessType` in this product, and packages declare it in manifests and personas.
- `ANTHROPIC_API_KEY` / `CLAUDE_CODE_MODEL` are real environment variables.
- `CLAUDE.md` is a filename.
- `claude-sonnet-4-6`, `claude-haiku-4-5-20251001` are real model ids in persona YAML.
- `Co-authored-by: oshal maintainers <maintainer@emeraldcoastsystemsgroup.com>` is the sanctioned
  house identity and names no model.
- `career-hunter/engine/jobhunter/data/us_cities.tsv` carries the real towns of **Claude, Texas** and
  **Haiku, Hawaii**.

Every one of those has a green regression case in `scripts/check-no-model-attribution.test.mjs`. If
the guard ever flags one of them, fix the rule's shape — never delete the green case.

### The tree was cleaned in the same change — keep it that way

The guard did not land on a clean repo. When it was written, `origin/main` carried **165 attributed
lines in 5 files**: 161 `COLLABORATE.md` entry bylines naming a model (`## claude-opus-5 …`,
`[…] Claude Fable 5.1 (session …)`, `@handle (Claude Fable)`, `LANE D (Claude Opus 5)`) and four
Change Log AUTHOR cells reading `| Claude Opus |` (`brand-graphics/tools/oshal-brand.js`,
`little-monsters/tests/unit/education-serve-file.spec.ts`, `vids/routes/vids-routes.js`,
`vids/src-routes/vids-routes.ts`).

All 165 were corrected in the same change that added the guard, so the job lands **green**. The
bylines keep their lane, their session id and their topic and lose only the model name; the four
AUTHOR cells read `maintainer@emeraldcoastsystemsgroup.com`. Nothing was exempted and no pattern
was narrowed — a gate that is red from the day it lands trains everyone to ignore red, and a gate
narrowed to the files that tripped it is what `CLAUDE.md` forbids: *"never 'fix' a hit by narrowing
a pattern to the file that tripped it. Gate on the identifier, not on where it has appeared."*

So when this job goes red, your change introduced the line. **Do not add an exemption, an allowlist,
or a `continue-on-error`.** Rewrite the byline to name your lane, or set the AUTHOR cell to
`maintainer@emeraldcoastsystemsgroup.com`.

Because the tree is clean, `.githooks/pre-push` runs the tree spec too (`SCAN_TREE` defaults to 1),
so a push is refused before the store gate starts. The hook still reads
`OSHAL_ATTRIBUTION_SCAN_TREE=0`; it is never set to get a change past the guard.

The commit-message half of the hook is scoped to the commits a push publishes, so history the
remote already holds is out of scope and nobody is blocked from working.
