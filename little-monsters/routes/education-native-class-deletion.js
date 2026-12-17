"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteNativeClassRows = deleteNativeClassRows;
const logger_1 = require("@/shared/logger");
const education_access_1 = require("./education-access");
const education_transactions_1 = require("./education-transactions");
const education_class_retirement_1 = require("./education-class-retirement");
const education_lecture_security_1 = require("./education-lecture-security");
const education_study_package_records_1 = require("./education-study-package-records");
const logger = (0, logger_1.createChildLogger)({ module: 'education-native-class-deletion' });
/** The actor and class are part of the commit's authoritative read set. */
async function admitDeletion(client, actorId, classId) {
    const result = await client.query(`SELECT c.class_id FROM lm_classes c
       JOIN lm_students a ON a.student_id=$2 AND a.tenant_id=c.tenant_id
      WHERE c.class_id=$1 AND
        (a.role='admin' OR (a.role='teacher' AND c.teacher_student_id=a.student_id))`, [classId, actorId]);
    if (result.rows.length !== 1)
        throw new education_access_1.EducationAccessError('You do not teach this class', 403);
}
/** Refuse unmigrated external pointers before retiring the class. */
async function requireRelationalMaterials(client, classId) {
    const result = await client.query('SELECT material_id, stored_path, rag_collection FROM lm_materials WHERE class_id=$1', [classId]);
    if (result.rows.some(row => row.stored_path && !String(row.stored_path).startsWith('native-file:'))) {
        logger.warn({ classId, materialCount: result.rows.length }, 'Native class deletion requires external material cleanup');
        throw new education_access_1.EducationAccessError('Class materials require an available file and search cleanup service', 503);
    }
}
/** Mark a verified class durably before removing any of its lecture files. */
async function startRetirement(client, actorId, classId) {
    await admitDeletion(client, actorId, classId);
    await requireRelationalMaterials(client, classId);
    const marked = await client.query(`UPDATE lm_classes
        SET status='archived', published=false,
            metadata=COALESCE(metadata, '{}'::jsonb) || '{"retirementStarted":true}'::jsonb
      WHERE class_id=$1`, [classId]);
    if (marked.rowCount !== 1)
        throw new education_access_1.EducationAccessError('Class deletion could not be started', 409);
}
/** Child rows disappear before their relationship policy's parent rows. */
async function removeDependents(client, classId) {
    await (0, education_study_package_records_1.removeClassStudyPackage)(client, classId);
    await client.query('DELETE FROM lm_rag_collections WHERE class_id=$1', [classId]);
    await client.query('DELETE FROM lm_native_files WHERE class_id=$1', [classId]);
    const sets = await client.query('SELECT set_id FROM lm_flashcard_sets WHERE class_id=$1', [classId]);
    for (const set of sets.rows) {
        await client.query('DELETE FROM lm_flashcards WHERE set_id=$1', [set.set_id]);
    }
    for (const table of ['lm_materials', 'lm_flashcard_sets', 'lm_assignments', 'lm_lectures', 'lm_enrollments']) {
        // Identifiers come exclusively from this fixed dependency list, never from the caller.
        await client.query(`DELETE FROM ${table} WHERE class_id=$1`, [classId]);
    }
}
/** Leave an archived, retryable class if its workspace or SQL cleanup fails. */
async function deleteNativeClassRows(pool, actorId, requestedClassId) {
    const classId = requestedClassId.toLowerCase();
    return (0, education_class_retirement_1.withClassWorkspace)(pool, classId, async () => {
        await (0, education_transactions_1.schoolTransaction)(pool, client => startRetirement(client, actorId, classId));
        (0, education_lecture_security_1.removeClassLectureWorkspace)(classId);
        return (0, education_transactions_1.schoolTransaction)(pool, async (client) => {
            await admitDeletion(client, actorId, classId);
            await requireRelationalMaterials(client, classId);
            await removeDependents(client, classId);
            const result = await client.query('DELETE FROM lm_classes WHERE class_id=$1', [classId]);
            if (result.rowCount !== 1)
                throw new education_access_1.EducationAccessError('Class deletion could not be completed', 409);
            return result.rowCount;
        });
    });
}
//# sourceMappingURL=education-native-class-deletion.js.map