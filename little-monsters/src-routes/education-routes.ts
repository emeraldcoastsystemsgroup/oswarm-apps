/**
 * Education Routes - Little Monsters Platform API
 *
 * Composes focused education route modules and serves bundled application UI.
 *
 * ---------------------------------------------------------------------------
 *
 * @module education-routes
 */

import * as path from 'path';
import {
  Router,
  static as expressStatic,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import { createChildLogger } from '@/shared/logger';
import type { AppContext } from '@/app/composition/app-context';
import { createEducationAssignmentRoutes } from './education-assignment-routes';
import { createEducationCatalogRoutes } from './education-catalog-routes';
import { createEducationClassRoutes } from './education-class-routes';
import { createEducationLectureRoutes } from './education-lecture-routes';
import { createEducationMaterialsRoutes } from './education-materials-routes';
import { createEducationBookRoutes } from './education-book-routes';
import { createEducationProgressRoutes } from './education-progress-routes';
import { createEducationRewardsRoutes } from './education-rewards-routes';
import { createEducationRosterRoutes } from './education-roster-routes';
import { createEducationStudyRoutes } from './education-study-routes';
import { createEducationTeacherRoutes } from './education-teacher-routes';
import { createEducationTutorRoutes } from './education-tutor-routes';
import { createEducationPrepRoutes } from './education-prep-routes';
import { createEducationReadToMeRoutes } from './education-read-to-me-routes';
import { createEducationStudyPackageRoutes } from './education-study-package-routes';
import { createPrepMediaHandler } from './education-prep-media';
import { ensureEducationSchema } from './education-schema';
import { registerEducationAuthorization } from './education-authorization';
import { handOffPage } from './hand-off-page';

const logger = createChildLogger({ module: 'education-routes' });

/** Canonical XP award table and level calculator retained as public route exports. */
export { XP_TABLE, levelFromXP } from './education-progress';

/** Schema readiness helper retained as a public route export. */
export { ensureEducationSchema } from './education-schema';

/**
 * Package tools root captured during package load. The mounting context refreshes
 * it once at factory time so later package mounts cannot redirect these assets.
 */
let packageToolsRoot = process.env.OSHAL_APP_PACKAGE_DIR
  ? path.join(process.env.OSHAL_APP_PACKAGE_DIR, 'tools')
  : path.resolve(process.cwd(), 'any-bot/server/services/tools/education');

/** Serve a bundled education UI file and safely handle aborted responses. */
export function serveFile(fileName: string): RequestHandler {
  return (_req: Request, res: Response) => {
    const filePath = path.resolve(packageToolsRoot, fileName);
    res.sendFile(filePath, (err: Error | undefined) => {
      if (!err) return;
      if (res.headersSent || res.writableEnded) {
        logger.warn({ err, fileName }, `Aborted while serving ${fileName}`);
        return;
      }
      logger.error({ err, fileName }, `Failed to serve ${fileName}`);
      res.status(404).send(`Page not found: ${fileName}`);
    });
  };
}

function registerEducationUiRoutes(router: Router): void {
  router.get('/test-prep', serveFile('test-prep.html'));
  router.get('/prep.js', serveFile('test-prep.js'));
  router.get('/prep.css', serveFile('test-prep.css'));
  router.get('/prep-media/:file', createPrepMediaHandler(path.join(packageToolsRoot, 'prep-media')));
  router.get('/dashboard', serveFile('student-dashboard.html'));
  router.get('/my-day', serveFile('my-day.html'));
  router.get('/class', serveFile('class-view.html'));
  router.get('/recorder', serveFile('lecture-recorder.html'));
  router.get('/tutor', serveFile('tutor-chat.html'));
  router.get('/flashcards', serveFile('flashcard-study.html'));
  router.get('/flashcards-hub', serveFile('flashcard-hub.html'));
  router.get('/quiz', serveFile('quiz.html'));
  router.get('/teacher', serveFile('teacher-analytics.html'));
  router.get('/presentation', serveFile('presentation.html'));
  router.get('/email', serveFile('standard-view.html'));
  router.get('/storage', serveFile('standard-view.html'));
  router.get('/mascot.js', serveFile('lm-mascot.js'));
  router.get('/code-drills.js', serveFile('code-drills.js'));
  router.get('/lm-voice.js', serveFile('lm-voice.js'));
  router.get('/logo.png', serveFile('little-monsters-logo.png'));
  router.get('/logo-256.png', serveFile('lm-logo-256.png'));
  router.get('/logo-96.png', serveFile('lm-logo-96.png'));
  router.get('/mascot.png', serveFile('lm-mask.png'));
  router.get('/icons.png', serveFile('lm-icons.png'));
  router.get('/education.css', serveFile('education.css'));
  router.get('/arcade', serveFile('games-arcade.html'));
  // A page, not a redirect: on the kernel this address answered HTTP 500 (hand-off-page.ts says why).
  router.get('/index.html', (_req, res) => { res.status(200).type('html').send(handOffPage('/api/education/arcade', 'Open the arcade')); });
  router.get('/formula-lab', serveFile('formula-lab.html'));
  router.get('/stem-helpers', serveFile('stem-helpers.html'));
  router.get('/citations', serveFile('citations.html'));
  router.get('/files', serveFile('files.html'));
  router.get('/my-monsters', serveFile('my-monsters.html'));
  router.get('/flashcard-builder', serveFile('flashcard-builder.html'));
  router.get('/timelines', serveFile('timelines.html'));
  router.use('/games', expressStatic(path.join(packageToolsRoot, 'games')));
}

function mountEducationFeatureRoutes(router: Router, ctx: AppContext): void {
  router.use(createEducationPrepRoutes(ctx));
  router.use(createEducationClassRoutes(ctx));
  router.use(createEducationRosterRoutes(ctx));
  router.use(createEducationMaterialsRoutes(ctx));
  router.use(createEducationBookRoutes(ctx));
  router.use(createEducationRewardsRoutes(ctx));
  router.use(createEducationLectureRoutes(ctx));
  router.use(createEducationTutorRoutes(ctx));
  router.use(createEducationStudyRoutes(ctx));
  router.use(createEducationTeacherRoutes(ctx));
  router.use(createEducationCatalogRoutes(ctx));
  router.use(createEducationAssignmentRoutes(ctx));
  router.use(createEducationProgressRoutes(ctx));
  router.use(createEducationReadToMeRoutes(ctx));
  router.use(createEducationStudyPackageRoutes(ctx));
}

/** Create and compose all Little Monsters education API and UI routes. */
export function createEducationRoutes(ctx: AppContext): Router {
  registerEducationAuthorization(ctx);
  if (ctx.appPackageDir) packageToolsRoot = path.join(ctx.appPackageDir, 'tools');
  const router = Router();
  ensureEducationSchema(ctx.pool).catch(err => {
    logger.error({ err }, 'Education schema bootstrap deferred; tables may not exist yet');
  });
  registerEducationUiRoutes(router);
  mountEducationFeatureRoutes(router, ctx);
  logger.info('Education routes registered (ribbon UIs owned by swarm-app manifest)');
  return router;
}
