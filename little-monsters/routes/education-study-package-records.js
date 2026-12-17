"use strict";
/**
 * The light half of the study-package records: the lookup by source reference, lasting-storage paths and the
 * cleanup class deletion runs. Class deletion and quiz grading import this module, so it imports no route module.
 *
 * -----------------------------------------------------------------------------
 *
 * @module education-study-package-records
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.mergedTopicOrder = mergedTopicOrder;
exports.jsonArray = jsonArray;
exports.findPackageByRef = findPackageByRef;
exports.lastingRoot = lastingRoot;
exports.downloadRelativeDir = downloadRelativeDir;
exports.containedPath = containedPath;
exports.removeDownloadFile = removeDownloadFile;
exports.removeClassStudyPackage = removeClassStudyPackage;
const crypto_1 = require("crypto");
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
/** Topic order after a merge: the class's topics where they were (a resent one in its old place), then new ones in package order. */
function mergedTopicOrder(existing, sent) {
    const known = new Set(existing);
    return [...existing, ...sent.filter(id => !known.has(id))];
}
/** A JSON list column as an array, whatever form the driver returned. */
function jsonArray(value) {
    if (Array.isArray(value))
        return value;
    if (typeof value === 'string') {
        try {
            const v = JSON.parse(value);
            return Array.isArray(v) ? v : [];
        }
        catch {
            return [];
        }
    }
    return [];
}
/** The caller's own package for a source reference, when it still has its class. */
async function findPackageByRef(pool, actor, ref) {
    const result = await pool.query(`SELECT p.package_id, p.class_id, p.source_app, p.source_ref, p.title, p.subtitle, p.due_at, p.audience, p.schedule_event_ids, p.revision
       FROM lm_study_packages p
      WHERE p.student_id = $1 AND p.tenant_id = $2 AND p.source_ref = $3 LIMIT 1`, [actor.studentId, actor.tenantId, ref]);
    return result.rows[0] || null;
}
/** The package's lasting directory, or null on a host without lasting storage. */
function lastingRoot(env = process.env) {
    return env.OSHAL_PACKAGE_DATA_DIR ? path_1.default.resolve(env.OSHAL_PACKAGE_DATA_DIR) : null;
}
/** Owner-isolated relative folder for one download. */
function downloadRelativeDir(studentId, downloadId) {
    const owner = (0, crypto_1.createHash)('sha256').update(studentId).digest('hex').slice(0, 16);
    return path_1.default.posix.join('study-packages', owner, downloadId);
}
/** Resolve a stored relative path strictly beneath the lasting directory. */
function containedPath(root, relpath) {
    const norm = path_1.default.posix.normalize(String(relpath || ''));
    if (!norm || norm.startsWith('/') || norm.startsWith('..'))
        return null;
    const full = path_1.default.resolve(root, norm);
    return full.startsWith(root + path_1.default.sep) ? full : null;
}
/** Remove one download's folder from lasting storage; an absent file is already removed. */
function removeDownloadFile(root, relpath) {
    if (!root)
        return;
    const file = containedPath(root, relpath);
    if (!file)
        return;
    fs_1.default.rmSync(path_1.default.dirname(file), { recursive: true, force: true });
}
/**
 * @description Remove every study-package record of a class and its download files; called by class deletion
 * inside its own transaction before the class row goes.
 * @param client The class-deletion transaction.
 * @param classId The class being deleted.
 */
async function removeClassStudyPackage(client, classId) {
    const packages = await client.query('SELECT package_id, schedule_event_ids FROM lm_study_packages WHERE class_id = $1', [classId]);
    if (!packages.rows.length)
        return;
    const files = await client.query('SELECT relpath FROM lm_study_downloads WHERE class_id = $1', [classId]);
    for (const p of packages.rows) {
        for (const eventId of jsonArray(p.schedule_event_ids))
            await client.query('DELETE FROM lm_calendar_events WHERE event_id = $1', [String(eventId)]);
    }
    for (const table of ['lm_study_events', 'lm_study_downloads', 'lm_study_drills', 'lm_study_topics', 'lm_study_packages']) {
        // Table names come from this fixed list only.
        await client.query(`DELETE FROM ${table} WHERE class_id = $1`, [classId]);
    }
    const root = lastingRoot();
    for (const f of files.rows)
        removeDownloadFile(root, String(f.relpath));
}
