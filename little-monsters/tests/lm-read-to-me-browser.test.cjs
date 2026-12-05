/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                     | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com    | Chromium end-to-end suite for Read to Me Tape Deck, rail jump-to-section, "OK stop" ambient barge-in & echo guard, bookmark flags, Email Assignment Watch sync across /api/email, Study Lens photo explanation, phone/desktop layout, and Tutor Camera shortcut under lm-shared-window.
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const TOOLS = path.join(PKG, 'tools');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.resolve(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const yaml = require(path.join(TOOLCHAIN, 'js-yaml'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

function silentWav(sec = 0.6) {
  const samples = Math.round(8000 * sec);
  const b = Buffer.alloc(44 + samples * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36);
  b.writeUInt32LE(samples * 2, 40);
  return b;
}

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=',
  'base64',
);

async function startFixtureServer() {
  const manifest = yaml.load(fs.readFileSync(path.join(PKG, 'oshal-app.yaml'), 'utf8'));
  const profile = {
    profile: {
      ribbon: {
        items: manifest.ui.static.map((tab) => ({
          id: `tool-${tab.toolName}`, label: tab.label, section: tab.section, toolUi: { iframeUrl: tab.iframeUrl },
        })),
      },
    },
  };
  const state = {
    tapes: [{
      tapeId: '11111111-1111-4111-8111-111111111111',
      title: 'Fraction Practice Sheet',
      sourceKind: 'pdf',
      mode: 'read',
      voice: 'default',
      sourceName: 'fractions.pdf',
      pageCount: 2,
      totalDurationSec: 3.0,
      videoStatus: 'pending',
      hasVideo: false,
      videoUrl: null,
      videoRenderedSegments: 0,
      synthesizedSegments: 3,
      segments: [
        { index: 0, page: 1, sectionLabel: 'Directions', text: 'Read each fraction problem carefully before answering.', spokenText: 'Read each fraction problem carefully before answering.', startSec: 0, endSec: 1.0, durationSec: 1.0, audioReady: true, audioUrl: '/api/education/read-to-me/tapes/11111111-1111-4111-8111-111111111111/audio/0' },
        { index: 1, page: 1, sectionLabel: 'Q1', text: 'The quick brown fox jumped across one half of the yard.', spokenText: 'Question 1. The quick brown fox jumped across one half of the yard.', startSec: 1.0, endSec: 2.0, durationSec: 1.0, audioReady: true, audioUrl: '/api/education/read-to-me/tapes/11111111-1111-4111-8111-111111111111/audio/1' },
        { index: 2, page: 2, sectionLabel: 'Q2', text: 'Add one third and two thirds to make one whole.', spokenText: 'Question 2. Add one third and two thirds to make one whole.', startSec: 2.0, endSec: 3.0, durationSec: 1.0, audioReady: true, audioUrl: '/api/education/read-to-me/tapes/11111111-1111-4111-8111-111111111111/audio/2' },
      ],
      pages: [{ page: 1, previewUrl: '/api/education/read-to-me/tapes/11111111-1111-4111-8111-111111111111/pages/1' }, { page: 2, previewUrl: null }],
      explanationSummary: '',
      bookmarks: [],
    }],
    watches: [],
    hits: [],
    cameraRequests: [],
    emailAttachmentFetched: false,
  };

  const app = express();
  app.use(express.json({ limit: '6mb' }));
  app.get('/shared/ui/css/surface-themes.css', (_req, res) => res.type('text/css').send(':root{}'));
  app.get('/shared/ui/js/surface-theme.js', (_req, res) => res.type('application/javascript').send(''));
  app.get('/api/ui/profile', (_req, res) => res.json(profile));
  app.get('/api/education/me', (_req, res) => res.json({ name: 'Ella', role: 'student', email: 'ella@school.org', studentId: 's1' }));
  app.get('/api/education/rewards', (_req, res) => res.json({ xp: 100, level: 2, boxes: 0 }));
  app.get('/api/education/classes', (_req, res) => res.json({ classes: [{ class_id: 'c1', name: 'Math', subject: 'Math' }] }));
  app.get('/api/education/education.css', (_req, res) => res.sendFile(path.join(TOOLS, 'education.css')));
  app.get('/api/education/mascot.js', (_req, res) => res.sendFile(path.join(TOOLS, 'lm-mascot.js')));
  app.get('/api/education/lm-voice.js', (_req, res) => res.sendFile(path.join(TOOLS, 'lm-voice.js')));
  app.get('/api/education/logo-256.png', (_req, res) => res.type('image/png').send(PNG_1X1));
  app.get('/api/education/logo-96.png', (_req, res) => res.type('image/png').send(PNG_1X1));
  app.get('/api/education/read-to-me', (_req, res) => res.sendFile(path.join(TOOLS, 'read-to-me.html')));
  app.get('/api/education/read-to-me.css', (_req, res) => res.sendFile(path.join(TOOLS, 'read-to-me.css')));
  app.get('/api/education/read-to-me.js', (_req, res) => res.sendFile(path.join(TOOLS, 'read-to-me.js')));
  app.get('/api/education/tutor', (_req, res) => res.sendFile(path.join(TOOLS, 'tutor-chat.html')));

  app.get('/api/education/read-to-me/tapes', (_req, res) => res.json({
    tapes: state.tapes.map((t) => ({
      tapeId: t.tapeId, title: t.title, sourceKind: t.sourceKind, mode: t.mode, pageCount: t.pageCount,
      totalDurationSec: t.totalDurationSec, bookmarkCount: t.bookmarks.length,
    })),
  }));
  app.get('/api/education/read-to-me/tapes/:id', (req, res) => {
    const t = state.tapes.find((x) => x.tapeId === req.params.id);
    if (!t) return res.status(404).json({ error: 'not found' });
    res.json({ tape: t });
  });
  app.get('/api/education/read-to-me/tapes/:id/audio/:idx', (_req, res) => res.type('audio/wav').send(silentWav(0.8)));
  app.get('/api/education/read-to-me/tapes/:id/pages/:p', (_req, res) => res.type('image/png').send(PNG_1X1));
  app.post('/api/education/read-to-me/tapes/:id/bookmarks', (req, res) => {
    const t = state.tapes.find((x) => x.tapeId === req.params.id);
    const bm = { bookmarkId: `bm-${t.bookmarks.length + 1}`, tapeId: t.tapeId, ...req.body, createdAt: new Date().toISOString() };
    t.bookmarks.push(bm);
    res.status(201).json({ bookmark: bm });
  });
  app.post('/api/education/read-to-me/tapes', (req, res) => {
    const t = {
      tapeId: `22222222-2222-4222-8222-${String(state.tapes.length + 1).padStart(12, '0')}`,
      title: req.body.title || 'Synced Tape',
      sourceKind: req.body.sourceKind || 'email',
      mode: req.body.mode || 'read',
      pageCount: 1,
      totalDurationSec: 1.5,
      synthesizedSegments: 1,
      segments: [{ index: 0, page: 1, sectionLabel: 'Q1', text: 'Email homework sheet question one.', spokenText: 'Question 1.', startSec: 0, endSec: 1.5, durationSec: 1.5, audioReady: true, audioUrl: '/api/education/read-to-me/tapes/11111111-1111-4111-8111-111111111111/audio/0' }],
      pages: [{ page: 1, previewUrl: null }],
      bookmarks: [],
    };
    state.tapes.unshift(t);
    if (req.body.watchId) state.hits.push({ watchId: req.body.watchId, messageId: req.body.sourceMessageId, attachmentId: req.body.sourceAttachmentId });
    res.status(201).json({ tape: t });
  });
  app.post('/api/education/read-to-me/camera', (req, res) => {
    state.cameraRequests.push(req.body);
    const t = {
      tapeId: '33333333-3333-4333-8333-333333333333',
      title: 'Study Lens Explanation',
      sourceKind: 'camera',
      mode: req.body.mode,
      pageCount: 1,
      totalDurationSec: 2.0,
      synthesizedSegments: 1,
      segments: [{ index: 0, page: 1, sectionLabel: 'Q1', text: 'Step 1: Find the common denominator before adding.', spokenText: 'Step 1: Find the common denominator before adding.', startSec: 0, endSec: 2.0, durationSec: 2.0, audioReady: true, audioUrl: '/api/education/read-to-me/tapes/11111111-1111-4111-8111-111111111111/audio/0' }],
      pages: [{ page: 1, previewUrl: '/api/education/read-to-me/tapes/11111111-1111-4111-8111-111111111111/pages/1' }],
      bookmarks: [],
    };
    state.tapes.unshift(t);
    res.status(201).json({ tape: t });
  });
  app.get('/api/education/read-to-me/watches', (_req, res) => res.json({ watches: state.watches, recentHits: state.hits }));
  app.post('/api/education/read-to-me/watches', (req, res) => {
    const w = { watchId: 'ms-smith-reading', ...req.body, enabled: true, hitCount: 0 };
    state.watches.push(w);
    res.status(201).json({ watch: w });
  });
  app.get('/api/email/messages', (_req, res) => res.json({
    messages: [{ id: 'msg-hw-1', from: 'Ms Smith <ms.smith@school.org>', subject: 'Week 4 Reading Assignment' }],
  }));
  app.get('/api/email/message/msg-hw-1', (_req, res) => res.json({
    id: 'msg-hw-1', from: 'Ms Smith <ms.smith@school.org>', subject: 'Week 4 Reading Assignment',
    attachments: [{ filename: 'Week4.pdf', mimeType: 'application/pdf', size: 1200, attachmentId: 'att-pdf-1' }],
  }));
  app.get('/api/email/message/msg-hw-1/attachment/att-pdf-1', (_req, res) => {
    state.emailAttachmentFetched = true;
    res.type('application/pdf').send(Buffer.from('%PDF-1.4\n'));
  });

  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  return { server, state, url: `http://127.0.0.1:${server.address().port}` };
}

test('Read to Me UI syncs rail, highlights active line, obeys interim "ok stop" bookmarking with echo guard, syncs emailed PDFs, and runs Study Lens', async () => {
  const { server, state, url } = await startFixtureServer();
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => {
      HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
    });

    await page.goto(`${url}/api/education/read-to-me`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.rtm-seg');
    assert.equal(await page.locator('.rtm-marker').count(), 3);

    // Click Play then jump via rail to Q2
    await page.click('#btnPlayPause');
    await page.locator('.rtm-marker', { hasText: 'Q2' }).click();
    assert.match(await page.locator('.rtm-seg.is-active').textContent(), /one third and two thirds/);

    // Speaker echo matching active line should be ignored while playing
    const echoBlocked = await page.evaluate(() => window.__rtmHandleSpeech('Add one third and two thirds to make one whole', false));
    assert.equal(echoBlocked, false);
    assert.equal(await page.textContent('#btnPlayPause'), '⏸ Pause');

    // Interim "ok stop" stops playback immediately & creates durable bookmark + scrub flag
    const stopped = await page.evaluate(() => window.__rtmHandleSpeech('ok stop', false));
    assert.equal(stopped, true);
    await page.waitForSelector('.rtm-bookmark-jump');
    assert.equal(await page.textContent('#btnPlayPause'), '▶ Play');
    assert.equal(await page.locator('.rtm-flag-dot').count(), 1);
    assert.equal(state.tapes[0].bookmarks.length, 1);

    // Email Assignment Watch -> Sync fetches /api/email/messages -> /attachment/att-pdf-1 -> creates tape
    await page.click('#btnToggleWatches');
    await page.fill('#watchLabel', 'Ms. Smith Reading');
    await page.fill('#watchSender', 'ms.smith@school.org');
    await page.fill('#watchSubject', 'assignment');
    await page.click('#watchForm button[type="submit"]');
    await page.waitForSelector('#watchList strong');
    await page.click('#btnSyncWatches');
    await page.waitForFunction(() => document.getElementById('activeTapeTitle').textContent.includes('Week4.pdf'));
    assert.equal(state.emailAttachmentFetched, true);

    // Study Lens capture + Explain mode
    await page.click('#btnOpenCamera');
    await page.setInputFiles('#lensFileInput', { name: 'sheet.png', mimeType: 'image/png', buffer: PNG_1X1 });
    await page.click('#btnLensExplain');
    await page.waitForFunction(() => document.getElementById('activeTapeTitle').textContent === 'Study Lens Explanation');
    assert.equal(state.cameraRequests[0].mode, 'explain');

    // Desktop layout & phone (412x915) zero-overflow checks
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.setViewportSize({ width: 412, height: 915 });
    await page.waitForTimeout(100);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'phone width must not overflow');

    // Tutor shared-window still keeps visible Camera / Study Lens link
    await page.goto(`${url}/api/education/tutor`, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.body.classList.add('lm-shared-window'));
    const lensBox = await page.locator('#studyLensLink').boundingBox();
    assert.ok(lensBox && lensBox.width > 20 && lensBox.height > 20, 'Study Lens shortcut stays visible inside shared Tutor window');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
});
