
import * as path from 'path';
import { Router, type Request, type Response } from 'express';
import {
  buildLifeDirectoryJson,
  filterLifeApps,
  findCallerOverrideHeader,
  LIFE_APPS,
  LIFE_CATEGORIES,
  LIFE_SUMMARY_SCHEMA,
  lifeDirectoryToCsv,
  lifeDirectoryToMarkdown,
  parseDeskFilter,
  summarizeLifeApps,
  type LifeDeskFilter,
} from './life-catalog';

const ASSETS: Record<string, string> = {
  'desk.css': 'text/css; charset=utf-8',
  'desk.mjs': 'application/javascript; charset=utf-8',
};

function callerSub(req: Request): string | null {
  const oidc = (req as any).oidc;
  const sub = oidc?.user?.sub || oidc?.user?.oid;
  return sub && oidc?.isAuthenticated?.() === true ? String(sub) : null;
}

function guardRead(req: Request, res: Response): { sub: string; filter: LifeDeskFilter } | null {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const sub = callerSub(req);
  if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return null; }
  const override = findCallerOverrideHeader(req.headers as Record<string, unknown>);
  if (override) {
    res.status(400).json({ error: 'caller_override_refused', header: override });
    return null;
  }
  try {
    return { sub, filter: parseDeskFilter((req.query || {}) as Record<string, unknown>) };
  } catch {
    res.status(400).json({ error: 'invalid_life_filter' });
    return null;
  }
}

/** @description Read-only Life Desk launcher router mounted at /api/life/desk (oidc, no-sql-write). */
export function createLifeDeskRoutes(ctx: { appPackageDir?: string } = {}): Router {
  const router = Router();
  const toolsDir = ctx.appPackageDir ? path.join(ctx.appPackageDir, 'tools') : path.resolve(__dirname, '../tools');

  router.get('/', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(path.join(toolsDir, 'desk.html'));
  });

  for (const [file, mime] of Object.entries(ASSETS)) {
    router.get(`/${file}`, (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Type', mime);
      res.sendFile(path.join(toolsDir, file));
    });
  }

  registerDeskDataRoutes(router);
  return router;
}

function sendSizedPayload(
  res: Response,
  contentType: string,
  body: string,
  count: number,
  headOnly: boolean,
  attachmentName?: string,
): void {
  res.setHeader('Content-Type', contentType);
  if (attachmentName) {
    res.setHeader('Content-Disposition', `attachment; filename="${attachmentName}"`);
  }
  res.setHeader('X-Export-Count', String(count));
  res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
  if (headOnly) { res.status(200).end(); return; }
  res.status(200).send(body);
}

function handleDeskApps(headOnly: boolean) {
  return (req: Request, res: Response): void => {
    const g = guardRead(req, res);
    if (!g) return;
    const apps = filterLifeApps(LIFE_APPS, g.filter);
    const body = JSON.stringify({
      count: apps.length,
      total: LIFE_APPS.length,
      categories: LIFE_CATEGORIES,
      filter: g.filter,
      summary: summarizeLifeApps(apps),
      apps,
    });
    sendSizedPayload(res, 'application/json; charset=utf-8', body, apps.length, headOnly);
  };
}

function handleDeskSummary(headOnly: boolean) {
  return (req: Request, res: Response): void => {
    const g = guardRead(req, res);
    if (!g) return;
    const apps = filterLifeApps(LIFE_APPS, g.filter);
    const body = JSON.stringify({
      schema: LIFE_SUMMARY_SCHEMA,
      count: apps.length,
      total: LIFE_APPS.length,
      filter: g.filter,
      summary: summarizeLifeApps(apps),
    });
    sendSizedPayload(res, 'application/json; charset=utf-8', body, apps.length, headOnly);
  };
}

function handleDeskDirectory(kind: 'csv' | 'json' | 'md', headOnly: boolean) {
  return (req: Request, res: Response): void => {
    const g = guardRead(req, res);
    if (!g) return;
    const apps = filterLifeApps(LIFE_APPS, g.filter);
    const mime = kind === 'csv'
      ? 'text/csv; charset=utf-8'
      : kind === 'md'
        ? 'text/markdown; charset=utf-8'
        : 'application/json; charset=utf-8';
    const body = kind === 'csv'
      ? lifeDirectoryToCsv(apps)
      : kind === 'md'
        ? lifeDirectoryToMarkdown(apps, g.filter)
        : `${JSON.stringify(buildLifeDirectoryJson(apps, g.filter), null, 2)}\n`;
    sendSizedPayload(res, mime, body, apps.length, headOnly, `life-apps-directory.${kind}`);
  };
}

function registerDeskDataRoutes(router: Router): void {
  if (typeof router.head === 'function') {
    router.head('/apps', handleDeskApps(true));
    router.head('/summary', handleDeskSummary(true));
    router.head('/directory.csv', handleDeskDirectory('csv', true));
    router.head('/directory.json', handleDeskDirectory('json', true));
    router.head('/directory.md', handleDeskDirectory('md', true));
  }
  router.get('/apps', handleDeskApps(false));
  router.get('/summary', handleDeskSummary(false));
  router.get('/directory.csv', handleDeskDirectory('csv', false));
  router.get('/directory.json', handleDeskDirectory('json', false));
  router.get('/directory.md', handleDeskDirectory('md', false));
}
