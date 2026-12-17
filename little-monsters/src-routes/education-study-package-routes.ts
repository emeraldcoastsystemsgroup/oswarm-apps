/**
 * Study package routes: the import another application sends (action study-package-import), the class
 * page's study plan, Code drills, package quizzes, downloads and the progress read-back.
 *
 * -----------------------------------------------------------------------------
 *
 * @module education-study-package-routes
 */

import fs from 'fs';
import { Router, type Request, type Response } from 'express';
import type { AppContext } from '@/app/composition/app-context';
import { createChildLogger } from '@/shared/logger';
import { registerDynamicToolUI } from '@/app/routes/tool-routes';
import { EducationAccessError, resolveAuthedStudent } from './education-access';
import { registerEducationAuthorization } from './education-authorization';
import { renderNotesPdf } from './education-notes-pdf';
import { MAX_PACKAGE_BYTES, StudyPackageInvalid, validateStudyPackage } from './education-study-package-validate';
import { importStudyPackage } from './education-study-package-store';
import { containedPath, lastingRoot } from './education-study-package-records';
import {
  classStudyView, getDrill, listDrills, notesForPdf, ownedDownload, packageProgress,
  recordDrillDone, recordTopicStudied, startTopicQuiz,
} from './education-study-package-progress';

const logger = createChildLogger({ module: 'education-study-package-routes' });
const ARTIFACT_REF = /^art_[A-Za-z0-9_-]{8,200}$/;

type LastingReply = Response & { lastingFile?: (relative: string, options?: { filename?: string; inline?: boolean }) => Response };

function sendError(res: Response, err: unknown, fallback: string): void {
  if (err instanceof StudyPackageInvalid) {
    res.status(400).json({ error: 'invalid_study_package', message: err.message, problems: err.problems });
    return;
  }
  if (err instanceof EducationAccessError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  logger.error({ err }, fallback);
  // As the class routes do: the caller's own request failed, so it is told why.
  res.status(500).json({ error: fallback, detail: err instanceof Error ? err.message.slice(0, 300) : undefined });
}

function callerSub(req: Request): string {
  const user = (req as Request & { oidc?: { user?: { sub?: string; oid?: string } } }).oidc?.user;
  const sub = user?.sub || user?.oid;
  if (!sub) throw new EducationAccessError('Not authenticated', 401);
  return String(sub);
}

function parseJson(buffer: Buffer): unknown {
  if (buffer.length > MAX_PACKAGE_BYTES) throw new StudyPackageInvalid([{ path: '(package)', message: 'is larger than 6 MiB' }]);
  try { return JSON.parse(buffer.toString('utf8')); }
  catch { throw new StudyPackageInvalid([{ path: '(package)', message: 'is not valid JSON' }]); }
}

/** The package as sent: a multipart file, an artifact handle, or the JSON body itself. */
async function readPackage(req: Request): Promise<{ value: unknown; bytes: number }> {
  const file = (req as Request & { file?: { buffer: Buffer } }).file;
  if (file?.buffer) return { value: parseJson(file.buffer), bytes: file.buffer.length };
  const body = req.body && typeof req.body === 'object' ? req.body as Record<string, unknown> : {};
  const keys = Object.keys(body);
  if (typeof body.ref === 'string' && keys.every(k => k === 'ref' || k === 'kind')) {
    if (!ARTIFACT_REF.test(body.ref)) throw new EducationAccessError('ref must be an artifact handle', 400);
    const { redeemArtifactViaRelay } = require('@/shared/artifact-exchange');
    const redeemed = await redeemArtifactViaRelay({ port: req.socket?.localPort, callerSub: callerSub(req), ref: body.ref, maxBytes: MAX_PACKAGE_BYTES, request: req });
    if (!redeemed?.ok) throw new EducationAccessError(redeemed?.error || 'Artifact unavailable', redeemed?.status || 404);
    const buffer: Buffer = redeemed.buffer || redeemed.bytes;
    return { value: parseJson(buffer), bytes: buffer.length };
  }
  return { value: body, bytes: Buffer.byteLength(JSON.stringify(body)) };
}

async function importPackage(ctx: AppContext, req: Request, res: Response): Promise<void> {
  const started = Date.now();
  try {
    const actor = await resolveAuthedStudent(req, ctx.pool);
    const sent = await readPackage(req);
    const pkg = validateStudyPackage(sent.value, sent.bytes);
    const result = await importStudyPackage(ctx, actor, pkg);
    if (result.created) {
      registerDynamicToolUI(`lm-class-${result.classId.substring(0, 8)}`, pkg.class.title, 'codicon codicon-book', result.classUrl,
        `class-tutor-${result.classId.substring(0, 8)}`);
    }
    logger.info({ classId: result.classId, created: result.created, topics: result.topics, ms: Date.now() - started }, 'Study package imported');
    res.status(result.created ? 201 : 200).json({ ok: true, ...result, title: pkg.class.title,
      message: `${result.created ? 'Study class ready' : 'Study class updated'}: ${pkg.class.title}` });
  } catch (err) {
    sendError(res, err, 'Study package import failed');
  }
}

async function progress(ctx: AppContext, req: Request, res: Response): Promise<void> {
  try {
    const ref = String(req.query.ref || '').trim();
    if (!ref || ref.length > 200) throw new EducationAccessError('ref is required', 400);
    const actor = await resolveAuthedStudent(req, ctx.pool, { readOnly: true });
    const found = await packageProgress(ctx.pool, actor, ref);
    if (!found) { res.status(404).json({ error: 'not_found', ref }); return; }
    res.json(found);
  } catch (err) {
    sendError(res, err, 'Study progress could not be read');
  }
}

async function streamDownload(ctx: AppContext, req: Request, res: Response): Promise<void> {
  try {
    const actor = await resolveAuthedStudent(req, ctx.pool, { readOnly: true });
    const row = await ownedDownload(ctx.pool, actor, req.params.downloadId);
    const root = lastingRoot();
    const file = row && root ? containedPath(root, row.relpath) : null;
    if (!row || !file || !fs.existsSync(file)) { res.status(404).json({ error: 'Download not found' }); return; }
    res.setHeader('Content-Type', row.media_type || 'application/octet-stream');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const reply = res as LastingReply;
    if (typeof reply.lastingFile === 'function') { reply.lastingFile(row.relpath, { filename: row.name, inline: false }); return; }
    res.attachment(row.name);
    fs.createReadStream(file).pipe(res);
  } catch (err) {
    sendError(res, err, 'Download failed');
  }
}

async function notesPdf(ctx: AppContext, req: Request, res: Response): Promise<void> {
  try {
    const actor = await resolveAuthedStudent(req, ctx.pool, { readOnly: true });
    const notes = await notesForPdf(ctx.pool, actor, req.query.classId);
    if (!notes) { res.status(404).json({ error: 'This class has no study notes' }); return; }
    if (!notes.markdown.trim()) { res.status(409).json({ error: 'The topics of this class have no notes yet' }); return; }
    const name = `${notes.title.replace(/[^\w.\- ]/g, '_').slice(0, 80) || 'study-notes'} - notes.pdf`;
    res.attachment(name);
    res.type('application/pdf');
    res.send(renderNotesPdf(notes.title, notes.markdown));
  } catch (err) {
    sendError(res, err, 'Notes PDF failed');
  }
}

/** Wrap a handler that answers JSON from the signed-in caller. */
function json(ctx: AppContext, work: (actor: Awaited<ReturnType<typeof resolveAuthedStudent>>, req: Request) => Promise<unknown>, status = 200, readOnly = false) {
  return async (req: Request, res: Response): Promise<void> => {
    try {
      const actor = await resolveAuthedStudent(req, ctx.pool, { readOnly });
      const body = await work(actor, req);
      if (body === null) { res.status(404).json({ error: 'not_found' }); return; }
      res.status(status).json(body);
    } catch (err) {
      sendError(res, err, 'Study request failed');
    }
  };
}

/** The import's body readers: a multipart file in the field package, up to 6 MiB. */
function packageUpload(): any {
  const multer = require('multer');
  return multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_PACKAGE_BYTES, files: 1 } }).single('package');
}

/**
 * @description The import under the application's own path, /api/little-monsters/study-packages/import, which the
 * study-package-import artifact action names: the kernel lists a post action only under /api/<application>/.
 * @param ctx Package context.
 * @returns The router for the /api/little-monsters/study-packages mount.
 */
export function createLittleMonstersStudyPackageRoutes(ctx: AppContext): Router {
  registerEducationAuthorization(ctx);
  const router = Router();
  router.post('/import', packageUpload(), (req, res) => importPackage(ctx, req, res));
  return router;
}

/** Register the study-package routes on the /api/education mount. */
export function createEducationStudyPackageRoutes(ctx: AppContext): Router {
  const router = Router();
  router.post('/study-packages/import', packageUpload(), (req, res) => importPackage(ctx, req, res));
  router.get('/study-packages/progress', (req, res) => progress(ctx, req, res));
  router.get('/study-packages/class', json(ctx, (actor, req) => classStudyView(ctx.pool, actor, req.query.classId), 200, true));
  router.post('/study-packages/topics/:topicId/quiz', json(ctx, (actor, req) => startTopicQuiz(ctx.pool, actor, req.params.topicId), 201));
  router.post('/study-packages/topics/:topicId/studied', json(ctx, (actor, req) => recordTopicStudied(ctx, actor, req.params.topicId)));
  router.get('/study-packages/drills', json(ctx, (actor, req) => listDrills(ctx.pool, actor, req.query.classId), 200, true));
  router.get('/study-packages/drills/:drillId', json(ctx, (actor, req) => getDrill(ctx.pool, actor, req.params.drillId), 200, true));
  router.post('/study-packages/drills/:drillId/done', json(ctx, (actor, req) => recordDrillDone(ctx, actor, req.params.drillId, req.body?.result)));
  router.get('/study-packages/downloads/:downloadId', (req, res) => streamDownload(ctx, req, res));
  router.get('/study-packages/notes-pdf', (req, res) => notesPdf(ctx, req, res));
  return router;
}
