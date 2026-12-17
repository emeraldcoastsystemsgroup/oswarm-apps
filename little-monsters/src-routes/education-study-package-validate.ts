/**
 * Strict validation of a study package (version 1) before anything is written.
 *
 * -----------------------------------------------------------------------------
 *
 * @module education-study-package-validate
 */

/** The package version this build reads. */
export const STUDY_PACKAGE_VERSION = 1;
/** The whole package stays below the 8 MiB package reply limit with room for the envelope. */
export const MAX_PACKAGE_BYTES = 6 * 1024 * 1024;
/** One download file, decoded. */
export const MAX_DOWNLOAD_BYTES = 4 * 1024 * 1024;
/** A topic's notes, in UTF-8 bytes. */
export const MAX_NOTES_BYTES = 40 * 1024;
/** Drill languages the code box knows. */
export const DRILL_LANGUAGES = ['python', 'javascript', 'typescript', 'java', 'abap', 'sql', 'text'] as const;

const LIMITS = { topics: 30, sources: 100, flashcards: 100, quiz: 30, drills: 20, downloads: 10, schedule: 60 };
const SLUG = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const APP_SLUG = /^[a-z][a-z0-9-]{0,63}$/;
const MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,63}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,63}$/;
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9 ._()+-]{0,119}$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const SSN = /\b\d{3}-\d{2}-\d{4}\b/;

export type DrillLanguage = typeof DRILL_LANGUAGES[number];

export interface StudySource { title: string; url: string }
export interface StudyCard { front: string; back: string }
export interface StudyQuizQuestion { question: string; choices: string[]; answer: number; explain: string }
export interface StudyDrill {
  id: string;
  language: DrillLanguage;
  task: string;
  starter: string;
  answer: string;
  check: { kind: 'js-tests'; code: string } | null;
}
export interface StudyTopic {
  id: string;
  title: string;
  notes: string;
  sources: StudySource[];
  flashcards: StudyCard[];
  quiz: StudyQuizQuestion[];
  drills: StudyDrill[];
}
export interface StudyDownload { name: string; mediaType: string; bytes: Buffer }
export interface StudyBlock { startsAt: string; minutes: number; title: string }
export interface StudyPackage {
  version: 1;
  source: { app: string; ref: string };
  /** audience is null when the package does not say, so a resend keeps the class's own. */
  class: { title: string; subtitle: string; dueAt: string | null; audience: 'adult' | 'student' | null; subject: string; timeZone: string | null };
  topics: StudyTopic[];
  downloads: StudyDownload[];
  schedule: StudyBlock[];
}

export interface StudyProblem { path: string; message: string }

/** A refused package: every problem found, capped so the reply stays small. */
export class StudyPackageInvalid extends Error {
  constructor(public readonly problems: StudyProblem[]) {
    super(`The study package is not valid: ${problems.slice(0, 3).map(p => `${p.path} ${p.message}`).join('; ')}`);
  }
}

/** Collects problems while the package is read; reading goes on so the sender sees them all. */
class Reader {
  readonly problems: StudyProblem[] = [];
  fail(path: string, message: string): void {
    if (this.problems.length < 40) this.problems.push({ path, message });
  }
  object(value: unknown, path: string, allowed: string[]): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      this.fail(path, 'must be an object');
      return {};
    }
    for (const key of Object.keys(value)) if (!allowed.includes(key)) this.fail(`${path}.${key}`, 'is not a field of a version 1 study package');
    return value as Record<string, unknown>;
  }
  array(value: unknown, path: string, max: number, required = false): unknown[] {
    if (value === undefined || value === null) {
      if (required) this.fail(path, 'is required');
      return [];
    }
    if (!Array.isArray(value)) { this.fail(path, 'must be a list'); return []; }
    if (value.length > max) { this.fail(path, `may hold at most ${max} entries`); return value.slice(0, max); }
    return value;
  }
  text(value: unknown, path: string, max: number, options: { required?: boolean; multiline?: boolean; bytes?: boolean } = {}): string {
    if (value === undefined || value === null || value === '') {
      if (options.required) this.fail(path, 'is required');
      return '';
    }
    if (typeof value !== 'string') { this.fail(path, 'must be text'); return ''; }
    // A one-line field with a line break from text extraction is read as one line, not refused.
    if (!options.multiline) value = value.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim();
    const size = options.bytes ? Buffer.byteLength(value as string, 'utf8') : (value as string).length;
    if (size > max) this.fail(path, `is longer than ${options.bytes ? `${max} bytes` : `${max} characters`}`);
    if (CONTROL.test(value as string)) this.fail(path, 'holds control characters');
    if (SSN.test(value as string)) this.fail(path, 'holds what looks like a Social Security number; leave personal identifiers out');
    if (options.required && !(value as string).trim()) this.fail(path, 'is required');
    return value as string;
  }
}

function httpsUrl(r: Reader, value: unknown, path: string): string {
  const text = r.text(value, path, 2000, { required: true });
  if (!text) return '';
  try {
    const url = new URL(text);
    if (url.protocol !== 'https:') r.fail(path, 'must be an https link');
    else if (url.username || url.password) r.fail(path, 'must not carry a user name or password');
  } catch {
    r.fail(path, 'is not a valid link');
  }
  return text;
}

function readSources(r: Reader, value: unknown, path: string): StudySource[] {
  return r.array(value, path, LIMITS.sources).map((item, i) => {
    const o = r.object(item, `${path}[${i}]`, ['title', 'url']);
    return { title: r.text(o.title, `${path}[${i}].title`, 200, { required: true }), url: httpsUrl(r, o.url, `${path}[${i}].url`) };
  });
}

function readCards(r: Reader, value: unknown, path: string): StudyCard[] {
  return r.array(value, path, LIMITS.flashcards).map((item, i) => {
    const o = r.object(item, `${path}[${i}]`, ['front', 'back']);
    return {
      front: r.text(o.front, `${path}[${i}].front`, 500, { required: true, multiline: true }),
      back: r.text(o.back, `${path}[${i}].back`, 1000, { required: true, multiline: true }),
    };
  });
}

function readQuiz(r: Reader, value: unknown, path: string): StudyQuizQuestion[] {
  return r.array(value, path, LIMITS.quiz).map((item, i) => {
    const at = `${path}[${i}]`;
    const o = r.object(item, at, ['question', 'choices', 'answer', 'explain']);
    const choices = r.array(o.choices, `${at}.choices`, 4, true).map((c, j) => r.text(c, `${at}.choices[${j}]`, 500, { required: true, multiline: true }));
    if (Array.isArray(o.choices) && o.choices.length < 2) r.fail(`${at}.choices`, 'needs two to four choices');
    const answer = o.answer;
    if (!Number.isInteger(answer) || (answer as number) < 0 || (answer as number) >= Math.max(choices.length, 1)) {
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

function readCheck(r: Reader, value: unknown, path: string, language: string): StudyDrill['check'] {
  if (value === null || value === undefined) return null;
  const o = r.object(value, path, ['kind', 'code']);
  if (o.kind !== 'js-tests') { r.fail(`${path}.kind`, 'must be js-tests (or the check must be null)'); return null; }
  if (language !== 'javascript') r.fail(`${path}.kind`, 'js-tests runs JavaScript only; use a javascript drill or a null check');
  return { kind: 'js-tests', code: r.text(o.code, `${path}.code`, 20000, { required: true, multiline: true }) };
}

function readDrills(r: Reader, value: unknown, path: string): StudyDrill[] {
  const seen = new Set<string>();
  return r.array(value, path, LIMITS.drills).map((item, i) => {
    const at = `${path}[${i}]`;
    const o = r.object(item, at, ['id', 'language', 'task', 'starter', 'answer', 'check']);
    const id = r.text(o.id, `${at}.id`, 64, { required: true });
    if (id && !SLUG.test(id)) r.fail(`${at}.id`, 'must be lower-case letters, digits, - or _');
    if (seen.has(id)) r.fail(`${at}.id`, 'repeats another drill id in this topic');
    seen.add(id);
    const language = String(o.language || '');
    if (!(DRILL_LANGUAGES as readonly string[]).includes(language)) r.fail(`${at}.language`, `must be one of ${DRILL_LANGUAGES.join(', ')}`);
    return {
      id, language: language as DrillLanguage,
      task: r.text(o.task, `${at}.task`, 4000, { required: true, multiline: true }),
      starter: r.text(o.starter, `${at}.starter`, 20000, { multiline: true }),
      answer: r.text(o.answer, `${at}.answer`, 20000, { required: true, multiline: true }),
      check: readCheck(r, o.check, `${at}.check`, language),
    };
  });
}

function readTopics(r: Reader, value: unknown): StudyTopic[] {
  const seen = new Set<string>();
  const topics = r.array(value, 'topics', LIMITS.topics, true).map((item, i) => {
    const at = `topics[${i}]`;
    const o = r.object(item, at, ['id', 'title', 'notes', 'sources', 'flashcards', 'quiz', 'drills']);
    const id = r.text(o.id, `${at}.id`, 64, { required: true });
    if (id && !SLUG.test(id)) r.fail(`${at}.id`, 'must be lower-case letters, digits, - or _');
    if (seen.has(id)) r.fail(`${at}.id`, 'repeats another topic id');
    seen.add(id);
    return {
      id,
      title: r.text(o.title, `${at}.title`, 200, { required: true }),
      notes: r.text(o.notes, `${at}.notes`, MAX_NOTES_BYTES, { multiline: true, bytes: true }),
      sources: readSources(r, o.sources, `${at}.sources`),
      flashcards: readCards(r, o.flashcards, `${at}.flashcards`),
      quiz: readQuiz(r, o.quiz, `${at}.quiz`),
      drills: readDrills(r, o.drills, `${at}.drills`),
    };
  });
  if (Array.isArray(value) && value.length === 0) r.fail('topics', 'needs at least one topic');
  return topics;
}

function readDownloads(r: Reader, value: unknown): StudyDownload[] {
  const names = new Set<string>();
  return r.array(value, 'downloads', LIMITS.downloads).map((item, i) => {
    const at = `downloads[${i}]`;
    const o = r.object(item, at, ['name', 'mediaType', 'contentBase64']);
    const name = r.text(o.name, `${at}.name`, 120, { required: true });
    if (name && (!FILE_NAME.test(name) || name.includes('..'))) r.fail(`${at}.name`, 'must be a plain file name (letters, digits, space . _ ( ) + -)');
    if (names.has(name.toLowerCase())) r.fail(`${at}.name`, 'repeats another download name');
    names.add(name.toLowerCase());
    const mediaType = r.text(o.mediaType, `${at}.mediaType`, 100, { required: true }).toLowerCase();
    if (mediaType && !MEDIA_TYPE.test(mediaType)) r.fail(`${at}.mediaType`, 'must be a media type such as application/zip');
    if (/^text\/html|xml|javascript|ecmascript/.test(mediaType)) r.fail(`${at}.mediaType`, 'cannot be a web page or script');
    const content = typeof o.contentBase64 === 'string' ? o.contentBase64 : '';
    if (!content || !BASE64.test(content) || content.length % 4 !== 0) { r.fail(`${at}.contentBase64`, 'must be standard base64'); return { name, mediaType, bytes: Buffer.alloc(0) }; }
    if (content.length > Math.ceil(MAX_DOWNLOAD_BYTES / 3) * 4) { r.fail(`${at}.contentBase64`, 'is larger than 4 MiB'); return { name, mediaType, bytes: Buffer.alloc(0) }; }
    const bytes = Buffer.from(content, 'base64');
    if (bytes.length === 0) r.fail(`${at}.contentBase64`, 'is empty');
    if (bytes.length > MAX_DOWNLOAD_BYTES) r.fail(`${at}.contentBase64`, 'is larger than 4 MiB');
    return { name, mediaType, bytes };
  });
}

function instant(r: Reader, value: unknown, path: string, required: boolean): string | null {
  const text = r.text(value, path, 40, { required });
  if (!text) return null;
  if (!ISO_INSTANT.test(text) || Number.isNaN(Date.parse(text))) { r.fail(path, 'must be an ISO 8601 time with a zone, such as 2026-12-16T19:00:00Z'); return null; }
  return new Date(text).toISOString();
}

function readSchedule(r: Reader, value: unknown): StudyBlock[] {
  return r.array(value, 'schedule', LIMITS.schedule).map((item, i) => {
    const at = `schedule[${i}]`;
    const o = r.object(item, at, ['startsAt', 'minutes', 'title']);
    if (!Number.isInteger(o.minutes) || (o.minutes as number) < 5 || (o.minutes as number) > 600) r.fail(`${at}.minutes`, 'must be a whole number from 5 to 600');
    return { startsAt: instant(r, o.startsAt, `${at}.startsAt`, true) || '', minutes: Number(o.minutes) || 0, title: r.text(o.title, `${at}.title`, 200, { required: true }) };
  });
}

function timeZone(r: Reader, value: unknown): string | null {
  const text = r.text(value, 'class.timeZone', 64);
  if (!text) return null;
  try { new Intl.DateTimeFormat('en-US', { timeZone: text }); return text; }
  catch { r.fail('class.timeZone', 'must be an IANA time zone such as America/Chicago'); return null; }
}

function readClass(r: Reader, value: unknown): StudyPackage['class'] {
  const o = r.object(value, 'class', ['title', 'subtitle', 'dueAt', 'audience', 'subject', 'timeZone']);
  const audience = o.audience === undefined || o.audience === null ? null : o.audience;
  if (audience !== null && audience !== 'adult' && audience !== 'student') r.fail('class.audience', 'must be adult or student');
  return {
    title: r.text(o.title, 'class.title', 200, { required: true }),
    subtitle: r.text(o.subtitle, 'class.subtitle', 300),
    dueAt: instant(r, o.dueAt, 'class.dueAt', false),
    audience: audience === 'adult' ? 'adult' : audience === 'student' ? 'student' : null,
    subject: r.text(o.subject, 'class.subject', 100),
    timeZone: timeZone(r, o.timeZone),
  };
}

function readSource(r: Reader, value: unknown): StudyPackage['source'] {
  const o = r.object(value, 'source', ['app', 'ref']);
  const app = r.text(o.app, 'source.app', 64, { required: true });
  if (app && !APP_SLUG.test(app)) r.fail('source.app', 'must be an application name such as career-hunter');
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
export function validateStudyPackage(value: unknown, byteLength = 0): StudyPackage {
  const r = new Reader();
  if (byteLength > MAX_PACKAGE_BYTES) r.fail('(package)', 'is larger than 6 MiB');
  const o = r.object(value, '(package)', ['version', 'source', 'class', 'topics', 'downloads', 'schedule']);
  if (o.version !== STUDY_PACKAGE_VERSION) r.fail('version', 'must be 1');
  const pkg: StudyPackage = {
    version: 1,
    source: readSource(r, o.source),
    class: readClass(r, o.class),
    topics: readTopics(r, o.topics),
    downloads: readDownloads(r, o.downloads),
    schedule: readSchedule(r, o.schedule),
  };
  const downloadBytes = pkg.downloads.reduce((sum, d) => sum + d.bytes.length, 0);
  if (downloadBytes > MAX_PACKAGE_BYTES) r.fail('downloads', 'together are larger than 6 MiB');
  if (r.problems.length) throw new StudyPackageInvalid(r.problems);
  return pkg;
}
