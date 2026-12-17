"use strict";
/**
 * Strict validation of a study package (version 1) before anything is written.
 *
 * -----------------------------------------------------------------------------
 *
 * @module education-study-package-validate
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.StudyPackageInvalid = exports.DRILL_LANGUAGES = exports.MAX_NOTES_BYTES = exports.MAX_DOWNLOAD_BYTES = exports.MAX_PACKAGE_BYTES = exports.STUDY_PACKAGE_VERSION = void 0;
exports.validateStudyPackage = validateStudyPackage;
/** The package version this build reads. */
exports.STUDY_PACKAGE_VERSION = 1;
/** The whole package stays below the 8 MiB package reply limit with room for the envelope. */
exports.MAX_PACKAGE_BYTES = 6 * 1024 * 1024;
/** One download file, decoded. */
exports.MAX_DOWNLOAD_BYTES = 4 * 1024 * 1024;
/** A topic's notes, in UTF-8 bytes. */
exports.MAX_NOTES_BYTES = 40 * 1024;
/** Drill languages the code box knows. */
exports.DRILL_LANGUAGES = ['python', 'javascript', 'typescript', 'java', 'abap', 'sql', 'text'];
const LIMITS = { topics: 30, sources: 100, flashcards: 100, quiz: 30, drills: 20, downloads: 10, schedule: 60 };
const SLUG = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const APP_SLUG = /^[a-z][a-z0-9-]{0,63}$/;
const MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,63}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,63}$/;
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9 ._()+-]{0,119}$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const SSN = /\b\d{3}-\d{2}-\d{4}\b/;
/** A refused package: every problem found, capped so the reply stays small. */
class StudyPackageInvalid extends Error {
    problems;
    constructor(problems) {
        super(`The study package is not valid: ${problems.slice(0, 3).map(p => `${p.path} ${p.message}`).join('; ')}`);
        this.problems = problems;
    }
}
exports.StudyPackageInvalid = StudyPackageInvalid;
/** Collects problems while the package is read; reading goes on so the sender sees them all. */
class Reader {
    problems = [];
    fail(path, message) {
        if (this.problems.length < 40)
            this.problems.push({ path, message });
    }
    object(value, path, allowed) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
            this.fail(path, 'must be an object');
            return {};
        }
        for (const key of Object.keys(value))
            if (!allowed.includes(key))
                this.fail(`${path}.${key}`, 'is not a field of a version 1 study package');
        return value;
    }
    array(value, path, max, required = false) {
        if (value === undefined || value === null) {
            if (required)
                this.fail(path, 'is required');
            return [];
        }
        if (!Array.isArray(value)) {
            this.fail(path, 'must be a list');
            return [];
        }
        if (value.length > max) {
            this.fail(path, `may hold at most ${max} entries`);
            return value.slice(0, max);
        }
        return value;
    }
    text(value, path, max, options = {}) {
        if (value === undefined || value === null || value === '') {
            if (options.required)
                this.fail(path, 'is required');
            return '';
        }
        if (typeof value !== 'string') {
            this.fail(path, 'must be text');
            return '';
        }
        // A one-line field with a line break from text extraction is read as one line, not refused.
        if (!options.multiline)
            value = value.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim();
        const size = options.bytes ? Buffer.byteLength(value, 'utf8') : value.length;
        if (size > max)
            this.fail(path, `is longer than ${options.bytes ? `${max} bytes` : `${max} characters`}`);
        if (CONTROL.test(value))
            this.fail(path, 'holds control characters');
        if (SSN.test(value))
            this.fail(path, 'holds what looks like a Social Security number; leave personal identifiers out');
        if (options.required && !value.trim())
            this.fail(path, 'is required');
        return value;
    }
}
function httpsUrl(r, value, path) {
    const text = r.text(value, path, 2000, { required: true });
    if (!text)
        return '';
    try {
        const url = new URL(text);
        if (url.protocol !== 'https:')
            r.fail(path, 'must be an https link');
        else if (url.username || url.password)
            r.fail(path, 'must not carry a user name or password');
    }
    catch {
        r.fail(path, 'is not a valid link');
    }
    return text;
}
function readSources(r, value, path) {
    return r.array(value, path, LIMITS.sources).map((item, i) => {
        const o = r.object(item, `${path}[${i}]`, ['title', 'url']);
        return { title: r.text(o.title, `${path}[${i}].title`, 200, { required: true }), url: httpsUrl(r, o.url, `${path}[${i}].url`) };
    });
}
function readCards(r, value, path) {
    return r.array(value, path, LIMITS.flashcards).map((item, i) => {
        const o = r.object(item, `${path}[${i}]`, ['front', 'back']);
        return {
            front: r.text(o.front, `${path}[${i}].front`, 500, { required: true, multiline: true }),
            back: r.text(o.back, `${path}[${i}].back`, 1000, { required: true, multiline: true }),
        };
    });
}
function readQuiz(r, value, path) {
    return r.array(value, path, LIMITS.quiz).map((item, i) => {
        const at = `${path}[${i}]`;
        const o = r.object(item, at, ['question', 'choices', 'answer', 'explain']);
        const choices = r.array(o.choices, `${at}.choices`, 4, true).map((c, j) => r.text(c, `${at}.choices[${j}]`, 500, { required: true, multiline: true }));
        if (Array.isArray(o.choices) && o.choices.length < 2)
            r.fail(`${at}.choices`, 'needs two to four choices');
        const answer = o.answer;
        if (!Number.isInteger(answer) || answer < 0 || answer >= Math.max(choices.length, 1)) {
            r.fail(`${at}.answer`, 'must be the index of the correct choice');
        }
        return {
            question: r.text(o.question, `${at}.question`, 1000, { required: true, multiline: true }),
            choices,
            answer: Number(answer) || 0,
            explain: r.text(o.explain, `${at}.explain`, 1000, { multiline: true }),
        };
    });
}
function readCheck(r, value, path, language) {
    if (value === null || value === undefined)
        return null;
    const o = r.object(value, path, ['kind', 'code']);
    if (o.kind !== 'js-tests') {
        r.fail(`${path}.kind`, 'must be js-tests (or the check must be null)');
        return null;
    }
    if (language !== 'javascript')
        r.fail(`${path}.kind`, 'js-tests runs JavaScript only; use a javascript drill or a null check');
    return { kind: 'js-tests', code: r.text(o.code, `${path}.code`, 20000, { required: true, multiline: true }) };
}
function readDrills(r, value, path) {
    const seen = new Set();
    return r.array(value, path, LIMITS.drills).map((item, i) => {
        const at = `${path}[${i}]`;
        const o = r.object(item, at, ['id', 'language', 'task', 'starter', 'answer', 'check']);
        const id = r.text(o.id, `${at}.id`, 64, { required: true });
        if (id && !SLUG.test(id))
            r.fail(`${at}.id`, 'must be lower-case letters, digits, - or _');
        if (seen.has(id))
            r.fail(`${at}.id`, 'repeats another drill id in this topic');
        seen.add(id);
        const language = String(o.language || '');
        if (!exports.DRILL_LANGUAGES.includes(language))
            r.fail(`${at}.language`, `must be one of ${exports.DRILL_LANGUAGES.join(', ')}`);
        return {
            id, language: language,
            task: r.text(o.task, `${at}.task`, 4000, { required: true, multiline: true }),
            starter: r.text(o.starter, `${at}.starter`, 20000, { multiline: true }),
            answer: r.text(o.answer, `${at}.answer`, 20000, { required: true, multiline: true }),
            check: readCheck(r, o.check, `${at}.check`, language),
        };
    });
}
function readTopics(r, value) {
    const seen = new Set();
    const topics = r.array(value, 'topics', LIMITS.topics, true).map((item, i) => {
        const at = `topics[${i}]`;
        const o = r.object(item, at, ['id', 'title', 'notes', 'sources', 'flashcards', 'quiz', 'drills']);
        const id = r.text(o.id, `${at}.id`, 64, { required: true });
        if (id && !SLUG.test(id))
            r.fail(`${at}.id`, 'must be lower-case letters, digits, - or _');
        if (seen.has(id))
            r.fail(`${at}.id`, 'repeats another topic id');
        seen.add(id);
        return {
            id,
            title: r.text(o.title, `${at}.title`, 200, { required: true }),
            notes: r.text(o.notes, `${at}.notes`, exports.MAX_NOTES_BYTES, { multiline: true, bytes: true }),
            sources: readSources(r, o.sources, `${at}.sources`),
            flashcards: readCards(r, o.flashcards, `${at}.flashcards`),
            quiz: readQuiz(r, o.quiz, `${at}.quiz`),
            drills: readDrills(r, o.drills, `${at}.drills`),
        };
    });
    if (Array.isArray(value) && value.length === 0)
        r.fail('topics', 'needs at least one topic');
    return topics;
}
function readDownloads(r, value) {
    const names = new Set();
    return r.array(value, 'downloads', LIMITS.downloads).map((item, i) => {
        const at = `downloads[${i}]`;
        const o = r.object(item, at, ['name', 'mediaType', 'contentBase64']);
        const name = r.text(o.name, `${at}.name`, 120, { required: true });
        if (name && (!FILE_NAME.test(name) || name.includes('..')))
            r.fail(`${at}.name`, 'must be a plain file name (letters, digits, space . _ ( ) + -)');
        if (names.has(name.toLowerCase()))
            r.fail(`${at}.name`, 'repeats another download name');
        names.add(name.toLowerCase());
        const mediaType = r.text(o.mediaType, `${at}.mediaType`, 100, { required: true }).toLowerCase();
        if (mediaType && !MEDIA_TYPE.test(mediaType))
            r.fail(`${at}.mediaType`, 'must be a media type such as application/zip');
        if (/^text\/html|xml|javascript|ecmascript/.test(mediaType))
            r.fail(`${at}.mediaType`, 'cannot be a web page or script');
        const content = typeof o.contentBase64 === 'string' ? o.contentBase64 : '';
        if (!content || !BASE64.test(content) || content.length % 4 !== 0) {
            r.fail(`${at}.contentBase64`, 'must be standard base64');
            return { name, mediaType, bytes: Buffer.alloc(0) };
        }
        if (content.length > Math.ceil(exports.MAX_DOWNLOAD_BYTES / 3) * 4) {
            r.fail(`${at}.contentBase64`, 'is larger than 4 MiB');
            return { name, mediaType, bytes: Buffer.alloc(0) };
        }
        const bytes = Buffer.from(content, 'base64');
        if (bytes.length === 0)
            r.fail(`${at}.contentBase64`, 'is empty');
        if (bytes.length > exports.MAX_DOWNLOAD_BYTES)
            r.fail(`${at}.contentBase64`, 'is larger than 4 MiB');
        return { name, mediaType, bytes };
    });
}
function instant(r, value, path, required) {
    const text = r.text(value, path, 40, { required });
    if (!text)
        return null;
    if (!ISO_INSTANT.test(text) || Number.isNaN(Date.parse(text))) {
        r.fail(path, 'must be an ISO 8601 time with a zone, such as 2026-12-16T19:00:00Z');
        return null;
    }
    return new Date(text).toISOString();
}
function readSchedule(r, value) {
    return r.array(value, 'schedule', LIMITS.schedule).map((item, i) => {
        const at = `schedule[${i}]`;
        const o = r.object(item, at, ['startsAt', 'minutes', 'title']);
        if (!Number.isInteger(o.minutes) || o.minutes < 5 || o.minutes > 600)
            r.fail(`${at}.minutes`, 'must be a whole number from 5 to 600');
        return { startsAt: instant(r, o.startsAt, `${at}.startsAt`, true) || '', minutes: Number(o.minutes) || 0, title: r.text(o.title, `${at}.title`, 200, { required: true }) };
    });
}
function timeZone(r, value) {
    const text = r.text(value, 'class.timeZone', 64);
    if (!text)
        return null;
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: text });
        return text;
    }
    catch {
        r.fail('class.timeZone', 'must be an IANA time zone such as America/Chicago');
        return null;
    }
}
function readClass(r, value) {
    const o = r.object(value, 'class', ['title', 'subtitle', 'dueAt', 'audience', 'subject', 'timeZone']);
    const audience = o.audience === undefined || o.audience === null ? null : o.audience;
    if (audience !== null && audience !== 'adult' && audience !== 'student')
        r.fail('class.audience', 'must be adult or student');
    return {
        title: r.text(o.title, 'class.title', 200, { required: true }),
        subtitle: r.text(o.subtitle, 'class.subtitle', 300),
        dueAt: instant(r, o.dueAt, 'class.dueAt', false),
        audience: audience === 'adult' ? 'adult' : audience === 'student' ? 'student' : null,
        subject: r.text(o.subject, 'class.subject', 100),
        timeZone: timeZone(r, o.timeZone),
    };
}
function readSource(r, value) {
    const o = r.object(value, 'source', ['app', 'ref']);
    const app = r.text(o.app, 'source.app', 64, { required: true });
    if (app && !APP_SLUG.test(app))
        r.fail('source.app', 'must be an application name such as career-hunter');
    const ref = r.text(o.ref, 'source.ref', 200, { required: true });
    return { app, ref: ref.trim() };
}
/**
 * @description Read a study package whole and refuse it with every problem found, before any write.
 * @param value The parsed JSON package.
 * @param byteLength The size of the JSON text the sender sent, when known.
 * @returns The normalized package with decoded downloads.
 * @throws StudyPackageInvalid when anything does not meet version 1.
 */
function validateStudyPackage(value, byteLength = 0) {
    const r = new Reader();
    if (byteLength > exports.MAX_PACKAGE_BYTES)
        r.fail('(package)', 'is larger than 6 MiB');
    const o = r.object(value, '(package)', ['version', 'source', 'class', 'topics', 'downloads', 'schedule']);
    if (o.version !== exports.STUDY_PACKAGE_VERSION)
        r.fail('version', 'must be 1');
    const pkg = {
        version: 1,
        source: readSource(r, o.source),
        class: readClass(r, o.class),
        topics: readTopics(r, o.topics),
        downloads: readDownloads(r, o.downloads),
        schedule: readSchedule(r, o.schedule),
    };
    const downloadBytes = pkg.downloads.reduce((sum, d) => sum + d.bytes.length, 0);
    if (downloadBytes > exports.MAX_PACKAGE_BYTES)
        r.fail('downloads', 'together are larger than 6 MiB');
    if (r.problems.length)
        throw new StudyPackageInvalid(r.problems);
    return pkg;
}
