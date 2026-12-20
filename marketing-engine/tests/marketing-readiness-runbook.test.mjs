import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PKG_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const RUNBOOK_PATH = join(PKG_DIR, 'docs', 'RUNBOOK.md');
const TEST_LAB_PATH = join(PKG_DIR, 'tests', 'test-lab.yaml');
const SURFACE_PATH = join(PKG_DIR, 'tools', 'marketing-engine.html');

function listStandaloneTestFiles() {
  return readdirSync(join(PKG_DIR, 'tests'), { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .filter((name) => /\.(test|browser)\.(mjs|cjs|js)$/.test(name) || name.endsWith('-browser.mjs'))
    .sort();
}

test('docs/RUNBOOK.md covers emergency disarm and every phase P0 through P6 with zero home-path leaks', () => {
  const runbook = readFileSync(RUNBOOK_PATH, 'utf8');
  const requiredSections = [
    /## Emergency Instant Disarm/i,
    /## P0 —/,
    /## P1 —/,
    /## P2 —/,
    /## P3 —/,
    /## P4 —/,
    /## P5 —/,
    /## P6 —/,
    /## Test Lab/i,
  ];
  for (const pattern of requiredSections) {
    assert.match(runbook, pattern, `RUNBOOK.md must include ${pattern}`);
  }
  const requiredControls = [
    /SPF/, /DKIM/, /DMARC/,
    /MARKETING_EMAIL_FROM/,
    /daily_cap:\s*0|cap `0`|cap of 0/i,
    /RFC 8058/,
    /\/api\/marketing\/deliveries\/email-webhook/,
    /\/api\/marketing\/campaigns\/:id\/finance-project/,
    /standing_authorization/,
    /10DLC/,
    /X-Twilio-Signature/,
    /\/api\/marketing\/attribution\/roi\.csv/,
    /\/api\/marketing\/ads\/proposals\/:proposalId\/apply/,
  ];
  for (const control of requiredControls) {
    assert.match(runbook, control, `RUNBOOK.md must document ${control}`);
  }
  assert.doesNotMatch(runbook, /\/home\/[a-z0-9_-]+\//i, 'RUNBOOK.md must never embed local home paths');
});

test('100% of standalone test suites in marketing-engine/tests/ are registered in tests/test-lab.yaml', () => {
  const catalog = readFileSync(TEST_LAB_PATH, 'utf8');
  const files = listStandaloneTestFiles();
  assert.ok(files.length >= 40, `expected at least 40 standalone tests, found ${files.length}`);
  const missing = files.filter((name) => !catalog.includes(`tests/${name}`));
  assert.deepEqual(missing, [], `unregistered marketing-engine test suites: ${missing.join(', ')}`);
});

test('#readinessCard lives inside #pane-channels with zero innerHTML and safe DOM construction', () => {
  const html = readFileSync(SURFACE_PATH, 'utf8');
  const start = html.indexOf('id="pane-channels"');
  const end = html.indexOf('</section>', start);
  const channelsPane = html.slice(start, end);
  assert.match(channelsPane, /id="readinessCard"/);
  assert.match(channelsPane, /id="btnCheckReadiness"/);
  assert.match(channelsPane, /docs\/RUNBOOK\.md/);

  const renderStart = html.indexOf('function renderReadiness(');
  const renderEnd = html.indexOf('function loadReadiness(', renderStart);
  const renderCode = html.slice(renderStart, renderEnd);
  assert.ok(renderStart > 0 && renderEnd > renderStart, 'renderReadiness function present');
  assert.doesNotMatch(renderCode, /innerHTML/i, 'renderReadiness must never assign innerHTML');
  assert.doesNotMatch(html, /URL\.createObjectURL/, 'surface must never use URL.createObjectURL downloads');
});
