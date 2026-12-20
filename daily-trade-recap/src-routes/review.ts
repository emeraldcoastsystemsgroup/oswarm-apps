/**
 * -----------------------------------------------------------------------------
 * @module review
 */
import { Router } from 'express';
import * as path from 'path';
import type { AppContext } from '@/app/composition/app-context';
import { registerRecapHistoryRoutes } from './recap-history';

export function createReviewRoutes(ctx: AppContext): Router {
  const router = Router();
  router.get('/review', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.join(ctx.appPackageDir!, 'tools/review.html'));
  });
  registerRecapHistoryRoutes(router, ctx);
  return router;
}
