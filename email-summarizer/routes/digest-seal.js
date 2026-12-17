"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sealDigest = sealDigest;
exports.openDigest = openDigest;
/**
 *
 * @module digest-seal
 */
const personal_data_1 = require("@/features/personal-data");
/**
 * @description Seal a day summary for its owner.
 * @param owner - The person the summary belongs to.
 * @param summary - The summary text.
 * @returns The sealed value to store.
 */
async function sealDigest(owner, summary) {
    return await (0, personal_data_1.encryptField)(owner, summary);
}
/**
 * @description Open a stored day summary. A summary is a cache, so one sealed by the earlier platform, whose key this
 * installation does not hold, reads as none and the person's next summary replaces it. Any other failure is thrown: a kernel
 * that cannot open a current value must not look like "nothing saved".
 * @param owner - The person the summary belongs to.
 * @param stored - The stored value.
 * @returns The summary, or null when this installation cannot have sealed it.
 */
async function openDigest(owner, stored) {
    if (!(0, personal_data_1.isEncrypted)(stored))
        return null;
    try {
        return await (0, personal_data_1.decryptField)(owner, stored);
    }
    catch (err) {
        if (err.code === 'personal_data_reentry_required')
            return null;
        throw err;
    }
}
