# Intelligent Career

One front door for the job search. Intelligent Career is an **application group**
(ADR-141):
a manifest with no code that binds three installed applications into one toolbar and
gives them a shared setup page.

Version **1.1.2** keeps **Career Settings** and **Companies** (job sources) together in
the visible **Configuration** toolbar band. Both entries borrow the existing Career
Hunter surfaces; their existing access checks still apply.

Career Hunter 1.28.0 also declares the existing **Open jobs search** page as an
actual native experience. It opens through `/api/ui/experiences/career-hunter/open`
with its map, search criteria and remembered searches intact. The Intelligent
Career group remains the three-member front door and setup page. It adds no new
role, permission or required application.

The group follows the portal's selected palette by default. Career Hunter 1.20.0 gives its
thirteen existing screens a common token-based presentation, while member applications keep
their own layouts and workflows. Cockpit Settings can optionally enable **Application colors**
to use the group's declared Daylight default; choosing a portal palette explicitly returns to
shared colors. This group adds no separate theme preference, CSS renderer or screen replacement.
Version **1.0.1** also borrows Recruiters, Approvals and Insights so the Career
group retains the six existing Career destinations when top workspace navigation
replaces their repeated global sidebar entries. Member routes, permissions and
their original setup destinations remain available. See the member's
[appearance and fixture boundaries](../career-hunter/README.md#shared-appearance-1200).

| Member | What it brings |
|---|---|
| `career-hunter` | Home, Goals, Find jobs, My jobs, Interviews, Submission activity, Recruiters, Job market, My résumé, Work history, Other experience, Improve my résumé, Download my data, LinkedIn profile, Settings, Companies and source health |
| `portrait-studio` | the profile picture |
| `social` | LinkedIn Assistant and the optional Social Workspace with its own account flows |

## How the toolbar is built

Every tile is **borrowed by reference** from a member, by app and surface name. The
kernel copies the member's label, icon and URL when the group activates and again
every time the ribbon is synthesised, so a member that moves a surface is followed,
and a member that drops one fails this group with both names instead of leaving a
dead tile. Nothing in `oshal-app.yaml` is a copied URL.

## The setup page

The group's first tile is **Setup**, rendered by the kernel from the member readiness steps in
the manifest:

1. Upload your resume
2. Take or upload a profile picture
3. Pick the articles you want to comment on
4. Review your resume story by story
5. Add performance reports and other documents

Each step asks a `readiness:` probe the member declares over its own store, in the
signed-in user's session. A step is done only when the member answers `true`; an
error or a missing answer shows as "can't check", never as done. **Fix** opens the
member surface inside the same ribbon.

Step 4 is the review itself: **Improve my résumé** (called Strengthen before Career 1.55.0) walks your roles one at a time, asks
about the role still missing a story using that role's own resume bullet, and keeps
your answer against the bullet it supports. Tailored resumes and covers then cite
the story as evidence instead of restating the bullet. The step reports how many of
your roles carry a story, so it is done only when every job title has one.

## Install

Career **Settings → Accounts** shows saved Gmail authorization separately from the dated
result of Career's last mailbox check. Connect or reconnect there through the native sign-in
window; connecting does not start a mailbox check or send mail. Career's email monitor requires
the Gmail mailbox to match the résumé's submission email. LinkedIn profile updates use your
signed-in browser. Optional Social account flows remain in the Social Workspace when it is
available to your role; Facebook is not a Career setup requirement.

Installing the group resolves all three members (npm-style, fail-closed). A group
activates only while every member is active — after installation, open:

```text
/cockpit/?app=intelligent-career
```

A deployment that maps a hostname to it (`HOST_APP_MAP=career.oshal.ai=intelligent-career`)
lands the subdomain on the group instead of on one member app.

## Navigation contract checks

From the public store checkout, run `node --test intelligent-career/tests/toolbar.test.cjs`
and `node --test intelligent-career/tests/career-ribbon-browser.test.cjs` (both registered in
`tests/test-lab.yaml`). The unit suite reads the actual group and member manifests, verifies
zero executable directories on disk, `audits/intelligent-career.json` and `marketplace.json`
version parity, active member status, safe same-origin surface/readiness paths, member
`authorization.yaml` `<= 256` HTTP binding cap with zero ambiguous collisions, and exact
connector allow-list parity using `js-yaml` from `STORE_CI_TOOLCHAIN`, `scripts/toolchain`, or
`OSHAL_CORE_ROOT`. The browser suite synthesizes the front-door ribbon and Setup checklist in
headless Chromium at `1440x900` desktop and `412x915` phone widths to verify default Home open,
band filter chips, filtered-empty Clear recovery, `Escape` mobile drawer focus restore, skip-link
landmark navigation, fail-closed readiness rendering (including non-boolean and HTTP 503 probes),
inert XSS handling, `private, no-store` / `nosniff` response headers, `>= 44px` touch targets,
`>= 16px` mobile inputs, and zero horizontal overflow.

The core regression `tests/unit/career-group-navigation.spec.ts` uses the real group
resolver and `SwarmAppService` with an in-memory repository. Run it from core with
`npx vitest run tests/unit/career-group-navigation.spec.ts`; `OSHAL_PUBLIC_STORE_ROOT`
may select this public store checkout. It tests current member URLs, missing and
inactive members, preserved setup and absence of storage writes. These explicit
member/source fixtures are prerequisites; they are not installed business acceptance.
A standalone core checkout explicitly skips this suite when the default sibling
fixtures are absent; an invalid explicit `OSHAL_PUBLIC_STORE_ROOT` fails. The core
Lab scenario `cockpit-workspace-navigation` links this suite and the group guards. The group retains its
no-code manifest contract and declares no package runner or capability exception.

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **32 / 128 (declared)**.

No model in the loop (T0): every feature of this application is deterministic code.
<!-- oshal-rating:end -->
