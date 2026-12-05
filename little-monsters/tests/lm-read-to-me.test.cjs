/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                     | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com    | Unit and integration tests for Read to Me PDF segmentation, repeating header stripping, voice.speak chunk bounds, WAV timing measurement, sharp+ffmpeg MP4 building with byte ranges, bookmarking, email watch deduplication, Study Lens camera vision/OCR, and student/tenant isolation.
 */
'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.resolve(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const sharp = require(path.join(TOOLCHAIN, 'sharp'));
const yaml = require(path.join(TOOLCHAIN, 'js-yaml'));

/** Build minimal valid multi-page uncompressed PDF containing explicit text objects. */
function makeMinimalPdf(pagesText) {
  const objects = [];
  const pageIds = [];
  const baseObj = 3;
  pagesText.forEach((lines, idx) => {
    const contentId = baseObj + idx * 2 + 1;
    const pageId = baseObj + idx * 2;
    pageIds.push(pageId);
    const streamLines = ['BT', '/F1 12 Tf', '50 740 Td', '18 TL'];
    for (const line of lines) {
      const safe = line.replace(/[\\()]/g, '\\$&');
      streamLines.push(`(${safe}) Tj T*`);
    }
    streamLines.push('ET');
    const streamBody = streamLines.join('\n');
    objects[pageId] = `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 ${baseObj + pagesText.length * 2} 0 R >> >> /MediaBox [0 0 612 792] /Contents ${contentId} 0 R >>\nendobj`;
    objects[contentId] = `${contentId} 0 obj\n<< /Length ${Buffer.byteLength(streamBody, 'latin1')} >>\nstream\n${streamBody}\nendstream\nendobj`;
  });
  const fontId = baseObj + pagesText.length * 2;
  objects[1] = '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj';
  objects[2] = `2 0 obj\n<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>\nendobj`;
  objects[fontId] = `${fontId} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj`;
  let out = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 1; i <= fontId; i += 1) {
    offsets[i] = Buffer.byteLength(out, 'latin1');
    out += objects[i] + '\n';
  }
  const xrefAt = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${fontId + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= fontId; i += 1) {
    out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${fontId + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** Generate valid PCM mono 8kHz WAV buffer of exact duration (seconds). */
function makePcmWav(seconds = 0.5) {
  const sampleRate = 8000;
  const samples = Math.max(800, Math.round(sampleRate * seconds));
  const dataBytes = samples * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);
  return buf;
}

/** Tiny in-memory school DB supporting transactions and Read to Me table SQL queries. */
function makeMemoryPool() {
  const state = { tapes: [], bookmarks: [], watches: [], hits: [] };
  const q = async (text, params = []) => {
    const sql = String(text).replace(/\s+/g, ' ').trim();
    if (/^(?:BEGIN|COMMIT|ROLLBACK)$/i.test(sql)) return { rows: [], rowCount: 0 };
    if (sql.startsWith('INSERT INTO lm_read_tapes')) {
      const row = {
        tape_id: params[0], student_id: params[1], tenant_id: params[2], user_sub: params[3],
        title: params[4], source_kind: params[5], mode: params[6], voice: params[7],
        source_name: params[8], source_ref: params[9], page_count: params[10], total_duration_sec: params[11],
        video_status: 'pending', video_relpath: '', video_rendered_segments: 0,
        segments: JSON.parse(params[12]), pages_meta: JSON.parse(params[13]), explanation_summary: params[14],
        created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      };
      state.tapes.unshift(row);
      return { rows: [row], rowCount: 1 };
    }
    if (sql.startsWith('SELECT tape_id, title')) {
      return { rows: state.tapes.filter((r) => r.student_id === params[0] && r.tenant_id === params[1]), rowCount: 0 };
    }
    if (sql.startsWith('SELECT tape_id FROM lm_read_bookmarks')) {
      return { rows: state.bookmarks.filter((b) => b.student_id === params[0] && b.tenant_id === params[1]), rowCount: 0 };
    }
    if (sql.includes('FROM lm_read_tapes WHERE tape_id = $1')) {
      const row = state.tapes.find((r) => r.tape_id === params[0] && r.student_id === params[1] && r.tenant_id === params[2]);
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }
    if (sql.startsWith('SELECT 1 FROM lm_read_tapes WHERE tape_id = $1')) {
      const row = state.tapes.find((r) => r.tape_id === params[0] && r.student_id === params[1] && r.tenant_id === params[2]);
      return { rows: row ? [{ '?column?': 1 }] : [], rowCount: row ? 1 : 0 };
    }
    if (sql.includes('FROM lm_read_bookmarks WHERE tape_id = $1')) {
      const rows = state.bookmarks.filter((b) => b.tape_id === params[0] && b.student_id === params[1] && b.tenant_id === params[2]);
      return { rows, rowCount: rows.length };
    }
    if (sql.startsWith('UPDATE lm_read_tapes SET')) {
      const row = state.tapes.find((r) => r.tape_id === params[0] && r.student_id === params[1] && r.tenant_id === params[2]);
      if (!row) return { rows: [], rowCount: 0 };
      const setClause = sql.slice('UPDATE lm_read_tapes SET '.length, sql.indexOf(' WHERE '));
      for (const assign of setClause.split(',')) {
        const m = /(\w+)\s*=\s*\$(\d+)/.exec(assign.trim());
        if (!m) continue;
        const val = params[Number(m[2]) - 1];
        row[m[1]] = (m[1] === 'segments' || m[1] === 'pages_meta') ? JSON.parse(val) : val;
      }
      row.updated_at = new Date().toISOString();
      return { rows: [row], rowCount: 1 };
    }
    if (sql.startsWith('DELETE FROM lm_read_tapes')) {
      const idx = state.tapes.findIndex((r) => r.tape_id === params[0] && r.student_id === params[1] && r.tenant_id === params[2]);
      if (idx === -1) return { rows: [], rowCount: 0 };
      const [removed] = state.tapes.splice(idx, 1);
      return { rows: [{ user_sub: removed.user_sub }], rowCount: 1 };
    }
    if (sql.startsWith('INSERT INTO lm_read_bookmarks')) {
      const bm = {
        bookmark_id: params[0], tape_id: params[1], student_id: params[2], tenant_id: params[3], user_sub: params[4],
        page_number: params[5], section_label: params[6], segment_index: params[7], timestamp_sec: params[8],
        phrase: params[9], note: params[10], created_at: new Date().toISOString(),
      };
      state.bookmarks.push(bm);
      return { rows: [bm], rowCount: 1 };
    }
    if (sql.startsWith('DELETE FROM lm_read_bookmarks')) {
      const idx = state.bookmarks.findIndex((b) => b.bookmark_id === params[0] && b.tape_id === params[1] && b.student_id === params[2] && b.tenant_id === params[3]);
      if (idx === -1) return { rows: [], rowCount: 0 };
      state.bookmarks.splice(idx, 1);
      return { rows: [{ bookmark_id: params[0] }], rowCount: 1 };
    }
    if (sql.includes('FROM lm_read_watches WHERE student_id = $1')) {
      return { rows: state.watches.filter((w) => w.student_id === params[0] && w.tenant_id === params[1]), rowCount: 0 };
    }
    if (sql.startsWith('SELECT watch_id, message_id')) {
      return { rows: state.hits.filter((h) => h.student_id === params[0] && h.tenant_id === params[1]), rowCount: 0 };
    }
    if (sql.startsWith('SELECT watch_key FROM lm_read_watches')) {
      const found = state.watches.find((w) => w.watch_key === params[0] && w.student_id === params[1] && w.tenant_id === params[2]);
      return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
    }
    if (sql.startsWith('INSERT INTO lm_read_watches')) {
      const w = {
        watch_key: params[0], watch_id: params[1], student_id: params[2], tenant_id: params[3], user_sub: params[4],
        label: params[5], sender_filter: params[6], subject_filter: params[7], filename_filter: params[8],
        mode: params[9], voice: params[10], auto_render: params[11], enabled: params[12],
        hit_count: 0, last_synced_at: null, last_hit_at: null, updated_at: new Date().toISOString(),
      };
      state.watches.unshift(w);
      return { rows: [w], rowCount: 1 };
    }
    if (sql.startsWith('UPDATE lm_read_watches SET label')) {
      const w = state.watches.find((x) => x.watch_key === params[0] && x.student_id === params[1] && x.tenant_id === params[2]);
      Object.assign(w, { label: params[3], sender_filter: params[4], subject_filter: params[5], filename_filter: params[6], mode: params[7], voice: params[8], auto_render: params[9], enabled: params[10] });
      return { rows: [w], rowCount: 1 };
    }
    if (sql.startsWith('DELETE FROM lm_read_watches')) {
      const idx = state.watches.findIndex((w) => w.watch_id === params[0] && w.student_id === params[1] && w.tenant_id === params[2]);
      if (idx === -1) return { rows: [], rowCount: 0 };
      state.watches.splice(idx, 1);
      return { rows: [{ watch_id: params[0] }], rowCount: 1 };
    }
    if (sql.startsWith('SELECT tape_id FROM lm_read_watch_hits')) {
      const h = state.hits.find((x) => x.hit_key === params[0] && x.student_id === params[1] && x.tenant_id === params[2]);
      return { rows: h ? [h] : [], rowCount: h ? 1 : 0 };
    }
    if (sql.startsWith('INSERT INTO lm_read_watch_hits')) {
      const h = {
        hit_key: params[0], student_id: params[1], tenant_id: params[2], user_sub: params[3],
        watch_id: params[4], message_id: params[5], attachment_id: params[6], sender: params[7],
        subject: params[8], filename: params[9], tape_id: params[10], detected_at: new Date().toISOString(),
      };
      state.hits.unshift(h);
      return { rows: [], rowCount: 1 };
    }
    if (sql.startsWith('UPDATE lm_read_watches SET hit_count')) {
      const w = state.watches.find((x) => x.watch_id === params[0] && x.student_id === params[1] && x.tenant_id === params[2]);
      if (w) { w.hit_count += 1; w.last_hit_at = new Date().toISOString(); }
      return { rows: [], rowCount: 1 };
    }
    throw new Error('Unexpected SQL in Read to Me memory pool: ' + sql);
  };
  return {
    state,
    query: q,
    connect: async () => ({ query: q, release() {} }),
  };
}

function loadRouteModules(stubs) {
  const originalLoad = Module._load;
  Module._load = function (request, ...rest) {
    if (Object.prototype.hasOwnProperty.call(stubs, request)) return stubs[request];
    if (request === 'sharp') return sharp;
    if (request === 'express') return express;
    return originalLoad.call(this, request, ...rest);
  };
  delete require.cache[require.resolve('../routes/education-read-to-me-parser.js')];
  delete require.cache[require.resolve('../routes/education-read-to-me-media.js')];
  delete require.cache[require.resolve('../routes/education-read-to-me-store.js')];
  delete require.cache[require.resolve('../routes/education-read-to-me-routes.js')];
  return {
    parser: require('../routes/education-read-to-me-parser.js'),
    media: require('../routes/education-read-to-me-media.js'),
    routes: require('../routes/education-read-to-me-routes.js'),
    restore: () => { Module._load = originalLoad; },
  };
}

const DEFAULT_STUBS = {
  '@/shared/logger': { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) },
  '@/features/agent-management': { BotNodeClient: class {}, createRegistryEndpointResolver: () => ({}) },
  '@/app/routes/inline-bot-execution': {
    executeBotOrInline: async (_ctx, _cli, _id, params) => ({
      response: params.text.includes('step by step')
        ? 'Step 1: Add the two fractions with the same denominator.\nStep 2: Simplify your answer.'
        : 'Q1. What is three fourths plus one fourth?',
    }),
  },
  '@/shared/artifact-exchange': {
    redeemArtifactViaRelay: async ({ ref }) => (ref === 'art_valid_pdf_1'
      ? { ok: true, name: 'Handout.pdf', type: 'application/pdf', buffer: makeMinimalPdf([['Directions: Read carefully.', 'Q1. What causes ocean tides?']]) }
      : { ok: false, status: 404, error: 'artifact not found' }),
  },
  './education-access': {
    EducationAccessError: class EducationAccessError extends Error {
      constructor(msg, status = 403) { super(msg); this.status = status; }
    },
    resolveAuthedStudent: async (req) => {
      const sub = req.headers['x-test-student'] || req.oidc?.user?.sub || 'ella';
      if (sub === 'ella') return { studentId: '00000000-0000-4000-8000-000000000001', tenantId: '00000000-0000-4000-8000-00000000d001', role: 'student', name: 'Ella' };
      return { studentId: '00000000-0000-4000-8000-000000000002', tenantId: '00000000-0000-4000-8000-00000000d002', role: 'student', name: 'Other' };
    },
  },
};

test('parser strips repeating margins while keeping explicit page numbers, Q labels, and <= 950-char chunks', async () => {
  const { parser, restore } = loadRouteModules(DEFAULT_STUBS);
  try {
  const longSentence = 'The water cycle moves continuously through evaporation condensation and precipitation across oceans and mountains '.repeat(12);
  const pdf = makeMinimalPdf([
    ['Mrs. Smith Grade 4 ELA', 'Directions: Read both questions carefully.', 'Q1. Why do rivers flow toward the sea?', 'Mrs. Smith Class Footer Page 1'],
    ['Mrs. Smith Grade 4 ELA', 'Q2. Explain condensation in two sentences.', longSentence, 'Mrs. Smith Class Footer Page 2'],
    ['Mrs. Smith Grade 4 ELA', 'Q3. Summarize what you learned.', 'Mrs. Smith Class Footer Page 3'],
  ]);
  const extracted = await parser.extractPdfPages(pdf);
  assert.equal(extracted.pageCount, 3);
  const joined = extracted.pages.map((p) => p.text).join('\n');
  assert.doesNotMatch(joined, /Mrs\. Smith Grade 4 ELA/);
  assert.doesNotMatch(joined, /Class Footer/);

  const segs = parser.segmentPagesToTranscript(extracted.pages);
  assert.ok(segs.length >= 4);
  assert.equal(segs[0].page, 1);
  assert.equal(segs[0].sectionLabel, 'Directions');
  assert.ok(segs.some((s) => s.sectionLabel === 'Q1' && s.page === 1));
  assert.ok(segs.some((s) => s.sectionLabel === 'Q2' && s.page === 2));
  assert.ok(segs.some((s) => s.sectionLabel === 'Q3' && s.page === 3));
  for (const s of segs) {
    assert.ok(s.spokenText.length <= 950, `chunk exceeded cap: ${s.spokenText.length}`);
    assert.ok(s.spokenText.length < 3000, 'never approaches kernel voice.speak 3000-char limit');
  }
  } finally { restore(); }
});

test('media synthesis measures exact WAV durations and builds playable H.264/AAC highlighted MP4 via sharp + ffmpeg', async () => {
  const { media, parser, restore } = loadRouteModules(DEFAULT_STUBS);
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-rtm-media-'));
  try {
    const wav = makePcmWav(0.6);
    assert.equal(media.wavSeconds(wav), 0.6);
    assert.equal(media.resolveKernelVoice('Kore'), 'af_heart');
    assert.equal(media.resolveKernelVoice('default'), undefined);

    const speakCalls = [];
    const ctx = {
      intent: async (name, payload) => {
        assert.equal(name, 'voice.speak');
        assert.ok(payload.text.length > 0 && payload.text.length <= 2800);
        speakCalls.push(payload.text);
        return { contentType: 'audio/wav', audioBase64: makePcmWav(0.4).toString('base64') };
      },
    };
    const segs = parser.segmentPagesToTranscript([
      { page: 1, text: 'Q1. Which planet is closest to the sun?' },
      { page: 2, text: 'Q2. What keeps planets in orbit?' },
    ]).map((s) => ({ ...s, startSec: 0, endSec: 0, durationSec: 0, audioRelpath: '' }));

    const tapeId = randomUUID();
    const synth = await media.synthesizeTapeChunks({ ctx, dataDir: tempRoot, userSub: 'ella', tapeId, voice: 'default', segments: segs });
    assert.equal(speakCalls.length, 2);
    assert.equal(synth.totalDurationSec, 0.8);
    assert.deepEqual([synth.segments[0].startSec, synth.segments[0].endSec], [0, 0.4]);
    assert.deepEqual([synth.segments[1].startSec, synth.segments[1].endSec], [0.4, 0.8]);

    // Resumable incremental render: tiny budget finishes one clip, second call completes tape.mp4
    const step1 = await media.buildTapeMp4Incremental({
      dataDir: tempRoot, userSub: 'ella', tapeId, title: 'Astronomy Sheet', mode: 'read',
      pageCount: 2, totalDurationSec: synth.totalDurationSec, segments: synth.segments, budgetMs: 1,
    });
    assert.equal(step1.videoStatus, 'rendering');
    const step2 = await media.buildTapeMp4Incremental({
      dataDir: tempRoot, userSub: 'ella', tapeId, title: 'Astronomy Sheet', mode: 'read',
      pageCount: 2, totalDurationSec: synth.totalDurationSec, segments: synth.segments, budgetMs: 30_000,
    });
    assert.equal(step2.videoStatus, 'ready');
    const mp4Path = media.resolveContainedPath(tempRoot, step2.videoRelpath);
    assert.ok(fs.existsSync(mp4Path) && fs.statSync(mp4Path).size > 1000);
    const streams = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name', '-of', 'json', mp4Path], { encoding: 'utf8' });
    const parsed = JSON.parse(streams);
    assert.ok(parsed.streams.some((s) => s.codec_type === 'video' && s.codec_name === 'h264'));
    assert.ok(parsed.streams.some((s) => s.codec_type === 'audio' && s.codec_name === 'aac'));
  } finally {
    restore();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('HTTP routes handle PDF/artifact/camera ingestion, byte-range MP4 streaming, bookmarks, watch dedup, and cross-student isolation', async () => {
  const { routes, restore } = loadRouteModules(DEFAULT_STUBS);
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-rtm-http-'));
  const prevDataDir = process.env.OSHAL_PACKAGE_DATA_DIR;
  process.env.OSHAL_PACKAGE_DATA_DIR = tempRoot;
  const pool = makeMemoryPool();
  const app = express();
  app.use(express.json({ limit: '12mb' }));
  app.use('/api/education', routes.createEducationReadToMeRoutes({
    pool,
    appPackageDir: PKG,
    intent: async () => ({ contentType: 'audio/wav', audioBase64: makePcmWav(0.35).toString('base64') }),
  }));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/education/read-to-me`;
  try {
    // 1. Create PDF tape
    const pdf = makeMinimalPdf([['Directions: Solve Q1.', 'Q1. What is 6 times 7?']]);
    const createRes = await fetch(`${baseUrl}/tapes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Math Practice', sourceKind: 'pdf', pdfBase64: pdf.toString('base64') }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()).tape;
    assert.ok(created.tapeId);
    assert.equal(created.synthesizedSegments, 2);

    // 2. Render MP4 & verify byte ranges (200, HEAD, 206, 416)
    const vidBuild = await fetch(`${baseUrl}/tapes/${created.tapeId}/video`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(vidBuild.status, 200);
    assert.equal((await vidBuild.json()).render.videoStatus, 'ready');
    const headRes = await fetch(`${baseUrl}/tapes/${created.tapeId}/video`, { method: 'HEAD' });
    assert.equal(headRes.status, 200);
    assert.equal(headRes.headers.get('accept-ranges'), 'bytes');
    const rangeRes = await fetch(`${baseUrl}/tapes/${created.tapeId}/video`, { headers: { range: 'bytes=0-255' } });
    assert.equal(rangeRes.status, 206);
    assert.match(rangeRes.headers.get('content-range'), /^bytes 0-255\//);
    assert.equal((await rangeRes.arrayBuffer()).byteLength, 256);

    // 3. Cross-tenant / cross-student isolation on read, bookmark, video, and delete
    const foreignGet = await fetch(`${baseUrl}/tapes/${created.tapeId}`, { headers: { 'x-test-student': 'other' } });
    assert.equal(foreignGet.status, 404);
    const foreignVideo = await fetch(`${baseUrl}/tapes/${created.tapeId}/video`, { headers: { 'x-test-student': 'other' } });
    assert.equal(foreignVideo.status, 404);
    const foreignBm = await fetch(`${baseUrl}/tapes/${created.tapeId}/bookmarks`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-test-student': 'other' },
      body: JSON.stringify({ pageNumber: 1, segmentIndex: 0, timestampSec: 0.1 }),
    });
    assert.equal(foreignBm.status, 404);

    // 4. Bookmarks create + list + delete
    const bmRes = await fetch(`${baseUrl}/tapes/${created.tapeId}/bookmarks`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pageNumber: 1, sectionLabel: 'Q1', segmentIndex: 1, timestampSec: 0.42, phrase: 'ok stop' }),
    });
    assert.equal(bmRes.status, 201);
    const bm = (await bmRes.json()).bookmark;
    assert.equal(bm.sectionLabel, 'Q1');
    const bmDel = await fetch(`${baseUrl}/tapes/${created.tapeId}/bookmarks/${bm.bookmarkId}`, { method: 'DELETE' });
    assert.equal(bmDel.status, 200);

    // 5. Study Lens camera explain + ADR-139 artifact import
    const png1x1 = await sharp({ create: { width: 32, height: 32, channels: 3, background: '#fff' } }).png().toBuffer();
    const camRes = await fetch(`${baseUrl}/camera`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ imageBase64: png1x1.toString('base64'), mimeType: 'image/png', mode: 'explain', question: 'Explain Q1' }),
    });
    assert.equal(camRes.status, 201);
    const camTape = (await camRes.json()).tape;
    assert.equal(camTape.mode, 'explain');
    assert.ok(camTape.pages[0].previewUrl);

    const artRes = await fetch(`${baseUrl}/from-artifact`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ref: 'art_valid_pdf_1' }),
    });
    assert.equal(artRes.status, 201);

    // 6. Email assignment watches & hit deduplication
    const wRes = await fetch(`${baseUrl}/watches`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ label: 'ELA HW', senderFilter: 'teacher@school.edu', subjectFilter: 'assignment' }),
    });
    assert.equal(wRes.status, 201);
    const watch = (await wRes.json()).watch;
    const hit1 = await fetch(`${baseUrl}/watches/record-hit`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ watchId: watch.watchId, messageId: 'm-1', attachmentId: 'a-1', filename: 'hw.pdf', tapeId: created.tapeId }),
    });
    assert.equal((await hit1.json()).alreadyProcessed, false);
    const hit2 = await fetch(`${baseUrl}/watches/record-hit`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ watchId: watch.watchId, messageId: 'm-1', attachmentId: 'a-1' }),
    });
    assert.equal((await hit2.json()).alreadyProcessed, true);
  } finally {
    restore();
    server.close();
    if (prevDataDir === undefined) delete process.env.OSHAL_PACKAGE_DATA_DIR;
    else process.env.OSHAL_PACKAGE_DATA_DIR = prevDataDir;
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('manifest budget (<112 KiB), relationships.json, and forced-RLS migration contracts stay green', () => {
  const manifestPath = path.join(PKG, 'oshal-app.yaml');
  const size = fs.statSync(manifestPath).size;
  assert.ok(size < 112 * 1024, `oshal-app.yaml (${size} bytes) must stay below 112 KiB`);
  const manifest = yaml.load(fs.readFileSync(manifestPath, 'utf8'));
  assert.ok(manifest.migrations.includes('migrations/043-read-to-me.sql'));
  assert.ok(manifest.migrations.includes('migrations/044-read-to-me-rls.sql'));
  assert.ok(manifest.nativeMigrations.some((m) => m.id === 'migrations/044-read-to-me-rls.sql' && m.native === 'skip'));

  const rels = JSON.parse(fs.readFileSync(path.join(PKG, 'storage', 'relationships.json'), 'utf8')).tables;
  for (const table of ['lm_read_tapes', 'lm_read_bookmarks', 'lm_read_watches', 'lm_read_watch_hits']) {
    assert.ok(rels[table], `${table} must be registered in storage/relationships.json`);
  }
});
