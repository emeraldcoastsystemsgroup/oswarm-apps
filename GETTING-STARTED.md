# Using the public application catalog

This repository supplies application packages for an existing oswarm server. To
install the server, start with the distribution's
[first-run guide](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/getting-started.md).
You do not need the private kernel source to browse or use public packages.

## Find a package

Browse the suite tables in [README.md](README.md#apps), then open the package folder.
Its `oshal-app.yaml` is the declaration of its version, interfaces, dependencies
and capabilities. Read its README for first-use setup, connections and limitations.

The [marketplace](marketplace.json) describes the catalog snapshot in this branch.
Your server may have a different reviewed snapshot. A package being present here
does not establish compatibility with every published server image.

## Install and assign access

1. Sign in to your server with an account that can manage applications.
2. Open **App Loader** and confirm its catalog source and commit.
3. Select a package and review its dependencies and readiness result.
4. Install it and resolve any missing required component named by the loader.
5. Assign the intended users the current application roles.
6. Open the app, configure its required connections, and try a small manual workflow.

Dependencies, user access, external service connections and an AI provider are
separate requirements. An installed package can still be blocked for a particular
person or workflow. See the full
[application guide](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/using-applications.md)
for examples and update/removal guidance.

## Check the result

Use a small document or record that you can inspect. Save and reopen it. Then try
the application's assistant with the record open and verify the change in the
application. A successful reply alone does not prove that a requested operation
finished or persisted.

The package's `tests/` folder and Test Lab declarations document the checks it
ships. A registration, a pending status and a passed run are different states;
use the reported result for your installed version.

## Update deliberately

Use App Loader to review a newer catalog commit and its package updates. Server,
catalog and Orbit versions change separately. Re-running the server installer does
not overwrite a non-empty staged catalog. Keep backups before important changes
and read dependency/removal impact before removing a package.

## Report a problem

Open an [issue](https://github.com/emeraldcoastsystemsgroup/oswarm-apps/issues) with
the package name, package version, catalog commit, server version, reproduction
steps and exact error. Include relevant redacted logs and the expected outcome.
Keep credentials and personal records out of the issue. For installation or general
workspace problems, use the
[distribution support guide](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md).

## Build a package

Use the [public authoring entry point](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/authoring.md),
the [example package](hello-oshal/), [native authoring guide](NATIVE-APPLICATIONS.md) and
[contribution requirements](CONTRIBUTING.md). Historical examples that name a
core checkout do not mean that checkout ships with the binary distribution.
