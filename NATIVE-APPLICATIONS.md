# Build an application for the native oswarm runtime

Use this guide with an identified published server image and public application
source. The private kernel source is not a prerequisite. A passing source test,
an installed package and a completed user workflow establish different things;
record the exact server image and catalog revision for your result.

## 1. Runtime and package contract

The server is a native executable. Application JavaScript runs in a separate,
sandboxed Node process through the package bridge. That bridge loads declared
factories and adapts their request/response interface. It does not mount an
Express router in the Rust kernel. Imports from the older core's `src/` are not
a public SDK; use documented host capabilities and package-owned code.

| Package part | What you declare and provide |
| --- | --- |
| Identity | Unique `name`, version, display name, purpose, scope and suite in `oshal-app.yaml`. |
| Interface | `ui.static` entries pointing to real pages, or an experience/group declaration. |
| HTTP routes | Package-relative JavaScript modules, exported factories and mount paths. |
| Assistant tools | Implemented handlers, bounded schemas and declared bot/tool contracts. |
| Access | An authorization catalog and current named roles where the application uses them. |
| Prerequisites | Required/optional applications, tools and connectors; platform capabilities in `uses`. |
| State | Declared storage/migrations and lasting file storage when required. |
| Verification | Package tests and a versioned Test Lab catalog. |

Keep modules, assets and tests inside the package. Do not embed credentials,
developer paths, private repository dependencies or host-specific commands.

## 2. Start from a public working example

```sh
git clone https://github.com/emeraldcoastsystemsgroup/oswarm-apps.git
cd oswarm-apps
```

Read [hello-oshal's manifest](hello-oshal/oshal-app.yaml),
[route](hello-oshal/routes/hello.js) and [tests](hello-oshal/tests/hello.test.js).
It serves a real page and JSON response, needs no model call and keeps no business
records. A copy needs its own identity everywhere the example names `hello-oshal`,
including route paths, labels, tests and source declarations.

The native catalog is initially private staging and requires GitHub read access
until its owner makes it public. Existing installer-selected `oshal-apps`
snapshots remain available under their original URLs and version identities.

Use Node 24. Provision the public catalog's pinned development toolchain and run
the example:

```sh
npm ci --prefix scripts/toolchain
node --test hello-oshal/tests/hello.test.js hello-oshal/tests/audience-view.test.cjs
```

Read each test's prerequisites when using another catalog revision. These local
HTTP/interface tests do not establish a successful server installation.

## 3. Route factories and responses

The existing example declares these bindings:

```yaml
routes:
  - module: routes/package-smoke.js
    factory: createPackageSmokeRoutes
    mountPath: /api/hello-oshal/_smoke
    auth: service
    requiresContext: true
    requiresAi: false
  - module: routes/hello.js
    factory: createHelloRoutes
    mountPath: /api/hello-oshal
    requiresAuth: false
    requiresContext: false
```

This is the example's actual contract. Its public status/page handler is
intentionally public; require authentication and the appropriate named role for
a business route. A service readiness route reads package metadata and must not
touch a person's records or call a provider.

Export the factory named by `factory`; return a handler or router. A handler sees
a path relative to `mountPath`: `/ping` becomes `/api/hello-oshal/ping` in the
browser. Send a suitable status and content type, finish the response or call
`next()` for an unmatched path, and keep async errors visible. Do not write
protocol messages to stdout or start another HTTP listener in a route.

If you use an Express feature, test it against the identified server bridge.
A local test with full Express does not establish support in the bridge's
compatible subset. A service call also needs a declared, implemented host port;
report an unavailable executor as unavailable.

## 4. Identity, state, tools and connections

**Identity and access.** Use the admitted principal and authorization context.
A body parameter, header or model-generated owner is not an identity. Test two
people: neither may read or change the other's records. Test missing roles,
changed source contracts and expired assignments before dispatch. Required
dependency installation does not grant a person's permission to use it.

**Storage.** Use the host's admitted data interfaces and declared schema/migrations.
SQL support is bounded: a `pool.query` interface does not imply arbitrary
PostgreSQL extensions or schema inspection. Start from a package with the same
storage pattern, then test actual reads and writes through the server. Keep
owner relationships between records and files and document export/removal.

**Files.** The package mount is read-only. Temporary files disappear with the
call's sandbox. When `lastingStorage` is declared, use the package data root the
runtime supplies. Do not write into the checkout or a home folder, and do not
accept a model-generated absolute path. Use supported artifact/file interfaces
for downloads and cross-application handoffs.

**Tools.** A declared tool needs a real handler and bounded schemas. Publish only
implemented tools or tools explicitly imported from a declared provider. Manual,
assistant and scheduled operations should use the same owned handlers. Check the
actual result; a success message is not a completion receipt.

**Connections and network.** Credentials belong to the platform's vault. Declare
the capability and allowed egress instead of placing a key in the package,
browser or model context. `fetch` and the HTTP port are mediated by the kernel;
an undeclared host is refused. Read the public
[egress contract](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/architecture/package-egress.md).

**Background work.** Calls have bounded lifetimes. Do not detach work or start
an unattended CLI. Use the supported scheduled-service, ticket or retained-run
contract. A schedule declaration is not evidence that it executed.

## 5. Install and reload on a disposable server

Create a separate installation with its own directory, Compose project, port,
database and volumes using the [public installer](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/installation.md).
Keep development data separate from an existing workspace. Record `/version`
and the image digest. The native loader reads a captured local catalog with a
nonsecret Git origin and a measured artifact; it does not run the legacy CLI.

1. Clone the public catalog or your HTTPS-origin fork. Add the package and
   commit its files. Keep credentials out of its origin URL.
2. In this disposable server's Compose override, bind the checkout read-only
   to `/opt/oshal/private-applications`, the default `OSHAL_APP_PRIVATE_DIR`.
   Keep its installer-staged public catalog. Public same-name packages take
   precedence, so give your example its own identity.
   The container runs as uid 10001: its mounted catalog directories must be
   traversable and its package files readable by that uid. Give read access
   only to this nonsecret source catalog; keep installation credentials private.
3. Recreate only the disposable kernel with that override. This exposes the
   test checkout to that test server; do not edit a production Compose project.
4. Open **App Loader** as its administrator. Inspect the available source and
   branch/commit, explicitly trust the intended source, review the package's
   preview and permission radius, and install that exact preview.
5. Assign the current roles to test users. Open the declared page, complete
   the smallest manual workflow and inspect the actual saved result.
6. Commit a change and use the loader's reload/update workflow. Inspect its
   source and artifact receipt. Changed bytes after preview need a fresh preview.

Newer servers can bind a checkout to its own `.git` origin and HEAD. For the
public 0.7.1 image exercised in this review, prepare explicit capture metadata
at the catalog root after committing the package. This uses the checkout's own
nonsecret HTTPS origin, branch and full commit, with no private source access:

```sh
python3 - <<'PY'
import json, pathlib, subprocess
def git(*args):
    return subprocess.check_output(['git', *args], text=True).strip()
capture = dict(version=1, origin=git('remote', 'get-url', 'origin'),
               reference=git('branch', '--show-current') or 'HEAD',
               commit=git('rev-parse', 'HEAD'),
               provenance='reconstructed-from-origin')
pathlib.Path('native-source-origin.json').write_text(json.dumps(capture)+'\n')
PY
```

Regenerate it after committing a package change. An exported archive must carry
accurate metadata from its actual source checkout; do not invent a commit or
reuse metadata from different bytes. If the loader reports an unbound source,
repair the capture rather than bypassing trust.

Read-only probes include `GET /packages` and
`GET /api/swarm/registries/available`. Registry preview is read-only; installation
and trust changes require the original administrator's current confirmation.
Prefer the loader UI, which carries that confirmation and measured radius.
Check the [published compatibility evidence](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/releases-and-compatibility.md)
for the image actually exercised. Newer contracts are not retroactive on an older image.

For a complete public-only executable example, clone the distribution and run
`python3 scripts/test-native-package-release.py` with Docker Compose, Git and
Python 3 on Linux. It creates its own installation and renamed example, confirms
the source and install, exercises the actual page/API, checks anonymous refusal
and reload, and removes only its own containers and volumes. It writes a
nonsecret `native-package-release.json` receipt in the current directory.

## 6. Dependencies, access and lifecycle

Declare required and optional dependencies in the YAML. Required bot owners must
be application dependencies; imported tools must remain publicly exported by
their active provider. Composite roles explicitly map their required components.
Read the [dependency reference](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/reference/application-dependencies.md).

Test missing required and optional components, provider export changes on reload,
reactivation and removal impact. Deactivation/unloading and data deletion are
different operations. Verify keep-data uninstall and any supported export/delete
path with disposable records. A runtime refusal must leave state consistent.

## 7. Engines and shared resources

Read the package's actual engine and capability declarations before choosing a
compute design. An `engine` directory alone grants no Docker or host authority.
For packages shipping the separate-container pattern, use the maintained
[engine-container rules and precedent table](BUILDING-EXTENSIONS.md#7-a-package-that-needs-its-own-engine-container).
Managed engine paths require their corresponding server capabilities and must
be separately qualified. Do not label a route-only check as engine acceptance.

## 8. Tests, publication and user documentation

Register behavior in `tests/test-lab.yaml` and declare that catalog in the
manifest. Test success, invalid input, permission, foreign ownership, cancellation
and confirmation where applicable. Readiness checks metadata; integration tests
cross a real boundary; user workflow checks establish their named end result.

Run [CONTRIBUTING.md](CONTRIBUTING.md)'s required gate and use the normal
source-side review, publication and audit process. Public snapshots can have
pending audits. Do not label them passed without the named evidence, and do not
use a private source commit as a public artifact identity.

Write a product README for users: purpose, a concrete first workflow, connections,
resources, exact roles, saved data, exports/removal, limitations and tested
server/catalog versions. Keep historical design notes and operator-specific
setup separate. [BUILDING-EXTENSIONS.md](BUILDING-EXTENSIONS.md) retains older
source-kernel reference material under an explicit historical label.
