
/**
 * Career Hunter surface routes.
 *
 * Native HTML surfaces are package assets. Historical classic-board paths redirect to the native
 * board so a request can no longer create an unbounded persistent Node/Python process pair.
 * @module career-surface-routes
 */
import { type Request, type RequestHandler, type Response, type Router } from 'express';
import path from 'path';
import { createChildLogger } from '@/shared/logger';
import type { AppContext } from '@/app/composition/app-context';
import { handOffPage } from './hand-off-page';

const logger = createChildLogger({ module: 'career-surface-routes' });
const TOOL_DIR = path.resolve(__dirname, '..', 'tools');

/**
 * @description Create a no-cache handler for one package-owned Career surface.
 * @param fileName basename of the HTML asset under the package tools directory
 * @returns Express handler that serves the asset without stale browser caching
 */
export function createCareerToolFileHandler(fileName: string): RequestHandler {
  return (_req: Request, res: Response) => {
    if (typeof res.setHeader === 'function') res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.sendFile(path.join(TOOL_DIR, fileName), (err: unknown) => {
      if (err) {
        logger.error({ err, fileName }, 'career surface serve failed');
        res.status(404).send('Not found');
      }
    });
  };
}

/** Serve one allowlisted static asset and log package/path drift. */
function serveStatic(req: Request, res: Response): void {
  const file = path.basename(String(req.params.file));
  if (file !== 'career-local-sources.json' && !/\.(css|js|mjs|png|svg)$/.test(file)) { res.status(404).end(); return; }
  if (typeof res.setHeader === 'function') res.setHeader('Cache-Control', 'no-cache, must-revalidate, private');
  res.sendFile(path.join(TOOL_DIR, file), (err: unknown) => {
    if (err) {
      logger.error({ err, file }, 'career static asset serve failed');
      res.status(404).end();
    }
  });
}

/**
 * Send retired classic-board URLs on to the bounded native surface with a hand-off page. A kernel relays a package's
 * status, body and content type and no other header, so the 308 these answered never reached the browser (HTTP 500).
 */
function redirectClassicBoard(_req: Request, res: Response): void {
  res.status(200).type('html').send(handOffPage('/api/career-hunter/board-native', 'Open My jobs'));
}

/**
 * The address the Mobile page had. Its swipe deck is the phone layout of the Job Board's New matches stage, so the
 * address hands the browser on to that stage (a hand-off page: a package cannot redirect on the native kernel).
 */
function openNewMatches(_req: Request, res: Response): void {
  res.status(200).type('html').send(handOffPage('/api/career-hunter/board-native?view=matches', 'Open New matches'));
}

/**
 * @description Register package-owned HTML and static surfaces before feature data routes.
 * @param router authenticated Career Hunter router
 * @returns nothing
 */
export function registerCareerSurfaceRoutes(router: Router): void {
  const board:RequestHandler=(req,res,next)=>createCareerToolFileHandler(/^[1-9]\d{0,14}$/.test(String(req.query?.application||''))?'career-application.html':'career-job-lists.html')(req,res,next);
  router.get('/', board);
  router.get('', board);
  router.get('/board-native', board);
  // Search Jobs — the corpus, not the caller's scored matches. Deliberately a separate
  // screen from the board: it works with no résumé indexed, and has no fit/pipeline concept.
  router.get('/search-ui',(req,res,next)=>createCareerToolFileHandler(req.query.view==='matches'?'career-job-lists.html':'career-search.html')(req,res,next));
  router.get('/recruiters-ui', createCareerToolFileHandler('career-recruiters.html'));
  router.get('/strengthen-ui', createCareerToolFileHandler('career-strengthen.html'));
  router.get('/insights-ui', createCareerToolFileHandler('career-insights.html'));
  router.get('/approvals', createCareerToolFileHandler('career-approvals.html'));
  router.get('/settings', createCareerToolFileHandler('career-settings.html'));
  router.get('/home', createCareerToolFileHandler('career-home.html'));
  router.get('/resume-studio', createCareerToolFileHandler('career-resume-studio.html'));
  router.get('/work-history', createCareerToolFileHandler('career-work-history.html'));
  router.get('/mobile', openNewMatches);
  router.get('/submissions', createCareerToolFileHandler('career-submissions.html'));
  router.get('/static/:file', serveStatic);
}

/**
 * @description Keep historical classic-board URLs working without starting persistent children.
 * @param router authenticated Career Hunter router
 * @param _ctx retained context parameter for registrar compatibility
 * @returns nothing
 */
export function registerCareerClassicBoardRoutes(router: Router, _ctx: AppContext): void {
  router.get('/board', redirectClassicBoard);
  router.get('/board/*boardPath', redirectClassicBoard);
}
