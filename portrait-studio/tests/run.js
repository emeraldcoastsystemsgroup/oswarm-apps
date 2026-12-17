
'use strict';

async function main() {
  const suites = [
    ['catalog-invariants', require('./catalog-invariants.spec.js')],
    ['ops', require('./ops.spec.js')],
    ['capture', require('./capture.spec.js')],
    ['export-email', require('./export-email.spec.js')],
  ];
  let failed = 0;
  for (const [name, run] of suites) {
    try {
      const count = await run();
      console.log(`  ok    ${name} (${count} checks/groups)`);
    } catch (err) {
      failed++;
      console.error(`  FAIL  ${name}: ${err && err.message ? err.message : err}`);
    }
  }
  console.log(failed ? `\n${failed} suite(s) FAILED` : '\nall suites passed');
  process.exitCode = failed ? 1 : 0;
}

main();
