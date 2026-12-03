"use strict";
/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Share the composer’s network names and bounded X rewrite across authoring routes.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.X_LIMIT = void 0;
exports.draftNetwork = draftNetwork;
exports.networkName = networkName;
exports.writeWithinXLimit = writeWithinXLimit;
const NETWORKS = { linkedin: 'LinkedIn', twitter: 'X/Twitter', facebook: 'Facebook' };
exports.X_LIMIT = 280;
function draftNetwork(target) {
    const network = String(target ?? '').toLowerCase();
    if (network === 'x' || network === 'twitter')
        return 'twitter';
    return network === 'facebook' ? 'facebook' : 'linkedin';
}
function networkName(network) {
    return NETWORKS[network];
}
async function writeWithinXLimit(write, prompt) {
    let draft = String((await write(prompt)) || '').trim();
    for (let attempt = 0; attempt < 2 && draft.length > exports.X_LIMIT; attempt += 1) {
        const shorter = String((await write([
            `This X post is ${draft.length} characters; X allows at most ${exports.X_LIMIT}.`,
            `Rewrite it in at most ${exports.X_LIMIT - 20} characters, keeping its message, hook and exact source link if present.`,
            'Output ONLY the post text — no preamble, no quotes.',
            '',
            draft,
        ].join('\n'))) || '').trim();
        if (shorter)
            draft = shorter;
    }
    return draft.length > exports.X_LIMIT ? { draft, tooLong: { length: draft.length, max: exports.X_LIMIT } } : { draft };
}
