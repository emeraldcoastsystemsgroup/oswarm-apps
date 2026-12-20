/**
 * Consent-gated, owner-only bounded visual inspection route
 * (CREATE-TOOL-CREATE-28: The assistant can see the picture).
 *
 * Renders a bounded (<= 512 px) owner-only composite of the saved project via sharp
 * and measures actual WCAG 2.1 text contrast against the exact rendered pixels
 * beneath each visible text layer, returning both the deterministic pixel findings
 * and the bounded owner-only PNG snapshot for vision-capable assistants — strictly
 * requiring explicit per-request consent: true and [project.view, project.read].
 *
 */
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { type RequestHandler, type Router } from 'express';
import sharp from 'sharp';
import { ProjectError, PROJECT_ASSET_PREFIX, type ProjectContext, type ProjectDocument, type ProjectOwner } from './create-project-types';
import { baseRevision, exactFields, loadProjectAgent, projectId } from './create-project-validation';
import { requireProjectAccess } from './create-project-authorization';
import { readProjectImage } from './create-project-assets';
import { renderProjectRaster, type RasterRenderDeps } from './create-raster-export';
import type { CreateProjectStore } from './create-project-store';

export interface VisualInspectEnv {
  ctx: ProjectContext;
  store: CreateProjectStore;
  dataRoot: string;
}

export interface VisualInspectHelpers {
  admit: (action: 'view' | 'read' | 'create' | 'change' | 'delete' | 'export' | 'generate') => RequestHandler;
  handler: (action: 'view' | 'read' | 'create' | 'change' | 'delete' | 'export' | 'generate', fn: (req: any, res: any, owner: ProjectOwner) => Promise<void>) => RequestHandler;
  bodyParser: RequestHandler;
}

interface VisualInspectModule {
  evaluateTextReadability: (layer: Record<string, unknown>, doc: ProjectDocument, backdropRgba: Uint8Array, renderW: number, renderH: number) => Record<string, unknown>;
  analyzeVisualComposition: (fullRgba: Uint8Array, width: number, height: number) => Record<string, unknown>;
  summarizeVisualInspection: (input: { textReadability: Record<string, unknown>[]; composition: Record<string, unknown>; question?: string }) => {
    headlineLayerId: string | null; headlineReadable: boolean | null; overallReadable: boolean; issues: string[]; answer: string;
  };
}

const visualCache = new Map<string, Promise<VisualInspectModule>>();

function loadVisualInspect(packageRoot: string): Promise<VisualInspectModule> {
  const file = resolve(packageRoot, 'tools', 'editor', 'visual-inspect.mjs');
  let loaded = visualCache.get(file);
  if (!loaded) {
    const url = pathToFileURL(file);
    loaded = import(url.href) as Promise<VisualInspectModule>;
    visualCache.set(file, loaded);
  }
  return loaded;
}

function parseVisualInspectInput(body: Record<string, unknown>) {
  exactFields(body, ['id', 'baseRevision', 'consent', 'question', 'maxDimension', 'includeImage']);
  if (body.consent !== true) {
    throw new ProjectError(400, 'visual_inspect_consent_required', 'Visual inspection requires explicit consent: true before rendering project pixels');
  }
  const expectedRev = body.baseRevision === undefined ? undefined : baseRevision(body.baseRevision);
  const question = body.question === undefined ? '' : String(body.question).trim();
  if (question.length > 400) throw new ProjectError(400, 'invalid_visual_inspect_request', 'Question must be at most 400 characters');
  let maxDimension = 512;
  if (body.maxDimension !== undefined) {
    const n = Number(body.maxDimension);
    if (!Number.isInteger(n) || n < 64 || n > 512) {
      throw new ProjectError(400, 'invalid_visual_inspect_request', 'maxDimension must be an integer between 64 and 512');
    }
    maxDimension = n;
  }
  if (body.includeImage !== undefined && typeof body.includeImage !== 'boolean') {
    throw new ProjectError(400, 'invalid_visual_inspect_request', 'includeImage must be a boolean');
  }
  return { expectedRev, question, maxDimension, includeImage: body.includeImage !== false };
}

function boundedDims(docW: number, docH: number, maxDim: number): { width: number; height: number } {
  const longest = Math.max(1, docW, docH);
  if (longest <= maxDim) return { width: Math.max(1, Math.round(docW)), height: Math.max(1, Math.round(docH)) };
  const s = maxDim / longest;
  return { width: Math.max(1, Math.round(docW * s)), height: Math.max(1, Math.round(docH * s)) };
}

async function renderRgba(doc: ProjectDocument, dims: { width: number; height: number }, deps: RasterRenderDeps) {
  const rendered = await renderProjectRaster(doc, { format: 'png', quality: 92, width: dims.width, height: dims.height }, deps);
  const raw = await sharp(rendered.bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { bytes: rendered.bytes, sha256: rendered.sha256, rgba: new Uint8Array(raw.data), width: raw.info.width, height: raw.info.height };
}

function visibleTextTargets(doc: ProjectDocument): Array<{ layer: Record<string, unknown>; index: number }> {
  const layers = (Array.isArray(doc.layers) ? doc.layers : []) as Array<Record<string, unknown>>;
  const childIds = new Set<string>();
  for (const l of layers) if (l.type === 'group' && Array.isArray(l.children)) for (const cid of l.children) childIds.add(String(cid));
  const out: Array<{ layer: Record<string, unknown>; index: number }> = [];
  for (let i = 0; i < layers.length && out.length < 16; i++) {
    const l = layers[i];
    if (l.type === 'text' && l.visible !== false && !childIds.has(String(l.id))) out.push({ layer: l, index: i });
  }
  return out;
}

/** Register consent-gated owner-only visual inspection route (POST /projects/:id/visual-inspect). */
export function registerVisualInspectRoutes(router: Router, env: VisualInspectEnv, helpers: VisualInspectHelpers, packageRoot: string): void {
  const visual = loadVisualInspect(packageRoot);
  const agent = loadProjectAgent(packageRoot);

  router.post('/projects/:id/visual-inspect', helpers.admit('read'), helpers.bodyParser, helpers.handler('read', async (req, res, owner) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const id = projectId(req.params.id);
    if (body.id !== undefined && projectId(body.id) !== id) throw new ProjectError(400, 'invalid_project_id');
    const opts = parseVisualInspectInput(body);

    const current = await env.store.get(owner, id);
    if (opts.expectedRev !== undefined && current.revision !== opts.expectedRev) throw new ProjectError(409, 'project_revision_conflict');
    await requireProjectAccess(env.ctx, 'read', owner);

    const doc = current.document;
    const tools = await agent;
    const mod = await visual;
    const dims = boundedDims(Number(doc.width), Number(doc.height), opts.maxDimension);
    const assetCache = new Map<string, Buffer>();
    const deps: RasterRenderDeps = {
      exportSvg: (d) => tools.exportProjectSvgForAgent(d),
      readAsset: async (uuid) => {
        if (!assetCache.has(uuid)) assetCache.set(uuid, await readProjectImage(env.dataRoot, env.store, owner, uuid));
        return assetCache.get(uuid)!;
      },
      applyRetouch: tools.applyRetouchStrokes,
      applyTransformWarp: tools.applyLayerTransformWarp,
    };

    const full = await renderRgba(doc, dims, deps);
    const allLayers = (Array.isArray(doc.layers) ? doc.layers : []) as Array<Record<string, unknown>>;
    const textReadability: Record<string, unknown>[] = [];
    for (const target of visibleTextTargets(doc)) {
      const belowDoc = { ...doc, layers: allLayers.slice(0, target.index) } as ProjectDocument;
      const below = await renderRgba(belowDoc, { width: full.width, height: full.height }, deps);
      textReadability.push(mod.evaluateTextReadability(target.layer, doc, below.rgba, full.width, full.height));
    }

    const composition = mod.analyzeVisualComposition(full.rgba, full.width, full.height);
    const summary = mod.summarizeVisualInspection({ textReadability, composition, question: opts.question });
    await requireProjectAccess(env.ctx, 'read', owner);

    const sha = full.sha256 || createHash('sha256').update(full.bytes).digest('hex');
    const renderSnapshot = opts.includeImage
      ? {
          mimeType: 'image/png',
          width: full.width,
          height: full.height,
          bytes: full.bytes.length,
          sha256: sha,
          dataUrl: `data:image/png;base64,${full.bytes.toString('base64')}`,
        }
      : null;

    res.json({
      projectId: id,
      revision: current.revision,
      consentVerified: true,
      dimensions: { width: Number(doc.width), height: Number(doc.height) },
      renderedDimensions: { width: full.width, height: full.height },
      question: opts.question || null,
      ...summary,
      textReadability,
      composition,
      ...(renderSnapshot ? { renderSnapshot } : {}),
    });
  }));
}
