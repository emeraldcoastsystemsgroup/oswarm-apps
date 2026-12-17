"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.userPaths = exports.openUserDb = exports.listStoreUsers = exports.callerSub = exports.isCareerAdmin = exports.buildJobFilters = exports.enqueueForUser = void 0;
exports.resolveEngineCli = resolveEngineCli;
exports.createCareerHunterRoutes = createCareerHunterRoutes;
/**
 * Career Hunter route composition root.
 *
 * The mounted router stays deliberately small: each route family owns its handlers and data
 * dependencies, while this module preserves the historical helper exports consumed by package
 * integrations and tests.
 * @module career-hunter-routes
 */
const express_1 = require("express");
const career_application_routes_1 = require("./career-application-routes");
const career_artifacts_1 = require("./career-artifacts");
const career_authorization_1 = require("./career-authorization");
const career_autofill_routes_1 = require("./career-autofill-routes");
const career_automation_1 = require("./career-automation");
const career_board_routes_1 = require("./career-board-routes");
const career_browse_routes_1 = require("./career-browse-routes");
const career_search_memory_routes_1 = require("./career-search-memory-routes");
const career_company_routes_1 = require("./career-company-routes");
const career_digest_1 = require("./career-digest");
const career_guest_seed_routes_1 = require("./career-guest-seed-routes");
const career_job_guide_1 = require("./career-job-guide");
const career_local_roundtrip_routes_1 = require("./career-local-roundtrip-routes");
const career_master_record_routes_1 = require("./career-master-record-routes");
const career_onboarding_routes_1 = require("./career-onboarding-routes");
const career_profile_studio_routes_1 = require("./career-profile-studio-routes");
const career_recruiter_routes_1 = require("./career-recruiter-routes");
const career_recruiter_outreach_routes_1 = require("./career-recruiter-outreach-routes");
const career_download_routes_1 = require("./career-download-routes");
const career_resume_studio_routes_1 = require("./career-resume-studio-routes");
const career_resume_upload_1 = require("./career-resume-upload");
const career_run_routes_1 = require("./career-run-routes");
const career_settings_routes_1 = require("./career-settings-routes");
const career_strengthen_routes_1 = require("./career-strengthen-routes");
const career_surface_routes_1 = require("./career-surface-routes");
const career_targets_1 = require("./career-targets");
const career_test_lab_applications_1 = require("./career-test-lab-applications");
const career_readiness_1 = require("./career-readiness");
const career_stories_routes_1 = require("./career-stories-routes");
const career_title_score_1 = require("./career-title-score");
const career_engine_runner_1 = require("./career-engine-runner");
var career_application_routes_2 = require("./career-application-routes");
Object.defineProperty(exports, "enqueueForUser", { enumerable: true, get: function () { return career_application_routes_2.enqueueForUser; } });
var career_board_feed_1 = require("./career-board-feed");
Object.defineProperty(exports, "buildJobFilters", { enumerable: true, get: function () { return career_board_feed_1.buildJobFilters; } });
var career_company_routes_2 = require("./career-company-routes");
Object.defineProperty(exports, "isCareerAdmin", { enumerable: true, get: function () { return career_company_routes_2.isCareerAdmin; } });
var career_user_store_1 = require("./career-user-store");
Object.defineProperty(exports, "callerSub", { enumerable: true, get: function () { return career_user_store_1.callerSub; } });
Object.defineProperty(exports, "listStoreUsers", { enumerable: true, get: function () { return career_user_store_1.listStoreUsers; } });
Object.defineProperty(exports, "openUserDb", { enumerable: true, get: function () { return career_user_store_1.openUserDb; } });
Object.defineProperty(exports, "userPaths", { enumerable: true, get: function () { return career_user_store_1.userPaths; } });
/**
 * @description Resolves the installed Career Hunter engine entrypoint through the shared runner.
 * @returns Absolute engine CLI path, honoring the explicit override and legacy fallback order.
 */
function resolveEngineCli() {
    return (0, career_engine_runner_1.resolveEngineCli)();
}
function registerExistingFeatureRoutes(router, ctx) {
    (0, career_resume_studio_routes_1.registerCareerResumeStudio)(router, ctx);
    (0, career_resume_upload_1.registerCareerResumeUpload)(router, ctx);
    (0, career_profile_studio_routes_1.registerCareerProfileStudio)(router, ctx);
    (0, career_digest_1.registerCareerDigestRoutes)(router, ctx);
    (0, career_automation_1.registerCareerAutomationRoutes)(router, ctx);
    (0, career_artifacts_1.registerCareerArtifacts)(router, ctx);
    (0, career_autofill_routes_1.registerCareerAutofillRoutes)(router);
    (0, career_job_guide_1.registerCareerJobGuide)(router, ctx);
    (0, career_title_score_1.registerCareerTitleScoreRoutes)(router, ctx);
    (0, career_targets_1.registerCareerTargetRoutes)(router, ctx);
    (0, career_readiness_1.registerCareerReadinessRoutes)(router);
    (0, career_local_roundtrip_routes_1.registerCareerLocalRoundtripRoutes)(router, ctx);
    (0, career_master_record_routes_1.registerCareerMasterRecordRoutes)(router);
    (0, career_stories_routes_1.registerCareerStoryRoutes)(router, ctx);
    // ADR-144 guest-seed contract: this app plants its OWN guest demo profile (kernel just calls it).
    (0, career_guest_seed_routes_1.registerCareerGuestSeedRoutes)(router);
}
function registerExtractedRouteFamilies(router, ctx) {
    (0, career_surface_routes_1.registerCareerClassicBoardRoutes)(router, ctx);
    (0, career_company_routes_1.registerCareerCompanyRoutes)(router, ctx);
    (0, career_application_routes_1.registerCareerApplicationReadRoutes)(router, ctx);
    (0, career_board_routes_1.registerCareerBoardRoutes)(router, ctx);
    (0, career_browse_routes_1.registerCareerBrowseRoutes)(router);
    (0, career_search_memory_routes_1.registerCareerSearchMemoryRoutes)(router);
    (0, career_recruiter_routes_1.registerCareerRecruiterRoutes)(router);
    (0, career_recruiter_outreach_routes_1.registerCareerRecruiterOutreachRoutes)(router, ctx);
    (0, career_download_routes_1.registerCareerDownloadRoutes)(router);
    (0, career_strengthen_routes_1.registerCareerStrengthenRoutes)(router, ctx);
    (0, career_application_routes_1.registerCareerApplicationMutationRoutes)(router, ctx);
    (0, career_test_lab_applications_1.registerCareerTestLabApplicationRoutes)(router, ctx);
    (0, career_settings_routes_1.registerCareerSettingsRoutes)(router, ctx);
    (0, career_run_routes_1.registerCareerRunRoutes)(router, ctx);
    (0, career_onboarding_routes_1.registerCareerOnboardingRoutes)(router);
}
/**
 * @description Composes all authenticated Career Hunter route families in precedence-safe order.
 * @param ctx - Kernel application context shared by package route registrars.
 * @returns The complete Career Hunter Express router.
 */
function createCareerHunterRoutes(ctx) {
    const router = (0, express_1.Router)();
    (0, career_authorization_1.registerCareerAuthorization)(ctx);
    (0, career_run_routes_1.startCareerCron)(ctx);
    (0, career_surface_routes_1.registerCareerSurfaceRoutes)(router);
    registerExistingFeatureRoutes(router, ctx);
    registerExtractedRouteFamilies(router, ctx);
    (0, career_board_routes_1.registerCareerResumeAlias)(router);
    return router;
}
