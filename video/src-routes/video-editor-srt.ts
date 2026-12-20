import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Request, Response, Router } from 'express';
import { EditorError, type TimelineDocument } from './video-editor-types';
import { requireEditorAccess } from './video-authorization';
import { admit, bodyParser, confirm, handler, type RouteEnvironment } from './video-editor-http';
import { baseRevision, editorId, exactFields, projectInput } from './video-editor-validation';

interface CaptionCue {
  id: string;
  text: string;
  start: number;
  end: number;
  position: 'top' | 'center' | 'bottom';
  size: 'small' | 'medium' | 'large';
}

interface SrtModule {
  SRT_MAX_BYTES: number;
  parseSrtToCaptions(text: string, opts: { totalFrames: number }): { cues: CaptionCue[]; skippedAfterEnd: number; clampedCount: number };
  mergeImportedCaptions(existing: CaptionCue[], imported: CaptionCue[], mode?: string): CaptionCue[];
  formatCaptionsAsSrt(captions: unknown): string;
  srtFilename(name: string): string;
}

interface TimelineFramesModule {
  timelineFrames(doc: TimelineDocument): number;
}

/** Import one shipped tools/editor ESM module pinned by its content SHA-256. */
function importPinnedModule<T>(packageDir: string, relPath: string): Promise<T> {
  const file = resolve(packageDir, relPath);
  const url = pathToFileURL(file);
  url.searchParams.set('revision', createHash('sha256').update(readFileSync(file)).digest('hex'));
  return import(url.href) as Promise<T>;
}

/** Stream native SubRip (.srt) attachment with private no-store headers for GET or HEAD. */
function sendSrtAttachment(res: Response, title: string, srt: string, filename: string, headOnly: boolean): void {
  const bytes = Buffer.byteLength(srt, 'utf8');
  res.setHeader('Content-Type', 'application/x-subrip; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Length', String(bytes));
  if (headOnly) { res.status(200).end(); return; }
  res.status(200).send(srt);
}

/** Parse and merge SRT import request body against the loaded owned project document. */
async function buildImportedDocument(
  req: Request,
  currentDoc: TimelineDocument,
  srtMod: SrtModule,
  framesMod: TimelineFramesModule,
): Promise<{ document: TimelineDocument; importedCount: number; totalCues: number; skippedAfterEnd: number; clampedCount: number }> {
  const body = req.body as Record<string, unknown>;
  if (typeof body.srt !== 'string') throw new EditorError(400, 'invalid_video_edit_srt');
  if (Buffer.byteLength(body.srt, 'utf8') > srtMod.SRT_MAX_BYTES) throw new EditorError(413, 'video_edit_srt_too_large');
  const mode = body.mode === undefined ? 'replace' : body.mode;
  if (mode !== 'replace' && mode !== 'append') throw new EditorError(400, 'invalid_video_edit_srt');
  const totalFrames = framesMod.timelineFrames(currentDoc);
  let parsed: { cues: CaptionCue[]; skippedAfterEnd: number; clampedCount: number };
  let merged: CaptionCue[];
  try {
    parsed = srtMod.parseSrtToCaptions(body.srt, { totalFrames });
    const existing = Array.isArray((currentDoc as unknown as { captions?: CaptionCue[] }).captions)
      ? (currentDoc as unknown as { captions: CaptionCue[] }).captions : [];
    merged = srtMod.mergeImportedCaptions(existing, parsed.cues, mode);
  } catch {
    throw new EditorError(400, 'invalid_video_edit_srt');
  }
  const document = { ...currentDoc, captions: merged } as TimelineDocument;
  return {
    document, importedCount: parsed.cues.length, totalCues: merged.length,
    skippedAfterEnd: parsed.skippedAfterEnd, clampedCount: parsed.clampedCount,
  };
}

/**
 * @description Mount SRT subtitle export (JSON + native .srt GET/HEAD attachment) and import routes
 * on the existing /api/video editor router behind own-scoped editor permissions.
 * @param router - Editor Express router. @param env - Shared route environment.
 */
export function registerSrtRoutes(router: Router, env: RouteEnvironment): void {
  const pkgDir = env.ctx.appPackageDir ?? resolve(__dirname, '..');
  const srtModPromise = importPinnedModule<SrtModule>(pkgDir, 'tools/editor/srt-captions.mjs');
  const framesModPromise = importPinnedModule<TimelineFramesModule>(pkgDir, 'tools/editor/timeline-validation.mjs');

  router.get('/editor/projects/:id/captions', admit(env, 'read'), handler(env, 'read', async (req, res, owner) => {
    const project = await env.store.get(owner, editorId(req.params.id));
    await confirm(env, 'read', owner)();
    const srtMod = await srtModPromise;
    const captions = (project.document as unknown as { captions?: unknown[] }).captions ?? [];
    res.json({
      projectId: project.id, title: project.title, revision: project.revision,
      cueCount: Array.isArray(captions) ? captions.length : 0,
      filename: srtMod.srtFilename(project.title), srt: srtMod.formatCaptionsAsSrt(captions),
    });
  }));

  const serveSrt = (headOnly: boolean) => handler(env, 'read', async (req, res, owner) => {
    const project = await env.store.get(owner, editorId(req.params.id));
    await confirm(env, 'read', owner)();
    const srtMod = await srtModPromise;
    const captions = (project.document as unknown as { captions?: unknown[] }).captions ?? [];
    sendSrtAttachment(res, project.title, srtMod.formatCaptionsAsSrt(captions), srtMod.srtFilename(project.title), headOnly);
  });

  router.get('/editor/projects/:id/captions.srt', admit(env, 'read'), serveSrt(false));
  if (typeof (router as unknown as { head?: unknown }).head === 'function') {
    router.head('/editor/projects/:id/captions.srt', admit(env, 'read'), serveSrt(true));
  }

  router.post('/editor/projects/:id/captions/import-srt', admit(env, 'change'), admit(env, 'read'), bodyParser, handler(env, 'change', async (req, res, owner) => {
    exactFields(req.body, ['id', 'baseRevision', 'srt', 'mode']);
    const id = editorId(req.params.id);
    const expected = baseRevision(req.body.baseRevision);
    if (req.body.id !== undefined && editorId(req.body.id) !== id) throw new EditorError(400, 'invalid_video_edit_id');
    await requireEditorAccess(env.ctx, 'read', owner);
    const current = await env.store.get(owner, id);
    if (current.revision !== expected) throw new EditorError(409, 'video_edit_revision_conflict');
    const built = await buildImportedDocument(req, current.document, await srtModPromise, await framesModPromise);
    const input = projectInput({ title: current.document.name, document: built.document }, await env.validator);
    const project = await env.store.save(owner, id, expected, input, async () => {
      await requireEditorAccess(env.ctx, 'read', owner); await requireEditorAccess(env.ctx, 'change', owner);
    });
    res.status(201).json({
      project, importedCount: built.importedCount, totalCues: built.totalCues,
      skippedAfterEnd: built.skippedAfterEnd, clampedCount: built.clampedCount,
    });
  }));
}
