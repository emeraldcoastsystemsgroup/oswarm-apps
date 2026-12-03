/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ                 | AUTHOR                                      | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com   | Added caller-scoped board, approvals, settings, and engine routes.
 * 2 | maintainer@emeraldcoastsystemsgroup.com   | Named the Express 5 board wildcard to keep package mounting valid.
 * 3 | maintainer@emeraldcoastsystemsgroup.com   | Added the phone-first Career Hunter surface.
 * 4 | maintainer@emeraldcoastsystemsgroup.com   | Added the path-shaped generated-resume alias after static resume routes.
 * 5 | maintainer@emeraldcoastsystemsgroup.com   | Moved long engine runs off the controller event loop and bounded concurrency.
 * 6 | maintainer@emeraldcoastsystemsgroup.com   | Shared scoring admission with the scheduled title pass.
 * 7 | maintainer@emeraldcoastsystemsgroup.com   | Added administrator-triggered shared refresh controls.
 * 8 | maintainer@emeraldcoastsystemsgroup.com   | Excluded dismissed roles from the default native board feed.
 * 9 | maintainer@emeraldcoastsystemsgroup.com   | Resolved the engine CLI from the installed package before the legacy path.
 * 10 | maintainer@emeraldcoastsystemsgroup.com   | Made automated application drafts an explicit per-user opt-in.
 * 11 | maintainer@emeraldcoastsystemsgroup.com   | Brokered caller credentials through the bounded asynchronous engine runner.
 * 12 | maintainer@emeraldcoastsystemsgroup.com   | Moved caller identity and store primitives into a cycle-free dependency leaf.
 * 13 | maintainer@emeraldcoastsystemsgroup.com   | Decomposed the composition root into bounded route-family modules while preserving its public exports.
 * 14 | maintainer@emeraldcoastsystemsgroup.com   | Registered caller-scoped offline application autofill bookmarklet generation.
 * 15 | maintainer@emeraldcoastsystemsgroup.com   | Registered the corpus-only browse feed used before a resume is indexed.
 * 16 | maintainer@emeraldcoastsystemsgroup.com   | Registered each user's own scrape-target list (career-targets) beside the admin's shared companies table.
 * 18 | maintainer@emeraldcoastsystemsgroup.com   | ADR-141 D7: register the role-anchored story review (career-stories-routes.ts) — the resume conversation that leaves a defensible story on every job title.
 * 17 | maintainer@emeraldcoastsystemsgroup.com   | ADR-141: register the per-user readiness route (career-readiness.ts) the Intelligent Career group's setup dashboard asks for the "stories" and "materials" steps.
 * 19 | maintainer@emeraldcoastsystemsgroup.com   | ADR-149 (1.25.1): register the `career` resource adapter the new authorization catalog names, first thing in the factory, so every catalog-bound request the kernel authorizes (this mount's routes, the tools, the bot, the engine rail) finds it.
 * 20 | maintainer@emeraldcoastsystemsgroup.com   | 1.27.0: register the owner-only Test Lab application seam (career-test-lab-applications.ts) beside the application mutations, so the Career worker rail's live acceptance can drive a real approve -> draft on an application it plants and removes.
 * 21 | maintainer@emeraldcoastsystemsgroup.com   | 1.51.0: register the read-only Master record page and its data route (career-master-record-routes.ts).
 * 22 | maintainer@emeraldcoastsystemsgroup.com   | 1.52.0: register local editing export and version-preserving import routes for the master resume (career-local-roundtrip-routes.ts).
 * 23 | maintainer@emeraldcoastsystemsgroup.com   | 1.56.0, T6: Find jobs' remembered searches are kept on the account (GET and POST /search-memory, career-search-memory-routes.ts).
 * 25 | maintainer@emeraldcoastsystemsgroup.com   | 1.80.34: register the browser download routes (career-download-routes): Download my data and the résumé downloads as protected attachments.
 * 24 | maintainer@emeraldcoastsystemsgroup.com   | 1.80.31, CAR-6 part 1: register the intro note routes (career-recruiter-outreach-routes), with the kernel context for its public page reader.
 */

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
