"use strict";
/**
 * Tenant- and student-bound persistence for Read to Me tapes, bookmarks, and email watches.
 *
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                     | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1   | maintainer@emeraldcoastsystemsgroup.com    | CRUD store for lm_read_tapes, lm_read_bookmarks, lm_read_watches, and lm_read_watch_hits with strict student_id + tenant_id scoping and transactional isolation.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.stripInternalTape = stripInternalTape;
exports.createTapeRecord = createTapeRecord;
exports.listTapesForStudent = listTapesForStudent;
exports.getTapeForStudent = getTapeForStudent;
exports.updateTapeMediaState = updateTapeMediaState;
exports.deleteTapeForStudent = deleteTapeForStudent;
exports.createBookmark = createBookmark;
exports.deleteBookmark = deleteBookmark;
exports.normalizeWatchId = normalizeWatchId;
exports.listWatchesForStudent = listWatchesForStudent;
exports.upsertWatchForStudent = upsertWatchForStudent;
exports.deleteWatchForStudent = deleteWatchForStudent;
exports.claimWatchHit = claimWatchHit;
const node_crypto_1 = require("node:crypto");
const education_read_to_me_media_1 = require("./education-read-to-me-media");
const education_transactions_1 = require("./education-transactions");
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WATCH_SLUG_RE = /^[a-z0-9][a-z0-9_-]{1,63}$/;
function parseJsonArray(val) {
    if (Array.isArray(val))
        return val;
    if (typeof val !== 'string' || !val.trim())
        return [];
    try {
        const parsed = JSON.parse(val);
        return Array.isArray(parsed) ? parsed : [];
    }
    catch {
        return [];
    }
}
function mapBookmark(r) {
    return {
        bookmarkId: String(r.bookmark_id),
        tapeId: String(r.tape_id),
        pageNumber: Number(r.page_number) || 1,
        sectionLabel: String(r.section_label || ''),
        segmentIndex: Number(r.segment_index) || 0,
        timestampSec: Number(r.timestamp_sec) || 0,
        phrase: String(r.phrase || ''),
        note: String(r.note || ''),
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : '',
    };
}
function mapWatch(r) {
    return {
        watchId: String(r.watch_id),
        label: String(r.label || ''),
        senderFilter: String(r.sender_filter || ''),
        subjectFilter: String(r.subject_filter || ''),
        filenameFilter: String(r.filename_filter || '.pdf'),
        mode: r.mode === 'explain' ? 'explain' : 'read',
        voice: String(r.voice || 'default'),
        autoRender: Boolean(r.auto_render),
        enabled: Boolean(r.enabled),
        lastSyncedAt: r.last_synced_at ? new Date(r.last_synced_at).toISOString() : null,
        lastHitAt: r.last_hit_at ? new Date(r.last_hit_at).toISOString() : null,
        hitCount: Number(r.hit_count) || 0,
        updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : '',
    };
}
function mapTapeInternal(row, bookmarks = []) {
    const tapeId = String(row.tape_id);
    const rawSegments = parseJsonArray(row.segments);
    const pagesMeta = parseJsonArray(row.pages_meta);
    const videoRelpath = String(row.video_relpath || '');
    const synthesizedSegments = rawSegments.filter((s) => Boolean(s.audioRelpath)).length;
    const segments = rawSegments.map((s) => ({
        index: s.index,
        page: s.page,
        sectionLabel: s.sectionLabel,
        text: s.text,
        spokenText: s.spokenText,
        startSec: Number(s.startSec) || 0,
        endSec: Number(s.endSec) || 0,
        durationSec: Number(s.durationSec) || 0,
        audioReady: Boolean(s.audioRelpath),
        audioUrl: s.audioRelpath ? `/api/education/read-to-me/tapes/${tapeId}/audio/${s.index}` : null,
    }));
    const pages = pagesMeta.map((p) => ({
        page: p.page,
        previewUrl: p.hasPreview ? `/api/education/read-to-me/tapes/${tapeId}/pages/${p.page}` : null,
    }));
    return {
        tapeId,
        title: String(row.title || 'Untitled Reading'),
        sourceKind: String(row.source_kind || 'pdf'),
        mode: String(row.mode || 'read'),
        voice: String(row.voice || 'default'),
        sourceName: String(row.source_name || ''),
        pageCount: Number(row.page_count) || 1,
        totalDurationSec: Number(row.total_duration_sec) || 0,
        videoStatus: String(row.video_status || 'pending'),
        hasVideo: Boolean(videoRelpath) && row.video_status === 'ready',
        videoUrl: row.video_status === 'ready' && videoRelpath ? `/api/education/read-to-me/tapes/${tapeId}/video` : null,
        videoRenderedSegments: Number(row.video_rendered_segments) || 0,
        synthesizedSegments,
        segments,
        pages,
        explanationSummary: String(row.explanation_summary || ''),
        bookmarks,
        createdAt: row.created_at ? new Date(row.created_at).toISOString() : '',
        updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : '',
        rawSegments,
        videoRelpath,
        pagesMeta,
        userSub: String(row.user_sub || ''),
    };
}
function stripInternalTape(tape) {
    const { rawSegments: _r, videoRelpath: _v, pagesMeta: _p, userSub: _u, ...pub } = tape;
    return pub;
}
const TAPE_COLS = [
    'tape_id', 'student_id', 'tenant_id', 'user_sub', 'title', 'source_kind', 'mode', 'voice',
    'source_name', 'source_ref', 'page_count', 'total_duration_sec', 'video_status', 'video_relpath',
    'video_rendered_segments', 'segments', 'pages_meta', 'explanation_summary', 'created_at', 'updated_at',
].join(', ');
const BOOKMARK_COLS = [
    'bookmark_id', 'tape_id', 'student_id', 'tenant_id', 'user_sub',
    'page_number', 'section_label', 'segment_index', 'timestamp_sec', 'phrase', 'note', 'created_at',
].join(', ');
const WATCH_COLS = [
    'watch_key', 'watch_id', 'student_id', 'tenant_id', 'user_sub', 'label', 'sender_filter',
    'subject_filter', 'filename_filter', 'mode', 'voice', 'auto_render', 'enabled',
    'last_synced_at', 'last_hit_at', 'hit_count', 'created_at', 'updated_at',
].join(', ');
/** Prepare normalized SQL values for `INSERT INTO lm_read_tapes`. */
function buildTapeInsertParams(actor, userSub, input) {
    const tapeId = input.tapeId && UUID_RE.test(input.tapeId) ? input.tapeId : (0, node_crypto_1.randomUUID)();
    const initialSegments = input.segments.map((s) => ({
        ...s, startSec: 0, endSec: 0, durationSec: 0, audioRelpath: '',
    }));
    const timed = (0, education_read_to_me_media_1.recomputeTimings)(initialSegments);
    const pages = Math.max(1, input.pageCount);
    const pagesMeta = input.pagesMeta || Array.from({ length: pages }, (_, i) => ({ page: i + 1, hasPreview: false }));
    return [
        tapeId, actor.studentId, actor.tenantId, userSub,
        input.title.slice(0, 180), input.sourceKind, input.mode, input.voice.slice(0, 40),
        input.sourceName.slice(0, 240), String(input.sourceRef || '').slice(0, 500),
        pages, timed.totalDurationSec,
        JSON.stringify(timed.segments), JSON.stringify(pagesMeta),
        String(input.explanationSummary || '').slice(0, 4000),
    ];
}
/** Insert one new Read to Me tape owned by the resolved student and tenant. */
async function createTapeRecord(pool, actor, userSub, input) {
    const params = buildTapeInsertParams(actor, userSub, input);
    const row = await (0, education_transactions_1.schoolTransaction)(pool, async (client) => {
        const res = await client.query(`INSERT INTO lm_read_tapes (
         tape_id, student_id, tenant_id, user_sub, title, source_kind, mode, voice,
         source_name, source_ref, page_count, total_duration_sec, video_status,
         segments, pages_meta, explanation_summary
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'pending',$13::jsonb,$14::jsonb,$15)
       RETURNING ${TAPE_COLS}`, params);
        return res.rows[0];
    });
    return mapTapeInternal(row, []);
}
/** List the caller's own Read to Me tapes newest first, with bookmark counts. */
async function listTapesForStudent(pool, actor, limit = 40) {
    const bounded = Math.min(Math.max(1, Math.trunc(limit)), 100);
    const tapesRes = await pool.query(`SELECT tape_id, title, source_kind, mode, voice, source_name, page_count,
            total_duration_sec, video_status, video_relpath, video_rendered_segments,
            segments, created_at, updated_at
       FROM lm_read_tapes
      WHERE student_id = $1 AND tenant_id = $2
      ORDER BY created_at DESC
      LIMIT $3`, [actor.studentId, actor.tenantId, bounded]);
    const bmRes = await pool.query(`SELECT tape_id FROM lm_read_bookmarks WHERE student_id = $1 AND tenant_id = $2`, [actor.studentId, actor.tenantId]);
    const counts = new Map();
    for (const r of bmRes.rows) {
        const id = String(r.tape_id);
        counts.set(id, (counts.get(id) || 0) + 1);
    }
    return tapesRes.rows.map((r) => {
        const segs = parseJsonArray(r.segments);
        const id = String(r.tape_id);
        return {
            tapeId: id,
            title: String(r.title || ''),
            sourceKind: String(r.source_kind || 'pdf'),
            mode: String(r.mode || 'read'),
            voice: String(r.voice || 'default'),
            sourceName: String(r.source_name || ''),
            pageCount: Number(r.page_count) || 1,
            totalDurationSec: Number(r.total_duration_sec) || 0,
            videoStatus: String(r.video_status || 'pending'),
            hasVideo: Boolean(r.video_relpath) && r.video_status === 'ready',
            videoUrl: r.video_status === 'ready' && r.video_relpath ? `/api/education/read-to-me/tapes/${id}/video` : null,
            segmentCount: segs.length,
            synthesizedSegments: segs.filter((s) => Boolean(s.audioRelpath)).length,
            bookmarkCount: counts.get(id) || 0,
            createdAt: r.created_at ? new Date(r.created_at).toISOString() : '',
        };
    });
}
/** Load one tape plus its ordered bookmarks for the resolved student and tenant. */
async function getTapeForStudent(pool, actor, tapeId) {
    if (!UUID_RE.test(tapeId))
        return null;
    const res = await pool.query(`SELECT ${TAPE_COLS} FROM lm_read_tapes WHERE tape_id = $1 AND student_id = $2 AND tenant_id = $3 LIMIT 1`, [tapeId, actor.studentId, actor.tenantId]);
    const row = res.rows[0];
    if (!row)
        return null;
    const bmRes = await pool.query(`SELECT ${BOOKMARK_COLS} FROM lm_read_bookmarks
      WHERE tape_id = $1 AND student_id = $2 AND tenant_id = $3
      ORDER BY timestamp_sec ASC, created_at ASC`, [tapeId, actor.studentId, actor.tenantId]);
    return mapTapeInternal(row, bmRes.rows.map(mapBookmark));
}
/** Persist synthesized segments, measured timings, video status, or page preview metadata. */
async function updateTapeMediaState(pool, actor, tapeId, patch) {
    if (!UUID_RE.test(tapeId))
        return null;
    await (0, education_transactions_1.schoolTransaction)(pool, async (client) => {
        const sets = ['updated_at = NOW()'];
        const vals = [tapeId, actor.studentId, actor.tenantId];
        const push = (col, val, cast = '') => {
            vals.push(val);
            sets.push(`${col} = $${vals.length}${cast}`);
        };
        if (patch.segments)
            push('segments', JSON.stringify(patch.segments), '::jsonb');
        if (patch.totalDurationSec !== undefined)
            push('total_duration_sec', patch.totalDurationSec);
        if (patch.videoStatus)
            push('video_status', patch.videoStatus);
        if (patch.videoRelpath !== undefined)
            push('video_relpath', patch.videoRelpath);
        if (patch.videoRenderedSegments !== undefined)
            push('video_rendered_segments', patch.videoRenderedSegments);
        if (patch.pagesMeta)
            push('pages_meta', JSON.stringify(patch.pagesMeta), '::jsonb');
        await client.query(`UPDATE lm_read_tapes SET ${sets.join(', ')} WHERE tape_id = $1 AND student_id = $2 AND tenant_id = $3`, vals);
    });
    return getTapeForStudent(pool, actor, tapeId);
}
/** Delete an owner's tape row and return its user_sub so callers can clean lasting media. */
async function deleteTapeForStudent(pool, actor, tapeId) {
    if (!UUID_RE.test(tapeId))
        return null;
    return (0, education_transactions_1.schoolTransaction)(pool, async (client) => {
        const res = await client.query(`DELETE FROM lm_read_tapes WHERE tape_id = $1 AND student_id = $2 AND tenant_id = $3 RETURNING user_sub`, [tapeId, actor.studentId, actor.tenantId]);
        return res.rows[0]?.user_sub ? String(res.rows[0].user_sub) : null;
    });
}
/** Save a durable bookmark pointing at an exact page, section, segment, and timestamp. */
async function createBookmark(pool, actor, userSub, tapeId, input) {
    if (!UUID_RE.test(tapeId))
        return null;
    return (0, education_transactions_1.schoolTransaction)(pool, async (client) => {
        const owner = await client.query(`SELECT 1 FROM lm_read_tapes WHERE tape_id = $1 AND student_id = $2 AND tenant_id = $3 LIMIT 1`, [tapeId, actor.studentId, actor.tenantId]);
        if (!owner.rows[0])
            return null;
        const bookmarkId = (0, node_crypto_1.randomUUID)();
        const res = await client.query(`INSERT INTO lm_read_bookmarks (
         bookmark_id, tape_id, student_id, tenant_id, user_sub,
         page_number, section_label, segment_index, timestamp_sec, phrase, note
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING ${BOOKMARK_COLS}`, [
            bookmarkId, tapeId, actor.studentId, actor.tenantId, userSub,
            Math.max(1, Math.trunc(Number(input.pageNumber) || 1)),
            String(input.sectionLabel || '').slice(0, 80),
            Math.max(0, Math.trunc(Number(input.segmentIndex) || 0)),
            Math.max(0, Number(input.timestampSec) || 0),
            String(input.phrase || '').slice(0, 400),
            String(input.note || '').slice(0, 500),
        ]);
        return mapBookmark(res.rows[0]);
    });
}
/** Delete one bookmark owned by the resolved student. */
async function deleteBookmark(pool, actor, tapeId, bookmarkId) {
    if (!UUID_RE.test(tapeId) || !UUID_RE.test(bookmarkId))
        return false;
    return (0, education_transactions_1.schoolTransaction)(pool, async (client) => {
        const res = await client.query(`DELETE FROM lm_read_bookmarks
        WHERE bookmark_id = $1 AND tape_id = $2 AND student_id = $3 AND tenant_id = $4
        RETURNING bookmark_id`, [bookmarkId, tapeId, actor.studentId, actor.tenantId]);
        return res.rows.length > 0;
    });
}
/** Normalize a caller-provided watch slug or derive one safely from label/sender. */
function normalizeWatchId(raw, fallbackSource) {
    const s = String(raw || fallbackSource || 'assignment-watch').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
    if (WATCH_SLUG_RE.test(s))
        return s;
    return `watch-${(0, node_crypto_1.randomUUID)().slice(0, 8)}`;
}
/** List all Read to Me email assignment watch rules and recent processed hits for this learner. */
async function listWatchesForStudent(pool, actor) {
    const wRes = await pool.query(`SELECT ${WATCH_COLS} FROM lm_read_watches WHERE student_id = $1 AND tenant_id = $2 ORDER BY created_at DESC LIMIT 50`, [actor.studentId, actor.tenantId]);
    const hRes = await pool.query(`SELECT watch_id, message_id, attachment_id, sender, subject, filename, tape_id, detected_at
       FROM lm_read_watch_hits
      WHERE student_id = $1 AND tenant_id = $2
      ORDER BY detected_at DESC
      LIMIT 25`, [actor.studentId, actor.tenantId]);
    return {
        watches: wRes.rows.map(mapWatch),
        recentHits: hRes.rows.map((r) => ({
            watchId: String(r.watch_id),
            messageId: String(r.message_id),
            attachmentId: String(r.attachment_id),
            sender: String(r.sender || ''),
            subject: String(r.subject || ''),
            filename: String(r.filename || ''),
            tapeId: r.tape_id ? String(r.tape_id) : null,
            detectedAt: r.detected_at ? new Date(r.detected_at).toISOString() : '',
        })),
    };
}
/** Normalize validated assignment watch rule parameters shared by insert and update. */
function normalizeWatchFields(input) {
    const watchId = normalizeWatchId(input.watchId, input.senderFilter || input.label);
    const mode = input.mode === 'explain' ? 'explain' : 'read';
    return {
        watchId,
        sharedParams: [
            input.label.slice(0, 140),
            String(input.senderFilter || '').slice(0, 200),
            String(input.subjectFilter || '').slice(0, 200),
            String(input.filenameFilter || '.pdf').slice(0, 80),
            mode,
            String(input.voice || 'default').slice(0, 40),
            input.autoRender !== false,
            input.enabled !== false,
        ],
    };
}
/** Create or update one automated Read to Me email assignment watch rule. */
async function upsertWatchForStudent(pool, actor, userSub, input) {
    const { watchId, sharedParams } = normalizeWatchFields(input);
    const watchKey = `${actor.studentId}|${watchId}`;
    const row = await (0, education_transactions_1.schoolTransaction)(pool, async (client) => {
        const existing = await client.query(`SELECT watch_key FROM lm_read_watches WHERE watch_key = $1 AND student_id = $2 AND tenant_id = $3`, [watchKey, actor.studentId, actor.tenantId]);
        if (existing.rows[0]) {
            const upd = await client.query(`UPDATE lm_read_watches
            SET label = $4, sender_filter = $5, subject_filter = $6, filename_filter = $7,
                mode = $8, voice = $9, auto_render = $10, enabled = $11, updated_at = NOW()
          WHERE watch_key = $1 AND student_id = $2 AND tenant_id = $3
          RETURNING ${WATCH_COLS}`, [watchKey, actor.studentId, actor.tenantId, ...sharedParams]);
            return upd.rows[0];
        }
        const ins = await client.query(`INSERT INTO lm_read_watches (
         watch_key, watch_id, student_id, tenant_id, user_sub, label,
         sender_filter, subject_filter, filename_filter, mode, voice, auto_render, enabled
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING ${WATCH_COLS}`, [watchKey, watchId, actor.studentId, actor.tenantId, userSub, ...sharedParams]);
        return ins.rows[0];
    });
    return mapWatch(row);
}
/** Delete one Read to Me assignment watch rule for this student. */
async function deleteWatchForStudent(pool, actor, watchId) {
    const slug = normalizeWatchId(watchId);
    return (0, education_transactions_1.schoolTransaction)(pool, async (client) => {
        const res = await client.query(`DELETE FROM lm_read_watches WHERE watch_id = $1 AND student_id = $2 AND tenant_id = $3 RETURNING watch_id`, [slug, actor.studentId, actor.tenantId]);
        return res.rows.length > 0;
    });
}
/** Check or record an email attachment ingestion hit so each assignment PDF turns into one tape only. */
async function claimWatchHit(pool, actor, userSub, input) {
    const watchId = normalizeWatchId(input.watchId);
    const hitKey = `${actor.studentId}|${watchId}|${input.messageId.slice(0, 180)}|${input.attachmentId.slice(0, 180)}`;
    return (0, education_transactions_1.schoolTransaction)(pool, async (client) => {
        const seen = await client.query(`SELECT tape_id FROM lm_read_watch_hits WHERE hit_key = $1 AND student_id = $2 AND tenant_id = $3`, [hitKey, actor.studentId, actor.tenantId]);
        if (seen.rows[0]) {
            return { alreadyProcessed: true, tapeId: seen.rows[0].tape_id ? String(seen.rows[0].tape_id) : null };
        }
        await client.query(`INSERT INTO lm_read_watch_hits (
         hit_key, student_id, tenant_id, user_sub, watch_id, message_id, attachment_id, sender, subject, filename, tape_id
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [
            hitKey, actor.studentId, actor.tenantId, userSub, watchId,
            input.messageId.slice(0, 240), input.attachmentId.slice(0, 240),
            String(input.sender || '').slice(0, 240), String(input.subject || '').slice(0, 240),
            String(input.filename || '').slice(0, 240), input.tapeId || null,
        ]);
        await client.query(`UPDATE lm_read_watches SET hit_count = hit_count + 1, last_hit_at = NOW(), last_synced_at = NOW(), updated_at = NOW()
        WHERE watch_id = $1 AND student_id = $2 AND tenant_id = $3`, [watchId, actor.studentId, actor.tenantId]);
        return { alreadyProcessed: false, tapeId: input.tapeId || null };
    });
}
