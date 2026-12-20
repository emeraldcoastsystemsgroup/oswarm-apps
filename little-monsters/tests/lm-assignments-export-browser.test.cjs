'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..', '..');
const PKG_DIR = path.resolve(__dirname, '..');
const TOOLS_DIR = path.join(PKG_DIR, 'tools');
const { handleAssignmentsExportView } = require('../routes/education-assignments-export.js');

function loadFromToolchain(pkgs) {
  const dirs = [
    process.env.STORE_CI_TOOLCHAIN,
    path.join(ROOT, 'scripts', 'toolchain'),
    ROOT,
  ].filter(Boolean);
  for (const dir of dirs) {
    const req = createRequire(path.join(dir, 'package.json'));
    for (const pkg of pkgs) {
      try { return req(pkg); } catch { /* next */ }
    }
  }
  return require(pkgs[0]);
}

const express = loadFromToolchain(['express']);
const { chromium } = loadFromToolchain(['playwright', 'playwright-core']);

const pad = (n) => String(n).padStart(2, '0');
const now = new Date();
const TODAY = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const tomorrowDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2);
const SOON = `${tomorrowDate.getFullYear()}-${pad(tomorrowDate.getMonth() + 1)}-${pad(tomorrowDate.getDate())}`;

const ASSIGNMENTS = [
  {
    assignment_id: 'a-1',
    class_id: 'c-bio',
    class_name: 'Biology',
    title: 'Microscope Cell Lab',
    description: 'Draw slides',
    assignment_type: 'lab',
    due_date: TODAY,
    source_lecture_date: null,
    status: 'active',
    created_at: `${TODAY}T08:00:00Z`,
  },
  {
    assignment_id: 'a-2',
    class_id: 'c-eng',
    class_name: 'English',
    title: 'Chapter Four Essay',
    description: 'Outline argument',
    assignment_type: 'homework',
    due_date: SOON,
    source_lecture_date: null,
    status: 'active',
    created_at: `${TODAY}T09:00:00Z`,
  },
];

function startMyDayServer() {
  const app = express();
  app.use(express.json());
  app.get('/shared/ui/css/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/surface-theme.js', (_req, res) => res.type('application/javascript').send(''));
  app.get('/api/education/my-day', (_req, res) => res.sendFile(path.join(TOOLS_DIR, 'my-day.html')));
  app.get('/api/education/education.css', (_req, res) => res.sendFile(path.join(TOOLS_DIR, 'education.css')));
  app.get('/api/education/mascot.js', (_req, res) => res.sendFile(path.join(TOOLS_DIR, 'lm-mascot.js')));
  app.get('/api/education/logo-256.png', (_req, res) => res.sendFile(path.join(TOOLS_DIR, 'lm-logo-256.png')));
  app.get('/api/ui/profile', (_req, res) => res.json({ profile: { ribbon: { items: [] } } }));
  app.get('/api/education/me', (_req, res) => res.json({ name: 'Mia Student', role: 'student', studentId: 's1' }));
  app.get('/api/education/classes', (_req, res) => res.json({ classes: [{ class_id: 'c-bio', name: 'Biology' }, { class_id: 'c-eng', name: 'English' }] }));
  app.get('/api/education/assignments', async (req, res) => {
    const handled = await handleAssignmentsExportView(req, res, {
      listActorAssignments: async () => ASSIGNMENTS,
      sendAccessError: () => false,
      errorMessage: (e) => String(e),
      logger: { error: () => {} },
    });
    if (!handled) res.json({ assignments: ASSIGNMENTS });
  });
  app.get('/api/education/calendar', (_req, res) => res.json({ events: [] }));
  app.get('/api/education/notifications', (_req, res) => res.json({ notifications: [] }));
  app.get('/api/education/rewards', (_req, res) => res.json({ xp: 120, level: 2, badges: [] }));
  app.get('/api/education/class-tool-keys', (_req, res) => res.json({ toolKeys: [] }));
  app.get('/api/education/check-reminders', (_req, res) => res.json({ reminders: [] }));
  app.get('/api/education/student/:id/dashboard', (_req, res) => res.json({ streak: 3, xp: 120, level: 2 }));

  app.use((req, res) => {
    if (req.method === 'GET' && /\.(css|js|png|svg)$/.test(req.path)) return res.status(200).end();
    return res.status(404).json({});
  });

  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

async function runViewport(browser, baseUrl, viewport, isMobile, label) {
  const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (err) => errors.push(String(err)));

  await page.goto(`${baseUrl}/api/education/my-day`, { waitUntil: 'networkidle' });
  await page.locator('#lmAssignmentsExportBar').waitFor();

  assert.equal(await page.locator('main .lm-btn-primary').count(), 1, `${label}: Add to my day stays sole primary`);
  assert.match(await page.locator('#lmAssignSummary').textContent(), /2 of 2 items shown · 1 today · 1 coming up/);

  await page.selectOption('#lmAssignTypeFilter', 'lab');
  assert.equal(await page.locator('#dueToday .lm-item:visible').count(), 1);
  assert.equal(await page.locator('#dueSoon .lm-item:visible').count(), 0);
  assert.equal(
    await page.locator('#lmExportAssignmentsCsv').getAttribute('href'),
    '/api/education/assignments?format=csv&status=active&type=lab',
  );

  await page.fill('#lmAssignSearch', 'Microscope');
  const href = await page.locator('#lmExportAssignmentsCsv').getAttribute('href');
  assert.equal(href, '/api/education/assignments?format=csv&status=active&type=lab&q=Microscope');

  const csvResp = await page.request.get(`${baseUrl}${href}`);
  assert.equal(csvResp.status(), 200);
  assert.equal(csvResp.headers()['content-disposition'], 'attachment; filename="little-monsters-assignments.csv"');
  const csvText = await csvResp.text();
  assert.equal(csvText.trim().split('\r\n').length, 2);
  assert.match(csvText, /a-1,Biology,Microscope Cell Lab,lab,active,/);

  const metrics = await page.evaluate((checkTouch) => {
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    const bar = document.getElementById('lmAssignmentsExportBar');
    const items = Array.from(bar.querySelectorAll('input, select, a'));
    const tooSmall = checkTouch
      ? items.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id)
      : [];
    return { overflow, tooSmall };
  }, isMobile);
  assert.ok(metrics.overflow <= 1, `${label}: horizontal overflow ${metrics.overflow}px`);
  assert.deepEqual(metrics.tooSmall, [], `${label}: phone export controls below 44px`);
  assert.deepEqual(errors, [], `${label}: unexpected console/page errors`);
  await context.close();
}

test('Little Monsters My Day assignment filter, summary, and native CSV export work at 1440x900 and 412x915', async () => {
  const { server, baseUrl } = await startMyDayServer();
  const browser = await chromium.launch({ headless: true });
  try {
    await runViewport(browser, baseUrl, { width: 1440, height: 900 }, false, 'desktop');
    await runViewport(browser, baseUrl, { width: 412, height: 915 }, true, 'phone');
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }
});
