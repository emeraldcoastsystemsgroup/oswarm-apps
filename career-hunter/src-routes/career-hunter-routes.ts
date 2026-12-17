
/**
 * Career Hunter route composition root.
 *
 * The mounted router stays deliberately small: each route family owns its handlers and data
 * dependencies, while this module preserves the historical helper exports consumed by package
 * integrations and tests.
 * @module career-hunter-routes
 */
import { Router } from 'express';
import type { AppContext } from '@/app/composition/app-context';
import {
  registerCareerApplicationMutationRoutes,
  registerCareerApplicationReadRoutes,
} from './career-application-routes';
import { registerCareerArtifacts } from './career-artifacts';
import { registerCareerAuthorization } from './career-authorization';
import { registerCareerAutofillRoutes } from './career-autofill-routes';
import { registerCareerAutomationRoutes } from './career-automation';
import { registerCareerBoardRoutes, registerCareerResumeAlias } from './career-board-routes';
import { registerCareerBrowseRoutes } from './career-browse-routes';
import { registerCareerSearchMemoryRoutes } from './career-search-memory-routes';
import { registerCareerCompanyRoutes } from './career-company-routes';
import { registerCareerDigestRoutes } from './career-digest';
import { registerCareerGuestSeedRoutes } from './career-guest-seed-routes';
import { registerCareerJobGuide } from './career-job-guide';
import { registerCareerLocalRoundtripRoutes } from './career-local-roundtrip-routes';
import { registerCareerMasterRecordRoutes } from './career-master-record-routes';
import { registerCareerOnboardingRoutes } from './career-onboarding-routes';
import { registerCareerProfileStudio } from './career-profile-studio-routes';
import { registerCareerRecruiterRoutes } from './career-recruiter-routes';
import { registerCareerRecruiterOutreachRoutes } from './career-recruiter-outreach-routes';
import { registerCareerDownloadRoutes } from './career-download-routes';
import { registerCareerResumeStudio } from './career-resume-studio-routes';
import { registerCareerResumeUpload } from './career-resume-upload';
import { registerCareerRunRoutes, startCareerCron } from './career-run-routes';
import { registerCareerSettingsRoutes } from './career-settings-routes';
import { registerCareerStrengthenRoutes } from './career-strengthen-routes';
import {
  registerCareerClassicBoardRoutes,
  registerCareerSurfaceRoutes,
} from './career-surface-routes';
import { registerCareerTargetRoutes } from './career-targets';
import { registerCareerTestLabApplicationRoutes } from './career-test-lab-applications';
import { registerCareerReadinessRoutes } from './career-readiness';
import { registerCareerStoryRoutes } from './career-stories-routes';
import { registerCareerTitleScoreRoutes } from './career-title-score';
import { resolveEngineCli as resolveRunnerEngineCli } from './career-engine-runner';

export { enqueueForUser } from './career-application-routes';
export { buildJobFilters } from './career-board-feed';
export { isCareerAdmin } from './career-company-routes';
export { callerSub, listStoreUsers, openUserDb, userPaths } from './career-user-store';

/**
 * @description Resolves the installed Career Hunter engine entrypoint through the shared runner.
 * @returns Absolute engine CLI path, honoring the explicit override and legacy fallback order.
 */
export function resolveEngineCli(): string {
  return resolveRunnerEngineCli();
}

function registerExistingFeatureRoutes(router: Router, ctx: AppContext): void {
  registerCareerResumeStudio(router, ctx);
  registerCareerResumeUpload(router, ctx);
  registerCareerProfileStudio(router, ctx);
  registerCareerDigestRoutes(router, ctx);
  registerCareerAutomationRoutes(router, ctx);
  registerCareerArtifacts(router, ctx);
  registerCareerAutofillRoutes(router);
  registerCareerJobGuide(router, ctx);
  registerCareerTitleScoreRoutes(router, ctx);
  registerCareerTargetRoutes(router, ctx);
  registerCareerReadinessRoutes(router);
  registerCareerLocalRoundtripRoutes(router, ctx);
  registerCareerMasterRecordRoutes(router);
  registerCareerStoryRoutes(router, ctx);
  // ADR-144 guest-seed contract: this app plants its OWN guest demo profile (kernel just calls it).
  registerCareerGuestSeedRoutes(router);
}

function registerExtractedRouteFamilies(router: Router, ctx: AppContext): void {
  registerCareerClassicBoardRoutes(router, ctx);
  registerCareerCompanyRoutes(router, ctx);
  registerCareerApplicationReadRoutes(router, ctx);
  registerCareerBoardRoutes(router, ctx);
  registerCareerBrowseRoutes(router);
  registerCareerSearchMemoryRoutes(router);
  registerCareerRecruiterRoutes(router);
  registerCareerRecruiterOutreachRoutes(router, ctx);
  registerCareerDownloadRoutes(router);
  registerCareerStrengthenRoutes(router, ctx);
  registerCareerApplicationMutationRoutes(router, ctx);
  registerCareerTestLabApplicationRoutes(router, ctx);
  registerCareerSettingsRoutes(router, ctx);
  registerCareerRunRoutes(router, ctx);
  registerCareerOnboardingRoutes(router);
}

/**
 * @description Composes all authenticated Career Hunter route families in precedence-safe order.
 * @param ctx - Kernel application context shared by package route registrars.
 * @returns The complete Career Hunter Express router.
 */
export function createCareerHunterRoutes(ctx: AppContext): Router {
  const router = Router();
  registerCareerAuthorization(ctx);
  startCareerCron(ctx);
  registerCareerSurfaceRoutes(router);
  registerExistingFeatureRoutes(router, ctx);
  registerExtractedRouteFamilies(router, ctx);
  registerCareerResumeAlias(router);
  return router;
}
