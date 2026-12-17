# Contributing to the store repo

## Propose a change

1. Open an [issue](https://github.com/emeraldcoastsystemsgroup/oswarm-apps/issues) that names the application, its version
   and what you expected, or open a pull request against `main`.
2. Keep a change inside one application folder. [NATIVE-APPLICATIONS.md](NATIVE-APPLICATIONS.md) describes the package
   contract, and `hello-oshal/` is the smallest complete example.
3. Use Node 24. Install the pinned tools once with `npm ci --prefix scripts/toolchain`, then run the tests of the
   application you changed, for example `node --test hello-oshal/tests/hello.test.js`. Some tests need Docker, Chromium
   or a running server and say so.

The applications are maintained in a private source repository and published here as reviewed snapshots. An accepted
change is applied there first and arrives in the next snapshot, so a pull request here is closed with a link to the
snapshot that carries it.

