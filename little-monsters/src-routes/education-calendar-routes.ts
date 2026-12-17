/**
 * Education calendar composition root.
 *
 * ---------------------------------------------------------------------------
 *
 * @module education-calendar-routes
 */

import { Router } from 'express';
import { createChildLogger } from '@/shared/logger';
import type { AppContext } from '@/app/composition/app-context';
import { createCalendarEventRoutes } from './education-calendar-event-routes';
import { createEducationNotificationRoutes } from './education-notification-routes';
import { createEducationClassInfoRoutes } from './education-class-info-routes';
import { createRetiredGoogleCalendarRoutes } from './education-google-calendar-routes';

const logger = createChildLogger({ module: 'education-calendar-routes' });

/** Compose the independently testable calendar security domains. */
export function createEducationCalendarRoutes(ctx: AppContext): Router {
  const router = Router();
  router.use(createCalendarEventRoutes(ctx));
  router.use(createEducationNotificationRoutes(ctx));
  router.use(createEducationClassInfoRoutes(ctx));
  router.use(createRetiredGoogleCalendarRoutes(ctx));
  logger.info('Education calendar and notification routes registered');
  return router;
}
