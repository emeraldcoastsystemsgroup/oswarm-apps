'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');
const TOOLS = path.join(PKG, 'tools');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const yaml = require(path.join(TOOLCHAIN, 'js-yaml'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

const manifest = yaml.load(fs.readFileSync(path.join(PKG, 'oshal-app.yaml'), 'utf8'));
const profile = {
  profile: {
    ribbon: {
      items: manifest.ui.static.map((tab) => ({
        id: `tool-${tab.toolName}`,
        label: tab.label,
        section: tab.section,
        toolUi: { iframeUrl: tab.iframeUrl },
      })),
    },
  },
};

function startFixture() {
  const app = express();
  app.get('/api/education/dashboard', (_req, res) => res.sendFile(path.join(TOOLS, 'student-dashboard.html')));
  app.get('/api/education/education.css', (_req, res) => res.sendFile(path.join(TOOLS, 'education.css')));
  app.get('/api/education/mascot.js', (_req, res) => res.sendFile(path.join(TOOLS, 'lm-mascot.js')));
  app.get('/api/ui/profile', (_req, res) => res.json(profile));
  app.get('/api/education/me', (_req, res) => res.json({ name: 'admin', role: 'student', email: 'a@example.org', studentId: 's1' }));
  app.get('/api/education/rewards', (_req, res) => res.json({ xp: 50, level: 1, boxes: 0 }));
  const classes = [
    { class_id: 'c1', name: 'Biology', teacher_name: 'Ms Rivera', lecture_count: 1, flashcard_count: 4 },
    { class_id: 'c2', name: 'Chemistry', teacher_name: 'Dr Patel', lecture_count: 2, flashcard_count: 6 },
  ];
  app.get('/api/education/classes', (_req, res) => res.json({ classes }));
  app.get('/api/education/student/s1/dashboard', (_req, res) => res.json({
    student: { xp: 50, level: 1, streak_days: 0 },
    stats: { flashcardsReviewed: 3, quizAverage: 88 },
    classes,
    upcoming: [],
  }));
  app.use((req, res) => (req.method === 'GET' && /\.(css|js)$/.test(req.path) ? res.type(path.extname(req.path)).send('') : res.status(200).json({})));
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve({
      origin: `http://127.0.0.1:${server.address().port}`,
      close: () => new Promise((done) => { server.closeAllConnections(); server.close(done); }),
    }));
  });
}

let fixture, browser;
test.before(async () => { fixture = await startFixture(); browser = await chromium.launch({ headless: true }); });
test.after(async () => { await browser?.close(); await fixture?.close(); });

for (const [width, height] of [[412, 915], [1440, 900]]) {
  test(`${width}x${height}: Little Monsters dashboard meets phone 44px targets and orb scroll clearance with zero overflow`, { timeout: 60000 }, async () => {
    const phone = width <= 720;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    try {
      await page.goto(`${fixture.origin}/api/education/dashboard`, { waitUntil: 'load' });
      await page.locator('.lm-topbar[data-lm-ready]').waitFor();
      await page.locator('#classList .class-card').last().waitFor({ state: 'visible' });
      if (phone) {
        const selectors = ['.lm-topbar .lm-brand', '#xpLine', 'button[data-nav="myday"]', '#classesHeading ~ .lm-row .lm-btn-sm'];
        for (const sel of selectors) {
          const count = await page.locator(sel).count();
          assert.ok(count >= 1, `expected visible ${sel}`);
          for (let i = 0; i < count; i += 1) {
            const box = await page.locator(sel).nth(i).boundingBox();
            assert.ok(box && box.height >= 44, `${sel}[${i}] height >= 44px (got ${box ? Math.round(box.height) : 'null'})`);
          }
        }
        await page.locator('.class-menu summary').first().tap();
        const openBtnBox = await page.locator('.class-menu[open] .lm-more-menu button').first().boundingBox();
        assert.ok(openBtnBox && openBtnBox.height >= 44, `class-menu Open button height >= 44px (got ${openBtnBox ? Math.round(openBtnBox.height) : 'null'})`);
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        const lastMenuBox = await page.locator('.class-menu summary').last().boundingBox();
        const orbTop = height - 56 - 12 - 48; // 56px bottom bar + 12px gap + 48px floating orb
        assert.ok(lastMenuBox && lastMenuBox.y + lastMenuBox.height <= orbTop, `last class card overflow clears floating orb at scroll bottom (bottom=${lastMenuBox ? Math.round(lastMenuBox.y + lastMenuBox.height) : 'null'}, orbTop=${orbTop})`);
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 0, `no horizontal overflow at ${width}x${height} (overflow=${overflow}px)`);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
}
