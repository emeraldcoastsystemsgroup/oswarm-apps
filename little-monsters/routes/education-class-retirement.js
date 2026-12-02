"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.requireClassNotRetiring = requireClassNotRetiring;
exports.withClassWorkspace = withClassWorkspace;
const logger_1 = require("@/shared/logger");
const education_access_1 = require("./education-access");
const education_transactions_1 = require("./education-transactions");
const logger = (0, logger_1.createChildLogger)({ module: 'education-class-retirement' });
/** Refuse an edit to a class whose authorized deletion is already in progress. */
function requireClassNotRetiring(metadata) {
    if (metadata?.retirementStarted === true) {
        throw new education_access_1.EducationAccessError('Class deletion is in progress. Open the archived class to retry deletion.', 409);
    }
}
/** Keep one native request in the class workspace at a time, including across SQL commits. */
async function withClassWorkspace(pool, classId, action) {
    if (!(0, education_transactions_1.isNativeSchoolStore)(pool))
        return action();
    const connection = await pool.connect();
    const key = 'little-monsters-class-workspace:' + classId.toLowerCase();
    let acquired = false;
    try {
        const result = await connection.query('SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS acquired', [key]);
        acquired = result.rows[0]?.acquired === true;
        if (!acquired)
            throw new education_access_1.EducationAccessError('This class is busy. Try again when the current change finishes.', 409);
        return await action();
    }
    finally {
        try {
            if (acquired)
                await connection.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [key]);
        }
        catch (error) {
            logger.warn({ err: error, classId }, 'Could not release the class lock before closing its connection');
        }
        finally {
            connection.release();
        }
    }
}
