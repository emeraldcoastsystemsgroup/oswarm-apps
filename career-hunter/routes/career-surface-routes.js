"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createCareerToolFileHandler = createCareerToolFileHandler;
exports.registerCareerSurfaceRoutes = registerCareerSurfaceRoutes;
exports.registerCareerClassicBoardRoutes = registerCareerClassicBoardRoutes;
const path_1 = __importDefault(require("path"));
const logger_1 = require("@/shared/logger");
const hand_off_page_1 = require("./hand-off-page");
const logger = (0, logger_1.createChildLogger)({ module: 'career-surface-routes' });
const TOOL_DIR = path_1.default.resolve(__dirname, '..', 'tools');
/**
 * @description Create a no-cache handler for one package-owned Career surface.
 * @param fileName basename of the HTML asset under the package tools directory
 * @returns Express handler that serves the asset without stale browser caching
 */
function createCareerToolFileHandler(fileName) {
    return (_req, res) => {
        if (typeof res.setHeader === 'function')
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
        res.sendFile(path_1.default.join(TOOL_DIR, fileName), (err) => {
            if (err) {
                logger.error({ err, fileName }, 'career surface serve failed');
                res.status(404).send('Not found');
            }
        });
    };
}
/** Serve one allowlisted static asset and log package/path drift. */
function serveStatic(req, res) {
    const file = path_1.default.basename(String(req.params.file));
    if (file !== 'career-local-sources.json' && !/\.(css|js|mjs|png|svg)$/.test(file)) {
        res.status(404).end();
        return;
    }
    if (typeof res.setHeader === 'function')
        res.setHeader('Cache-Control', 'no-cache, must-revalidate, private');
    res.sendFile(path_1.default.join(TOOL_DIR, file), (err) => {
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
function redirectClassicBoard(_req, res) {
    res.status(200).type('html').send((0, hand_off_page_1.handOffPage)('/api/career-hunter/board-native', 'Open My jobs'));
}
/**
 * The address the Mobile page had. Its swipe deck is the phone layout of the Job Board's New matches stage, so the
 * address hands the browser on to that stage (a hand-off page: a package cannot redirect on the native kernel).
 */
function openNewMatches(_req, res) {
    res.status(200).type('html').send((0, hand_off_page_1.handOffPage)('/api/career-hunter/board-native?view=matches', 'Open New matches'));
}
/**
 * @description Register package-owned HTML and static surfaces before feature data routes.
 * @param router authenticated Career Hunter router
 * @returns nothing
 */
function registerCareerSurfaceRoutes(router) {
    const board = (req, res, next) => createCareerToolFileHandler(/^[1-9]\d{0,14}$/.test(String(req.query?.application || '')) ? 'career-application.html' : 'career-job-lists.html')(req, res, next);
    router.get('/', board);
    router.get('', board);
    router.get('/board-native', board);
    // Search Jobs — the corpus, not the caller's scored matches. Deliberately a separate
    // screen from the board: it works with no résumé indexed, and has no fit/pipeline concept.
    router.get('/search-ui', (req, res, next) => createCareerToolFileHandler(req.query.view === 'matches' ? 'career-job-lists.html' : 'career-search.html')(req, res, next));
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
function registerCareerClassicBoardRoutes(router, _ctx) {
    router.get('/board', redirectClassicBoard);
    router.get('/board/*boardPath', redirectClassicBoard);
}
